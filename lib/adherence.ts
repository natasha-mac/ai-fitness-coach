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
  ai_status: string;
};

export type PlanRow = {
  plan_date: string;
  plan: DailyPlanT;
};

/**
 * Turns the last days of plans + logs into a compact plain-text digest the
 * nightly call reads (FR-3.2: plans informed by actuals + adherence trends).
 * Pure function — unit-testable without a database.
 */
export function digestActuals(plans: PlanRow[], logs: LogRow[]): string {
  const dates = [...new Set(plans.map((p) => p.plan_date))].sort();
  if (dates.length === 0) {
    return "No plan history yet.";
  }

  const lines: string[] = [];
  let workoutsPlanned = 0;
  let workoutsDone = 0;

  for (const date of dates) {
    const plan = plans.find((p) => p.plan_date === date)!.plan;
    const dayLogs = logs.filter((l) => l.log_date === date);
    const parts: string[] = [];

    const workoutLog = dayLogs.find((l) => l.type === "workout");
    if (plan.workout.kind === "workout") {
      workoutsPlanned++;
      if (workoutLog) {
        const w = workoutLog.payload as WorkoutLogPayload;
        const done = w.exercises.filter((e) => e.done);
        if (done.length > 0) workoutsDone++;
        const edits = done
          .filter((e) => `${e.sets} x ${e.reps}` !== e.prescribed)
          .map((e) => `${e.name} did ${e.sets}x${e.reps}${e.weight_kg ? ` @${e.weight_kg}kg` : ""} (planned ${e.prescribed})`);
        parts.push(
          `workout ${done.length}/${w.exercises.length} exercises done${edits.length ? `; edits: ${edits.join(", ")}` : ""}${w.note ? `; note: "${w.note}"` : ""}`
        );
      } else {
        parts.push(`planned "${plan.workout.title}" — not logged`);
      }
    } else if (workoutLog) {
      parts.push("did unplanned activity on a rest day");
    }

    const meals = dayLogs.filter((l) => l.type === "meal");
    if (meals.length > 0) {
      const eaten = meals.reduce(
        (sum, m) => sum + mealTotals((m.payload as MealLogPayload).items).calories,
        0
      );
      const offPlan = meals
        .map((m) => m.payload as MealLogPayload)
        .filter((m) => m.slot === "off_plan" || m.slot === "snack")
        .flatMap((m) => m.items.map((i) => i.name));
      parts.push(
        `ate ~${Math.round(eaten)} kcal across ${meals.length} logs (target ${Math.round(plan.targets.calories)})${offPlan.length ? `; off-plan: ${offPlan.slice(0, 4).join(", ")}` : ""}`
      );
    } else {
      parts.push("no meals logged");
    }

    const weight = dayLogs.find((l) => l.type === "weight");
    if (weight) {
      parts.push(`weight ${(weight.payload as { weight_kg: number }).weight_kg}kg`);
    }
    const sleep = dayLogs.find((l) => l.type === "sleep");
    if (sleep) {
      const s = sleep.payload as { hours?: number; quality?: number | null };
      parts.push(
        `slept ${s.hours ?? "?"}h${s.quality ? ` (quality ${s.quality}/5)` : ""}`
      );
    }
    const notes = dayLogs.filter((l) => l.type === "note" || l.type === "activity");
    for (const n of notes) {
      const text = (n.payload as { text?: string }).text;
      if (text) parts.push(`note: "${text}"`);
    }

    lines.push(`${date}: ${parts.join("; ")}`);
  }

  const pct =
    workoutsPlanned > 0
      ? Math.round((workoutsDone / workoutsPlanned) * 100)
      : 100;
  lines.push(
    `Workout adherence: ${workoutsDone}/${workoutsPlanned} planned sessions (${pct}%).`
  );
  return lines.join("\n");
}
