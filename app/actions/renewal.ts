'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { PaymentMethod } from '@/types/database';

export interface RenewalRequestInput {
  paymentMethod: PaymentMethod;
  transactionId: string;
  senderNumber?: string;
  screenshotBase64: string;
}

export interface RenewalActionResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Submits a subscription renewal payment request for the currently logged-in user.
 * Inserts into payment_requests with request_type = 'renewal' and status = 'pending'.
 */
export async function submitRenewalRequest(
  input: RenewalRequestInput
): Promise<RenewalActionResult> {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { success: false, error: 'You must be logged in to submit a renewal payment.' };
    }

    const transactionId = input.transactionId?.trim();
    const senderNumber = input.senderNumber?.trim();
    const paymentMethod = input.paymentMethod;

    if (!transactionId) {
      return { success: false, error: 'Transaction ID (TID) is required.' };
    }
    if (!input.screenshotBase64) {
      return { success: false, error: 'Payment screenshot proof is required.' };
    }

    const adminSupabase = createAdminClient();

    // Check duplicate TID
    const { data: existingTid } = await adminSupabase
      .from('payment_requests')
      .select('id')
      .eq('transaction_id', transactionId)
      .maybeSingle();

    if (existingTid) {
      return {
        success: false,
        error: 'This Transaction ID (TID) has already been submitted. Please enter a unique TID.',
      };
    }

    // Fetch user's phone_number as fallback sender number
    const { data: profile } = await adminSupabase
      .from('profiles')
      .select('phone_number')
      .eq('id', user.id)
      .maybeSingle();

    // Upload screenshot to 'payment_proofs' bucket
    let finalScreenshotUrl = '';
    try {
      const matches = input.screenshotBase64.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      let buffer: Buffer;
      let contentType = 'image/jpeg';

      if (matches && matches.length === 3) {
        contentType = matches[1];
        buffer = Buffer.from(matches[2], 'base64');
      } else {
        buffer = Buffer.from(input.screenshotBase64, 'base64');
      }

      const ext = contentType.split('/')[1] || 'jpg';
      const fileName = `renewal-${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${ext}`;
      const filePath = `receipts/${fileName}`;

      await adminSupabase.storage.createBucket('payment_proofs', { public: true }).catch(() => {});

      const { error: uploadError } = await adminSupabase.storage
        .from('payment_proofs')
        .upload(filePath, buffer, { contentType, upsert: true });

      if (uploadError) {
        finalScreenshotUrl = input.screenshotBase64;
      } else {
        const { data: publicUrlData } = adminSupabase.storage
          .from('payment_proofs')
          .getPublicUrl(filePath);
        finalScreenshotUrl = publicUrlData.publicUrl;
      }
    } catch {
      finalScreenshotUrl = input.screenshotBase64;
    }

    const methodFormatted =
      paymentMethod === 'Bank Transfer' ? 'bank_transfer' : paymentMethod.toLowerCase();

    const basePayload: Record<string, unknown> = {
      user_id: user.id,
      amount_paid: 3000,
      payment_method: methodFormatted,
      account_number_used: senderNumber || (profile as any)?.phone_number || 'N/A',
      transaction_id: transactionId,
      proof_screenshot_url: finalScreenshotUrl,
      status: 'pending',
    };

    // Try inserting with request_type = 'renewal'; fallback gracefully if column isn't in schema yet
    let { error: insertError } = await adminSupabase
      .from('payment_requests')
      .insert({ ...basePayload, request_type: 'renewal' } as any);

    if (
      insertError &&
      (insertError.message.includes('request_type') || insertError.message.includes('schema cache'))
    ) {
      const retry = await adminSupabase.from('payment_requests').insert(basePayload as any);
      insertError = retry.error;
    }

    if (insertError) {
      return {
        success: false,
        error: `Could not submit renewal request: ${insertError.message}`,
      };
    }

    revalidatePath('/dashboard');
    revalidatePath('/admin/requests');
    revalidatePath('/admin');

    return {
      success: true,
      message: 'Renewal payment proof submitted! Your 30-day extension and monthly quota reset will apply once approved by admin.',
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Unexpected error submitting renewal request.',
    };
  }
}
