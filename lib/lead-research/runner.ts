import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthorizedClientForUser } from '@/lib/google';
import { validateUserQuota } from '@/lib/quota';
import {
  AutopilotCityTarget,
  AutopilotConfigRow,
  DiscoveredLeadRow,
} from '@/types/database';
import {
  extractNicheKeywords,
  getSearchProviderStatus,
  searchStoreCandidates,
} from '@/lib/lead-research/search-provider';
import { checkDomainAge, matchesAgeFilter } from '@/lib/lead-research/domain-age';
import {
  enrichLeadsWithGemini,
  scrapeAndVerifyStore,
} from '@/lib/lead-research/scraper-verifier';
import {
  appendDiscoveredLeadsToSheet,
  getExistingSheetEmails,
} from '@/lib/lead-research/sheets-append';
import { getAppBaseUrl, isQStashConfigured, publishToQStash } from '@/lib/qstash';
import { updateSheetRowStatus } from '@/lib/sheets-sync';
import {
  computeHumanizedDelaySeconds,
  ESCALATION_KEYWORDS,
} from '@/lib/policy-guardrails';

export interface ResearchBatchSummary {
  success: boolean;
  foundCount: number;
  syncedToSheetCount: number;
  queuedForAutoSendCount: number;
  skippedAgeCount: number;
  skippedNoEmailOrMxCount: number;
  queriesUsed: number;
  providerUsed: string | null;
  qstashConfigured: boolean;
  remainingDailyResearchQuota?: number;
  dailyResearchLimit?: number;
  dailyResearched?: number;
  hasMoreToFind?: boolean;
  nextPageOffset?: number;
  notice?: string;
  error?: string;
  leads?: DiscoveredLeadRow[];
}

function extractSheetId(input: string): string {
  const trimmed = (input || '').trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match && match[1] ? match[1] : trimmed;
}

/**
 * Schedules human-approved discovered leads via Upstash QStash with cumulative 45–90s
 * humanized anti-spam delays, enforcing quota, escalation keywords, and deduplication.
 */
export async function queueLeadsForQStashDispatch(params: {
  userId: string;
  leads: DiscoveredLeadRow[];
  humanApproved: boolean;
}): Promise<{ queuedCount: number; escalatedCount?: number; notice?: string }> {
  if (params.leads.length === 0) return { queuedCount: 0 };

  if (!params.humanApproved) {
    return {
      queuedCount: 0,
      notice:
        'Leads staged as Pending in Google Sheet. Explicit human approval is required before outbound sending.',
    };
  }

  if (!isQStashConfigured()) {
    return {
      queuedCount: 0,
      notice:
        'Leads saved to Google Sheet as Pending. Add QSTASH_TOKEN in environment variables to enable background queue sending.',
    };
  }

  const quota = await validateUserQuota(params.userId);
  if (!quota.canSend || quota.remainingDaily <= 0 || quota.remainingMonthly <= 0) {
    return {
      queuedCount: 0,
      notice: 'Daily or monthly email sending quota reached; leads remain Pending in Sheet.',
    };
  }

  const adminSupabase = createAdminClient();
  const { data: cfgRow } = await adminSupabase
    .from('autopilot_configs')
    .select('sheet_id, sheet_name')
    .eq('user_id', params.userId)
    .maybeSingle();

  let oauth2Client = null;
  try {
    const g = await getAuthorizedClientForUser(params.userId);
    oauth2Client = g.oauth2Client;
  } catch {
    oauth2Client = null;
  }

  // Filter out already-sent leads and leads containing escalation keywords
  const eligibleLeads: DiscoveredLeadRow[] = [];
  let escalatedCount = 0;

  for (const lead of params.leads) {
    if (lead.dispatch_status === 'sent' || lead.dispatch_status === 'queued') {
      continue;
    }

    const metaHaystack = `${lead.email} ${lead.store_name} ${lead.niche} ${lead.ai_signal}`.toLowerCase();
    const matchedEsc = ESCALATION_KEYWORDS.filter((kw) => metaHaystack.includes(kw));

    if (matchedEsc.length > 0) {
      escalatedCount++;
      await adminSupabase
        .from('discovered_leads')
        .update({
          dispatch_status: 'pending_review',
          error_message: `Escalation keyword(s): ${matchedEsc.join(', ')}`,
        } as any)
        .eq('id', lead.id);

      if (
        oauth2Client &&
        (cfgRow as any)?.sheet_id &&
        lead.sheet_row_number &&
        lead.status_col_index !== null
      ) {
        await updateSheetRowStatus(
          oauth2Client,
          (cfgRow as any).sheet_id,
          (cfgRow as any).sheet_name || 'Sheet1',
          lead.sheet_row_number,
          lead.status_col_index,
          'Escalated - Human Review'
        );
      }
      continue;
    }

    eligibleLeads.push(lead);
  }

  const maxToQueue = Math.min(
    eligibleLeads.length,
    quota.remainingDaily,
    quota.remainingMonthly
  );
  const targetLeads = eligibleLeads.slice(0, maxToQueue);
  const destinationUrl = `${getAppBaseUrl()}/api/autopilot/send-lead`;

  let cumulativeDelay = 10;
  let queuedCount = 0;

  for (let i = 0; i < targetLeads.length; i++) {
    const lead = targetLeads[i];
    if (i > 0) {
      cumulativeDelay += computeHumanizedDelaySeconds();
    }

    const scheduledFor = new Date(Date.now() + cumulativeDelay * 1000).toISOString();
    const pub = await publishToQStash({
      destinationUrl,
      body: {
        userId: params.userId,
        leadId: lead.id,
        humanApproved: true,
      },
      delaySeconds: cumulativeDelay,
      retries: 2,
      deduplicationId: `autopilot-send-${lead.id}`,
    });

    if (pub.queued) {
      queuedCount++;
      await adminSupabase
        .from('discovered_leads')
        .update({
          dispatch_status: 'queued',
          qstash_message_id: pub.messageId || null,
          scheduled_for: scheduledFor,
          error_message: null,
        } as any)
        .eq('id', lead.id);

      if (
        oauth2Client &&
        (cfgRow as any)?.sheet_id &&
        lead.sheet_row_number &&
        lead.status_col_index !== null
      ) {
        await updateSheetRowStatus(
          oauth2Client,
          (cfgRow as any).sheet_id,
          (cfgRow as any).sheet_name || 'Sheet1',
          lead.sheet_row_number,
          lead.status_col_index,
          'Queued'
        );
      }
    }
  }

  const notices: string[] = [];
  if (escalatedCount > 0) {
    notices.push(`${escalatedCount} lead(s) held due to escalation guardrail.`);
  }
  if (queuedCount < eligibleLeads.length) {
    notices.push(`Queued ${queuedCount} of ${eligibleLeads.length} approved leads (45–90s cadence).`);
  }

  return {
    queuedCount,
    escalatedCount,
    notice: notices.length > 0 ? notices.join(' ') : undefined,
  };
}

/**
 * Runs a complete discovery, RDAP age verification, website legal/contact email scrape,
 * DNS MX verification, Google Sheet sync, and optional QStash auto-send dispatch for one tenant.
 */
export async function executeTenantResearchBatch(params: {
  userId: string;
  maxLeadsPerRun?: number;
  pageOffset?: number;
}): Promise<ResearchBatchSummary> {
  const adminSupabase = createAdminClient();
  const todayStr = new Date().toISOString().split('T')[0];
  const searchStatus = getSearchProviderStatus();
  const qstashReady = isQStashConfigured();

  // 1. Verify active profile
  const { data: profile, error: profileErr } = await adminSupabase
    .from('profiles')
    .select('id, role, status')
    .eq('id', params.userId)
    .maybeSingle();

  if (profileErr || !profile || profile.status !== 'active') {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: 'Account is not active.',
    };
  }

  // 2. Verify Option A Autopilot Access & Research Quota
  const { data: sub } = await adminSupabase
    .from('subscriptions')
    .select('*')
    .eq('user_id', params.userId)
    .maybeSingle();

  const isAdmin = (profile as any).role === 'admin';
  const autopilotEnabled = Boolean((sub as any)?.autopilot_enabled) || isAdmin;
  if (!autopilotEnabled) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: 'Autopilot Pro is not enabled on this account.',
    };
  }

  // Enforce platform cap of 30 daily researched e-commerce stores
  const rawLimit =
    Number((sub as any)?.daily_research_limit) > 0
      ? Number((sub as any)?.daily_research_limit)
      : isAdmin
      ? 30
      : 0;
  const dailyResearchLimit = Math.min(30, rawLimit);

  let dailyResearched = Number((sub as any)?.daily_researched || 0);
  const lastResearchReset = (sub as any)?.last_research_reset_date;

  if (!lastResearchReset || lastResearchReset < todayStr) {
    dailyResearched = 0;
    if (sub?.id) {
      await adminSupabase
        .from('subscriptions')
        .update({
          daily_researched: 0,
          last_research_reset_date: todayStr,
        } as any)
        .eq('id', sub.id);
    }
  }

  const remainingResearchQuota = Math.max(0, dailyResearchLimit - dailyResearched);
  if (remainingResearchQuota <= 0) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: `Daily research quota reached (${dailyResearchLimit}/${dailyResearchLimit} leads today). Resets tomorrow.`,
    };
  }

  if (!searchStatus.configured) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: null,
      qstashConfigured: qstashReady,
      error:
        'Search API key missing. Please configure SERPER_API_KEY or TAVILY_API_KEY in environment variables.',
    };
  }

  // 3. Load tenant's Autopilot configuration
  const { data: configRow, error: cfgErr } = await adminSupabase
    .from('autopilot_configs')
    .select('*')
    .eq('user_id', params.userId)
    .maybeSingle();

  if (cfgErr) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: `Database migration required: please run supabase/autopilot_migration.sql (${cfgErr.message})`,
    };
  }

  const config = configRow as unknown as AutopilotConfigRow | null;
  if (!config || !config.prompt?.trim()) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: 'Please save your Autopilot Research Prompt and Google Sheet first.',
    };
  }

  const spreadsheetId = extractSheetId(config.sheet_id || config.sheet_url);
  if (!spreadsheetId || spreadsheetId.length < 10) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: 'Please connect a valid destination Google Sheet URL in Step 3.',
    };
  }

  let oauth2Client;
  try {
    const googleCtx = await getAuthorizedClientForUser(params.userId);
    oauth2Client = googleCtx.oauth2Client;
  } catch (err: unknown) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: err instanceof Error ? err.message : 'Google account not connected.',
    };
  }

  const cities: AutopilotCityTarget[] = Array.isArray(config.cities) ? config.cities : [];
  if (cities.length === 0) {
    return {
      success: false,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount: 0,
      skippedNoEmailOrMxCount: 0,
      queriesUsed: 0,
      providerUsed: searchStatus.activeProvider,
      qstashConfigured: qstashReady,
      error: 'Please select at least one target city in Step 2.',
    };
  }

  // 4. Fetch previously discovered domains & emails (from BOTH DB and Google Sheet) for strict deduplication
  const [{ data: existingLeads }, existingSheetEmails] = await Promise.all([
    adminSupabase
      .from('discovered_leads')
      .select('domain, email')
      .eq('user_id', params.userId),
    getExistingSheetEmails({
      authClient: oauth2Client,
      spreadsheetId,
      sheetName: config.sheet_name || 'Sheet1',
    }),
  ]);

  const excludeDomains = new Set<string>(
    (existingLeads || []).map((r: any) => String(r.domain || '').toLowerCase()).filter(Boolean)
  );
  const excludeEmails = new Set<string>(
    (existingLeads || []).map((r: any) => String(r.email || '').toLowerCase()).filter(Boolean)
  );
  existingSheetEmails.forEach((em) => excludeEmails.add(em));

  // Cap single HTTP invocation to keep serverless runtime well under 60s;
  // caller (UI loop or QStash chain) automatically continues until full 30/day target is met.
  const hardRunCap = Math.min(params.maxLeadsPerRun || 10, remainingResearchQuota);
  const pageOffset = Math.max(1, Number(params.pageOffset) || 1);
  const fallbackNiche =
    extractNicheKeywords(config.prompt)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ') || 'Online Store';

  interface VerifiedCandidate {
    domain: string;
    websiteUrl: string;
    storeName: string;
    email: string;
    emailSource: string;
    city: string;
    countryCode: string;
    platform: string;
    niche: string;
    domainAgeMonths: number | null;
    ageSource: string;
    ageLabel: string;
    aiSignal: string;
    snippet: string;
  }

  const verifiedList: VerifiedCandidate[] = [];
  let queriesUsed = 0;
  let skippedAgeCount = 0;
  let skippedNoEmailOrMxCount = 0;
  let providerUsed: string | null = searchStatus.activeProvider;
  const startedAt = Date.now();

  // 5. Discover & verify across configured cities with deep pagination (never stops early on page 1)
  const rotatedCities =
    cities.length > 1
      ? [
          ...cities.slice((pageOffset - 1) % cities.length),
          ...cities.slice(0, (pageOffset - 1) % cities.length),
        ]
      : cities;

  for (const cityTarget of rotatedCities) {
    if (verifiedList.length >= hardRunCap) break;
    // Safety time guard (38s max discovery phase so sheet write + DB finish cleanly under 60s)
    if (Date.now() - startedAt > 38000) break;

    const cityQuota = Math.min(
      Math.max(2, Number(cityTarget.limit) || 5),
      hardRunCap - verifiedList.length
    );

    const searchRes = await searchStoreCandidates({
      prompt: config.prompt,
      city: cityTarget.city,
      countryCode: cityTarget.code,
      platform: config.platform || 'Shopify',
      desiredCount: cityQuota,
      excludeDomains,
      pageOffset,
    });

    queriesUsed += searchRes.queriesUsed;
    providerUsed = searchRes.providerUsed;

    let cityAccepted = 0;
    // Process candidates in small concurrent chunks of 4 for faster throughput
    for (let i = 0; i < searchRes.candidates.length; i += 4) {
      if (cityAccepted >= cityQuota || verifiedList.length >= hardRunCap) break;
      if (Date.now() - startedAt > 38000) break;

      const chunk = searchRes.candidates.slice(i, i + 4);
      const chunkResults = await Promise.all(
        chunk.map(async (cand) => {
          const scraped = await scrapeAndVerifyStore({
            originUrl: cand.url,
            domain: cand.domain,
            countryCode: cand.countryCode,
            titleHint: cand.title,
            snippetHint: cand.snippet,
            fallbackNiche,
          });

          if (!scraped) {
            return { status: 'no_email' as const };
          }

          const age = await checkDomainAge(cand.domain, scraped.homepageHtmlSample);
          const ageOk = matchesAgeFilter(
            age,
            config.min_age_months ?? 6,
            config.max_age_months ?? 12,
            config.include_unknown_age ?? true
          );

          if (!ageOk) {
            return { status: 'bad_age' as const };
          }

          return {
            status: 'ok' as const,
            item: {
              domain: cand.domain,
              websiteUrl: cand.url,
              storeName: scraped.storeName,
              email: scraped.email,
              emailSource: scraped.emailSource,
              city: cand.city,
              countryCode: cand.countryCode,
              platform: scraped.detectedPlatform,
              niche: scraped.niche,
              domainAgeMonths: age.ageMonths,
              ageSource: age.source,
              ageLabel: age.label,
              aiSignal: scraped.aiSignal,
              snippet: cand.snippet,
            },
          };
        })
      );

      for (const res of chunkResults) {
        if (cityAccepted >= cityQuota || verifiedList.length >= hardRunCap) break;
        if (res.status === 'no_email') {
          skippedNoEmailOrMxCount++;
          continue;
        }
        if (res.status === 'bad_age') {
          skippedAgeCount++;
          continue;
        }

        const item = res.item;
        if (excludeDomains.has(item.domain) || excludeEmails.has(item.email)) {
          continue;
        }

        excludeDomains.add(item.domain);
        excludeEmails.add(item.email);
        verifiedList.push(item);
        cityAccepted++;
      }
    }
  }

  if (verifiedList.length === 0) {
    const summaryPayload = {
      ranAt: new Date().toISOString(),
      foundCount: 0,
      queriesUsed,
      skippedAgeCount,
      skippedNoEmailOrMxCount,
    };
    await adminSupabase
      .from('autopilot_configs')
      .update({
        last_run_at: new Date().toISOString(),
        last_run_summary: summaryPayload,
      } as any)
      .eq('user_id', params.userId);

    return {
      success: true,
      foundCount: 0,
      syncedToSheetCount: 0,
      queuedForAutoSendCount: 0,
      skippedAgeCount,
      skippedNoEmailOrMxCount,
      queriesUsed,
      providerUsed,
      qstashConfigured: qstashReady,
      remainingDailyResearchQuota: remainingResearchQuota,
      dailyResearchLimit,
      dailyResearched,
      hasMoreToFind: remainingResearchQuota > 0 && pageOffset < 6,
      nextPageOffset: pageOffset + 1,
      notice: 'Searching deeper pages for fresh stores...',
      leads: [],
    };
  }

  // 6. Fast batch Gemini enrichment for brand names, niches & outreach signals
  const enrichedList = await enrichLeadsWithGemini(
    verifiedList,
    config.prompt,
    config.offer_context || ''
  );

  // 7. Append directly to destination Google Sheet as 'Pending' (human approval gate enforced)
  const sheetResults = await appendDiscoveredLeadsToSheet({
    authClient: oauth2Client,
    spreadsheetId,
    sheetName: config.sheet_name || 'Sheet1',
    leads: enrichedList.map((l) => ({
      storeName: l.storeName,
      email: l.email,
      niche: l.niche,
      aiSignal: l.aiSignal,
      websiteUrl: l.websiteUrl,
      ageLabel: l.ageLabel,
      city: l.city,
      countryCode: l.countryCode,
      initialStatus: 'Pending',
    })),
  });

  // 8. Persist into discovered_leads
  const insertRows = enrichedList.map((l, idx) => ({
    user_id: params.userId,
    domain: l.domain,
    website_url: l.websiteUrl,
    store_name: l.storeName,
    email: l.email,
    email_source: l.emailSource,
    city: l.city,
    country_code: l.countryCode,
    platform: l.platform,
    niche: l.niche,
    domain_age_months: l.domainAgeMonths,
    age_source: l.ageSource,
    ai_signal: l.aiSignal,
    mx_valid: true,
    sheet_row_number: sheetResults[idx]?.rowNumber ?? null,
    status_col_index: sheetResults[idx]?.statusColIndex ?? null,
    dispatch_status: 'pending_review' as const,
  }));

  const { data: insertedData } = await adminSupabase
    .from('discovered_leads')
    .upsert(insertRows as any, { onConflict: 'user_id,domain' })
    .select('*');

  const insertedLeads = (insertedData || []) as unknown as DiscoveredLeadRow[];

  // 9. Update daily_researched quota counter
  if (sub?.id) {
    await adminSupabase
      .from('subscriptions')
      .update({
        daily_researched: dailyResearched + enrichedList.length,
        last_research_reset_date: todayStr,
      } as any)
      .eq('id', sub.id);
  }

  // 10. Human-in-the-loop guardrail: newly discovered leads stage as Pending until human approval
  const queuedForAutoSendCount = 0;
  const notice =
    'Verified leads staged in Google Sheet as Pending. Review drafts and click "Approve & Queue via QStash" to dispatch with 45–90s delays.';

  const summaryPayload = {
    ranAt: new Date().toISOString(),
    foundCount: enrichedList.length,
    syncedToSheetCount: sheetResults.length,
    queuedForAutoSendCount,
    skippedAgeCount,
    skippedNoEmailOrMxCount,
    queriesUsed,
    providerUsed,
  };

  await adminSupabase
    .from('autopilot_configs')
    .update({
      last_run_at: new Date().toISOString(),
      last_run_summary: summaryPayload,
      updated_at: new Date().toISOString(),
    } as any)
    .eq('user_id', params.userId);

  const updatedDailyResearched = dailyResearched + enrichedList.length;
  const updatedRemaining = Math.max(0, dailyResearchLimit - updatedDailyResearched);

  return {
    success: true,
    foundCount: enrichedList.length,
    syncedToSheetCount: sheetResults.length,
    queuedForAutoSendCount,
    skippedAgeCount,
    skippedNoEmailOrMxCount,
    queriesUsed,
    providerUsed,
    qstashConfigured: qstashReady,
    remainingDailyResearchQuota: updatedRemaining,
    dailyResearchLimit,
    dailyResearched: updatedDailyResearched,
    hasMoreToFind: updatedRemaining > 0 && pageOffset < 6,
    nextPageOffset: pageOffset + 1,
    notice,
    leads: insertedLeads,
  };
}
