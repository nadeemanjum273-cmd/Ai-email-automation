import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { executeTenantResearchBatch } from '@/lib/lead-research/runner';
import { verifyQStashOrCronRequest } from '@/lib/qstash';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const rawBody = await req.text();
  let parsedBody: { userId?: string; maxLeadsPerRun?: number } = {};
  try {
    if (rawBody) parsedBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  let targetUserId: string | undefined;

  // Path A: Background invocation from Upstash QStash or Cron
  if (verifyQStashOrCronRequest(req, rawBody) && parsedBody.userId) {
    targetUserId = parsedBody.userId;
  } else {
    // Path B: Authenticated logged-in client clicking "Run Research Now" in /dashboard
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    targetUserId = user.id;
  }

  try {
    const result = await executeTenantResearchBatch({
      userId: targetUserId,
      maxLeadsPerRun: parsedBody.maxLeadsPerRun,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Unexpected research execution error.',
      },
      { status: 500 }
    );
  }
}
