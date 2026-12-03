import { NextResponse } from 'next/server';
import { getAuthorizedCampaignContext } from '@/lib/campaign-auth';
import { fetchPendingLeads, ColumnMapping } from '@/lib/sheets-sync';

export const dynamic = 'force-dynamic';

interface FetchLeadsPayload {
  spreadsheetId: string;
  sheetName?: string;
  columnMapping: ColumnMapping;
  batchSize?: number;
}

export async function POST(req: Request) {
  const auth = await getAuthorizedCampaignContext();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: FetchLeadsPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const { spreadsheetId, sheetName = 'Sheet1', columnMapping, batchSize = 10 } = body;
  if (!spreadsheetId || !columnMapping?.email) {
    return NextResponse.json(
      { error: 'Missing required spreadsheetId or email column mapping.' },
      { status: 400 }
    );
  }

  try {
    const { quota, authClient } = auth.ctx;
    const effectiveLimit = Math.min(
      Math.max(1, Number(batchSize) || 10),
      quota.remainingDaily,
      quota.remainingMonthly,
      50
    );

    const result = await fetchPendingLeads(
      authClient,
      spreadsheetId,
      sheetName,
      columnMapping,
      effectiveLimit
    );

    return NextResponse.json({
      leads: result.leads,
      sheetName: result.sheetName,
      totalPendingInSheet: result.totalPendingInSheet,
      remainingDaily: quota.remainingDaily,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch pending leads.' },
      { status: 500 }
    );
  }
}
