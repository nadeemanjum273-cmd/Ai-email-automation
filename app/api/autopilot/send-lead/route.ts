import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthorizedClientForUser } from '@/lib/google';
import { incrementQuotaUsage, validateUserQuota } from '@/lib/quota';
import { generatePersonalizedEmail } from '@/lib/ai-personalizer';
import { sendGmailMessage } from '@/lib/gmail-sender';
import { getSheetRowStatus, updateSheetRowStatus } from '@/lib/sheets-sync';
import { verifyQStashOrCronRequest } from '@/lib/qstash';
import { evaluateOutboundPolicyGuardrails } from '@/lib/policy-guardrails';
import { AutopilotConfigRow, DiscoveredLeadRow } from '@/types/database';

export const dynamic = 'force-dynamic';

function ensureComplianceOptOut(body: string, includeOptOut: boolean): string {
  if (!includeOptOut) return body;
  const lower = body.toLowerCase();
  if (
    lower.includes('unsubscribe') ||
    lower.includes('opt out') ||
    lower.includes('no further emails') ||
    lower.includes('stop receiving')
  ) {
    return body;
  }
  return `${body.trim()}\n\n---\nIf this isn't relevant for your team, just reply "no thanks" and I won't follow up again.`;
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  if (!verifyQStashOrCronRequest(req, rawBody)) {
    return NextResponse.json({ error: 'Unauthorized QStash signature.' }, { status: 401 });
  }

  let payload: { userId?: string; leadId?: string; humanApproved?: boolean } = {};
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const { userId, leadId, humanApproved = false } = payload;
  if (!userId || !leadId) {
    return NextResponse.json({ error: 'Missing userId or leadId.' }, { status: 400 });
  }

  // Deterministic human approval gate
  if (!humanApproved) {
    return NextResponse.json(
      {
        success: false,
        blocked: true,
        reason: 'Human approval flag missing; lead kept in Pending Review.',
      },
      { status: 200 }
    );
  }

  const adminSupabase = createAdminClient();

  // 1. Fetch lead & enforce idempotency so QStash retries never double-send
  const { data: leadRow, error: leadErr } = await adminSupabase
    .from('discovered_leads')
    .select('*')
    .eq('id', leadId)
    .eq('user_id', userId)
    .maybeSingle();

  if (leadErr || !leadRow) {
    return NextResponse.json({ error: 'Discovered lead not found.' }, { status: 404 });
  }

  const lead = leadRow as unknown as DiscoveredLeadRow;
  if (lead.dispatch_status === 'sent') {
    return NextResponse.json({
      success: true,
      alreadySent: true,
      message: 'Lead was already dispatched.',
    });
  }

  // 2. Validate active sending quota
  const quota = await validateUserQuota(userId);
  if (!quota.canSend || quota.remainingDaily <= 0 || quota.remainingMonthly <= 0) {
    await adminSupabase
      .from('discovered_leads')
      .update({
        dispatch_status: 'pending_review',
        error_message: quota.error || 'Daily/monthly email quota reached.',
      } as any)
      .eq('id', leadId);

    return NextResponse.json({
      success: false,
      skipped: true,
      reason: quota.error || 'Quota reached.',
    });
  }

  // 3. Load Autopilot template configuration
  const { data: cfgRow } = await adminSupabase
    .from('autopilot_configs')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  const config = cfgRow as unknown as AutopilotConfigRow | null;
  if (!config || !config.subject_template || !config.body_template) {
    await adminSupabase
      .from('discovered_leads')
      .update({
        dispatch_status: 'failed',
        error_message: 'Missing email subject/body template in Autopilot config.',
      } as any)
      .eq('id', leadId);

    return NextResponse.json(
      { success: false, error: 'Missing Autopilot email templates.' },
      { status: 200 }
    );
  }

  try {
    const { oauth2Client, connection } = await getAuthorizedClientForUser(userId);

    // Live Google Sheet idempotency check: skip if row is already marked 'Sent' in the sheet
    if (config.sheet_id && lead.sheet_row_number && lead.status_col_index !== null) {
      const currentCellStatus = await getSheetRowStatus(
        oauth2Client,
        config.sheet_id,
        config.sheet_name || 'Sheet1',
        lead.sheet_row_number,
        lead.status_col_index
      );
      if (currentCellStatus.toLowerCase().startsWith('sent')) {
        await adminSupabase
          .from('discovered_leads')
          .update({
            dispatch_status: 'sent',
            sent_at: lead.sent_at || new Date().toISOString(),
            error_message: null,
          } as any)
          .eq('id', leadId);

        return NextResponse.json({
          success: true,
          alreadySent: true,
          message: 'Google Sheet row already marked Sent; skipped duplicate send.',
        });
      }
    }

    const leadPayload = {
      name: `${lead.store_name || 'Store'} Team`,
      company: lead.store_name || lead.domain,
      niche: lead.niche || 'E-commerce',
      email: lead.email,
      notes: lead.ai_signal || undefined,
    };

    const personalized = await generatePersonalizedEmail({
      lead: leadPayload,
      subjectTemplate: config.subject_template,
      bodyTemplate: config.body_template,
      useAi: config.use_ai_personalization ?? true,
    });

    const finalBody = ensureComplianceOptOut(
      personalized.body,
      config.include_opt_out ?? true
    );

    // Deterministic policy & escalation check on final subject/body before Gmail API call
    const policy = evaluateOutboundPolicyGuardrails({
      lead: leadPayload,
      subject: personalized.subject,
      body: finalBody,
      requireHumanApproval: true,
      humanApproved: Boolean(humanApproved),
    });

    if (!policy.allowed) {
      const sheetHoldLabel =
        policy.status === 'escalated' ? 'Escalated - Human Review' : 'Blocked - Policy';

      await adminSupabase
        .from('discovered_leads')
        .update({
          dispatch_status: 'pending_review',
          error_message: policy.reason || 'Held by outbound policy guardrail.',
        } as any)
        .eq('id', leadId);

      if (config.sheet_id && lead.sheet_row_number && lead.status_col_index !== null) {
        await updateSheetRowStatus(
          oauth2Client,
          config.sheet_id,
          config.sheet_name || 'Sheet1',
          lead.sheet_row_number,
          lead.status_col_index,
          sheetHoldLabel
        );
      }

      return NextResponse.json(
        {
          success: false,
          blocked: true,
          policyStatus: policy.status,
          error: policy.reason,
        },
        { status: 200 }
      );
    }

    const sendRes = await sendGmailMessage({
      authClient: oauth2Client,
      to: lead.email,
      subject: personalized.subject,
      htmlBody: finalBody,
      fromName: config.sender_name?.trim() || undefined,
      fromEmail: connection.google_email,
    });

    if (!sendRes.success) {
      await adminSupabase
        .from('discovered_leads')
        .update({
          dispatch_status: 'failed',
          error_message: sendRes.error || 'Gmail dispatch failed.',
        } as any)
        .eq('id', leadId);

      if (config.sheet_id && lead.sheet_row_number && lead.status_col_index !== null) {
        await updateSheetRowStatus(
          oauth2Client,
          config.sheet_id,
          config.sheet_name || 'Sheet1',
          lead.sheet_row_number,
          lead.status_col_index,
          'Failed'
        );
      }

      return NextResponse.json({ success: false, error: sendRes.error }, { status: 200 });
    }

    await incrementQuotaUsage(userId, 1);

    if (config.sheet_id && lead.sheet_row_number && lead.status_col_index !== null) {
      await updateSheetRowStatus(
        oauth2Client,
        config.sheet_id,
        config.sheet_name || 'Sheet1',
        lead.sheet_row_number,
        lead.status_col_index,
        'Sent'
      );
    }

    await adminSupabase
      .from('discovered_leads')
      .update({
        dispatch_status: 'sent',
        sent_at: new Date().toISOString(),
        error_message: null,
      } as any)
      .eq('id', leadId);

    return NextResponse.json({
      success: true,
      messageId: sendRes.messageId,
      isAiGenerated: personalized.isAiGenerated,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Unexpected dispatch error.';
    await adminSupabase
      .from('discovered_leads')
      .update({
        dispatch_status: 'failed',
        error_message: errMsg,
      } as any)
      .eq('id', leadId);

    return NextResponse.json({ success: false, error: errMsg }, { status: 500 });
  }
}
