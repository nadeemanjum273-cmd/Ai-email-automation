import { NextResponse } from 'next/server';
import { getAuthorizedCampaignContext } from '@/lib/campaign-auth';
import { fetchPendingLeads, ColumnMapping } from '@/lib/sheets-sync';
import { generatePersonalizedEmail } from '@/lib/ai-personalizer';

export const dynamic = 'force-dynamic';

interface PreviewPayload {
  spreadsheetId: string;
  sheetName?: string;
  columnMapping: ColumnMapping;
  subjectTemplate: string;
  bodyTemplate: string;
  useAi?: boolean;
}

export async function POST(req: Request) {
  const auth = await getAuthorizedCampaignContext();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: PreviewPayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const {
    spreadsheetId,
    sheetName = 'Sheet1',
    columnMapping,
    subjectTemplate,
    bodyTemplate,
    useAi = true,
  } = body;

  if (!spreadsheetId || !columnMapping?.email || !subjectTemplate || !bodyTemplate) {
    return NextResponse.json(
      { error: 'Please select your Google Sheet, Email column, and templates first.' },
      { status: 400 }
    );
  }

  try {
    const { leads } = await fetchPendingLeads(
      auth.ctx.authClient,
      spreadsheetId,
      sheetName,
      columnMapping,
      1
    );

    if (leads.length === 0) {
      return NextResponse.json(
        { error: 'No pending leads found in the selected sheet.' },
        { status: 404 }
      );
    }

    const firstLead = leads[0];
    const preview = await generatePersonalizedEmail({
      lead: firstLead.lead,
      subjectTemplate,
      bodyTemplate,
      useAi,
    });

    return NextResponse.json({
      rowNumber: firstLead.rowNumber,
      lead: firstLead.lead,
      subject: preview.subject,
      body: preview.body,
      isAiGenerated: preview.isAiGenerated,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to generate preview.' },
      { status: 500 }
    );
  }
}
