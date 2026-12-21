import { createAdminClient } from '@/lib/supabase/admin';

export interface QuotaValidationResult {
  canSend: boolean;
  remainingDaily: number;
  remainingMonthly: number;
  dailyLimit: number;
  monthlyLimit: number;
  dailySent: number;
  monthlySent: number;
  error?: string;
}

/**
 * Validates and resets the tenant's daily email quota if a new day has arrived.
 * Checks daily limit (30 emails/day) and monthly limit (900 emails/month).
 */
export async function validateUserQuota(userId: string): Promise<QuotaValidationResult> {
  try {
    const adminSupabase = createAdminClient();
    const todayStr = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

    // 1. Fetch current profile status & subscription
    const [{ data: profile }, { data: sub, error }] = await Promise.all([
      adminSupabase
        .from('profiles')
        .select('status')
        .eq('id', userId)
        .maybeSingle(),
      adminSupabase
        .from('subscriptions')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    if (profile && profile.status !== 'active') {
      return {
        canSend: false,
        remainingDaily: 0,
        remainingMonthly: 0,
        dailyLimit: 30,
        monthlyLimit: 900,
        dailySent: 0,
        monthlySent: 0,
        error:
          profile.status === 'suspended'
            ? 'Your account has been suspended.'
            : 'Your account is pending activation.',
      };
    }

    if (error || !sub) {
      return {
        canSend: false,
        remainingDaily: 0,
        remainingMonthly: 0,
        dailyLimit: 30,
        monthlyLimit: 900,
        dailySent: 0,
        monthlySent: 0,
        error: error?.message || 'No active subscription found.',
      };
    }

    // 2. Check subscription active status (only if status column exists in schema)
    const subAny = sub as any;
    const dailyLimit = Math.min(30, subAny.daily_limit ?? subAny.daily_email_limit ?? 30);
    const monthlyLimit = Math.min(900, subAny.monthly_limit ?? subAny.monthly_email_limit ?? 900);
    let dailySent = subAny.daily_sent ?? subAny.daily_emails_sent ?? 0;
    const monthlySent = subAny.monthly_sent ?? subAny.monthly_emails_sent ?? 0;

    if ('status' in subAny && subAny.status && subAny.status !== 'active') {
      return {
        canSend: false,
        remainingDaily: 0,
        remainingMonthly: 0,
        dailyLimit,
        monthlyLimit,
        dailySent,
        monthlySent,
        error: 'Your subscription plan is currently not active.',
      };
    }

    // 3. Check expiration date
    if (sub.expires_at && new Date(sub.expires_at) < new Date()) {
      if ('status' in subAny) {
        await adminSupabase
          .from('subscriptions')
          .update({ status: 'expired' } as any)
          .eq('id', sub.id);
      }

      return {
        canSend: false,
        remainingDaily: 0,
        remainingMonthly: 0,
        dailyLimit,
        monthlyLimit,
        dailySent,
        monthlySent,
        error: 'Your 30-day subscription has expired. Please renew your plan.',
      };
    }

    // 4. Daily Quota Reset Logic
    const lastResetDate = sub.last_reset_date;

    if (!lastResetDate || lastResetDate < todayStr) {
      dailySent = 0;
      const resetPayload: Record<string, unknown> = { last_reset_date: todayStr };
      if ('daily_sent' in subAny) resetPayload.daily_sent = 0;
      if ('daily_emails_sent' in subAny) resetPayload.daily_emails_sent = 0;

      await adminSupabase
        .from('subscriptions')
        .update(resetPayload as any)
        .eq('id', sub.id);
    }

    const remainingDaily = Math.max(0, dailyLimit - dailySent);
    const remainingMonthly = Math.max(0, monthlyLimit - monthlySent);
    const canSend = remainingDaily > 0 && remainingMonthly > 0;

    return {
      canSend,
      remainingDaily,
      remainingMonthly,
      dailyLimit,
      monthlyLimit,
      dailySent,
      monthlySent,
      error: canSend
        ? undefined
        : remainingDaily <= 0
        ? "Today's daily limit (30 emails) has been reached. Quota will reset tomorrow."
        : 'Monthly quota (900 emails) has been reached.',
    };
  } catch (err: unknown) {
    console.error('Error validating quota:', err);
    return {
      canSend: false,
      remainingDaily: 0,
      remainingMonthly: 0,
      dailyLimit: 50,
      monthlyLimit: 1500,
      dailySent: 0,
      monthlySent: 0,
      error: 'Technical error verifying quota.',
    };
  }
}

/**
 * Record sent emails and deduct from tenant daily and monthly quotas.
 */
export async function incrementQuotaUsage(
  userId: string,
  emailsSentCount: number
): Promise<{ success: boolean; error?: string }> {
  try {
    const adminSupabase = createAdminClient();
    const todayStr = new Date().toISOString().split('T')[0];

    const { data: sub } = await adminSupabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (!sub) return { success: false, error: 'Subscription not found' };

    const subAny = sub as any;
    const isNewDay = !sub.last_reset_date || sub.last_reset_date < todayStr;
    const currentDaily = isNewDay ? 0 : subAny.daily_sent ?? subAny.daily_emails_sent ?? 0;
    const currentMonthly = subAny.monthly_sent ?? subAny.monthly_emails_sent ?? 0;

    const newDaily = currentDaily + emailsSentCount;
    const newMonthly = currentMonthly + emailsSentCount;

    const { error } = await adminSupabase
      .from('subscriptions')
      .update({
        daily_sent: newDaily,
        monthly_sent: newMonthly,
        last_reset_date: todayStr,
      } as any)
      .eq('id', sub.id);

    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to increment quota',
    };
  }
}
