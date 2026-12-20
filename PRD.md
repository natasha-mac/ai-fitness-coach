# Product Requirements Document — Personal AI Fitness Coach (Web App)

| | |
|---|---|
| **Document version** | 1.1 (client decisions incorporated) |
| **Date** | 10 June 2026 |
| **Author** | Project Manager / Business Analyst |
| **Client / Primary user** | Single user (personal-use app) |
| **Status** | Draft — for development team review |

---

## 1. Overview

A free, personal-use, AI-driven fitness web app (PWA) that acts as an adaptive coach: it learns the user's body, lifestyle, and goals during onboarding, then generates daily workout and meal plans. The user logs what they *actually* did — via text, photos, or voice — and the AI continuously adjusts future plans. The app also tracks sleep (manual log) and visualises daily/weekly/monthly progress.

**Why build it:** Existing market apps are either paid or don't combine adaptive AI planning, photo-based meal logging with portion calibration, and voice input in one free package.

**Scale:** Single user at launch (v1). Architecture must allow up to ~20 invited users later without rework (per-user data isolation from day one).

**Cost ceiling:** ₹0 infrastructure (free tiers only). AI API is the only paid component, capped at **₹1,000/month** (~USD 12).

## 2. Goals & Non-Goals

### Goals
1. End-to-end daily loop: AI suggests → user logs actuals (text/photo/voice) → AI adapts next plan.
2. Photo-based meal recognition with portion-size calibration (hand + ₹1 coin reference captured at onboarding; hand in frame for meal photos).
3. Manual/voice logging of sleep and activity (no wearable integration in v1).
4. Progress dashboards: daily, weekly, monthly.
5. PWA push reminders (installed to iOS home screen).
6. Run on iOS Chrome (WebKit) as a mobile-first responsive web app.

### Non-Goals (v1)
- Native iOS/Android apps, App Store distribution.
- Apple Health / HealthKit / wearable sync (impossible from a browser; revisit only if a native wrapper is ever built).
- Social features, leaderboards, sharing.
- Monetisation, payments, ads.
- Multi-user onboarding flows, admin panels (schema supports multi-user; UI is solo).
- Medical-grade advice. The app is a lifestyle tool, not a medical device.

## 3. Users

| Persona | Description |
|---|---|
| **Primary (v1)** | Natasha — single authenticated user, iPhone, Chrome browser, logs meals/workouts daily, wants minimal friction (voice-first logging). |
| **Future (v2)** | Up to 20 invited friends/family. Each gets fully isolated data and their own AI plan. Allow-list controlled by primary user. |

## 4. Assumptions & Constraints

- **C1.** Hosting, database, storage, auth must all fit free tiers indefinitely.
- **C2.** AI spend ≤ ₹1,000/month. Enforce via app-side daily call caps and image downscaling before upload to the model.
- **C3.** iOS Chrome = WebKit. No background processing; push requires the PWA installed to home screen (iOS 16.4+).
- **C4.** Body photos and health data are sensitive — private storage, no public URLs, delete-my-data supported.
- **C5.** Solo developer / small team; favour managed services over self-hosted.
- **A1.** User will install the PWA to home screen (required for push; app must still work in plain browser tab minus push).
- **A2.** Portion estimates from photos are approximations (±20–30% is acceptable); the coin/hand calibration improves but does not perfect accuracy.

## 5. User Flow Summary

```
Google Login → Onboarding (questions + photos) → AI generates plan
     → Daily loop: view today's plan → do workout / eat meals
     → log actuals (tap / photo / voice) → AI adjusts tomorrow
     → weekly & monthly progress reviews → periodic re-assessment
```

## 6. Functional Requirements

Priority: **P0** = must-have for v1 launch, **P1** = fast-follow, **P2** = later.

### FR-1: Authentication (P0)
- FR-1.1 Sign in with Google (OAuth via managed auth provider). No email/password.
- FR-1.2 Sessions persist (stay logged in on the installed PWA).
- FR-1.3 An allow-list of permitted Google emails (initially one) gates access; all others see a "private app" message.

### FR-2: Onboarding (P0)
A one-time guided wizard (resumable if abandoned mid-way; editable later from Settings).

**FR-2.1 Body & vitals (structured inputs):** height, weight, age, sex, body-fat estimate (optional, with visual guide), known injuries/conditions (free text), medications affecting diet/exercise (optional).

**FR-2.2 Lifestyle (multiple-choice + open-ended):** occupation activity level, typical sleep/wake times, work-out days per week and preferred time, workout location (home / gym / outdoors) and available equipment, current activity habits.

**FR-2.3 Food profile:** dietary pattern (veg / non-veg / vegan / eggetarian), cuisines usually eaten, allergies & dislikes, meals per day, who cooks / eating-out frequency, water intake habit, supplement use.

**FR-2.4 Goals:** primary goal (fat loss / muscle gain / recomposition / endurance / general health), target weight or measurement (optional), timeline expectation, motivation (open-ended — passed verbatim to the AI for personalisation).

**FR-2.5 Photo capture:**
- Full-body photos: front, side, back (guided overlay for consistent framing — these become the baseline for progress comparison).
- **Calibration photo:** user's hand flat next to a ₹1 coin (known-diameter reference, ~22 mm; dev team to confirm coin series and store the constant in config). The AI derives the user's hand dimensions; thereafter any meal photo containing the hand can be portion-scaled.
- All photos stored privately; user can retake.

**FR-2.6 Additional onboarding inputs (confirmed by client, P0):**
- Body measurements: waist, hip, chest, arm — baseline at onboarding, re-prompted monthly (feeds FR-7.3 trends).
- "Non-negotiables": foods or habits the user refuses to give up — passed to the AI; plans must work around them, never prescribe their removal.
- Preferred plan strictness: strict / flexible / "just nudge me" — governs AI tone and how aggressively plans correct for off-plan logging.

**FR-2.7** On completion, the full onboarding payload (structured answers + photos) is sent to the AI to produce the user's **baseline profile** (estimated TDEE, macro targets, training split) and **first 7-day plan**. The profile is stored and shown to the user in plain language ("Here's what I learned about you") with the option to correct anything before plans begin.

### FR-3: AI Plan Generation (P0)
- FR-3.1 The AI generates a **daily plan**: workout (exercises, sets, reps, rest, order, est. duration) and meals (per meal: dish suggestions matching the user's food profile, portions in household units — katori/roti/cup — plus estimated calories & macros).
- FR-3.2 Plans are generated one day ahead (tonight for tomorrow), informed by: baseline profile, last 7 days of logged actuals, adherence trends, and upcoming rest-day cadence.
- FR-3.3 Rest days, deload weeks, and progressive overload handled automatically by prompt design.
- FR-3.4 Every AI plan carries a one-line rationale ("Higher protein today because yesterday's workout was heavy legs").
- FR-3.5 If the user skips days entirely, the AI re-plans gracefully (no guilt-tripping; adjusts rather than restarts).

### FR-4: Logging & Adaptive Feedback Loop (P0)
- FR-4.1 **Workout logging:** each prescribed exercise can be ticked done, or edited (sets/reps/weight actually performed, e.g. "suggested 2 sets, did 3"). Free-text/voice notes supported ("shoulder hurt on overhead press").
- FR-4.2 **Meal logging by photo:** user photographs the real meal **with their hand in frame**; AI identifies dishes, estimates portions using hand calibration, returns calories/macros, and asks one clarifying question max if uncertain (e.g., "is that paneer or tofu?"). User can correct the AI's reading.
- FR-4.3 **Meal logging by text/voice:** "had 2 rotis, dal, and a Coke" → AI parses and logs.
- FR-4.4 Off-plan items (snacks, drinks, restaurant meals) loggable any time.
- FR-4.5 Every log updates the rolling context; the **next** generated plan reflects actuals (the core loop).
- FR-4.6 Logged data is editable/deletable for the current and previous day.

### FR-5: Voice Interface (P0)
- FR-5.1 A persistent mic button: hold-to-talk → audio recorded in browser → sent to the AI (Gemini accepts audio natively) → transcribed + intent-parsed in one call → confirmation card shown ("Logged: 3 sets × 12 squats. Correct?").
- FR-5.2 Voice handles: meal logs, workout edits/completions, sleep logs, water, weight, and plan questions ("swap tomorrow's lunch, I'll be out").
- FR-5.3 Fallback to typed input everywhere (mic permissions can be flaky in iOS browsers).

### FR-6: Sleep & Activity Tracking (P0)
- FR-6.1 Manual sleep log: bed time + wake time (two taps or one voice sentence); optional 1–5 quality rating.
- FR-6.2 Manual daily activity note: steps (read by user from phone) and/or activity description — optional, low-friction.
- FR-6.3 Sleep feeds the AI context (poor sleep → AI moderates workout intensity).

### FR-7: Progress Tracking (P0)
- FR-7.1 **Daily view:** today's plan vs. logged actuals; calories/macros consumed vs. target; workout completion.
- FR-7.2 **Weekly view:** adherence % (workouts and meals), weight trend, average sleep, AI-written weekly summary with 2–3 specific recommendations. Summary is **in-app only** — never pushed as a notification (confirmed).
- FR-7.3 **Monthly view:** weight & measurement trends (charts), progress-photo side-by-side comparison (user prompted monthly to retake the three baseline poses), AI monthly review and plan recalibration.
- FR-7.4 Weight logging: quick manual entry (or voice), any time; charted with 7-day moving average.

### FR-8: Reminders & Notifications (P0)
- FR-8.1 Web push (PWA installed to home screen, iOS 16.4+): workout-time reminder, meal-log nudges (only if a meal window passes unlogged), evening "log your day" catch-all, morning "your plan is ready".
- FR-8.2 All reminder types individually toggleable; quiet hours respected.
- FR-8.3 If PWA isn't installed, app shows a one-time guided "Add to Home Screen" walkthrough (Share → Add to Home Screen), since push is unavailable in a plain tab.

### FR-9: Settings & Data Control (P1)
- FR-9.1 Edit any onboarding answer; trigger profile re-analysis after edits.
- FR-9.2 Export all my data (JSON + photos zip). Delete my account & all data (hard delete, including photos).
- FR-9.3 AI usage meter: month-to-date API spend estimate visible to user (supports the ₹1,000 cap).
- FR-9.4 **Meal-photo auto-archive (confirmed):** meal photo originals are deleted after 90 days; extracted nutrition data is retained permanently. Body/progress photos are exempt (kept for monthly comparisons).

### FR-10: Multi-User Readiness (P2 — design now, build later)
- FR-10.1 All data keyed by user ID with row-level isolation from day one.
- FR-10.2 Invite flow (allow-list email add) and per-user AI budget caps — deferred to v2.

### Post-v1 backlog (priority order confirmed by client)
1. **Water tracking** via quick-tap / voice (P1).
2. **Grocery list generator** from the coming week's meal plan (P1).
3. **Periodic AI check-in chat** — free-form conversation with the coach about plateaus, motivation, travel weeks (P1).
4. **"What can I eat right now?"** — photograph the fridge/pantry, AI suggests a goal-compliant meal (P2).
5. **Streaks & gentle gamification** — adherence streaks only, no public competition (P2).

## 7. AI / LLM Design

- **Model:** Gemini **2.x Flash** family via Google AI Studio API — multimodal (text, image, audio in), strong price-performance; free tier may cover much of solo usage, paid usage well under cap. Model string is a config value — swappable without code change.
- **Single-model strategy:** the same model handles plan generation, photo analysis, and voice transcription+parsing (audio sent directly; no separate STT service or cost).
- **Context strategy:** Do **not** send full history each call. Maintain a compact, structured **user state document** (profile + targets + rolling 7-day actuals + adherence stats, ≤ ~2K tokens) regenerated nightly; each AI call gets: system prompt + state doc + the immediate task.
- **Cost controls (must-have):**
  - Client-side image downscale to ≤ 768 px before upload.
  - Hard daily cap on AI calls (config; e.g., 40/day) with friendly "AI limit reached, logged for processing tonight" fallback.
  - Nightly batch: one consolidated call generates next-day plan (vs. many small calls).
  - Monthly spend estimator surfaced in Settings (FR-9.3).
  - **Budget sanity check:** at Flash-class pricing (~$0.30/M input, ~$2.50/M output tokens), an aggressive 40 calls/day with images ≈ $3–6/month — comfortably inside ₹1,000 (~$12). Headroom exists even if prices or usage double.
- **Prompting requirements for dev team:**
  - All plan/log outputs must be **strict JSON** (define schemas: `DailyPlan`, `MealLog`, `WorkoutLog`, `WeeklySummary`) — use the model's structured-output mode; UI renders JSON, never raw prose, except chat/summaries.
  - System prompt encodes: safety rails (no extreme deficits — floor at safe calorie minimums; respect injuries from profile), Indian household portion units, tone (encouraging, non-judgmental, concise).
  - Calibration photo processed once at onboarding → derived hand measurements stored as text in the state doc (don't re-send the coin photo with every meal).
- **Failure handling:** every AI call has timeout + one retry; on failure, the previous day's plan carries forward and logs queue for the nightly batch. The app must never be unusable because the AI is down.
- **Disclaimer:** persistent, dismissible note that guidance is informational, not medical advice; shown prominently once during onboarding.

## 8. Recommended Tech Stack (all free tiers)

| Layer | Recommendation | Why |
|---|---|---|
| Frontend | **Next.js (React) PWA**, mobile-first | Single codebase, installable, service worker for push, huge ecosystem |
| Hosting | **Vercel** free tier | Zero-config Next.js deploys, HTTPS, generous solo-use limits |
| Auth | **Supabase Auth** (Google provider) | Free, managed OAuth, integrates with DB row-level security |
| Database | **Supabase Postgres** free tier | Relational fits logs/plans; RLS gives per-user isolation (FR-10.1) |
| File storage | **Supabase Storage** (private buckets, signed URLs) | Body/meal photos stay private (C4) |
| AI | **Gemini Flash** via Google AI Studio API | See §7 |
| Push | **Web Push API** (VAPID) + service worker; scheduling via **Supabase cron / Vercel cron** (free) | No third-party push service cost |
| Charts | Recharts or Chart.js | Free, simple |
| Voice capture | MediaRecorder API → audio blob → Gemini | No paid STT |

*Stack is a recommendation; dev team may substitute equivalents provided free-tier, privacy, and PWA requirements hold. Note Supabase free tier pauses after 7 days of inactivity — acceptable for v1 but add a keep-alive cron or document the wake delay.*

## 9. Non-Functional Requirements

- **NFR-1 Performance:** core screens interactive < 3 s on 4G; logging a meal (photo → confirmed) < 15 s end-to-end.
- **NFR-2 Cost:** infra ₹0/month; AI ≤ ₹1,000/month enforced per §7.
- **NFR-3 Privacy/Security:** all data private to the authenticated user; photos in private buckets with short-lived signed URLs; HTTPS everywhere; secrets server-side only (AI key never shipped to client); hard delete supported (FR-9.2).
- **NFR-4 Compatibility:** primary target iOS Chrome/Safari (WebKit, iOS 16.4+); should degrade gracefully on desktop Chrome and Android.
- **NFR-5 Reliability:** app remains usable read/log-only when AI is unavailable (queue + nightly batch); data loss is unacceptable — logs persist before any AI call is attempted.
- **NFR-6 Usability:** every daily logging action achievable in ≤ 3 taps or one voice sentence.

## 10. Release Plan

| Phase | Scope | Exit criteria |
|---|---|---|
| **M1 — Foundation** (wks 1–2) | Auth, allow-list, PWA shell, DB schema, photo upload to private storage | Natasha logs in on iPhone, installs PWA, uploads a photo |
| **M2 — Onboarding + first plan** (wks 3–4) | FR-2 wizard, calibration photo, AI baseline profile + 7-day plan | Completed onboarding yields a sensible, editable plan |
| **M3 — The loop** (wks 5–7) | FR-3, FR-4: daily plan view, photo/text meal logging, workout logging, adaptive next-day generation | 7 consecutive days of real use; plans visibly adapt to actuals |
| **M4 — Voice + sleep + push** (wks 8–9) | FR-5, FR-6, FR-8 | Voice log round-trip works; push reminders fire on installed PWA |
| **M5 — Progress + polish** (wks 10–11) | FR-7 dashboards, weekly/monthly AI summaries, FR-9 settings, cost meter | All P0 acceptance criteria pass; 2-week live trial begins |

## 11. Acceptance Criteria (P0 highlights)

1. Google sign-in works on iOS Chrome and inside installed PWA; non-allow-listed account is rejected.
2. Onboarding completes in ≤ 10 minutes; abandoning mid-way resumes at the same step.
3. Given a meal photo with hand in frame, the app returns dish identification + portion + calories within 15 s, and the user can correct any field.
4. Editing a workout log (e.g., 2 sets → 3) is reflected in the AI's next daily plan rationale.
5. A held voice note "I had two rotis and dal for lunch" produces a correct, confirmable meal log.
6. Push reminder fires at configured workout time on an installed PWA (iOS 16.4+).
7. Weekly view shows adherence %, weight trend, and an AI summary after 7 days of data.
8. Settings shows month-to-date AI spend estimate; daily AI call cap triggers the fallback message, not an error.
9. "Delete my data" removes all rows and photos; subsequent login restarts onboarding.

## 12. Risks & Mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | iOS web push proves unreliable / user doesn't install PWA | Reminders lost | Guided install flow (FR-8.3); email fallback as P1 if needed |
| R2 | Portion estimation accuracy disappoints | Trust in calorie data erodes | Set expectation (±20–30%) in UI; always allow one-tap correction; corrections feed back into context |
| R3 | AI cost overrun | Exceeds ₹1,000 cap | Daily call caps, image downscaling, nightly batching, visible spend meter |
| R4 | Free-tier limits hit (Supabase storage from photos) | Service degradation | Compress photos client-side; 90-day meal-photo auto-archive confirmed (FR-9.4) |
| R5 | Gemini API changes pricing/limits | Cost/feature risk | Model string configurable; prompt layer model-agnostic |
| R6 | Unsafe AI advice (extreme deficit, injury-aggravating exercise) | User harm | Hard safety rails in system prompt + server-side validation of calorie floor; injuries always in context; disclaimer |
| R7 | MediaRecorder/mic quirks in iOS Chrome | Voice feature degraded | Typed fallback everywhere (FR-5.3); test early in M1 spike |

## 13. Decision Log (resolved with client, 10 Jun 2026)

| # | Question | Decision |
|---|---|---|
| D1 | Onboarding additions (measurements, non-negotiables, strictness) | **Included as P0** — see FR-2.6 |
| D2 | P1 backlog priority | **Water → Grocery list → AI check-in chat**; fridge-photo and streaks remain P2 |
| D3 | Meal photo retention | **Auto-archive after 90 days**, keep extracted data — FR-9.4 |
| D4 | Language/units | **English with Indian household units** (katori/roti) — confirmed |
| D5 | Weekly AI summary delivery | **In-app only**, no push — FR-7.2 |

No open questions remain. New questions arising during build go through the PM and are appended here.

---
*End of document. Dev team: please review §7 (AI design) and §8 (stack) first and flag feasibility concerns before M1 kickoff.*
