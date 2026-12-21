# AI Email ColdReach — Multi-Tenant Cold Outreach & AI Personalization SaaS

> **🔗 Live Demo:** `[INSERT_LIVE_DEMO_URL_HERE]`  
> **🎥 Video Walkthrough:** `[INSERT_YOUTUBE_DEMO_VIDEO_URL_HERE]`

---

## 💼 Business Value Summary

**AI Email ColdReach** is a production-ready, multi-tenant cold email outreach SaaS platform designed for agencies, freelancers, and B2B growth teams. Instead of paying for expensive enterprise outreach tools or risking domain reputation with bulk blasts, clients connect their own **Gmail** and **Google Sheets** in one click, personalize every prospect email using **Google Gemini AI** based on each lead's niche and company, and dispatch campaigns with **anti-spam humanized delays (45–90 seconds)**.

The platform includes a complete **SaaS monetization & governance layer**—featuring subscription onboarding with payment proof verification (TID + screenshot), automated daily/monthly sending quotas (`50/day`, `1,500/month`), subscription renewals, and an **Admin Approval Hub** to manage tenants and revenue.

---

## ✨ Key Features

- **1-Click Google OAuth Integration (Gmail + Google Sheets):** Securely connects each client's Google account with scoped permissions (`gmail.send` and `spreadsheets`) so emails send directly from their own inbox.
- **Live Google Sheets Sync & Dynamic Column Mapping:** Fetches spreadsheet tabs and row headers in real time, allowing clients to map `Name`, `Email`, `Company`, `Niche`, and `Status` columns and automatically update lead statuses (`Sent` / `Failed`) back to the sheet.
- **Google Gemini AI Niche Personalization:** Tailors email copy for each prospect's business and niche while preserving exact portfolio/profile URLs and closing signatures. Includes a live **Preview Lead #1** check before launching.
- **Anti-Spam Humanized Throttling:** Executes sends per lead with randomized 45–90 second intervals, avoiding serverless timeouts and protecting sender domain reputation.
- **Multi-Tenant Quota Enforcement & Automated Resets:** Enforces per-tenant daily (`50`) and monthly (`1,500`) limits with automated daily resets via Vercel Cron (`/api/cron/reset-quotas`).
- **SaaS Onboarding & Subscription Renewal Flow:** Supports local payment workflows (JazzCash, Easypaisa, Bank Transfer) with Transaction ID (TID) and receipt screenshot uploads for both new signups and 30-day renewals.
- **Admin Verification & Tenant Hub (`/admin`):** Role-protected admin panel to approve/reject payment requests, verify screenshots, extend 30-day subscriptions, monitor quotas, and suspend or activate tenant accounts.

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework & Language** | Next.js 14 (App Router), React 18, TypeScript |
| **Styling & UI** | Tailwind CSS, Lucide React, Sonner |
| **Database & Auth** | Supabase (PostgreSQL, Row-Level Security, Auth, Storage) via `@supabase/ssr` |
| **AI Engine** | Google Gemini API (`@google/genai`) |
| **Google Integrations** | Google OAuth 2.0, Gmail API, Google Sheets API (`googleapis`) |
| **Deployment & Automation** | Vercel, Vercel Cron Jobs |

---

## 🚀 Local Setup / Quick Start

### 1. Clone the Repository
```bash
git clone <your-repo-url>
cd "Email cold reach"
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your credentials:
```bash
cp .env.example .env.local
```
Required variables in `.env.local`:
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_APP_URL` (`http://localhost:3000` for local dev)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- `GEMINI_API_KEY`
- `CRON_SECRET`

### 4. Set Up the Database (Supabase)
1. Open your Supabase project's **SQL Editor**.
2. Run the schema in `supabase/schema.sql` to create `profiles`, `subscriptions`, `payment_requests`, `google_connections`, RLS policies, and auth triggers.

### 5. Run the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### 6. Promote Your First Admin Account (Optional)
Sign up through `/login`, then promote your user via Supabase SQL Editor or the built-in script:
```bash
npx tsx scripts/seed-admin.ts your-email@domain.com
```
