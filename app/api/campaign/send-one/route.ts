import { NextResponse } from 'next/server';
import { getAuthorizedCampaignContext } from '@/lib/campaign-auth';
import { incrementQuotaUsage } from '@/lib/quota';
import { getSheetRowStatus, updateSheetRowStatus } from '@/lib/sheets-sync';
import { generatePersonalizedEmail, LeadData } from '@/lib/ai-personalizer';
import { sendGmailMessage } from '@/lib/gmail-sender';
import { evaluateOutboundPolicyGuardrails } from '@/lib/policy-guardrails';

export const dynamic = 'force-dynamic';

interface SendOnePayload {
  spreadsheetId: string;
  sheetName?: string;
  rowNumber: number;
  statusColIndex: number;
  lead: LeadData;
  subjectTemplate: string;
  bodyTemplate: string;
  useAi?: boolean;
  fromName?: string;
}

export async function POST(req: Request) {
  const auth = await getAuthorizedCampaignContext();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: SendOnePayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const {
    spreadsheetId,
    sheetName = 'Sheet1',
    rowNumber,
    statusColIndex,
    lead,
    subjectTemplate,
    bodyTemplate,
    useAi = true,
    fromName,
  } = body;

  if (!spreadsheetId || !lead?.email || !subjectTemplate || !bodyTemplate) {
    return NextResponse.json(
      { error: 'Missing required lead email, spreadsheetId, or template fields.' },
      { status: 400 }
    );
  }

  try {
    const { userId, quota, authClient, googleEmail } = auth.ctx;

    // Idempotency check: skip if this row was already marked Sent in Google Sheets
    if (rowNumber && typeof statusColIndex === 'number') {
      const existingCell = await getSheetRowStatus(
        authClient,
        spreadsheetId,
        sheetName,
        rowNumber,
        statusColIndex
      );
      if (existingCell.toLowerCase().startsWith('sent')) {
        return NextResponse.json({
          success: true,
          alreadySent: true,
          sheetUpdated: true,
          remainingDaily: quota.remainingDaily,
        });
      }
    }

    const personalized = await generatePersonalizedEmail({
      lead,
      subjectTemplate,
      bodyTemplate,
      useAi,
    });

    // Deterministic server policy & escalation guardrail enforcement
    const policy = evaluateOutboundPolicyGuardrails({
      lead,
      subject: personalized.subject,
      body: personalized.body,
      requireHumanApproval: true,
      humanApproved: true,
    });

    if (!policy.allowed) {
      if (rowNumber && typeof statusColIndex === 'number') {
        await updateSheetRowStatus(
          authClient,
          spreadsheetId,
          sheetName,
          rowNumber,
          statusColIndex,
          policy.status === 'escalated' ? 'Escalated - Human Review' : 'Blocked - Policy'
        );
      }

      return NextResponse.json(
        {
          success: false,
          error: policy.reason || 'Blocked by outbound policy guardrail.',
          policyStatus: policy.status,
          isAiGenerated: personalized.isAiGenerated,
        },
        { status: 200 }
      );
    }

    const sendResult = await sendGmailMessage({
      authClient,
      to: lead.email,
      subject: personalized.subject,
      htmlBody: personalized.body,
      fromName: fromName?.trim() || undefined,
      fromEmail: googleEmail,
    });

    if (!sendResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: sendResult.error || 'Failed to send email via Gmail.',
          isAiGenerated: personalized.isAiGenerated,
        },
        { status: 200 }
      );
    }

    await incrementQuotaUsage(userId, 1);

    const sheetUpdate = await updateSheetRowStatus(
      authClient,
      spreadsheetId,
      sheetName,
      rowNumber,
      statusColIndex,
      'Sent'
    );

    return NextResponse.json({
      success: true,
      messageId: sendResult.messageId,
      isAiGenerated: personalized.isAiGenerated,
      sheetUpdated: sheetUpdate.success,
      sheetError: sheetUpdate.error,
      remainingDaily: Math.max(0, quota.remainingDaily - 1),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Unexpected error sending email.',
      },
      { status: 500 }
    );
  }
}
