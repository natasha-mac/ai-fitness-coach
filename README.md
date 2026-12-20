# Coach — AI Fitness Coach (PWA)

An installable, mobile-first **Progressive Web App** that acts as an adaptive
personal fitness coach. It generates a daily workout + meal plan with Google's
**Gemini** model, learns from what you actually do — logged by **tap, photo, or
voice** — and adjusts the next day's plan. It also tracks sleep, water, weight,
and progress, with gentle, non-judgmental gamification to keep you going.

Built as a solo full-stack project on entirely free infrastructure tiers, with
real production concerns handled: row-level security, cost controls on the AI,
offline-tolerant logging, and scheduled background jobs.

> Design brief and acceptance criteria: [PRD.md](PRD.md).

## Features

- **Adaptive daily plans** — a nightly job builds the next day's workout and
  meals from the last 7 days of actuals, adherence, and goals, with a one-line
  rationale. Carries the previous plan forward if the AI is ever unavailable.
- **Three ways to log, ≤3 taps each**
  - **Photo** — snap a meal (hand-in-frame for portion scaling via a coin
    calibration done at onboarding); the model returns dishes + calories/macros.
  - **Text** — "2 rotis, dal, and a Coke" → parsed into structured items.
  - **Voice** — hold-to-talk; one model call transcribes audio *and* parses the
    intent (meal, workout with sets/reps/weight, sleep, water, weight, period).
- **Exact nutrition on demand** — for branded/restaurant items, an optional
  live web-grounded lookup fetches real published nutrition instead of a guess.
- **Gentle gamification** — XP, a small daily goal, and levels; streaks that
  *repair* when you backdate a missed day. No competition, no guilt.
- **Progress dashboards** — daily/weekly/monthly views, weight trend with a
  7-day moving average, AI-written weekly summaries, progress-photo comparison.
- **Menstrual cycle tracking** (opt-in) — cycle-aware training and nutrition
  tweaks, framed as wellness guidance.
- **Push reminders** — web push from the installed PWA, with quiet hours and
  per-type toggles, scheduled via database cron.
- **Time-of-day theming**, grocery-list generation from the week's plan, full
  data export, and hard account deletion.

## Tech stack

| Layer | Choice |
|---|---|
| Framework | **Next.js (App Router)** + **React**, **Tailwind CSS**, TypeScript |
| Backend | Next.js route handlers + **Supabase** (Postgres, Auth, Storage) |
| AI | **Google Gemini** (multimodal: text, image, audio; web-search grounding) |
| Auth | Supabase Auth (Google OAuth) with an email allow-list |
| Scheduling | Supabase **pg_cron** → authenticated API routes |
| Hosting | **Vercel**; PWA with a service worker + Web Push (VAPID) |
| Testing | **Vitest** |

## Architecture highlights

- **Security-first data model** — every table and storage object is protected by
  Postgres **row-level security**; users can only ever touch their own rows, and
  photos live in a private bucket served only through short-lived signed URLs.
  All secrets stay server-side; nothing sensitive is shipped to the client.
- **Resilient logging** — logs are written to the database *before* any AI call,
  so the app stays fully usable for viewing and logging even if the AI is down;
  unprocessed logs are picked up by the nightly batch.
- **One model, many tasks** — a single Gemini integration handles planning,
  photo/text/voice parsing, chat, and summaries. All structured outputs are
  validated against strict schemas (Zod) so the UI never renders raw model prose.
- **Cost control** — a compact, nightly-regenerated "user state" document keeps
  prompts small; per-day call caps, client-side image downscaling, and a
  monthly spend meter keep AI spend well under budget.
- **Mobile-first PWA** — installable to the iOS home screen, every daily action
  achievable in ≤3 taps or one spoken sentence.

## Getting started

Requires free accounts on [Supabase](https://supabase.com),
[Vercel](https://vercel.com), and [Google AI Studio](https://aistudio.google.com)
(plus a Google Cloud project for OAuth).

```bash
npm install
cp .env.local.example .env.local   # then fill in the values below
npm run dev                         # http://localhost:3000
```

1. **Supabase** — create a project, run `supabase/migrations/0001_init.sql` and
   the later numbered migrations in the SQL editor (creates all tables, RLS
   policies, and the private photo bucket). Set your own email in the
   `allowed_emails` seed. Enable the Google auth provider.
2. **Gemini** — create an API key in Google AI Studio (paid tier recommended so
   your data isn't used for training).
3. **Web Push** — generate a VAPID keypair:
   `node -e "console.log(require('web-push').generateVAPIDKeys())"`
4. **Deploy** — import the repo in Vercel and add the environment variables.

### Environment variables

| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public | Supabase anon key (RLS does the real protection) |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | Admin key for scheduled jobs |
| `GEMINI_API_KEY` | **server only** | Gemini API key |
| `GEMINI_MODEL` | server | Model string (default `gemini-2.5-flash`) |
| `AI_DAILY_CALL_CAP` | server | Hard daily AI call cap |
| `CRON_SECRET` | **server only** | Guards the `/api/cron/*` endpoints |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | public | Web-push public key |
| `VAPID_PRIVATE_KEY` | **server only** | Web-push private key |
| `VAPID_SUBJECT` | server | `mailto:` contact for push services |

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Local dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | ESLint |

## Project structure

```
app/            screens (today, log, progress, settings, onboarding) + API routes
components/     shared UI pieces
lib/            config, Supabase clients, AI (prompts/schemas), domain logic
supabase/       SQL migrations (schema + row-level security + storage rules)
public/         PWA manifest, icons, service worker
tests/          unit tests
```

## Security & privacy

- Row-level security on every table; storage access is owner-scoped and
  allow-listed.
- Photos in a private bucket, accessed only via short-lived signed URLs.
- Server-only secrets; the AI key and service-role key are never exposed to the
  browser.
- Full "export my data" (JSON + photo links) and hard account deletion.

---

*A personal, single-user project built to explore adaptive AI UX, multimodal
input, and production-grade data privacy on free-tier infrastructure.*
