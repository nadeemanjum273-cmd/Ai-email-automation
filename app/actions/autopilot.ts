'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  AutopilotCityTarget,
  AutopilotConfigRow,
  AutopilotSendMode,
  DiscoveredLeadRow,
  PaymentMethod,
} from '@/types/database';
import { queueLeadsForQStashDispatch } from '@/lib/lead-research/runner';
import { getSearchProviderStatus } from '@/lib/lead-research/search-provider';
import { isQStashConfigured } from '@/lib/qstash';
import { generatePersonalizedEmail } from '@/lib/ai-personalizer';
import { evaluateOutboundPolicyGuardrails } from '@/lib/policy-guardrails';

function extractSheetId(input: string): string {
  const trimmed = (input || '').trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match && match[1] ? match[1] : trimmed;
}

export interface SaveAutopilotConfigInput {
  isActive: boolean;
  sendMode: AutopilotSendMode;
  prompt: string;
  offerContext: string;
  cities: AutopilotCityTarget[];
  minAgeMonths: number;
  maxAgeMonths: number;
  includeUnknownAge: boolean;
  platform: string;
  sheetUrl: string;
  sheetName: string;
  subjectTemplate: string;
  bodyTemplate: string;
  senderName: string;
  useAiPersonalization: boolean;
  includeOptOut: boolean;
}

export async function saveAutopilotConfig(
  input: SaveAutopilotConfigInput
): Promise<{ success: boolean; config?: AutopilotConfigRow; error?: string }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { success: false, error: 'Please sign in first.' };
    }

    if (!input.prompt?.trim()) {
      return { success: false, error: 'Research prompt is required in Step 1.' };
    }

    if (!Array.isArray(input.cities) || input.cities.length === 0) {
      return { success: false, error: 'Select at least one target city in Step 2.' };
    }

    const sheetId = extractSheetId(input.sheetUrl);
    if (!sheetId || sheetId.length < 10) {
      return {
        success: false,
        error: 'Please enter a valid Google Sheet URL in Step 3.',
      };
    }

    if (input.sendMode === 'auto' && (!input.subjectTemplate?.trim() || !input.bodyTemplate?.trim())) {
      return {
        success: false,
        error: 'Subject and Email Body templates are required when Auto-Send Immediately is selected.',
      };
    }

    const adminSupabase = createAdminClient();
    const payload = {
      user_id: user.id,
      is_active: Boolean(input.isActive),
      send_mode: input.sendMode === 'auto' ? 'auto' : 'review',
      prompt: input.prompt.trim(),
      offer_context: (input.offerContext || '').trim(),
      cities: input.cities.map((c) => ({
        country: c.country,
        code: c.code,
        city: c.city.trim(),
        limit: Math.max(1, Math.min(25, Number(c.limit) || 5)),
      })),
      min_age_months: Math.max(0, Number(input.minAgeMonths) || 0),
      max_age_months: Math.max(0, Number(input.maxAgeMonths) || 0),
      include_unknown_age: Boolean(input.includeUnknownAge),
      platform: input.platform || 'Shopify',
      sheet_url: input.sheetUrl.trim(),
      sheet_id: sheetId,
      sheet_name: (input.sheetName || 'Sheet1').trim(),
      subject_template: (input.subjectTemplate || 'Quick question regarding {{Company}}').trim(),
      body_template: (input.bodyTemplate || '').trim(),
      sender_name: (input.senderName || '').trim(),
      use_ai_personalization: Boolean(input.useAiPersonalization),
      include_opt_out: Boolean(input.includeOptOut),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await adminSupabase
      .from('autopilot_configs')
      .upsert(payload as any, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) {
      return {
        success: false,
        error: error.message.includes('autopilot_configs')
          ? 'Autopilot database table is not created yet. Run supabase/autopilot_migration.sql in Supabase SQL Editor.'
          : error.message,
      };
    }

    revalidatePath('/dashboard');
    return { success: true, config: data as unknown as AutopilotConfigRow };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save Autopilot settings.',
    };
  }
}

export async function toggleAutopilotSchedule(
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return { success: false, error: 'Unauthorized.' };

    const adminSupabase = createAdminClient();
    const { error } = await adminSupabase
      .from('autopilot_configs')
      .update({
        is_active: isActive,
        updated_at: new Date().toISOString(),
      } as any)
      .eq('user_id', user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath('/dashboard');
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not update schedule toggle.',
    };
  }
}

export async function queuePendingReviewLeads(
  selectedLeadIds?: string[]
): Promise<{
  success: boolean;
  queuedCount?: number;
  escalatedCount?: number;
  notice?: string;
  error?: string;
}> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return { success: false, error: 'Unauthorized.' };

    const adminSupabase = createAdminClient();
    let query = adminSupabase
      .from('discovered_leads')
      .select('*')
      .eq('user_id', user.id)
      .eq('dispatch_status', 'pending_review')
      .order('created_at', { ascending: true })
      .limit(50);

    if (Array.isArray(selectedLeadIds) && selectedLeadIds.length > 0) {
      query = query.in('id', selectedLeadIds);
    }

    const { data: pendingLeads, error } = await query;

    if (error) return { success: false, error: error.message };

    const rows = (pendingLeads || []) as unknown as DiscoveredLeadRow[];
    if (rows.length === 0) {
      return { success: false, error: 'No pending review leads found to approve & queue.' };
    }

    const res = await queueLeadsForQStashDispatch({
      userId: user.id,
      leads: rows,
      humanApproved: true,
    });

    revalidatePath('/dashboard');
    return {
      success: true,
      queuedCount: res.queuedCount,
      escalatedCount: res.escalatedCount,
      notice: res.notice,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to queue leads.',
    };
  }
}

export async function previewAutopilotLeadDraft(leadId: string): Promise<{
  success: boolean;
  subject?: string;
  body?: string;
  isAiGenerated?: boolean;
  policyAllowed?: boolean;
  policyStatus?: string;
  policyReason?: string;
  error?: string;
}> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return { success: false, error: 'Unauthorized.' };

    const adminSupabase = createAdminClient();
    const [{ data: leadRow }, { data: cfgRow }] = await Promise.all([
      adminSupabase
        .from('discovered_leads')
        .select('*')
        .eq('id', leadId)
        .eq('user_id', user.id)
        .maybeSingle(),
      adminSupabase
        .from('autopilot_configs')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (!leadRow) return { success: false, error: 'Lead not found.' };

    const lead = leadRow as unknown as DiscoveredLeadRow;
    const cfg = cfgRow as unknown as AutopilotConfigRow | null;

    const subjectTemplate =
      cfg?.subject_template || 'Quick question regarding {{Company}}';
    const bodyTemplate =
      cfg?.body_template ||
      'Hi {{Name}},\n\nI noticed {{Company}} operates in {{Niche}}. Would you be open to a quick 5-minute chat this week?\n\nBest regards,\nOutreach Team';

    const leadPayload = {
      name: `${lead.store_name || 'Store'} Team`,
      company: lead.store_name || lead.domain,
      niche: lead.niche || 'E-commerce',
      email: lead.email,
      notes: lead.ai_signal || undefined,
    };

    const draft = await generatePersonalizedEmail({
      lead: leadPayload,
      subjectTemplate,
      bodyTemplate,
      useAi: cfg?.use_ai_personalization ?? true,
    });

    const policy = evaluateOutboundPolicyGuardrails({
      lead: leadPayload,
      subject: draft.subject,
      body: draft.body,
      requireHumanApproval: true,
      humanApproved: true,
    });

    return {
      success: true,
      subject: draft.subject,
      body: draft.body,
      isAiGenerated: draft.isAiGenerated,
      policyAllowed: policy.allowed,
      policyStatus: policy.status,
      policyReason: policy.reason,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to generate draft preview.',
    };
  }
}

/**
 * Allows a locked Starter client (Option A) to request an upgrade to Autopilot Pro
 * using TID + payment receipt screenshot.
 */
export async function submitAutopilotUpgradeRequest(input: {
  paymentMethod: PaymentMethod;
  transactionId: string;
  senderNumber?: string;
  screenshotBase64: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { success: false, error: 'Please log in first.' };
    }

    const tid = input.transactionId?.trim();
    if (!tid) return { success: false, error: 'Transaction ID (TID) is required.' };
    if (!input.screenshotBase64) return { success: false, error: 'Payment screenshot is required.' };

    const adminSupabase = createAdminClient();
    const { data: existingTid } = await adminSupabase
      .from('payment_requests')
      .select('id')
      .eq('transaction_id', tid)
      .maybeSingle();

    if (existingTid) {
      return { success: false, error: 'This Transaction ID (TID) has already been submitted.' };
    }

    let finalScreenshotUrl = input.screenshotBase64;
    try {
      const matches = input.screenshotBase64.match(/^data:([A-Za-z-+/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        const ext = contentType.split('/')[1] || 'jpg';
        const filePath = `receipts/autopilot-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)}.${ext}`;

        await adminSupabase.storage.createBucket('payment_proofs', { public: true }).catch(() => {});
        const { error: upErr } = await adminSupabase.storage
          .from('payment_proofs')
          .upload(filePath, buffer, { contentType, upsert: true });

        if (!upErr) {
          finalScreenshotUrl = adminSupabase.storage
            .from('payment_proofs')
            .getPublicUrl(filePath).data.publicUrl;
        }
      }
    } catch {
      // Keep base64 fallback
    }

    const methodFormatted =
      input.paymentMethod === 'Bank Transfer'
        ? 'bank_transfer'
        : input.paymentMethod.toLowerCase();

    const basePayload: Record<string, unknown> = {
      user_id: user.id,
      amount_paid: 6500,
      payment_method: methodFormatted,
      account_number_used: input.senderNumber?.trim() || 'Autopilot Upgrade',
      transaction_id: tid,
      proof_screenshot_url: finalScreenshotUrl,
      status: 'pending',
    };

    let { error: insertErr } = await adminSupabase
      .from('payment_requests')
      .insert({ ...basePayload, request_type: 'autopilot_upgrade' } as any);

    if (
      insertErr &&
      (insertErr.message.includes('request_type') || insertErr.message.includes('schema cache'))
    ) {
      const retry = await adminSupabase.from('payment_requests').insert(basePayload as any);
      insertErr = retry.error;
    }

    if (insertErr) {
      return { success: false, error: insertErr.message };
    }

    revalidatePath('/dashboard');
    revalidatePath('/admin/requests');
    return {
      success: true,
      message:
        'Autopilot Pro upgrade request submitted! Admin approval will unlock daily AI store research & QStash autopilot.',
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to submit upgrade request.',
    };
  }
}

// ============================================================================
// ADMIN ACTIONS: Option A Per-Tenant Autopilot Access & Research Quota Control
// ============================================================================

async function verifyAdminCaller() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Authentication required.');

  const adminSupabase = createAdminClient();
  const { data: profile } = await adminSupabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || (profile as any).role !== 'admin') {
    throw new Error('Admin privileges required.');
  }
  return user;
}

export interface AdminAutopilotTenantRow {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  status: string;
  subscriptionId: string | null;
  planName: string;
  autopilotEnabled: boolean;
  dailyResearchLimit: number;
  dailyResearched: number;
  scheduleActive: boolean;
  sendMode: string;
  lastRunAt: string | null;
}

export interface AdminAutopilotOverview {
  success: boolean;
  tenants?: AdminAutopilotTenantRow[];
  systemStatus?: {
    serperReady: boolean;
    tavilyReady: boolean;
    activeSearchProvider: string | null;
    qstashReady: boolean;
    geminiReady: boolean;
    migrationReady: boolean;
  };
  error?: string;
}

export async function getAdminAutopilotTenants(): Promise<AdminAutopilotOverview> {
  try {
    await verifyAdminCaller();
    const adminSupabase = createAdminClient();

    const searchStatus = getSearchProviderStatus();
    const qstashReady = isQStashConfigured();
    const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());

    const { data: profiles, error: profErr } = await adminSupabase
      .from('profiles')
      .select('id, full_name, email, role, status, created_at')
      .order('created_at', { ascending: false });

    if (profErr) return { success: false, error: profErr.message };

    const { data: subs } = await adminSupabase.from('subscriptions').select('*');
    const { data: configs, error: cfgErr } = await adminSupabase
      .from('autopilot_configs')
      .select('user_id, is_active, send_mode, last_run_at');

    const firstSub = (subs && subs[0]) as Record<string, unknown> | undefined;
    const hasSubColumns = !firstSub || 'autopilot_enabled' in firstSub;
    const migrationReady = !cfgErr && hasSubColumns;

    const subMap = new Map<string, any>();
    for (const s of subs || []) {
      subMap.set((s as any).user_id, s);
    }

    const cfgMap = new Map<string, any>();
    for (const c of configs || []) {
      cfgMap.set((c as any).user_id, c);
    }

    const tenants: AdminAutopilotTenantRow[] = (profiles || []).map((p: any) => {
      const sub = subMap.get(p.id);
      const cfg = cfgMap.get(p.id);
      const isAdmin = p.role === 'admin';
      const enabled =
        sub && 'autopilot_enabled' in sub ? Boolean(sub.autopilot_enabled) : isAdmin;
      const limit =
        sub && typeof sub.daily_research_limit === 'number'
          ? Math.min(30, sub.daily_research_limit)
          : isAdmin
          ? 30
          : 0;

      return {
        userId: p.id,
        fullName: p.full_name || 'Client',
        email: p.email,
        role: p.role,
        status: p.status,
        subscriptionId: sub?.id || null,
        planName: sub?.plan_name || 'No Active Plan',
        autopilotEnabled: enabled,
        dailyResearchLimit: limit,
        dailyResearched: Number(sub?.daily_researched || 0),
        scheduleActive: Boolean(cfg?.is_active),
        sendMode: cfg?.send_mode || 'review',
        lastRunAt: cfg?.last_run_at || null,
      };
    });

    return {
      success: true,
      tenants,
      systemStatus: {
        serperReady: searchStatus.serperReady,
        tavilyReady: searchStatus.tavilyReady,
        activeSearchProvider: searchStatus.activeProvider,
        qstashReady,
        geminiReady,
        migrationReady,
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load Autopilot tenants.',
    };
  }
}

export async function updateTenantAutopilotAccess(params: {
  userId: string;
  enabled: boolean;
  dailyResearchLimit: number;
}): Promise<{ success: boolean; error?: string }> {
  try {
    await verifyAdminCaller();
    const adminSupabase = createAdminClient();

    const cleanLimit = params.enabled
      ? Math.max(5, Math.min(30, Number(params.dailyResearchLimit) || 30))
      : 0;

    const { data: existingSub } = await adminSupabase
      .from('subscriptions')
      .select('id, plan_name')
      .eq('user_id', params.userId)
      .maybeSingle();

    if (existingSub) {
      const nextPlanName = params.enabled
        ? 'Autopilot Pro'
        : existingSub.plan_name === 'Autopilot Pro'
        ? 'Starter Monthly 3000'
        : existingSub.plan_name;

      const { error } = await adminSupabase
        .from('subscriptions')
        .update({
          autopilot_enabled: params.enabled,
          daily_research_limit: cleanLimit,
          plan_name: nextPlanName,
        } as any)
        .eq('user_id', params.userId);

      if (error) {
        return {
          success: false,
          error: error.message.includes('autopilot_enabled')
            ? 'Please run supabase/autopilot_migration.sql in Supabase SQL Editor first.'
            : error.message,
        };
      }
    } else {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error } = await adminSupabase.from('subscriptions').insert({
        user_id: params.userId,
        plan_name: params.enabled ? 'Autopilot Pro' : 'Starter Monthly 3000',
        price_pkr: params.enabled ? 6500 : 3000,
        daily_limit: 30,
        monthly_limit: 900,
        daily_sent: 0,
        monthly_sent: 0,
        autopilot_enabled: params.enabled,
        daily_research_limit: cleanLimit,
        daily_researched: 0,
        expires_at: expiresAt,
      } as any);

      if (error) return { success: false, error: error.message };
    }

    // If disabling Autopilot, automatically pause tenant's daily schedule
    if (!params.enabled) {
      await adminSupabase
        .from('autopilot_configs')
        .update({ is_active: false } as any)
        .eq('user_id', params.userId);
    }

    revalidatePath('/admin/autopilot');
    revalidatePath('/dashboard');
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to update Autopilot access.',
    };
  }
}

export async function resetTenantResearchQuota(
  userId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await verifyAdminCaller();
    const adminSupabase = createAdminClient();
    const todayStr = new Date().toISOString().split('T')[0];

    const { error } = await adminSupabase
      .from('subscriptions')
      .update({
        daily_researched: 0,
        last_research_reset_date: todayStr,
      } as any)
      .eq('user_id', userId);

    if (error) return { success: false, error: error.message };

    revalidatePath('/admin/autopilot');
    revalidatePath('/dashboard');
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to reset research quota.',
    };
  }
}
