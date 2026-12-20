import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { config } from "@/lib/config";
import { todayInTz, daysBefore } from "@/lib/dates";
import { computeCycle, cycleCoachingNote } from "@/lib/cycle";
import { digestActuals } from "@/lib/adherence";
import {
  AiUnavailableError,
  generateJson,
  type GeminiPart,
} from "@/lib/ai/gemini";
import {
  SYSTEM_PROMPT,
  buildMealPhotoPrompt,
  buildMealTextPrompt,
  buildNightlyPlanPrompt,
  buildStateDoc,
} from "@/lib/ai/prompts";
import {
  DailyPlan,
  MealLogResult,
  dailyPlanResponseSchema,
  mealLogResponseSchema,
  type BaselineProfileT,
} from "@/lib/ai/schemas";
import type { MealLogPayload } from "@/lib/logs";
import type { OnboardingPayload } from "@/lib/onboarding";
import { PHOTOS_BUCKET } from "@/lib/photos";

export const maxDuration = 300;

const PENDING_LOGS_PER_RUN = 10;

export async function POST(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("x-cron-secret") !== process.env.CRON_SECRET
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: users } = await admin
    .from("profiles")
    .select("user_id, timezone, onboarding, cycle_tracking")
    .eq("onboarding_step", "done");

  const results: Record<string, string> = {};
  for (const u of users ?? []) {
    try {
      results[u.user_id] = await runForUser(admin, u);
    } catch (err) {
      console.error("[cron/nightly]", u.user_id, err);
      results[u.user_id] = "error";
    }
  }

  const archived = await archiveOldMealPhotos(admin);
  return NextResponse.json({ ran: results, archived });
}

/**
 * Deletes meal-photo originals past their archive date (FR-9.4). The log's
 * extracted nutrition stays forever; only the image file is removed. Body /
 * progress photos have no archive_after and are exempt.
 */
async function archiveOldMealPhotos(admin: SupabaseClient): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const { data: due } = await admin
    .from("photos")
    .select("id, storage_path")
    .eq("kind", "meal")
    .is("archived_at", null)
    .lte("archive_after", today)
    .limit(200);
  if (!due?.length) return 0;

  const { error: removeErr } = await admin.storage
    .from(PHOTOS_BUCKET)
    .remove(due.map((p) => p.storage_path));
  if (removeErr) {
    // Leave archived_at null so tonight's failures retry tomorrow — otherwise
    // the files would linger in storage forever while looking archived.
    console.error("[cron/nightly] photo archive", removeErr);
    return 0;
  }
  await admin
    .from("photos")
    .update({ archived_at: new Date().toISOString() })
    .in("id", due.map((p) => p.id));
  return due.length;
}

async function runForUser(
  admin: SupabaseClient,
  u: {
    user_id: string;
    timezone: string;
    onboarding: unknown;
    cycle_tracking?: boolean;
  }
): Promise<string> {
  const tz = u.timezone || "Asia/Kolkata";
  const today = todayInTz(tz);
  const userId = u.user_id;

  await processPendingLogs(admin, userId, tz);

  // Rolling 7-day window of plans + logs → adherence digest.
  const since = new Date(Date.now() - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const { data: plans } = await admin
    .from("daily_plans")
    .select("plan_date, plan")
    .eq("user_id", userId)
    .gte("plan_date", since)
    .lte("plan_date", today)
    .order("plan_date");
  const { data: logs } = await admin
    .from("logs")
    .select("log_date, type, payload, ai_status")
    .eq("user_id", userId)
    .gte("log_date", since);
  let digest = digestActuals(
    (plans ?? []) as never,
    (logs ?? []) as never
  );

  // Cycle-aware coaching (opt-in): fold tomorrow's phase into the context the
  // plan reads, so training/nutrition adapt to the cycle.
  const tomorrowDate = new Date(
    new Date(`${today}T00:00:00Z`).getTime() + 86_400_000
  )
    .toISOString()
    .slice(0, 10);
  if (u.cycle_tracking) {
    const { data: periodLogs } = await admin
      .from("logs")
      .select("log_date, payload")
      .eq("user_id", userId)
      .eq("type", "period")
      .gte("log_date", daysBefore(today, 120));
    const startDates = (periodLogs ?? [])
      .filter((l) => (l.payload as { event?: string }).event === "start")
      .map((l) => l.log_date);
    const stats = computeCycle(startDates, tomorrowDate);
    if (stats.phase) {
      digest += `\nCYCLE: day ${stats.cycleDay} (~${stats.avgLengthDays}-day cycle). ${cycleCoachingNote(stats.phase)}`;
    }
  }

  // Regenerate the compact state doc (PRD §7).
  const onboarding = u.onboarding as OnboardingPayload & {
    baseline?: BaselineProfileT;
  };
  if (onboarding?.baseline) {
    await admin.from("user_state").upsert(
      {
        user_id: userId,
        state_doc:
          buildStateDoc(onboarding, onboarding.baseline) +
          `\nRECENT ACTUALS:\n${digest}`,
      },
      { onConflict: "user_id" }
    );
  }

  // Tomorrow's plan (FR-3.2) — idempotent if it already exists.
  const tomorrow = new Date(
    new Date(`${today}T00:00:00Z`).getTime() + 86_400_000
  )
    .toISOString()
    .slice(0, 10);
  const { data: existing } = await admin
    .from("daily_plans")
    .select("id")
    .eq("user_id", userId)
    .eq("plan_date", tomorrow)
    .maybeSingle();
  if (existing) {
    return "already_planned";
  }

  const { data: state } = await admin
    .from("user_state")
    .select("state_doc")
    .eq("user_id", userId)
    .single();
  const weekday = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(`${tomorrow}T12:00:00Z`));

  try {
    const raw = await generateJson({
      supabase: admin,
      userId,
      purpose: "nightly_plan",
      system: SYSTEM_PROMPT,
      parts: [
        {
          text: buildNightlyPlanPrompt({
            stateDoc: state?.state_doc ?? "",
            actualsDigest: digest,
            date: tomorrow,
            weekday,
          }),
        },
      ],
      responseSchema: dailyPlanResponseSchema,
      maxOutputTokens: 16384,
      thinkingBudget: 1024,
      temperature: 0.7,
    });
    const plan = DailyPlan.parse({ ...(raw as object), date: tomorrow });
    await admin.from("daily_plans").insert({
      user_id: userId,
      plan_date: tomorrow,
      plan,
      rationale: plan.rationale,
      status: "active",
      model: config.ai.model,
    });
    return "planned";
  } catch (err) {
    // PRD §7 failure handling: carry the previous plan forward — the user
    // always wakes up to a plan.
    if (!(err instanceof AiUnavailableError) && !(err instanceof Error)) {
      throw err;
    }
    const { data: todayPlan } = await admin
      .from("daily_plans")
      .select("plan")
      .eq("user_id", userId)
      .eq("plan_date", today)
      .maybeSingle();
    if (!todayPlan) {
      return "no_plan_to_carry";
    }
    const carried = {
      ...(todayPlan.plan as object),
      date: tomorrow,
      rationale:
        "I couldn't build a fresh plan overnight, so today mirrors yesterday — log as usual and I'll catch up tonight.",
    };
    await admin.from("daily_plans").insert({
      user_id: userId,
      plan_date: tomorrow,
      plan: carried,
      rationale: (carried as { rationale: string }).rationale,
      status: "carried_forward",
      model: config.ai.model,
    });
    return "carried_forward";
  }
}

async function processPendingLogs(
  admin: SupabaseClient,
  userId: string,
  tz: string
) {
  const { data: pending } = await admin
    .from("logs")
    .select("id, type, payload, photo_id, log_date")
    .eq("user_id", userId)
    .eq("ai_status", "pending")
    .eq("type", "meal")
    .limit(PENDING_LOGS_PER_RUN);
  if (!pending?.length) {
    return;
  }

  const { data: state } = await admin
    .from("user_state")
    .select("state_doc")
    .eq("user_id", userId)
    .single();
  const stateDoc = state?.state_doc ?? "";
  const today = todayInTz(tz);
  const localTime = new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  for (const log of pending) {
    try {
      const payload = log.payload as MealLogPayload;
      const ctx = {
        localTime,
        forDate: log.log_date,
        isBackdated: log.log_date !== today,
      };
      const parts: GeminiPart[] = [];
      if (log.photo_id) {
        const { data: photo } = await admin
          .from("photos")
          .select("storage_path")
          .eq("id", log.photo_id)
          .single();
        if (!photo) continue;
        const { data: blob } = await admin.storage
          .from(PHOTOS_BUCKET)
          .download(photo.storage_path);
        if (!blob) continue;
        parts.push(
          { text: buildMealPhotoPrompt(stateDoc, ctx) },
          {
            inlineData: {
              mimeType: "image/jpeg",
              data: Buffer.from(await blob.arrayBuffer()).toString("base64"),
            },
          }
        );
      } else if (payload.raw_text) {
        parts.push({
          text: buildMealTextPrompt(stateDoc, payload.raw_text, ctx),
        });
      } else {
        continue;
      }

      const raw = await generateJson({
        supabase: admin,
        userId,
        purpose: "meal_batch",
        system: SYSTEM_PROMPT,
        parts,
        responseSchema: mealLogResponseSchema,
        maxOutputTokens: 2048,
      });
      const result = MealLogResult.parse(raw);
      await admin
        .from("logs")
        .update({
          payload: {
            ...payload,
            slot: result.slot,
            items: result.items,
            question: result.question || undefined,
            confirmed: false,
          },
          ai_status: "processed",
        })
        .eq("id", log.id);
    } catch (err) {
      console.error("[cron/nightly] pending log", log.id, err);
      // Leave it pending; cap errors will clear by tomorrow.
    }
  }
}
