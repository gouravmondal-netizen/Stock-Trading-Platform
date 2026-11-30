# APEX EXCHANGE — Virtual Stock Trading Platform

Production-ready, full-stack virtual stock trading web application built with **Next.js 14 (App Router)**, **TypeScript**, **Tailwind CSS**, **TradingView `lightweight-charts`**, and **PostgreSQL (Neon / Supabase)**—engineered specifically for **Vercel Serverless** deployment.

## Core Guarantees
- **Zero Public Leaderboard:** Participants never see competitor rankings, net worth, or holdings.
- **Dynamic Registration Window:** Admin switches between `OPEN`, `APPROVAL_REQUIRED`, and `CLOSED` (plus optional countdown timer) with real-time SSE lock on `/register` and strict backend enforcement in `POST /api/auth/register`.
- **Atomic Row-Locked Execution:** Trades execute inside PostgreSQL `BEGIN ... COMMIT` transactions with `SELECT ... FOR UPDATE` row-level locking on stocks, users, and holdings—eliminating double-click race conditions and negative balances.
- **Serverless Real-Time Engine:** Uses Server-Sent Events (`/api/stream`) paired with PostgreSQL advisory locks (`pg_try_advisory_xact_lock`) for 2-second price ticks and smooth 15-second news shock interpolation without long-running Node socket servers.
- **Master Admin Sovereignty:** Protected via `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_SECRET_KEY` environment variables.

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   Copy `.env.example` to `.env.local` and fill in your PostgreSQL `DATABASE_URL`, `JWT_SECRET`, and Master Admin credentials.

3. **Apply schema & seed 8 fest stocks:**
   ```bash
   npm run db:setup
   npm run db:seed
   ```

4. **Start development server:**
   ```bash
   npm run dev
   ```

5. **Run unit tests & production build check:**
   ```bash
   npm test
   npm run build
   ```

## Routes
- `/` — Entry portal showing live market & registration window status
- `/register` — Real-time controlled team registration window
- `/login` — Participant team login
- `/terminal` — Institutional trading terminal (strictly private portfolio)
- `/admin/login` — Master Admin authentication
- `/admin` — 4-tab Admin Control Panel (Registration/Users, Market Lifecycle, News & Price Shocks, Confidential Judges' Standings & CSV Export)
