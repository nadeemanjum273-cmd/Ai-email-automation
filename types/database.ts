export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = 'admin' | 'client';
export type UserStatus = 'pending' | 'active' | 'suspended';
export type PaymentMethod = 'JazzCash' | 'Easypaisa' | 'Bank Transfer';
export type PaymentStatus = 'pending' | 'approved' | 'rejected';
export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'canceled';

export type Profile = {
  id: string;
  full_name: string | null;
  email: string;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  created_at: string;
  updated_at: string;
};

export type Subscription = {
  id: string;
  user_id: string;
  plan_name: string;
  status: SubscriptionStatus;
  daily_email_limit: number;
  monthly_email_limit: number;
  daily_emails_sent: number;
  monthly_emails_sent: number;
  autopilot_enabled?: boolean;
  daily_research_limit?: number;
  daily_researched?: number;
  last_research_reset_date?: string | null;
  last_reset_date?: string | null;
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentRequestRow = {
  id: string;
  user_id: string;
  amount: number;
  currency: string;
  payment_method: PaymentMethod;
  sender_number?: string | null;
  transaction_id: string;
  screenshot_url: string;
  status: PaymentStatus;
  request_type?: string | null;
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentRequest = PaymentRequestRow & {
  profiles?: Profile | null;
};

export type GoogleConnection = {
  id: string;
  user_id: string;
  google_email: string;
  access_token: string;
  refresh_token: string | null;
  token_expires_at: string | null;
  is_connected: boolean;
  created_at: string;
  updated_at: string;
};

export type AutopilotCityTarget = {
  country: string;
  code: string;
  city: string;
  limit: number;
};

export type AutopilotSendMode = 'auto' | 'review';

export type AutopilotConfigRow = {
  id: string;
  user_id: string;
  is_active: boolean;
  send_mode: AutopilotSendMode;
  prompt: string;
  offer_context: string;
  cities: AutopilotCityTarget[];
  min_age_months: number;
  max_age_months: number;
  include_unknown_age: boolean;
  platform: string;
  sheet_url: string;
  sheet_id: string;
  sheet_name: string;
  subject_template: string;
  body_template: string;
  sender_name: string;
  use_ai_personalization: boolean;
  include_opt_out: boolean;
  last_run_at: string | null;
  last_run_summary: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

export type DiscoveredLeadStatus =
  | 'pending_review'
  | 'queued'
  | 'sent'
  | 'failed'
  | 'skipped';

export type DiscoveredLeadRow = {
  id: string;
  user_id: string;
  domain: string;
  website_url: string;
  store_name: string;
  email: string;
  email_source: string;
  city: string;
  country_code: string;
  platform: string;
  niche: string;
  domain_age_months: number | null;
  age_source: string;
  ai_signal: string;
  mx_valid: boolean;
  sheet_row_number: number | null;
  status_col_index: number | null;
  dispatch_status: DiscoveredLeadStatus;
  qstash_message_id: string | null;
  scheduled_for: string | null;
  sent_at: string | null;
  error_message: string | null;
  created_at: string;
};

export type Campaign = {
  id: string;
  user_id: string;
  title: string;
  sheet_url: string;
  sheet_id: string;
  sheet_name: string;
  column_name: string;
  column_email: string;
  column_niche: string;
  column_status: string;
  subject_template: string;
  body_template: string;
  batch_size: number;
  status: string;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          phone?: string | null;
          role?: UserRole;
          status?: UserStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          phone?: string | null;
          role?: UserRole;
          status?: UserStatus;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: Subscription;
        Insert: {
          id?: string;
          user_id: string;
          plan_name?: string;
          status?: SubscriptionStatus;
          daily_email_limit?: number;
          monthly_email_limit?: number;
          daily_emails_sent?: number;
          monthly_emails_sent?: number;
          last_reset_date?: string | null;
          starts_at?: string | null;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          plan_name?: string;
          status?: SubscriptionStatus;
          daily_email_limit?: number;
          monthly_email_limit?: number;
          daily_emails_sent?: number;
          monthly_emails_sent?: number;
          last_reset_date?: string | null;
          starts_at?: string | null;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_requests: {
        Row: PaymentRequestRow;
        Insert: {
          id?: string;
          user_id: string;
          amount?: number;
          currency?: string;
          payment_method: PaymentMethod;
          sender_number?: string | null;
          transaction_id: string;
          screenshot_url: string;
          status?: PaymentStatus;
          admin_notes?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          amount?: number;
          currency?: string;
          payment_method?: PaymentMethod;
          sender_number?: string | null;
          transaction_id?: string;
          screenshot_url?: string;
          status?: PaymentStatus;
          admin_notes?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      google_connections: {
        Row: GoogleConnection;
        Insert: {
          id?: string;
          user_id: string;
          google_email: string;
          access_token: string;
          refresh_token?: string | null;
          token_expires_at?: string | null;
          is_connected?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          google_email?: string;
          access_token?: string;
          refresh_token?: string | null;
          token_expires_at?: string | null;
          is_connected?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      campaigns: {
        Row: Campaign;
        Insert: {
          id?: string;
          user_id: string;
          title?: string;
          sheet_url: string;
          sheet_id: string;
          sheet_name?: string;
          column_name: string;
          column_email: string;
          column_niche: string;
          column_status: string;
          subject_template: string;
          body_template: string;
          batch_size?: number;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          sheet_url?: string;
          sheet_id?: string;
          sheet_name?: string;
          column_name?: string;
          column_email?: string;
          column_niche?: string;
          column_status?: string;
          subject_template?: string;
          body_template?: string;
          batch_size?: number;
          status?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      autopilot_configs: {
        Row: AutopilotConfigRow;
        Insert: Partial<AutopilotConfigRow> & { user_id: string };
        Update: Partial<AutopilotConfigRow>;
        Relationships: [];
      };
      discovered_leads: {
        Row: DiscoveredLeadRow;
        Insert: Partial<DiscoveredLeadRow> & {
          user_id: string;
          domain: string;
          email: string;
        };
        Update: Partial<DiscoveredLeadRow>;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
