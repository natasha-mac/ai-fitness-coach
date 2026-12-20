import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { todayInTz, daysBefore } from "@/lib/dates";
import { computeCycle, type PeriodEventPayload } from "@/lib/cycle";
import { computeStreaks, streakChip } from "@/lib/streaks";
import { dayXp, totalXp, type XpLog } from "@/lib/xp";
import type { DailyPlanT } from "@/lib/ai/schemas";
import type { MealLogPayload, WorkoutLogPayload } from "@/lib/logs";
import TodayView from "@/components/TodayView";
import DayStripNav from "@/components/DayStrip";

export const dynamic = "force-dynamic";

const NAV_DAYS = 7;

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { date: dateParam } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone, cycle_tracking")
    .eq("user_id", user!.id)
    .single();
  const tz = profile?.timezone || "Asia/Kolkata";
  const today = todayInTz(tz);
  const cycleEnabled = Boolean(profile?.cycle_tracking);

  // The day being viewed — today, or a recent past day for catch-up.
  const floor = daysBefore(today, NAV_DAYS - 1);
  const date =
    dateParam &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateParam) &&
    dateParam >= floor &&
    dateParam < today
      ? dateParam
      : today;
  const isToday = date === today;

  const stripDates = Array.from({ length: NAV_DAYS }, (_, i) =>
    daysBefore(today, NAV_DAYS - 1 - i)
  );

  // One query feeds the catch-up dots, the streak, and the lifetime XP/level.
  const { data: recentLogs } = await supabase
    .from("logs")
    .select("log_date, type, payload")
    .eq("user_id", user!.id)
    .gte("log_date", daysBefore(today, 399));
  const allLogDates = (recentLogs ?? []).map((l) => l.log_date);
  const loggedDates = new Set(allLogDates);
  const emptyDates = stripDates.filter((d) => !loggedDates.has(d));
  const streak = computeStreaks(allLogDates, today);
  // Lifetime XP earned before today — today's XP is added live on the client.
  const xpBeforeToday = totalXp(
    (recentLogs ?? []).filter((l) => l.log_date < today) as (XpLog & {
      log_date: string;
    })[]
  );

  const { data: planRow } = await supabase
    .from("daily_plans")
    .select("plan, rationale, status")
    .eq("user_id", user!.id)
    .eq("plan_date", date)
    .single();

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "numeric",
      hour12: false,
    }).format(new Date())
  );
  const heading = isToday
    ? hour < 12
      ? "Good morning!"
      : hour < 17
        ? "Good afternoon!"
        : "Good evening!"
    : new Intl.DateTimeFormat("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${date}T12:00:00Z`));

  if (!planRow) {
    return (
      <div className="flex flex-col gap-4">
        <DayStripNav
          dates={stripDates}
          selected={date}
          today={today}
          emptyDates={emptyDates}
        />
        <h1 className="text-2xl font-semibold">{heading}</h1>
        <div className="rounded-2xl bg-card p-5 shadow-sm">
          <p className="font-medium">
            {isToday ? "No plan for today yet" : "No plan existed for this day"}
          </p>
          <p className="mt-2 text-sm text-muted">
            {isToday
              ? "Tomorrow's plan is generated each night. If you just finished onboarding, your first week should already be here — try refreshing in a minute."
              : "You can still log what you ate and did — it all feeds your coach."}
          </p>
        </div>
        <Link
          href={isToday ? "/log" : `/log?date=${date}`}
          className="min-h-13 rounded-2xl bg-brand text-center font-medium leading-[3.25rem] text-white shadow-sm active:scale-[0.98]"
        >
          Log something for this day
        </Link>
      </div>
    );
  }

  const { data: logRows } = await supabase
    .from("logs")
    .select("id, type, payload, ai_status")
    .eq("user_id", user!.id)
    .eq("log_date", date);

  const workoutLog = logRows?.find((l) => l.type === "workout") ?? null;
  const mealLogs = (logRows ?? []).filter((l) => l.type === "meal");
  const waterGlasses = (logRows ?? [])
    .filter((l) => l.type === "water")
    .reduce((sum, l) => sum + ((l.payload as { glasses?: number }).glasses ?? 0), 0);
  // XP from today's actions logged elsewhere (sleep/weight/activity); the
  // meal/workout/water parts are recomputed live inside TodayView.
  const otherTodayXp = dayXp(
    (logRows ?? []).filter((l) =>
      ["sleep", "weight", "activity"].includes(l.type)
    ) as XpLog[]
  );

  // Cycle stats (opt-in) — only shown on the real today.
  let cycle = null;
  if (cycleEnabled && isToday) {
    const { data: periodLogs } = await supabase
      .from("logs")
      .select("log_date, payload")
      .eq("user_id", user!.id)
      .eq("type", "period")
      .gte("log_date", daysBefore(today, 120));
    const startDates = (periodLogs ?? [])
      .filter((l) => (l.payload as PeriodEventPayload).event === "start")
      .map((l) => l.log_date);
    cycle = computeCycle(startDates, today);
  }

  return (
    <div className="flex flex-col gap-4">
      <DayStripNav
        dates={stripDates}
        selected={date}
        today={today}
        emptyDates={emptyDates}
      />
      <TodayView
        heading={heading}
        streakChip={isToday ? streakChip(streak) : ""}
        date={date}
        isToday={isToday}
        plan={planRow.plan as DailyPlanT}
        planStatus={planRow.status}
        initialWorkoutLog={
          workoutLog as { id: string; payload: WorkoutLogPayload } | null
        }
        initialMealLogs={
          mealLogs as unknown as { id: string; payload: MealLogPayload }[]
        }
        initialWaterGlasses={waterGlasses}
        cycle={cycle}
        userId={user!.id}
        xpBeforeToday={xpBeforeToday}
        otherTodayXp={otherTodayXp}
      />
    </div>
  );
}
