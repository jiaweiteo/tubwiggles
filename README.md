# Tubwiggles — Social Running & Run Club PWA

Tubwiggles is a mobile-first Next.js 16 Progressive Web App for organizing casual peer runs and recurring running-club schedules with pace groups, assigned pacers, dual-capacity limits, FIFO waitlist promotion, real-time run chat, post-run photo recaps, privacy-gated direct messaging, and read-only offline meetup route cards.

## Quick Start (Credential-Free Demo Mode)

Demo Mode runs locally with browser IndexedDB persistence (`tubwiggles-demo-v1`), seeded with Singapore clubs (Marina Bay Striders, East Coast Sunrise Crew, MacRitchie Trail Pack, Kallang Track Project) and 3 switchable personas (`@weilin`, `@marcus`, `@priya`) plus Guest browsing.

```bash
npm install
npm run dev
```

To run a production build locally in Demo Mode (`isDemoMode()` fails closed in production when Supabase credentials are unset unless `NEXT_PUBLIC_DEMO_MODE=true` is explicitly provided):

```bash
NEXT_PUBLIC_DEMO_MODE=true npm run build
NEXT_PUBLIC_DEMO_MODE=true npm run start
```

## Verification Commands

```bash
npm test                                   # Vitest unit, contract, and route-handler suites
npx tsc --noEmit                           # Strict TypeScript check
npm run lint                               # ESLint 9 flat config (Next.js 16)
NEXT_PUBLIC_DEMO_MODE=true npm run build   # Next.js 16 production build
```

## Deploying with Supabase (Production Mode)

### 1. Supabase Tier & Operational Prerequisites
- **Supabase Pro tier** is recommended for the v1 target envelope (up to 5,000 MAU / 500 concurrent weekend-morning Realtime users, vs. 200 concurrent connections on Free). Disable the spend cap for multi-tab overage headroom, and enable Supabase billing alerts and Storage usage monitoring across `avatars`, `club-covers`, and `run-recaps`.
- **Map Tiles**: v1 uses public CARTO Voyager / Dark Matter tiles (`© OpenStreetMap contributors © CARTO`), lazy-mounted on demand. Before reaching ~250,000 tile requests/month or commercial scale, migrate tile URLs in `src/components/maps/DynamicMaps.tsx` to self-hosted Protomaps/PMTiles or a commercial tile provider.

### 2. Environment Variables
Copy `.env.example` to `.env.local` and configure:
- `NEXT_PUBLIC_DEMO_MODE=false`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (required on the server for `/api/push/subscribe`, `/api/push/send`, and `/api/series/materialize`)
- `CRON_SECRET` (daily schedule materialization & stale outbox cleanup)
- Optional Web Push (omit to keep background push disabled while in-app notifications remain active):
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (for example, `mailto:ops@your-domain.com`), `PUSH_WEBHOOK_SECRET`

### 3. Database Migrations & Local Seed
Apply the PostgreSQL schema (`18` tables, `4` security-barrier views, `13` `private` helpers, `10` triggers, `16` RPCs, RLS policies, `3` raster Storage buckets, and Realtime publication):

```bash
supabase db reset   # Applies supabase/migrations/001_initial_schema.sql and supabase/seed.sql
```

### 4. Register the Web Push Database Webhook
In the Supabase Dashboard (**Database -> Webhooks -> Create a new hook**):
- **Table**: `public.push_outbox`
- **Event**: `INSERT`
- **URL**: `https://<your-domain>/api/push/send`
- **HTTP Headers**: `Authorization: Bearer <PUSH_WEBHOOK_SECRET>`, `Content-Type: application/json`
- **Timeout**: Configure `pg_net` webhook timeout to at least **15 seconds** (the route exports `maxDuration = 30` and dispatches `<= 20` users / `<= 100` endpoints per outbox row via a 50-worker concurrent pool at 3-second socket timeouts).

### 5. Schedule Daily Rolling-Horizon Materialization
Configure a daily cron job (Vercel Cron, GitHub Actions, or cron runner) to keep recurring club schedules populated 6 weeks ahead and prune stale `push_outbox` rows older than 24 hours:

```bash
curl -X POST https://<your-domain>/api/series/materialize \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Content-Type: application/json" \
  -d '{"horizonWeeks": 6}'
```

Club Captains can also extend any recurring series on demand via **Extend Schedule** on `/clubs/[slug]`.
