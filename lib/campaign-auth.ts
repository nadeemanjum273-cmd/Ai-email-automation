import { createClient } from '@/lib/supabase/server';
import { getAuthorizedClientForUser } from '@/lib/google';
import { validateUserQuota, QuotaValidationResult } from '@/lib/quota';
import type { OAuth2Client } from 'google-auth-library';

export interface AuthorizedCampaignContext {
  userId: string;
  quota: QuotaValidationResult;
  authClient: OAuth2Client;
  googleEmail: string;
}

/**
 * Authenticates the current user, verifies remaining daily/monthly quota,
 * and returns an authorized Google OAuth2 client.
 */
export async function getAuthorizedCampaignContext(): Promise<
  | { ok: true; ctx: AuthorizedCampaignContext }
  | { ok: false; status: number; error: string }
> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, status: 401, error: 'Unauthorized. Please log in.' };
  }

  const quota = await validateUserQuota(user.id);
  if (!quota.canSend || quota.remainingDaily <= 0 || quota.remainingMonthly <= 0) {
    return {
      ok: false,
      status: 403,
      error: quota.error || 'Email quota exceeded. Daily max is 50, monthly max is 1,500.',
    };
  }

  try {
    const { oauth2Client, connection } = await getAuthorizedClientForUser(user.id);
    return {
      ok: true,
      ctx: {
        userId: user.id,
        quota,
        authClient: oauth2Client,
        googleEmail: connection.google_email,
      },
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 400,
      error: err instanceof Error ? err.message : 'Google account not connected or authorized.',
    };
  }
}
