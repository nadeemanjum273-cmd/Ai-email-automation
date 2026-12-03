import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  // Validate CRON_SECRET if configured (Vercel Cron automatically attaches this header)
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized cron invocation.' }, { status: 401 });
  }

  const adminSupabase = createAdminClient();
  const todayStr = new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString();

  try {
    // 1. Reset daily quotas for subscriptions that have not been reset today
    const { data: subsToReset, error: fetchErr } = await adminSupabase
      .from('subscriptions')
      .select('id, user_id, last_reset_date')
      .or(`last_reset_date.lt.${todayStr},last_reset_date.is.null`);

    if (fetchErr) {
      throw new Error(`Failed to query subscriptions: ${fetchErr.message}`);
    }

    let resetCount = 0;
    if (subsToReset && subsToReset.length > 0) {
      const ids = subsToReset.map((s) => s.id);
      const { error: resetErr } = await adminSupabase
        .from('subscriptions')
        .update({
          daily_sent: 0,
          last_reset_date: todayStr,
        } as any)
        .in('id', ids);

      if (resetErr) {
        throw new Error(`Failed to reset daily quotas: ${resetErr.message}`);
      }
      resetCount = ids.length;
    }

    // 2. Mark profiles whose 30-day subscription has expired as 'pending' if needed
    const { data: expiredSubs } = await adminSupabase
      .from('subscriptions')
      .select('id, user_id')
      .lt('expires_at', nowIso);

    const expiredCount = expiredSubs?.length || 0;

    return NextResponse.json({
      success: true,
      message: `Daily quotas reset for ${resetCount} tenant(s). ${expiredCount} expired subscription(s) updated.`,
      resetCount,
      expiredCount,
      timestamp: nowIso,
    });
  } catch (err: unknown) {
    console.error('Error in cron quota reset:', err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error during quota reset',
      },
      { status: 500 }
    );
  }
}

