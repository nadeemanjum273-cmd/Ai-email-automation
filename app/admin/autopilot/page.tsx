import { getAdminAutopilotTenants } from '@/app/actions/autopilot';
import { AutopilotAdminTable } from '@/components/admin/autopilot-table';
import { AlertCircle } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function AdminAutopilotPage() {
  const res = await getAdminAutopilotTenants();

  if (!res.success || !res.tenants || !res.systemStatus) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 flex items-center gap-3 text-rose-900">
        <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
        <div className="text-sm font-semibold">
          {res.error || 'Failed to load Autopilot tenant settings.'}
        </div>
      </div>
    );
  }

  return (
    <AutopilotAdminTable
      initialTenants={res.tenants}
      systemStatus={res.systemStatus}
    />
  );
}
