import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';

export interface SheetAppendLeadInput {
  storeName: string;
  email: string;
  niche: string;
  aiSignal: string;
  websiteUrl: string;
  ageLabel: string;
  city: string;
  countryCode: string;
  initialStatus: string; // e.g., 'Pending' or 'Queued'
}

export interface SheetAppendLeadResult {
  rowNumber: number;
  statusColIndex: number;
}

const DEFAULT_AUTOPILOT_HEADERS = [
  'Name',
  'Email',
  'Company',
  'Niche',
  'Notes',
  'Website',
  'Store Age',
  'Market',
  'Status',
];

/**
 * Ensures the destination Google Sheet tab has usable headers and appends discovered leads,
 * returning exact 1-based row numbers and status column index so QStash can update Status = 'Sent'.
 */
export async function appendDiscoveredLeadsToSheet(params: {
  authClient: OAuth2Client;
  spreadsheetId: string;
  sheetName: string;
  leads: SheetAppendLeadInput[];
}): Promise<SheetAppendLeadResult[]> {
  if (params.leads.length === 0) return [];

  const sheets = google.sheets({ version: 'v4', auth: params.authClient });
  const targetSheet = params.sheetName?.trim() || 'Sheet1';
  const readRange = `'${targetSheet}'!A1:Z`;

  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: params.spreadsheetId,
    range: readRange,
    valueRenderOption: 'FORMATTED_VALUE',
  });

  const existingRows = existing.data.values || [];
  let headers: string[] = [];

  if (existingRows.length === 0 || existingRows[0].every((cell) => !String(cell || '').trim())) {
    // Initialize clean Autopilot headers in Row 1
    headers = [...DEFAULT_AUTOPILOT_HEADERS];
    await sheets.spreadsheets.values.update({
      spreadsheetId: params.spreadsheetId,
      range: `'${targetSheet}'!A1`,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [headers],
      },
    });
  } else {
    headers = existingRows[0].map((h) => String(h ?? '').trim());
  }

  const findCol = (keywords: string[]): number => {
    for (const kw of keywords) {
      const exact = headers.findIndex((h) => h.toLowerCase() === kw);
      if (exact !== -1) return exact;
    }
    for (const kw of keywords) {
      const partial = headers.findIndex((h) => h.toLowerCase().includes(kw));
      if (partial !== -1) return partial;
    }
    return -1;
  };

  let emailCol = findCol(['email', 'mail']);
  let nameCol = findCol(['name', 'full name', 'owner', 'contact']);
  let companyCol = findCol(['company', 'store', 'business', 'brand']);
  let nicheCol = findCol(['niche', 'industry', 'category']);
  let notesCol = findCol(['notes', 'signal', 'pain point', 'context']);
  let websiteCol = findCol(['website', 'url', 'domain', 'site']);
  let ageCol = findCol(['store age', 'age']);
  let marketCol = findCol(['market', 'city', 'location', 'country']);
  let statusCol = findCol(['status', 'state']);

  // Ensure critical Email & Status columns exist even on custom sheets
  let headersChanged = false;
  if (emailCol === -1) {
    emailCol = headers.length;
    headers.push('Email');
    headersChanged = true;
  }
  if (companyCol === -1 && nameCol === -1) {
    companyCol = headers.length;
    headers.push('Company');
    headersChanged = true;
  }
  if (nicheCol === -1) {
    nicheCol = headers.length;
    headers.push('Niche');
    headersChanged = true;
  }
  if (notesCol === -1) {
    notesCol = headers.length;
    headers.push('Notes');
    headersChanged = true;
  }
  if (statusCol === -1) {
    statusCol = headers.length;
    headers.push('Status');
    headersChanged = true;
  }

  if (headersChanged) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: params.spreadsheetId,
      range: `'${targetSheet}'!A1`,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [headers],
      },
    });
  }

  const totalCols = headers.length;
  const startRowNumber = Math.max(existingRows.length, 1) + 1;

  const formattedRows = params.leads.map((lead) => {
    const row = new Array<string>(totalCols).fill('');
    if (nameCol !== -1) row[nameCol] = `${lead.storeName} Team`;
    if (emailCol !== -1) row[emailCol] = lead.email;
    if (companyCol !== -1) row[companyCol] = lead.storeName;
    if (nicheCol !== -1) row[nicheCol] = lead.niche;
    if (notesCol !== -1) row[notesCol] = lead.aiSignal;
    if (websiteCol !== -1) row[websiteCol] = lead.websiteUrl;
    if (ageCol !== -1) row[ageCol] = lead.ageLabel;
    if (marketCol !== -1) row[marketCol] = `${lead.city}, ${lead.countryCode}`;
    if (statusCol !== -1) row[statusCol] = lead.initialStatus;
    return row;
  });

  const endRange = `'${targetSheet}'!A${startRowNumber}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId: params.spreadsheetId,
    range: endRange,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: formattedRows,
    },
  });

  return params.leads.map((_, idx) => ({
    rowNumber: startRowNumber + idx,
    statusColIndex: statusCol,
  }));
}
