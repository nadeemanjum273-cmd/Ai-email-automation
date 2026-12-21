'use client';

import { useRef, useState } from 'react';
import {
  Sparkles,
  Globe2,
  Filter,
  Rocket,
  CheckCircle2,
  Clock,
  Play,
  RefreshCw,
  Plus,
  X,
  FileSpreadsheet,
  ShieldCheck,
  Send,
  Eye,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AutopilotCityTarget,
  AutopilotConfigRow,
  AutopilotSendMode,
  DiscoveredLeadRow,
} from '@/types/database';
import {
  DEFAULT_AUTOPILOT_CITIES,
  ECOMMERCE_VERTICALS,
  RESEARCH_PROMPT_PRESETS,
  SUPPORTED_MARKETS,
} from '@/lib/lead-research/markets';
import {
  previewAutopilotLeadDraft,
  queuePendingReviewLeads,
  saveAutopilotConfig,
  toggleAutopilotSchedule,
} from '@/app/actions/autopilot';
import { fetchSheetColumns } from '@/app/actions/campaign';

interface AutopilotWizardProps {
  initialConfig: AutopilotConfigRow | null;
  initialLeads: DiscoveredLeadRow[];
  isGoogleConnected: boolean;
  dailyResearchLimit: number;
  dailyResearched: number;
  activeSearchProvider: string | null;
  qstashReady: boolean;
  defaultSenderName?: string;
}

const DEFAULT_EMAIL_BODY = `Hi {{Name}},

I came across {{Company}} and noticed your focus in {{Niche}}. Many growing online stores spend hours every day handling repetitive customer tickets, order-tracking questions, and refunds manually.

I help online stores streamline daily customer support and AI chat automation so your team never misses a sale.

Would you be open to a quick 5-minute chat this week to see if this fits {{Company}}?

Best regards,
Junaid Zia`;

export function AutopilotWizard({
  initialConfig,
  initialLeads,
  isGoogleConnected,
  dailyResearchLimit,
  dailyResearched: initialDailyResearched,
  activeSearchProvider,
  qstashReady,
  defaultSenderName = '',
}: AutopilotWizardProps) {
  const [wizardStep, setWizardStep] = useState<number>(1);

  // Form states initialized from DB or smart defaults
  const [isActive, setIsActive] = useState<boolean>(initialConfig?.is_active ?? false);
  const [sendMode, setSendMode] = useState<AutopilotSendMode>(
    initialConfig?.send_mode ?? 'review'
  );
  const [prompt, setPrompt] = useState<string>(
    initialConfig?.prompt || RESEARCH_PROMPT_PRESETS[0].prompt
  );
  const [offerContext, setOfferContext] = useState<string>(
    initialConfig?.offer_context || RESEARCH_PROMPT_PRESETS[0].offerContext
  );
  const [cities, setCities] = useState<AutopilotCityTarget[]>(
    Array.isArray(initialConfig?.cities) && initialConfig!.cities.length > 0
      ? initialConfig!.cities
      : DEFAULT_AUTOPILOT_CITIES
  );

  // Add city controls
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>('US');
  const [customCityInput, setCustomCityInput] = useState<string>('');
  const [customCityLimit, setCustomCityLimit] = useState<number>(5);

  // Step 3: Age & Sheet
  const [minAgeMonths, setMinAgeMonths] = useState<number>(
    initialConfig?.min_age_months ?? 6
  );
  const [maxAgeMonths, setMaxAgeMonths] = useState<number>(
    initialConfig?.max_age_months ?? 12
  );
  const [includeUnknownAge, setIncludeUnknownAge] = useState<boolean>(
    initialConfig?.include_unknown_age ?? true
  );
  const [platform, setPlatform] = useState<string>(initialConfig?.platform || 'Shopify');
  const [sheetUrl, setSheetUrl] = useState<string>(initialConfig?.sheet_url || '');
  const [sheetName, setSheetName] = useState<string>(initialConfig?.sheet_name || 'Sheet1');
  const [availableTabs, setAvailableTabs] = useState<string[]>(
    initialConfig?.sheet_name ? [initialConfig.sheet_name] : ['Sheet1']
  );
  const [isFetchingTabs, setIsFetchingTabs] = useState<boolean>(false);

  // Step 4: Templates for Auto-Send
  const [senderName, setSenderName] = useState<string>(
    initialConfig?.sender_name || defaultSenderName
  );
  const [subjectTemplate, setSubjectTemplate] = useState<string>(
    initialConfig?.subject_template || 'Quick question regarding {{Company}}'
  );
  const [bodyTemplate, setBodyTemplate] = useState<string>(
    initialConfig?.body_template || DEFAULT_EMAIL_BODY
  );
  const [useAiPersonalization, setUseAiPersonalization] = useState<boolean>(
    initialConfig?.use_ai_personalization ?? true
  );
  const [includeOptOut, setIncludeOptOut] = useState<boolean>(
    initialConfig?.include_opt_out ?? true
  );

  // Runtime & Leads feed + Human Approval Selection + Draft Preview
  const [leads, setLeads] = useState<DiscoveredLeadRow[]>(initialLeads);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [previewDraft, setPreviewDraft] = useState<{
    lead: DiscoveredLeadRow;
    subject: string;
    body: string;
    isAiGenerated: boolean;
    policyAllowed: boolean;
    policyStatus: string;
    policyReason?: string;
  } | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [dailyResearched, setDailyResearched] = useState<number>(initialDailyResearched);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isRunningNow, setIsRunningNow] = useState<boolean>(false);
  const [runProgressText, setRunProgressText] = useState<string>('');
  const stopRunRef = useRef<boolean>(false);
  const [isQueueingPending, setIsQueueingPending] = useState<boolean>(false);
  const [showLeadsLog, setShowLeadsLog] = useState<boolean>(initialLeads.length > 0);

  const totalCityTarget = cities.reduce((sum, c) => sum + (Number(c.limit) || 0), 0);
  const effectiveDailyTarget = Math.min(totalCityTarget, dailyResearchLimit || 30);
  const estimatedQueries = Math.max(2, Math.ceil(effectiveDailyTarget / 3));
  const pendingReviewCount = leads.filter((l) => l.dispatch_status === 'pending_review').length;

  const selectedMarket =
    SUPPORTED_MARKETS.find((m) => m.code === selectedCountryCode) || SUPPORTED_MARKETS[0];

  const handleAddCity = (cityNameRaw?: string) => {
    const cityToAdd = (cityNameRaw ?? customCityInput).trim();
    if (!cityToAdd) {
      toast.error('Enter or pick a city name first.');
      return;
    }
    const exists = cities.some(
      (c) =>
        c.code === selectedMarket.code &&
        c.city.toLowerCase() === cityToAdd.toLowerCase()
    );
    if (exists) {
      toast.info(`${cityToAdd} (${selectedMarket.code}) is already in your target list.`);
      return;
    }

    setCities((prev) => [
      ...prev,
      {
        country: selectedMarket.country,
        code: selectedMarket.code,
        city: cityToAdd,
        limit: Math.max(1, Math.min(25, customCityLimit || 5)),
      },
    ]);
    setCustomCityInput('');
  };

  const handleUpdateCityLimit = (idx: number, delta: number) => {
    setCities((prev) =>
      prev.map((c, i) =>
        i === idx
          ? { ...c, limit: Math.max(1, Math.min(25, (Number(c.limit) || 1) + delta)) }
          : c
      )
    );
  };

  const handleRemoveCity = (idx: number) => {
    setCities((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleVerifySheet = async () => {
    if (!sheetUrl.trim()) {
      toast.error('Paste your Google Sheet URL first.');
      return;
    }
    if (!isGoogleConnected) {
      toast.error('Connect your Google account (top right card) before verifying a sheet.');
      return;
    }

    setIsFetchingTabs(true);
    const tid = toast.loading('Verifying Google Sheet access & tabs...');
    try {
      const res = await fetchSheetColumns(sheetUrl.trim());
      if (res.success) {
        const tabs = res.sheets && res.sheets.length > 0 ? res.sheets : ['Sheet1'];
        setAvailableTabs(tabs);
        if (res.sheetName) setSheetName(res.sheetName);
        toast.success(
          `Sheet verified! Tab "${res.sheetName || tabs[0]}" is ready for Autopilot sync.`,
          { id: tid }
        );
      } else {
        toast.error(res.error || 'Could not access Google Sheet.', { id: tid });
      }
    } catch {
      toast.error('Error verifying Google Sheet.', { id: tid });
    } finally {
      setIsFetchingTabs(false);
    }
  };

  const buildSavePayload = (overrideActive?: boolean) => ({
    isActive: overrideActive ?? isActive,
    sendMode,
    prompt,
    offerContext,
    cities,
    minAgeMonths,
    maxAgeMonths,
    includeUnknownAge,
    platform,
    sheetUrl,
    sheetName,
    subjectTemplate,
    bodyTemplate,
    senderName,
    useAiPersonalization,
    includeOptOut,
  });

  const handleSaveConfig = async (silent = false): Promise<boolean> => {
    setIsSaving(true);
    const tid = silent ? undefined : toast.loading('Saving Autopilot recipe...');
    try {
      const res = await saveAutopilotConfig(buildSavePayload());
      if (!res.success) {
        toast.error(res.error || 'Failed to save Autopilot settings.', { id: tid });
        return false;
      }
      if (!silent) {
        toast.success('Autopilot settings saved!', { id: tid });
      }
      return true;
    } catch {
      toast.error('Unexpected error saving Autopilot settings.', { id: tid });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickToggleSchedule = async () => {
    const nextState = !isActive;
    if (!initialConfig && nextState) {
      // Save full config if toggling ON for the first time
      setIsActive(nextState);
      const res = await saveAutopilotConfig(buildSavePayload(nextState));
      if (!res.success) {
        setIsActive(!nextState);
        toast.error(res.error || 'Please complete Steps 1–4 and save first.');
        return;
      }
      toast.success('Daily 06:00 UTC Autopilot schedule enabled!');
      return;
    }

    setIsActive(nextState);
    const res = await toggleAutopilotSchedule(nextState);
    if (!res.success) {
      setIsActive(!nextState);
      toast.error(res.error || 'Could not update schedule.');
      return;
    }
    toast.success(
      nextState
        ? 'Daily 06:00 UTC Autopilot schedule enabled!'
        : 'Daily Autopilot schedule paused.'
    );
  };

  const handleSaveAndRunNow = async () => {
    if (!isGoogleConnected) {
      toast.error('Please connect your Google account (Gmail & Sheets) first.');
      return;
    }

    const saved = await handleSaveConfig(true);
    if (!saved) return;

    const remainingBeforeRun = Math.max(0, (dailyResearchLimit || 30) - dailyResearched);
    const desiredTotalForSession = Math.min(effectiveDailyTarget, remainingBeforeRun);

    if (desiredTotalForSession <= 0) {
      toast.info(
        `Daily research quota (${dailyResearchLimit || 30}/${dailyResearchLimit || 30}) is already complete for today.`
      );
      return;
    }

    stopRunRef.current = false;
    setIsRunningNow(true);
    setRunProgressText(`Round 1: Finding stores (0 / ${desiredTotalForSession})...`);
    const tid = toast.loading(
      `Auto-researching up to ${desiredTotalForSession} verified e-commerce stores (keeps searching deeper pages until target is met)...`
    );

    let totalFoundThisSession = 0;
    let totalSyncedThisSession = 0;
    let pageOffset = 1;
    const maxRounds = 6;

    try {
      while (
        totalFoundThisSession < desiredTotalForSession &&
        pageOffset <= maxRounds &&
        !stopRunRef.current
      ) {
        const neededNow = Math.min(10, desiredTotalForSession - totalFoundThisSession);
        setRunProgressText(
          `Round ${pageOffset}/${maxRounds}: ${totalFoundThisSession} / ${desiredTotalForSession} found...`
        );
        toast.loading(
          `Round ${pageOffset}/${maxRounds}: ${totalFoundThisSession} / ${desiredTotalForSession} verified stores added to Sheet...`,
          { id: tid }
        );

        const res = await fetch('/api/autopilot/run-tenant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            maxLeadsPerRun: neededNow,
            pageOffset,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          if (totalFoundThisSession > 0) {
            toast.warning(
              `Added ${totalFoundThisSession} store(s) before stopping: ${data.error || 'Quota/limit reached'}`,
              { id: tid, duration: 6000 }
            );
          } else {
            toast.error(data.error || 'Research batch failed.', { id: tid });
          }
          return;
        }

        const roundFound = Number(data.foundCount || 0);
        totalFoundThisSession += roundFound;
        totalSyncedThisSession += Number(data.syncedToSheetCount || 0);

        if (Array.isArray(data.leads) && data.leads.length > 0) {
          setLeads((prev) => {
            const existingIds = new Set(data.leads.map((l: DiscoveredLeadRow) => l.id));
            return [...data.leads, ...prev.filter((p) => !existingIds.has(p.id))];
          });
          setShowLeadsLog(true);
        }

        if (typeof data.dailyResearched === 'number') {
          setDailyResearched(data.dailyResearched);
        } else if (roundFound > 0) {
          setDailyResearched((prev) => prev + roundFound);
        }

        if (
          (typeof data.remainingDailyResearchQuota === 'number' &&
            data.remainingDailyResearchQuota <= 0) ||
          totalFoundThisSession >= desiredTotalForSession
        ) {
          break;
        }

        pageOffset = Number(data.nextPageOffset) || pageOffset + 1;
      }

      if (stopRunRef.current) {
        toast.info(
          `Stopped by user. ${totalFoundThisSession} verified store(s) safely appended to your Google Sheet.`,
          { id: tid, duration: 5000 }
        );
      } else if (totalFoundThisSession > 0) {
        toast.success(
          `Done! Added ${totalFoundThisSession} verified store(s) (${totalSyncedThisSession} rows appended below existing Sheet data) as Pending for your approval.`,
          { id: tid, duration: 7000 }
        );
      } else {
        toast.warning(
          'Checked 6 deeper search pages across your cities; all discovered stores were already in your Sheet or failed blocked-site/MX checks.',
          { id: tid, duration: 6000 }
        );
      }
    } catch {
      toast.error(
        totalFoundThisSession > 0
          ? `Network interruption after adding ${totalFoundThisSession} store(s) to your Sheet.`
          : 'Network timeout or server error while running research batch.',
        { id: tid }
      );
    } finally {
      setIsRunningNow(false);
      setRunProgressText('');
    }
  };

  const toggleLeadSelection = (id: string) => {
    setSelectedLeadIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handlePreviewDraft = async (lead: DiscoveredLeadRow) => {
    setPreviewLoadingId(lead.id);
    const tid = toast.loading(`Generating JSON draft & running policy guardrails for ${lead.store_name}...`);
    try {
      const res = await previewAutopilotLeadDraft(lead.id);
      if (!res.success || !res.subject || !res.body) {
        toast.error(res.error || 'Could not generate preview.', { id: tid });
        return;
      }
      toast.dismiss(tid);
      setPreviewDraft({
        lead,
        subject: res.subject,
        body: res.body,
        isAiGenerated: Boolean(res.isAiGenerated),
        policyAllowed: Boolean(res.policyAllowed),
        policyStatus: res.policyStatus || 'approved',
        policyReason: res.policyReason,
      });
    } catch {
      toast.error('Failed to preview draft.', { id: tid });
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleQueuePending = async (onlySelected = false) => {
    const idsToApprove =
      onlySelected && selectedLeadIds.length > 0 ? selectedLeadIds : undefined;
    setIsQueueingPending(true);
    const tid = toast.loading(
      'Approving & scheduling leads via Upstash QStash (45–90s humanized delays)...'
    );
    try {
      const res = await queuePendingReviewLeads(idsToApprove);
      if (!res.success) {
        toast.error(res.error || 'Could not queue pending leads.', { id: tid });
        return;
      }
      if ((res.queuedCount || 0) > 0) {
        toast.success(
          `Human-approved & queued ${res.queuedCount} lead(s) via QStash (45–90s delays)!`,
          { id: tid }
        );
        const approvedSet = idsToApprove ? new Set(idsToApprove) : null;
        setLeads((prev) =>
          prev.map((l) =>
            l.dispatch_status === 'pending_review' && (!approvedSet || approvedSet.has(l.id))
              ? { ...l, dispatch_status: 'queued' }
              : l
          )
        );
        setSelectedLeadIds([]);
      } else {
        toast.warning(res.notice || '0 leads queued (check QSTASH_TOKEN, policy guardrails, or quota).', {
          id: tid,
        });
      }
    } catch {
      toast.error('Failed to queue leads.', { id: tid });
    } finally {
      setIsQueueingPending(false);
    }
  };

  const steps = [
    { num: 1, title: 'Prompt & Offer', icon: Sparkles },
    { num: 2, title: '8 Markets', icon: Globe2 },
    { num: 3, title: 'Age & Sheet', icon: Filter },
    { num: 4, title: 'Mode & Launch', icon: Rocket },
  ];

  const applyAgePreset = (min: number, max: number) => {
    setMinAgeMonths(min);
    setMaxAgeMonths(max);
  };

  return (
    <section className="space-y-4">
      {/* Top Section Header Card */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <div className="h-11 w-11 rounded-2xl bg-gradient-to-tr from-indigo-600 to-sky-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-extrabold text-slate-900">
                  AI Daily Lead Researcher & Autopilot
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Autopilot Pro
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                  Research Quota: {dailyResearched} / {dailyResearchLimit} today
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Automatically discovers verified 6–12 month stores across 8 countries, checks RDAP age & DNS MX, syncs to Google Sheets, and sends via Upstash QStash.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Daily Auto-Run Switch */}
            <button
              type="button"
              onClick={handleQuickToggleSchedule}
              className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors"
            >
              <span
                className={`relative inline-flex h-5 w-9 rounded-full transition-colors ${
                  isActive ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                    isActive ? 'translate-x-4.5 ml-0.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span className="text-xs font-bold text-slate-700">
                {isActive ? 'Daily 06:00 UTC ON' : 'Daily Auto-Run OFF'}
              </span>
            </button>

            <button
              type="button"
              disabled={isRunningNow || isSaving}
              onClick={handleSaveAndRunNow}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-700 hover:to-sky-700 shadow-sm disabled:opacity-50 transition-all"
            >
              {isRunningNow ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{isRunningNow ? runProgressText || 'Discovering Stores...' : 'Run Research Now'}</span>
            </button>

            {isRunningNow && (
              <button
                type="button"
                onClick={() => {
                  stopRunRef.current = true;
                }}
                className="px-3 py-2.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
              >
                Stop
              </button>
            )}
          </div>
        </div>

        {/* Warning if Search API Key hasn't been added in Vercel yet */}
        {!activeSearchProvider && (
          <div className="mt-4 bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Search API Key Needed:</strong> Add{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono">SERPER_API_KEY</code>{' '}
              or{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono">TAVILY_API_KEY</code>{' '}
              in your <code className="font-mono">.env.local</code> / Vercel Environment Variables to run live web discovery. You can configure and save your full Autopilot recipe right now.
            </div>
          </div>
        )}

        {/* DESIGN 2 MAIN BODY: 2/3 Guided 4-Step Wizard + 1/3 Sticky Live Recipe Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-5">
          {/* LEFT 2/3: 4-Step Guided Wizard */}
          <div className="lg:col-span-2 space-y-5">
            {/* Stepper Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {steps.map((s) => {
                const Icon = s.icon;
                const isCurrent = wizardStep === s.num;
                const isCompleted = s.num < wizardStep;
                return (
                  <button
                    key={s.num}
                    type="button"
                    onClick={() => setWizardStep(s.num)}
                    className={`p-3 rounded-2xl border text-left transition-all ${
                      isCurrent
                        ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/15'
                        : isCompleted
                        ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50/70 text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] font-extrabold uppercase tracking-wider ${
                          isCurrent
                            ? 'text-indigo-700'
                            : isCompleted
                            ? 'text-emerald-700'
                            : 'text-slate-400'
                        }`}
                      >
                        Step {s.num}
                      </span>
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          isCurrent
                            ? 'text-indigo-600'
                            : isCompleted
                            ? 'text-emerald-600'
                            : 'text-slate-400'
                        }`}
                      />
                    </div>
                    <div className="text-xs font-bold text-slate-800 mt-1 truncate">
                      {s.title}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Wizard Active Step Panel */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 sm:p-5 space-y-4 min-h-[270px]">
              {wizardStep === 1 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      1. Describe the stores you want AI to research every day
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Specify the target store niches and pain points so our search engine and Gemini AI enrich leads accurately.
                    </p>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap gap-2">
                    {RESEARCH_PROMPT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setPrompt(preset.prompt);
                          setOfferContext(preset.offerContext);
                        }}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 transition-colors"
                      >
                        Preset: {preset.label}
                      </button>
                    ))}
                  </div>

                  {/* 16 Supported E-commerce Vertical Quick-Add Tags */}
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      16 Qualified DTC Verticals (click to add into prompt):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ECOMMERCE_VERTICALS.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            if (!prompt.toLowerCase().includes(v.label.toLowerCase())) {
                              setPrompt((prev) => `${prev.trim()} (${v.label})`);
                            }
                          }}
                          className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-white border border-slate-200 text-slate-600 hover:border-sky-300 hover:text-sky-700"
                        >
                          + {v.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Daily Research Prompt *
                    </label>
                    <textarea
                      rows={3}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="e.g., Find 6-12 month old Shopify skincare, apparel, and lifestyle stores needing daily customer support..."
                      className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Your Service Offer Context (for AI Signal Detection)
                    </label>
                    <input
                      type="text"
                      value={offerContext}
                      onChange={(e) => setOfferContext(e.target.value)}
                      placeholder="e.g., E-commerce Customer Support, Live Chat & AI Chatbot Automation"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      2. Choose target countries, cities & per-city daily limits
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pre-tuned for your 8 global markets (USA, UK, UAE, Saudi Arabia, Germany, Canada, France, Italy).
                    </p>
                  </div>

                  {/* Add City Row */}
                  <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <select
                        value={selectedCountryCode}
                        onChange={(e) => setSelectedCountryCode(e.target.value)}
                        className="sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-800 bg-slate-50"
                      >
                        {SUPPORTED_MARKETS.map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.country} ({m.code})
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        value={customCityInput}
                        onChange={(e) => setCustomCityInput(e.target.value)}
                        placeholder={`City in ${selectedMarket.country} (e.g. ${selectedMarket.defaultCities[0]})`}
                        className="sm:col-span-5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-800"
                      />

                      <input
                        type="number"
                        min={1}
                        max={25}
                        value={customCityLimit}
                        onChange={(e) => setCustomCityLimit(Number(e.target.value) || 5)}
                        className="sm:col-span-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-mono text-center text-slate-800"
                        title="Daily stores limit for this city"
                      />

                      <button
                        type="button"
                        onClick={() => handleAddCity()}
                        className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 py-2"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    </div>

                    {/* Quick Suggested Cities for Selected Country */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-slate-400 font-medium">
                        Quick add {selectedMarket.country}:
                      </span>
                      {selectedMarket.defaultCities.map((city) => (
                        <button
                          key={city}
                          type="button"
                          onClick={() => handleAddCity(city)}
                          className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 font-medium transition-colors"
                        >
                          + {city}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Active City Chips */}
                  <div className="flex flex-wrap gap-2">
                    {cities.map((c, idx) => (
                      <div
                        key={`${c.code}-${c.city}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 shadow-2xs text-xs"
                      >
                        <span className="font-extrabold text-indigo-700">{c.code}</span>
                        <span className="font-semibold text-slate-800">{c.city}</span>
                        <div className="inline-flex items-center gap-1 bg-slate-100 rounded-lg px-1.5 py-0.5 ml-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateCityLimit(idx, -1)}
                            className="text-slate-500 hover:text-slate-900 font-bold px-0.5"
                          >
                            -
                          </button>
                          <span className="font-mono font-bold text-slate-800 text-[11px]">
                            {c.limit}/d
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUpdateCityLimit(idx, 1)}
                            className="text-slate-500 hover:text-slate-900 font-bold px-0.5"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCity(idx)}
                          className="text-slate-400 hover:text-rose-600 pl-0.5"
                          title="Remove city"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="p-3 rounded-xl bg-sky-50/80 border border-sky-200/80 text-xs text-sky-900">
                    <strong>Country-Aware Legal Email Scraper:</strong> Automatically checks{' '}
                    <code className="font-mono">/impressum</code> (Germany),{' '}
                    <code className="font-mono">/mentions-legales</code> (France),{' '}
                    <code className="font-mono">/contatti</code> (Italy), and{' '}
                    <code className="font-mono">/pages/contact</code> (USA/UK/Canada/UAE/Saudi Arabia).
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      3. Store Age Filter (RDAP) & Destination Google Sheet
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Checks free RDAP registration timestamps + Wayback Archive fallback, and appends verified leads straight into your Sheet.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 block">
                        Min Age (Months)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={minAgeMonths}
                        onChange={(e) => setMinAgeMonths(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 block">
                        Max Age (Months)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={240}
                        value={maxAgeMonths}
                        onChange={(e) => setMaxAgeMonths(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 block">
                        Target Platform
                      </label>
                      <select
                        value={platform}
                        onChange={(e) => setPlatform(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                      >
                        <option value="Shopify">Shopify Stores</option>
                        <option value="WooCommerce">WooCommerce Stores</option>
                        <option value="Web App">Web Apps / SaaS</option>
                        <option value="Any">Any E-commerce / Web Store</option>
                      </select>
                    </div>
                  </div>

                  {/* Quick Age Presets */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-500 font-medium">Quick range:</span>
                    {[
                      { label: '6–12 Months (Recommended)', min: 6, max: 12 },
                      { label: '3–6 Months', min: 3, max: 6 },
                      { label: '6–18 Months', min: 6, max: 18 },
                      { label: '1–2 Years', min: 12, max: 24 },
                      { label: 'Any Age', min: 0, max: 0 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => applyAgePreset(p.min, p.max)}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                          minAgeMonths === p.min && maxAgeMonths === p.max
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="text-xs text-emerald-950 leading-relaxed">
                      <strong>GDPR-Hidden WHOIS Preservation Active:</strong> Domains in <code className="font-mono">.de, .fr, .it, .ae, .sa, .uk</code> with redacted registration dates are <strong>always preserved as <code className="font-mono">Unknown</code></strong> (never discarded) after passing DNS MX & support-gap checks.
                    </span>
                  </div>

                  {/* Destination Google Sheet */}
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      Destination Google Sheet URL *
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={sheetUrl}
                        onChange={(e) => setSheetUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFM.../edit"
                        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-mono text-slate-800"
                      />
                      <button
                        type="button"
                        disabled={isFetchingTabs}
                        onClick={handleVerifySheet}
                        className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 disabled:opacity-50"
                      >
                        {isFetchingTabs ? 'Checking...' : 'Verify Sheet & Tabs'}
                      </button>
                    </div>
                    {availableTabs.length > 0 && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-slate-500">Target Tab:</span>
                        <select
                          value={sheetName}
                          onChange={(e) => setSheetName(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                        >
                          {availableTabs.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <span className="text-slate-400">
                          (Auto-creates Name, Email, Company, Niche, Notes, Website, Store Age, Market, Status)
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {wizardStep === 4 && (
                <div className="space-y-4">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      4. Choose Delivery Mode & Activate Autopilot
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Switch anytime between full hands-free QStash sending and manual Google Sheet review.
                    </p>
                  </div>

                  {/* Both Delivery Options */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSendMode('auto')}
                      className={`p-3.5 rounded-2xl border text-left transition-all ${
                        sendMode === 'auto'
                          ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-500/15'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                          <Send className="w-3.5 h-3.5 text-indigo-600" />
                          QStash 45–90s Queue (Post-Approval)
                        </span>
                        {sendMode === 'auto' && (
                          <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Stages verified leads as <strong>Pending</strong> first; once you click Approve, Upstash QStash dispatches emails with deterministic <strong>45–90s delays</strong>, quota caps, and escalation guardrails.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSendMode('review')}
                      className={`p-3.5 rounded-2xl border text-left transition-all ${
                        sendMode === 'review'
                          ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                          <Eye className="w-3.5 h-3.5 text-amber-600" />
                          Google Sheet Pending Review Mode
                        </span>
                        {sendMode === 'review' && (
                          <CheckCircle2 className="w-4 h-4 text-amber-600" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Writes verified stores into your Google Sheet as <strong>Pending</strong> so you can inspect them first and send with 1 click whenever ready.
                      </p>
                    </button>
                  </div>

                  {/* Email Template Config (Used by QStash background sender) */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-800">
                        Autopilot Outreach Email Template
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useAiPersonalization}
                          onChange={(e) => setUseAiPersonalization(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        Gemini AI Personalization (Preserves Links & Signature)
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={senderName}
                        onChange={(e) => setSenderName(e.target.value)}
                        placeholder="Sender Name (e.g. Junaid Zia)"
                        className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800"
                      />
                      <input
                        type="text"
                        value={subjectTemplate}
                        onChange={(e) => setSubjectTemplate(e.target.value)}
                        placeholder="Subject (e.g. Quick question regarding {{Company}})"
                        className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 font-medium"
                      />
                    </div>

                    <textarea
                      rows={5}
                      value={bodyTemplate}
                      onChange={(e) => setBodyTemplate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 p-3 text-xs text-slate-800 leading-relaxed"
                    />

                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeOptOut}
                        onChange={(e) => setIncludeOptOut(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Append polite 1-line opt-out note (Recommended for Germany, UK, EU & Canada compliance)
                    </label>
                  </div>

                  {/* Save & Run Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSaveConfig(false)}
                      className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 disabled:opacity-50"
                    >
                      {isSaving ? 'Saving...' : 'Save Autopilot Config'}
                    </button>

                    <button
                      type="button"
                      disabled={isRunningNow || isSaving}
                      onClick={handleSaveAndRunNow}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm disabled:opacity-50"
                    >
                      {isRunningNow ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Rocket className="w-4 h-4" />
                      )}
                      <span>Save & Run First Batch Now</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Step Navigation Footer */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={wizardStep === 1}
                onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                ← Back
              </button>
              <span className="text-xs font-semibold text-slate-400">
                Step {wizardStep} of 4
              </span>
              {wizardStep < 4 ? (
                <button
                  type="button"
                  onClick={() => setWizardStep((s) => Math.min(4, s + 1))}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                >
                  Next Step →
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSaveConfig(false)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : '✓ Save Recipe'}
                </button>
              )}
            </div>
          </div>

          {/* RIGHT 1/3: Sticky Live Recipe Summary Card */}
          <aside className="bg-slate-900 text-white rounded-2xl p-5 flex flex-col justify-between space-y-5 h-fit">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <span className="text-sm font-extrabold">Live Recipe Summary</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isActive
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                  }`}
                >
                  {isActive ? 'Autopilot Active' : 'Manual / Paused'}
                </span>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Daily Lead Target</span>
                  <strong className="font-mono text-sky-300">
                    {effectiveDailyTarget} leads/day
                  </strong>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Active Cities</span>
                  <strong>{cities.length} cities</strong>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Age Window</span>
                  <strong>
                    {minAgeMonths === 0 && maxAgeMonths === 0
                      ? 'Any Age'
                      : `${minAgeMonths}–${maxAgeMonths} months`}
                  </strong>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Platform Focus</span>
                  <strong>{platform}</strong>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Search Engine</span>
                  <strong className="uppercase text-emerald-300">
                    {activeSearchProvider || 'Add Key'}
                  </strong>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-slate-800/80">
                  <span className="text-slate-400">Queue Engine</span>
                  <strong className={qstashReady ? 'text-emerald-300' : 'text-amber-300'}>
                    {qstashReady ? 'Upstash QStash Ready' : 'QStash (Add Token)'}
                  </strong>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Delivery Mode</span>
                  <strong className={sendMode === 'auto' ? 'text-sky-300' : 'text-amber-300'}>
                    {sendMode === 'auto' ? 'Auto-Send (45–90s)' : 'Pending Review'}
                  </strong>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl bg-slate-800/90 border border-slate-700/80 p-3 text-[11px] text-slate-300 leading-relaxed">
                <div className="flex items-center gap-1.5 font-bold text-white mb-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Zero-Bounce & Duplicate Shield
                </div>
                Est. ~{estimatedQueries} search credits/day. Every domain is deduplicated in Supabase and DNS MX-verified before entering your Google Sheet.
              </div>

              {initialConfig?.last_run_at && (
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Last run:{' '}
                  {new Date(initialConfig.last_run_at).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Bottom Collapsible Log: Discovered Stores & QStash Dispatch Status */}
        <div className="mt-6 pt-4 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowLeadsLog((v) => !v)}
              className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800 hover:text-indigo-600"
            >
              {showLeadsLog ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
              <span>
                Discovered Stores & QStash Queue Log ({leads.length})
              </span>
            </button>

            {pendingReviewCount > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {selectedLeadIds.length > 0 && (
                  <button
                    type="button"
                    disabled={isQueueingPending}
                    onClick={() => handleQueuePending(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      Approve Selected ({selectedLeadIds.length}) & Queue (45–90s)
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isQueueingPending}
                  onClick={() => handleQueuePending(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {isQueueingPending
                      ? 'Queueing...'
                      : `Approve All ${pendingReviewCount} Pending via QStash`}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Inline Draft & Policy Guardrail Preview Drawer */}
          {previewDraft && (
            <div className="mt-3 p-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-900">
                      Draft Preview: {previewDraft.lead.store_name} ({previewDraft.lead.email})
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        previewDraft.policyAllowed
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          : 'bg-rose-100 text-rose-800 border-rose-200'
                      }`}
                    >
                      {previewDraft.policyAllowed
                        ? 'Policy Guardrails: PASS'
                        : `Held: ${previewDraft.policyStatus}`}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-indigo-900 mt-1">
                    Subject: {previewDraft.subject}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewDraft(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {previewDraft.policyReason && (
                <div className="text-xs text-rose-700 font-semibold">
                  Reason: {previewDraft.policyReason}
                </div>
              )}
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-white p-3 rounded-xl border border-slate-200 leading-relaxed">
                {previewDraft.body}
              </pre>
            </div>
          )}

          {showLeadsLog && (
            <div className="mt-3 overflow-x-auto">
              {leads.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  No stores researched yet. Complete Steps 1–4 and click{' '}
                  <strong>Run Research Now</strong> to discover your first batch!
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse min-w-[780px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-2.5 font-bold w-8">Sel</th>
                      <th className="py-2.5 px-3 font-bold">Store & Domain</th>
                      <th className="py-2.5 px-3 font-bold">Market</th>
                      <th className="py-2.5 px-3 font-bold">Verified Email</th>
                      <th className="py-2.5 px-3 font-bold">Domain Age</th>
                      <th className="py-2.5 px-3 font-bold">Support Gap / Vertical</th>
                      <th className="py-2.5 px-3 font-bold text-right">Approval & Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leads.map((lead) => (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-2.5">
                          {lead.dispatch_status === 'pending_review' && (
                            <input
                              type="checkbox"
                              checked={selectedLeadIds.includes(lead.id)}
                              onChange={() => toggleLeadSelection(lead.id)}
                              className="rounded border-slate-300 text-indigo-600"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{lead.store_name}</div>
                          <a
                            href={lead.website_url || `https://${lead.domain}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-indigo-600 hover:underline font-mono"
                          >
                            {lead.domain}
                          </a>{' '}
                          <span className="text-[10px] text-slate-400">• {lead.platform}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {lead.city}, <strong>{lead.country_code}</strong>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-semibold text-slate-800">
                            {lead.email}
                          </div>
                          <div className="text-[11px] text-emerald-600">
                            via {lead.email_source} • MX OK
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                              lead.domain_age_months !== null
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {lead.domain_age_months !== null
                              ? `${lead.domain_age_months} mo (${lead.age_source})`
                              : 'Unknown'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 max-w-xs">
                          <div className="font-semibold text-slate-700">{lead.niche}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {lead.ai_signal}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={previewLoadingId === lead.id}
                              onClick={() => handlePreviewDraft(lead)}
                              className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                              title="Preview Gemini JSON draft & policy guardrails"
                            >
                              {previewLoadingId === lead.id ? '...' : 'Draft'}
                            </button>
                            {lead.dispatch_status === 'sent' ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Sent ✓
                              </span>
                            ) : lead.dispatch_status === 'queued' ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-200">
                                Approved & Queued
                              </span>
                            ) : lead.dispatch_status === 'failed' ? (
                              <span
                                className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200"
                                title={lead.error_message || ''}
                              >
                                Failed
                              </span>
                            ) : lead.error_message ? (
                              <span
                                className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200"
                                title={lead.error_message}
                              >
                                Escalated / Held
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                Pending Approval
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
