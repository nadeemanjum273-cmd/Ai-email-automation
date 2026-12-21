import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';
import { sanitizeSheetCell } from '@/lib/sheets-sync';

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
 * Reads all existing emails already present in the destination Google Sheet
 * so previous-day or manually entered leads are NEVER duplicated or overwritten.
 */
export async function getExistingSheetEmails(params: {
  authClient: OAuth2Client;
  spreadsheetId: string;
  sheetName: string;
}): Promise<Set<string>> {
  const existingSet = new Set<string>();
  try {
    const sheets = google.sheets({ version: 'v4', auth: params.authClient });
    const targetSheet = params.sheetName?.trim() || 'Sheet1';
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: params.spreadsheetId,
      range: `'${targetSheet}'!A1:ZZ`,
      valueRenderOption: 'FORMATTED_VALUE',
    });

    const rows = res.data.values || [];
    for (let i = 1; i < rows.length; i++) {
      for (const cell of rows[i] || []) {
        const val = String(cell ?? '').trim().toLowerCase();
        if (val.includes('@') && val.includes('.')) {
          existingSet.add(val);
        }
      }
    }
  } catch {
    // Non-fatal; DB deduplication still runs
  }
  return existingSet;
}

/**
 * Ensures the destination Google Sheet tab has usable headers and appends discovered leads
 * strictly BELOW all existing rows (never erasing or overwriting previous days' data),
 * using RAW mode + formula-injection sanitization.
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
  const readRange = `'${targetSheet}'!A1:ZZ`;

  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: params.spreadsheetId,
    range: readRange,
    valueRenderOption: 'FORMATTED_VALUE',
  });

  const existingRows = existing.data.values || [];
  let headers: string[] = [];

  if (existingRows.length === 0 || existingRows[0].every((cell) => !String(cell || '').trim())) {
    headers = [...DEFAULT_AUTOPILOT_HEADERS];
    await sheets.spreadsheets.values.update({
      spreadsheetId: params.spreadsheetId,
      range: `'${targetSheet}'!A1`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [headers.map((h) => sanitizeSheetCell(h))],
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
  const nameCol = findCol(['name', 'full name', 'owner', 'contact']);
  let companyCol = findCol(['company', 'store', 'business', 'brand']);
  let nicheCol = findCol(['niche', 'industry', 'category']);
  let notesCol = findCol(['notes', 'signal', 'pain point', 'context']);
  const websiteCol = findCol(['website', 'url', 'domain', 'site']);
  const ageCol = findCol(['store age', 'age']);
  const marketCol = findCol(['market', 'city', 'location', 'country']);
  let statusCol = findCol(['status', 'state']);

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
      valueInputOption: 'RAW',
      requestBody: {
        values: [headers.map((h) => sanitizeSheetCell(h))],
      },
    });
  }

  const totalCols = headers.length;

  // Find the absolute last row containing ANY non-empty value across ALL columns
  // so previous-day or manually added rows are NEVER overwritten or erased.
  let lastDataRowOneBased = 1; // Row 1 is headers
  for (let i = 1; i < existingRows.length; i++) {
    const r = existingRows[i] || [];
    const hasAnyData = r.some((cell) => String(cell ?? '').trim() !== '');
    if (hasAnyData) {
      lastDataRowOneBased = i + 1;
    }
  }
  const startRowNumber = lastDataRowOneBased + 1;

  const formattedRows = params.leads.map((lead) => {
    const row = new Array<string>(totalCols).fill('');
    if (nameCol !== -1) row[nameCol] = sanitizeSheetCell(`${lead.storeName} Team`);
    if (emailCol !== -1) row[emailCol] = sanitizeSheetCell(lead.email);
    if (companyCol !== -1) row[companyCol] = sanitizeSheetCell(lead.storeName);
    if (nicheCol !== -1) row[nicheCol] = sanitizeSheetCell(lead.niche);
    if (notesCol !== -1) row[notesCol] = sanitizeSheetCell(lead.aiSignal);
    if (websiteCol !== -1) row[websiteCol] = sanitizeSheetCell(lead.websiteUrl);
    if (ageCol !== -1) row[ageCol] = sanitizeSheetCell(lead.ageLabel);
    if (marketCol !== -1) {
      row[marketCol] = sanitizeSheetCell(`${lead.city}, ${lead.countryCode}`);
    }
    if (statusCol !== -1) row[statusCol] = sanitizeSheetCell(lead.initialStatus);
    return row;
  });

  const endRange = `'${targetSheet}'!A${startRowNumber}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId: params.spreadsheetId,
    range: endRange,
    valueInputOption: 'RAW',
    requestBody: {
      values: formattedRows,
    },
  });

  return params.leads.map((_, idx) => ({
    rowNumber: startRowNumber + idx,
    statusColIndex: statusCol,
  }));
}
