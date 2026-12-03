'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

interface SignOutButtonProps {
  showLabel?: boolean;
  className?: string;
}

export function SignOutButton({ showLabel = false, className }: SignOutButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleSignOut = async () => {
    setLoading(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } finally {
      router.push('/login');
      router.refresh();
    }
  };

  return (
    <button
      type="button"
      disabled={loading}
      onClick={handleSignOut}
      title="Sign Out"
      className={
        className ||
        'p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors inline-flex items-center gap-1.5 disabled:opacity-50'
      }
    >
      <LogOut className="w-4 h-4" />
      {showLabel && <span>{loading ? 'Signing out...' : 'Sign Out'}</span>}
    </button>
  );
}
