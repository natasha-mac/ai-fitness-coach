import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayInTz } from "@/lib/dates";
import {
  dueReminders,
  inQuietHours,
  toMinutes,
  type ReminderPrefs,
} from "@/lib/reminders";
import { sendPush, type PushSub } from "@/lib/webpush";
import type { MealLogPayload } from "@/lib/logs";

export const maxDuration = 120;

/**
 * Runs every ~30 min via pg_cron. For each user it computes their local time,
 * decides which reminders are due, and sends each kind at most once per day
 * (idempotency via reminders_sent). Quiet hours + per-type toggles respected.
 */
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
    .select("user_id, timezone")
    .eq("onboarding_step", "done");

  let sent = 0;
  for (const u of users ?? []) {
    const tz = u.timezone || "Asia/Kolkata";
    const userId = u.user_id;

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("endpoint, keys")
      .eq("user_id", userId);
    if (!subs?.length) continue;

    const { data: prefsRow } = await admin
      .from("reminder_prefs")
      .select("prefs, quiet_start, quiet_end, workout_time")
      .eq("user_id", userId)
      .maybeSingle();
    const prefs = (prefsRow?.prefs as ReminderPrefs) ?? {
      morning_plan: true,
      workout: true,
      meal_nudge: true,
      evening: true,
    };

    const nowMin = localMinutes(tz);
    const quietStartMin = toMinutes(prefsRow?.quiet_start ?? "22:00");
    const quietEndMin = toMinutes(prefsRow?.quiet_end ?? "07:00");
    if (inQuietHours(nowMin, quietStartMin, quietEndMin)) continue;

    const today = todayInTz(tz);
    const { data: plan } = await admin
      .from("daily_plans")
      .select("id")
      .eq("user_id", userId)
      .eq("plan_date", today)
      .maybeSingle();
    const { data: logs } = await admin
      .from("logs")
      .select("type, payload")
      .eq("user_id", userId)
      .eq("log_date", today);
    const loggedSlots = new Set(
      (logs ?? [])
        .filter((l) => l.type === "meal")
        .map((l) => (l.payload as MealLogPayload).slot?.toLowerCase())
        .filter(Boolean)
    );

    const due = dueReminders({
      nowMin,
      prefs,
      quietStartMin,
      quietEndMin,
      wakeMin: 7 * 60,
      workoutMin: prefsRow?.workout_time
        ? toMinutes(prefsRow.workout_time)
        : null,
      planReady: Boolean(plan),
      loggedSlots,
      anyLogToday: (logs ?? []).length > 0,
    });

    for (const reminder of due) {
      // Claim this (kind, day) — only the first claimant sends.
      const { error: claimErr } = await admin
        .from("reminders_sent")
        .insert({ user_id: userId, kind: reminder.kind, sent_on: today });
      if (claimErr) continue; // unique violation → already sent today

      for (const sub of subs) {
        const result = await sendPush(sub as PushSub, {
          title: reminder.title,
          body: reminder.body,
          url: "/today",
        });
        if (result === "ok") sent++;
        if (result === "gone") {
          await admin
            .from("push_subscriptions")
            .delete()
            .eq("endpoint", sub.endpoint);
        }
      }
    }
  }

  return NextResponse.json({ sent });
}

function localMinutes(tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
  return toMinutes(parts);
}
