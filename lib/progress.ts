import type { DailyPlanT } from "@/lib/ai/schemas";
import {
  mealTotals,
  type MealLogPayload,
  type WorkoutLogPayload,
} from "@/lib/logs";

export type LogRow = {
  log_date: string;
  type: string;
  payload: unknown;
};

export type PlanRow = { plan_date: string; plan: DailyPlanT };

/** Weight points with a trailing 7-day moving average (FR-7.4). */
export function weightSeries(
  logs: LogRow[]
): { date: string; kg: number; avg: number }[] {
  const points = logs
    .filter((l) => l.type === "weight")
    .map((l) => ({
      date: l.log_date,
      kg: (l.payload as { weight_kg: number }).weight_kg,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return points.map((p, i) => {
    const window = points.slice(Math.max(0, i - 6), i + 1);
    const avg =
      window.reduce((sum, w) => sum + w.kg, 0) / window.length;
    return { date: p.date, kg: p.kg, avg: Math.round(avg * 10) / 10 };
  });
}

/** Calories consumed per day vs. that day's target. */
export function calorieSeries(
  plans: PlanRow[],
  logs: LogRow[]
): { date: string; eaten: number; target: number }[] {
  const dates = [...new Set(plans.map((p) => p.plan_date))].sort();
  return dates.map((date) => {
    const target = plans.find((p) => p.plan_date === date)?.plan.targets.calories ?? 0;
    const eaten = logs
      .filter((l) => l.type === "meal" && l.log_date === date)
      .reduce(
        (sum, l) => sum + mealTotals((l.payload as MealLogPayload).items ?? []).calories,
        0
      );
    return { date, eaten: Math.round(eaten), target: Math.round(target) };
  });
}

export type Adherence = {
  workoutsPlanned: number;
  workoutsDone: number;
  workoutPct: number;
  daysWithMeals: number;
  totalDays: number;
  mealPct: number;
};

/** Adherence over the window (FR-7.2). */
export function adherence(plans: PlanRow[], logs: LogRow[]): Adherence {
  const dates = [...new Set(plans.map((p) => p.plan_date))];
  let workoutsPlanned = 0;
  let workoutsDone = 0;
  let daysWithMeals = 0;

  for (const date of dates) {
    const plan = plans.find((p) => p.plan_date === date)!.plan;
    if (plan.workout.kind === "workout") {
      workoutsPlanned++;
      const wl = logs.find((l) => l.type === "workout" && l.log_date === date);
      if (
        wl &&
        (wl.payload as WorkoutLogPayload).exercises?.some((e) => e.done)
      ) {
        workoutsDone++;
      }
    }
    if (logs.some((l) => l.type === "meal" && l.log_date === date)) {
      daysWithMeals++;
    }
  }

  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
  return {
    workoutsPlanned,
    workoutsDone,
    workoutPct: pct(workoutsDone, workoutsPlanned),
    daysWithMeals,
    totalDays: dates.length,
    mealPct: pct(daysWithMeals, dates.length),
  };
}

/** Average sleep hours over logged nights (FR-7.2). */
export function averageSleep(logs: LogRow[]): number | null {
  const nights = logs
    .filter((l) => l.type === "sleep")
    .map((l) => (l.payload as { hours?: number }).hours)
    .filter((h): h is number => typeof h === "number");
  if (nights.length === 0) return null;
  return Math.round((nights.reduce((s, h) => s + h, 0) / nights.length) * 10) / 10;
}

/** Net weight change across the window, if at least two weigh-ins exist. */
export function weightChange(logs: LogRow[]): number | null {
  const s = weightSeries(logs);
  if (s.length < 2) return null;
  return Math.round((s[s.length - 1].avg - s[0].avg) * 10) / 10;
}
