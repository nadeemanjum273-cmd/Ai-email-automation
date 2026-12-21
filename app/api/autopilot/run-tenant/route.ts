import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { executeTenantResearchBatch } from '@/lib/lead-research/runner';
import {
  getAppBaseUrl,
  isQStashConfigured,
  publishToQStash,
  verifyQStashOrCronRequest,
} from '@/lib/qstash';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const rawBody = await req.text();
  let parsedBody: {
    userId?: string;
    maxLeadsPerRun?: number;
    pageOffset?: number;
    autoChain?: boolean;
  } = {};
  try {
    if (rawBody) parsedBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  let targetUserId: string | undefined;
  let isBackgroundTrigger = false;

  // Path A: Background invocation from Upstash QStash or Cron
  if (verifyQStashOrCronRequest(req, rawBody) && parsedBody.userId) {
    targetUserId = parsedBody.userId;
    isBackgroundTrigger = true;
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
    const currentPageOffset = Math.max(1, Number(parsedBody.pageOffset) || 1);
    const result = await executeTenantResearchBatch({
      userId: targetUserId,
      maxLeadsPerRun: parsedBody.maxLeadsPerRun,
      pageOffset: currentPageOffset,
    });

    // If running in background (daily cron/QStash) and daily 30-lead quota isn't filled yet,
    // automatically chain the next deeper search round via QStash (up to 5 rounds).
    if (
      isBackgroundTrigger &&
      result.success &&
      result.hasMoreToFind &&
      currentPageOffset < 5 &&
      isQStashConfigured()
    ) {
      await publishToQStash({
        destinationUrl: `${getAppBaseUrl()}/api/autopilot/run-tenant`,
        body: {
          userId: targetUserId,
          pageOffset: currentPageOffset + 1,
          autoChain: true,
        },
        delaySeconds: 4,
        retries: 1,
      });
    }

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
