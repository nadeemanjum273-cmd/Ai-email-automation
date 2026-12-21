'use client';

import { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AdminAutopilotTenantRow,
  resetTenantResearchQuota,
  updateTenantAutopilotAccess,
} from '@/app/actions/autopilot';

interface AutopilotTableProps {
  initialTenants: AdminAutopilotTenantRow[];
  systemStatus: {
    serperReady: boolean;
    tavilyReady: boolean;
    activeSearchProvider: string | null;
    qstashReady: boolean;
    geminiReady: boolean;
    migrationReady: boolean;
  };
}

export function AutopilotAdminTable({
  initialTenants,
  systemStatus,
}: AutopilotTableProps) {
  const [tenants, setTenants] = useState<AdminAutopilotTenantRow[]>(initialTenants);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const enabledCount = tenants.filter((t) => t.autopilotEnabled).length;
  const totalAllocatedCap = tenants.reduce(
    (sum, t) => sum + (t.autopilotEnabled ? t.dailyResearchLimit : 0),
    0
  );

  const handleToggleAccess = async (row: AdminAutopilotTenantRow) => {
    const nextEnabled = !row.autopilotEnabled;
    const nextLimit = nextEnabled
      ? row.dailyResearchLimit > 0
        ? row.dailyResearchLimit
        : 30
      : 0;

    setBusyUserId(row.userId);
    const tid = toast.loading(
      `${nextEnabled ? 'Enabling' : 'Disabling'} Autopilot Pro for ${row.fullName}...`
    );

    try {
      const res = await updateTenantAutopilotAccess({
        userId: row.userId,
        enabled: nextEnabled,
        dailyResearchLimit: nextLimit,
      });

      if (!res.success) {
        toast.error(res.error || 'Could not update Autopilot access.', { id: tid });
        return;
      }

      setTenants((prev) =>
        prev.map((t) =>
          t.userId === row.userId
            ? {
                ...t,
                autopilotEnabled: nextEnabled,
                dailyResearchLimit: nextLimit,
                planName: nextEnabled ? 'Autopilot Pro' : 'Starter Monthly 3000',
                scheduleActive: nextEnabled ? t.scheduleActive : false,
              }
            : t
        )
      );
      toast.success(
        nextEnabled
          ? `Autopilot enabled for ${row.fullName} (${nextLimit} leads/day).`
          : `Autopilot locked for ${row.fullName}.`,
        { id: tid }
      );
    } catch {
      toast.error('Network error updating access.', { id: tid });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleLimitChangeLocal = (userId: string, newLimit: number) => {
    setTenants((prev) =>
      prev.map((t) =>
        t.userId === userId ? { ...t, dailyResearchLimit: newLimit } : t
      )
    );
  };

  const handleSaveLimit = async (row: AdminAutopilotTenantRow) => {
    setBusyUserId(row.userId);
    const tid = toast.loading(`Saving daily research cap for ${row.fullName}...`);
    try {
      const res = await updateTenantAutopilotAccess({
        userId: row.userId,
        enabled: row.autopilotEnabled,
        dailyResearchLimit: row.dailyResearchLimit,
      });
      if (!res.success) {
        toast.error(res.error || 'Failed to save limit.', { id: tid });
        return;
      }
      toast.success(`Daily research cap updated to ${row.dailyResearchLimit}/day.`, {
        id: tid,
      });
    } catch {
      toast.error('Error saving limit.', { id: tid });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleResetToday = async (row: AdminAutopilotTenantRow) => {
    setBusyUserId(row.userId);
    const tid = toast.loading(`Resetting today's research count for ${row.fullName}...`);
    try {
      const res = await resetTenantResearchQuota(row.userId);
      if (!res.success) {
        toast.error(res.error || 'Reset failed.', { id: tid });
        return;
      }
      setTenants((prev) =>
        prev.map((t) => (t.userId === row.userId ? { ...t, dailyResearched: 0 } : t))
      );
      toast.success(`Reset daily researched count to 0 for ${row.fullName}.`, {
        id: tid,
      });
    } catch {
      toast.error('Error resetting quota.', { id: tid });
    } finally {
      setBusyUserId(null);
    }
  };

  const envBadge = (label: string, ok: boolean) => (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
        ok
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-amber-50 text-amber-800 border-amber-200'
      }`}
    >
      {ok ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
      ) : (
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
      )}
      {label}
    </span>
  );

  return (
    <div className="space-y-6">
      {/* Migration Alert if SQL not yet run */}
      {!systemStatus.migrationReady && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-extrabold text-sm">
              Run Supabase SQL Migration to Enable Persistent Per-Client Toggles
            </div>
            <p className="leading-relaxed">
              Open your Supabase project → <strong>SQL Editor</strong> and run the file{' '}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono font-bold">
                supabase/autopilot_migration.sql
              </code>
              . It safely adds <code className="font-mono">autopilot_enabled</code>,{' '}
              <code className="font-mono">daily_research_limit</code>,{' '}
              <code className="font-mono">autopilot_configs</code>, and{' '}
              <code className="font-mono">discovered_leads</code>.
            </p>
          </div>
        </div>
      )}

      {/* System & API Budget Readiness Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Option A — Per-Tenant Autopilot & API Budget Control
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enable or lock AI Daily Store Research per client and cap daily search queries to protect your Serper / Tavily credits.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 font-semibold text-slate-700">
              Enabled Tenants:{' '}
              <strong className="text-slate-900">
                {enabledCount} / {tenants.length}
              </strong>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 font-semibold text-indigo-800">
              Allocated Cap: <strong>{totalAllocatedCap} leads/day</strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          {envBadge(
            `Search API (${
              systemStatus.activeSearchProvider
                ? systemStatus.activeSearchProvider.toUpperCase()
                : 'Add SERPER or TAVILY Key'
            })`,
            systemStatus.serperReady || systemStatus.tavilyReady
          )}
          {envBadge(
            systemStatus.qstashReady ? 'Upstash QStash Ready' : 'QStash (Add QSTASH_TOKEN)',
            systemStatus.qstashReady
          )}
          {envBadge('Gemini AI Key', systemStatus.geminiReady)}
          {envBadge('Supabase Autopilot Tables', systemStatus.migrationReady)}
        </div>
      </div>

      {/* Per-Client Control Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className="py-3.5 px-4">Tenant</th>
                <th className="py-3.5 px-4">Plan</th>
                <th className="py-3.5 px-4">Autopilot Access</th>
                <th className="py-3.5 px-4">Daily Research Cap</th>
                <th className="py-3.5 px-4">Used Today</th>
                <th className="py-3.5 px-4">Client Schedule</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {tenants.map((row) => {
                const isBusy = busyUserId === row.userId;
                return (
                  <tr key={row.userId} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <span>{row.fullName}</span>
                        {row.role === 'admin' && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-extrabold">
                            ADMIN
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-slate-500 text-[11px]">
                        {row.email}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-semibold text-slate-700">
                      {row.planName}
                    </td>

                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleAccess(row)}
                        className={`px-3 py-1 rounded-full font-bold border transition-all disabled:opacity-50 ${
                          row.autopilotEnabled
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200'
                        }`}
                      >
                        {row.autopilotEnabled ? 'ON • Unlocked' : 'OFF • Locked'}
                      </button>
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={5}
                          max={30}
                          step={5}
                          disabled={!row.autopilotEnabled || isBusy}
                          value={row.autopilotEnabled ? Math.min(30, row.dailyResearchLimit) : 0}
                          onChange={(e) =>
                            handleLimitChangeLocal(row.userId, Number(e.target.value))
                          }
                          className="w-24 accent-indigo-600"
                        />
                        <span className="font-mono font-bold text-slate-800 w-14">
                          {row.autopilotEnabled ? `${row.dailyResearchLimit}/d` : '0/d'}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-slate-700">
                      {row.dailyResearched} /{' '}
                      {row.autopilotEnabled ? row.dailyResearchLimit : 0}
                    </td>

                    <td className="py-3.5 px-4">
                      {row.scheduleActive ? (
                        <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 font-semibold text-[11px]">
                          06:00 UTC ({row.sendMode === 'auto' ? 'Auto-Send' : 'Review'})
                        </span>
                      ) : (
                        <span className="text-slate-400">Paused / Manual</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {row.autopilotEnabled && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSaveLimit(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold disabled:opacity-50"
                            title="Save daily research cap"
                          >
                            {isBusy ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Save className="w-3 h-3" />
                            )}
                            Save Cap
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy || row.dailyResearched === 0}
                          onClick={() => handleResetToday(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40"
                          title="Reset today's researched counter"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
