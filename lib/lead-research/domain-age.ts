export type AgeSource = 'rdap' | 'wayback' | 'copyright' | 'unknown';

export interface DomainAgeResult {
  ageMonths: number | null;
  source: AgeSource;
  registeredAt: string | null;
  label: string;
}

function monthsBetween(date: Date, now: Date = new Date()): number {
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 0) return 0;
  const months = diffMs / (1000 * 60 * 60 * 24 * 30.4375);
  return Math.round(months * 10) / 10;
}

async function checkRdapAge(domain: string): Promise<DomainAgeResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: controller.signal,
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      events?: Array<{ eventAction?: string; eventDate?: string }>;
    };

    const regEvent = (data.events || []).find(
      (ev) =>
        ev.eventAction === 'registration' ||
        ev.eventAction === 'registered' ||
        ev.eventAction === 'creation'
    );

    if (!regEvent?.eventDate) return null;

    const parsed = new Date(regEvent.eventDate);
    if (Number.isNaN(parsed.getTime())) return null;

    const ageMonths = monthsBetween(parsed);
    return {
      ageMonths,
      source: 'rdap',
      registeredAt: parsed.toISOString(),
      label: `${ageMonths} mo (RDAP)`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkWaybackFirstSeen(domain: string): Promise<DomainAgeResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(
      domain
    )}&output=json&limit=1&fl=timestamp&filter=statuscode:200`;

    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;

    const rows = (await res.json()) as string[][];
    // rows[0] is ["timestamp"], rows[1] is ["YYYYMMDDhhmmss"]
    if (!Array.isArray(rows) || rows.length < 2 || !rows[1]?.[0]) return null;

    const ts = String(rows[1][0]);
    if (ts.length < 8) return null;

    const year = Number(ts.slice(0, 4));
    const month = Number(ts.slice(4, 6)) - 1;
    const day = Number(ts.slice(6, 8));
    const firstSeen = new Date(Date.UTC(year, month, day));
    if (Number.isNaN(firstSeen.getTime())) return null;

    const ageMonths = monthsBetween(firstSeen);
    return {
      ageMonths,
      source: 'wayback',
      registeredAt: firstSeen.toISOString(),
      label: `${ageMonths} mo (Archive)`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function checkFooterCopyrightAge(htmlHint?: string): DomainAgeResult | null {
  if (!htmlHint) return null;
  const now = new Date();
  const currentYear = now.getUTCFullYear();

  // Look for copyright markers like "© 2025", "&copy; 2026", "Copyright 2024-2026"
  const match = htmlHint.match(/(?:©|&copy;|copyright)\s*(?:(\d{4})\s*[-–]\s*)?(\d{4})/i);
  if (!match) return null;

  const startYear = Number(match[1] || match[2]);
  if (!startYear || startYear < 2005 || startYear > currentYear) return null;

  // Approximate midpoint of startYear (June 15 of startYear, or halfway through current year)
  const approxDate =
    startYear === currentYear
      ? new Date(Date.UTC(currentYear, Math.max(0, now.getUTCMonth() - 6), 1))
      : new Date(Date.UTC(startYear, 5, 15));

  const ageMonths = monthsBetween(approxDate, now);
  return {
    ageMonths,
    source: 'copyright',
    registeredAt: approxDate.toISOString(),
    label: `~${ageMonths} mo (Footer ${startYear})`,
  };
}

/**
 * Determines a store domain's age using free RDAP first, falling back to
 * Wayback Machine archive timestamps and footer copyright years for GDPR-hidden
 * ccTLDs (.de, .fr, .it, .ae, .sa).
 */
export async function checkDomainAge(
  domain: string,
  htmlHint?: string
): Promise<DomainAgeResult> {
  const rdap = await checkRdapAge(domain);
  if (rdap) return rdap;

  const wayback = await checkWaybackFirstSeen(domain);
  if (wayback) return wayback;

  const copyright = checkFooterCopyrightAge(htmlHint);
  if (copyright) return copyright;

  return {
    ageMonths: null,
    source: 'unknown',
    registeredAt: null,
    label: 'Unknown',
  };
}

/**
 * Qualifies domain age against target window (default 6–12 months).
 * IMPORTANT: GDPR-hidden or registry-redacted domains (ageMonths === null / source === 'unknown')
 * are ALWAYS preserved as 'Unknown' and never discarded.
 */
export function matchesAgeFilter(
  ageResult: DomainAgeResult,
  minMonths: number,
  maxMonths: number,
  _includeUnknownAge: boolean = true
): boolean {
  // Never discard GDPR-hidden / registry-redacted WHOIS domains (.de, .fr, .it, .ae, .sa, .uk, etc.)
  if (ageResult.ageMonths === null || ageResult.source === 'unknown') {
    return true;
  }

  // If user selected wide/any age (0 to 0)
  if (minMonths <= 0 && maxMonths <= 0) return true;

  const effectiveMin = Math.max(0, minMonths);
  const effectiveMax = maxMonths > 0 ? maxMonths : 9999;
  return ageResult.ageMonths >= effectiveMin && ageResult.ageMonths <= effectiveMax;
}
