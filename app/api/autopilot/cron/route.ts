import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAppBaseUrl,
  isQStashConfigured,
  publishToQStash,
  verifyQStashOrCronRequest,
} from '@/lib/qstash';
import { executeTenantResearchBatch } from '@/lib/lead-research/runner';

export const dynamic = 'force-dynamic';

async function handleAutopilotCron(req: Request, rawBody: string) {
  if (!verifyQStashOrCronRequest(req, rawBody)) {
    return NextResponse.json({ error: 'Unauthorized cron trigger.' }, { status: 401 });
  }

  const adminSupabase = createAdminClient();
  const todayStr = new Date().toISOString().split('T')[0];

  try {
    // 1. Reset daily_researched counters for subscriptions from prior days
    await adminSupabase
      .from('subscriptions')
      .update({
        daily_researched: 0,
        last_research_reset_date: todayStr,
      } as any)
      .or(`last_research_reset_date.lt.${todayStr},last_research_reset_date.is.null`);

    // 2. Find all tenants with active Autopilot schedules
    const { data: activeConfigs, error: cfgErr } = await adminSupabase
      .from('autopilot_configs')
      .select('user_id')
      .eq('is_active', true);

    if (cfgErr) {
      return NextResponse.json(
        {
          success: false,
          error: `Autopilot configs query failed: ${cfgErr.message}`,
        },
        { status: 500 }
      );
    }

    const userIds = (activeConfigs || []).map((c: any) => String(c.user_id));
    if (userIds.length === 0) {
      return NextResponse.json({
        success: true,
        dispatchedTenants: 0,
        message: 'No active Autopilot tenant schedules found.',
      });
    }

    const qstashReady = isQStashConfigured();
    const runTenantUrl = `${getAppBaseUrl()}/api/autopilot/run-tenant`;
    let dispatched = 0;

    if (qstashReady) {
      // Fan out each tenant as an isolated QStash background job staggered by 8s
      for (let i = 0; i < userIds.length; i++) {
        const uid = userIds[i];
        const pub = await publishToQStash({
          destinationUrl: runTenantUrl,
          body: { userId: uid },
          delaySeconds: i * 8,
          retries: 1,
          deduplicationId: `autopilot-daily-${uid}-${todayStr}`,
        });
        if (pub.queued) dispatched++;
      }

      return NextResponse.json({
        success: true,
        mode: 'qstash_fanout',
        dispatchedTenants: dispatched,
        date: todayStr,
      });
    }

    // Fallback when QStash isn't configured yet: execute up to 2 tenants inline
    for (const uid of userIds.slice(0, 2)) {
      const res = await executeTenantResearchBatch({ userId: uid, maxLeadsPerRun: 8 });
      if (res.success) dispatched++;
    }

    return NextResponse.json({
      success: true,
      mode: 'inline_fallback',
      dispatchedTenants: dispatched,
      date: todayStr,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Autopilot daily cron failed.',
      },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  return handleAutopilotCron(req, '');
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  return handleAutopilotCron(req, rawBody);
}
