import { describe, expect, it } from "vitest";
import {
  adherence,
  averageSleep,
  calorieSeries,
  weightChange,
  weightSeries,
  type LogRow,
  type PlanRow,
} from "@/lib/progress";
import { daysBefore, monthStart, weekStart } from "@/lib/dates";

const weightLog = (date: string, kg: number): LogRow => ({
  log_date: date,
  type: "weight",
  payload: { weight_kg: kg },
});

const plan = (date: string, kind: "workout" | "rest", target = 1500): PlanRow => ({
  plan_date: date,
  plan: {
    date,
    workout: { kind, title: "x", est_minutes: kind === "rest" ? 0 : 40, exercises: [] },
    meals: [],
    targets: { calories: target, protein_g: 100, carbs_g: 150, fat_g: 50 },
    rationale: "r",
  },
});

const mealLog = (date: string, cal: number): LogRow => ({
  log_date: date,
  type: "meal",
  payload: {
    slot: "lunch",
    items: [{ name: "x", portion: "1", calories: cal, protein_g: 0, carbs_g: 0, fat_g: 0 }],
  },
});

describe("weightSeries (FR-7.4 moving average)", () => {
  it("computes a trailing average and sorts by date", () => {
    const s = weightSeries([
      weightLog("2026-06-03", 62),
      weightLog("2026-06-01", 60),
      weightLog("2026-06-02", 64),
    ]);
    expect(s.map((p) => p.date)).toEqual(["2026-06-01", "2026-06-02", "2026-06-03"]);
    expect(s[0].avg).toBe(60);
    expect(s[1].avg).toBe(62); // (60+64)/2
    expect(s[2].avg).toBe(62); // (60+64+62)/3
  });
});

describe("adherence (FR-7.2)", () => {
  it("counts done workouts and meal-logged days", () => {
    const plans = [plan("2026-06-01", "workout"), plan("2026-06-02", "rest"), plan("2026-06-03", "workout")];
    const logs: LogRow[] = [
      { log_date: "2026-06-01", type: "workout", payload: { title: "x", exercises: [{ name: "a", prescribed: "3x10", done: true, sets: 3, reps: "10", weight_kg: null }] } },
      mealLog("2026-06-01", 500),
      mealLog("2026-06-03", 600),
    ];
    const a = adherence(plans, logs);
    expect(a.workoutsPlanned).toBe(2);
    expect(a.workoutsDone).toBe(1);
    expect(a.workoutPct).toBe(50);
    expect(a.daysWithMeals).toBe(2);
    expect(a.totalDays).toBe(3);
  });

  it("is safe with no plans", () => {
    expect(adherence([], []).workoutPct).toBe(0);
  });
});

describe("averageSleep / weightChange / calorieSeries", () => {
  it("averages sleep hours", () => {
    expect(
      averageSleep([
        { log_date: "2026-06-01", type: "sleep", payload: { hours: 7 } },
        { log_date: "2026-06-02", type: "sleep", payload: { hours: 8 } },
      ])
    ).toBe(7.5);
    expect(averageSleep([])).toBeNull();
  });

  it("reports weight change along the smoothed trend line", () => {
    // Trend uses the moving average: start 62, end (62+61)/2 = 61.5 → -0.5.
    expect(
      weightChange([weightLog("2026-06-01", 62), weightLog("2026-06-08", 61)])
    ).toBe(-0.5);
    expect(weightChange([weightLog("2026-06-01", 62)])).toBeNull();
  });

  it("sums calories eaten per day against target", () => {
    const series = calorieSeries(
      [plan("2026-06-01", "rest", 1500)],
      [mealLog("2026-06-01", 400), mealLog("2026-06-01", 350)]
    );
    expect(series).toEqual([{ date: "2026-06-01", eaten: 750, target: 1500 }]);
  });
});

describe("date helpers", () => {
  it("daysBefore crosses month boundaries", () => {
    expect(daysBefore("2026-07-03", 7)).toBe("2026-06-26");
  });
  it("weekStart returns the Monday", () => {
    expect(weekStart("2026-06-17")).toBe("2026-06-15"); // Wed → Mon
    expect(weekStart("2026-06-15")).toBe("2026-06-15");
  });
  it("monthStart returns the first", () => {
    expect(monthStart("2026-06-17")).toBe("2026-06-01");
  });
});
