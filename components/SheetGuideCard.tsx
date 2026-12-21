'use client';

import { useState } from 'react';
import {
  Sparkles,
  Copy,
  Check,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  ListChecks,
} from 'lucide-react';
import { toast } from 'sonner';

export function SheetGuideCard() {
  const [isExpanded, setIsExpanded] = useState(true);
  const [sheetMode, setSheetMode] = useState<'autopilot' | 'manual'>('autopilot');
  const [targetNiche, setTargetNiche] = useState('Shopify Skincare & Apparel Stores');
  const [copied, setCopied] = useState(false);

  const nicheText = targetNiche.trim() || 'Shopify E-commerce Stores';
  const geminiPrompt =
    sheetMode === 'autopilot'
      ? `Create a clean lead tracking table starting in Row 1 with these exact 9 plain-text column headers: Full Name, Email, Company, Niche, Notes, Website, Store Age, Market, Status. Leave the data rows empty (do not add sample rows), and keep the Status column as plain text (or if using dropdown chips, allow these exact options: Pending, Queued, Sent, Failed, Escalated - Human Review).`
      : `Create a cold outreach lead tracking table starting in Row 1 with these exact 9 column headers: Full Name, Email, Company, Niche, Notes, Website, Store Age, Market, Status. Fill in 10 sample rows for ${nicheText} with realistic contact names, business emails, company names, niche, support notes, website URL, store age, city/country market, and set Status to "Pending" as plain text.`;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(geminiPrompt);
      setCopied(true);
      toast.success('Gemini Sheet prompt copied! Paste it into Ask Gemini in Google Sheets.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('Could not copy automatically. Please select and copy the prompt text.');
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-sky-200/80 shadow-sm overflow-hidden">
      {/* Header Bar */}
      <div className="bg-gradient-to-r from-sky-50 via-indigo-50/70 to-white px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-sky-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                How to Create Your Lead Sheet with Gemini
              </h2>
              <span className="text-[10px] font-bold bg-sky-100 text-sky-700 border border-sky-200 px-2 py-0.5 rounded-full">
                Client Guide
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Copy this exact prompt into Google Sheets&apos; Gemini sidebar to generate a ready-to-send sheet, then follow the 4 steps below.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <a
            href="https://sheets.new"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Open New Sheet</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition-colors"
          >
            <span>{isExpanded ? 'Hide Guide' : 'Show Guide'}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Body */}
      {isExpanded && (
        <div className="p-6 space-y-6">
          {/* Interactive Prompt Generator */}
          <div className="bg-slate-900 text-white rounded-2xl p-5 space-y-3 border border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-sky-400 uppercase tracking-wider">
                  Step 1: Google Sheets Sidebar Gemini Prompt
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Open <span className="font-mono text-slate-300">sheets.new</span> → Click{' '}
                  <strong className="text-white">Ask Gemini</strong> (top-right icon) → Paste &amp; press Enter.
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyPrompt}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-sky-500 hover:bg-sky-400 text-white shadow-sm transition-colors shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Prompt Copied!' : 'Copy Gemini Prompt'}</span>
              </button>
            </div>

            {/* Sheet Mode Switcher (Autopilot Empty Table vs Manual Sample Rows) */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSheetMode('autopilot')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  sheetMode === 'autopilot'
                    ? 'bg-sky-500 text-white border-sky-400'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                }`}
              >
                Autopilot Ready Sheet (Empty • 9 Columns)
              </button>
              <button
                type="button"
                onClick={() => setSheetMode('manual')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  sheetMode === 'manual'
                    ? 'bg-sky-500 text-white border-sky-400'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                }`}
              >
                Manual Demo Sheet (With 10 Sample Rows)
              </button>
            </div>

            {/* Target Niche Customizer (only needed for Manual Demo mode) */}
            {sheetMode === 'manual' && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <label
                  htmlFor="niche-prompt-input"
                  className="text-[11px] font-semibold text-slate-300 shrink-0"
                >
                  Target Niche (Optional):
                </label>
                <input
                  id="niche-prompt-input"
                  type="text"
                  value={targetNiche}
                  onChange={(e) => setTargetNiche(e.target.value)}
                  placeholder="e.g. Dental Clinics in UK, E-commerce Brands"
                  className="flex-1 px-3 py-1.5 text-xs bg-slate-950 border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            )}

            {/* Prompt Code Box */}
            <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-3.5 font-mono text-xs text-emerald-300 leading-relaxed select-all">
              {geminiPrompt}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span className="font-semibold text-slate-300">Autopilot &amp; Campaign Headers:</span>
              {[
                'Full Name',
                'Email',
                'Company',
                'Niche',
                'Notes',
                'Website',
                'Store Age',
                'Market',
                'Status',
              ].map((header) => (
                <code
                  key={header}
                  className="bg-slate-800 text-sky-300 border border-slate-700 px-2 py-0.5 rounded-md font-mono"
                >
                  {header}
                </code>
              ))}
            </div>
          </div>

          {/* 4-Step Usage Instructions */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
              <ListChecks className="w-4 h-4 text-sky-600" />
              <span>Complete Client Workflow After Login</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5">
                <div className="font-bold text-slate-900">1. Prepare Your Sheet</div>
                <p className="text-slate-600 leading-relaxed text-[11px]">
                  Ensure Row 1 has your headers and the <strong>Status</strong> column is set to{' '}
                  <code className="bg-white border border-slate-200 px-1 rounded">Pending</code> (or left blank).
                  Rows marked <code className="bg-white border border-slate-200 px-1 rounded">Sent</code> are automatically skipped.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5">
                <div className="font-bold text-slate-900">2. Connect Same Gmail</div>
                <p className="text-slate-600 leading-relaxed text-[11px]">
                  Click <strong>Connect Google Account</strong> above using the same Gmail that owns or has{' '}
                  <strong>Editor</strong> access to your Google Sheet.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5">
                <div className="font-bold text-slate-900">3. Fetch &amp; Map Columns</div>
                <p className="text-slate-600 leading-relaxed text-[11px]">
                  Paste the full Google Sheet URL into <strong>Step A</strong> below, click{' '}
                  <strong>Fetch Columns</strong>, then match Name, Email, Niche, and Status in <strong>Step B</strong>.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1.5">
                <div className="font-bold text-slate-900">4. AI Write &amp; Auto-Sync</div>
                <p className="text-slate-600 leading-relaxed text-[11px]">
                  Use <code className="bg-white border border-slate-200 px-1 rounded">{'{{Name}}'}</code>,{' '}
                  <code className="bg-white border border-slate-200 px-1 rounded">{'{{Company}}'}</code>, and{' '}
                  <code className="bg-white border border-slate-200 px-1 rounded">{'{{Niche}}'}</code> in{' '}
                  <strong>Step C</strong> and click Launch. Sent rows update to <strong>Sent</strong> automatically.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
