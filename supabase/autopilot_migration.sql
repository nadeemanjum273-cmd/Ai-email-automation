-- ============================================================================
-- AI Email ColdReach — Phase 2: AI Daily Lead Researcher & QStash Autopilot
-- Run this migration in your Supabase SQL Editor. Safe to run multiple times.
-- ============================================================================

-- 1. Option A Per-Tenant Access Control & Daily Research Quotas on subscriptions
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS autopilot_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS daily_research_limit INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_researched INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_research_reset_date DATE;

-- Support request_type on payment_requests for renewals & autopilot upgrades
ALTER TABLE public.payment_requests
  ADD COLUMN IF NOT EXISTS request_type TEXT DEFAULT 'registration';

-- 2. Per-Tenant Autopilot Research & Outreach Recipe Configuration
CREATE TABLE IF NOT EXISTS public.autopilot_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  send_mode TEXT NOT NULL DEFAULT 'review' CHECK (send_mode IN ('auto', 'review')),
  prompt TEXT NOT NULL DEFAULT '',
  offer_context TEXT NOT NULL DEFAULT '',
  cities JSONB NOT NULL DEFAULT '[]'::jsonb,
  min_age_months INTEGER NOT NULL DEFAULT 6,
  max_age_months INTEGER NOT NULL DEFAULT 12,
  include_unknown_age BOOLEAN NOT NULL DEFAULT TRUE,
  platform TEXT NOT NULL DEFAULT 'Shopify',
  sheet_url TEXT NOT NULL DEFAULT '',
  sheet_id TEXT NOT NULL DEFAULT '',
  sheet_name TEXT NOT NULL DEFAULT 'Sheet1',
  subject_template TEXT NOT NULL DEFAULT 'Quick question regarding {{Company}}',
  body_template TEXT NOT NULL DEFAULT '',
  sender_name TEXT NOT NULL DEFAULT '',
  use_ai_personalization BOOLEAN NOT NULL DEFAULT TRUE,
  include_opt_out BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at TIMESTAMPTZ,
  last_run_summary JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Discovered Leads Log, Domain Deduplication & QStash Dispatch Tracker
CREATE TABLE IF NOT EXISTS public.discovered_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  domain TEXT NOT NULL,
  website_url TEXT NOT NULL DEFAULT '',
  store_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  email_source TEXT NOT NULL DEFAULT '/contact',
  city TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  niche TEXT NOT NULL DEFAULT '',
  domain_age_months NUMERIC,
  age_source TEXT NOT NULL DEFAULT 'unknown',
  ai_signal TEXT NOT NULL DEFAULT '',
  mx_valid BOOLEAN NOT NULL DEFAULT TRUE,
  sheet_row_number INTEGER,
  status_col_index INTEGER,
  dispatch_status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (dispatch_status IN ('pending_review', 'queued', 'sent', 'failed', 'skipped')),
  qstash_message_id TEXT,
  scheduled_for TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT discovered_leads_user_domain_unique UNIQUE (user_id, domain)
);

CREATE INDEX IF NOT EXISTS idx_discovered_leads_user_created
  ON public.discovered_leads (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_discovered_leads_user_email
  ON public.discovered_leads (user_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_autopilot_configs_active
  ON public.autopilot_configs (is_active)
  WHERE is_active = TRUE;

-- 4. Row-Level Security (RLS)
ALTER TABLE public.autopilot_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovered_leads ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'autopilot_configs' AND policyname = 'Users manage own autopilot config'
  ) THEN
    CREATE POLICY "Users manage own autopilot config"
      ON public.autopilot_configs
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'discovered_leads' AND policyname = 'Users read own discovered leads'
  ) THEN
    CREATE POLICY "Users read own discovered leads"
      ON public.discovered_leads
      FOR SELECT
      USING (auth.uid() = user_id);
  END IF;
END $$;

-- Automatically grant admins Autopilot access on existing admin subscriptions
UPDATE public.subscriptions s
SET autopilot_enabled = TRUE,
    daily_research_limit = GREATEST(COALESCE(s.daily_research_limit, 0), 50)
FROM public.profiles p
WHERE s.user_id = p.id AND p.role = 'admin';
