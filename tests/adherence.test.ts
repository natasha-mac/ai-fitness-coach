import { describe, expect, it } from "vitest";
import { digestActuals, type LogRow, type PlanRow } from "@/lib/adherence";
import { mealTotals } from "@/lib/logs";
import { MealLogResult } from "@/lib/ai/schemas";

const plan = (date: string, kind: "workout" | "rest" = "workout"): PlanRow => ({
  plan_date: date,
  plan: {
    date,
    workout: {
      kind,
      title: kind === "rest" ? "Rest day" : "Upper body",
      est_minutes: kind === "rest" ? 0 : 40,
      exercises:
        kind === "rest"
          ? []
          : [{ name: "Push-up", sets: 3, reps: "10", rest_seconds: 60 }],
    },
    meals: [
      {
        slot: "lunch",
        dishes: [
          { name: "Dal", portion: "1 katori", calories: 150, protein_g: 9, carbs_g: 20, fat_g: 4 },
        ],
      },
      {
        slot: "dinner",
        dishes: [
          { name: "Roti", portion: "2 rotis", calories: 200, protein_g: 6, carbs_g: 36, fat_g: 4 },
        ],
      },
    ],
    targets: { calories: 1500, protein_g: 100, carbs_g: 150, fat_g: 50 },
    rationale: "r",
  },
});

const workoutLog = (date: string, done: boolean, note?: string): LogRow => ({
  log_date: date,
  type: "workout",
  ai_status: "none",
  payload: {
    title: "Upper body",
    exercises: [
      {
        name: "Push-up",
        prescribed: "3 x 10",
        done,
        sets: done ? 4 : 3,
        reps: "10",
        weight_kg: null,
      },
    ],
    note,
  },
});

const mealLog = (date: string, calories: number): LogRow => ({
  log_date: date,
  type: "meal",
  ai_status: "processed",
  payload: {
    slot: "lunch",
    items: [
      { name: "Dal", portion: "1 katori", calories, protein_g: 9, carbs_g: 20, fat_g: 4 },
    ],
  },
});

describe("digestActuals (the AI's view of the week, FR-3.2)", () => {
  it("reports adherence, edits, calories and notes", () => {
    const digest = digestActuals(
      [plan("2026-06-09"), plan("2026-06-10")],
      [
        workoutLog("2026-06-09", true, "shoulder hurt on press"),
        mealLog("2026-06-09", 700),
      ]
    );
    expect(digest).toContain("did 4x10 (planned 3 x 10)");
    expect(digest).toContain('"shoulder hurt on press"');
    expect(digest).toContain("~700 kcal");
    expect(digest).toContain("2026-06-10: planned \"Upper body\" — not logged");
    expect(digest).toContain("1/2 planned sessions (50%)");
  });

  it("handles a fully unlogged week without crashing", () => {
    const digest = digestActuals([plan("2026-06-09", "rest")], []);
    expect(digest).toContain("no meals logged");
    expect(digest).toContain("100%");
  });

  it("returns a stub with no history", () => {
    expect(digestActuals([], [])).toBe("No plan history yet.");
  });
});

describe("meal helpers", () => {
  it("totals items", () => {
    const t = mealTotals([
      { name: "a", portion: "1", calories: 100, protein_g: 5, carbs_g: 10, fat_g: 2 },
      { name: "b", portion: "1", calories: 50, protein_g: 2, carbs_g: 5, fat_g: 1 },
    ]);
    expect(t).toEqual({ calories: 150, protein_g: 7, carbs_g: 15, fat_g: 3 });
  });

  it("MealLogResult enforces at-most-one-question contract shape", () => {
    expect(() =>
      MealLogResult.parse({
        items: [
          { name: "Dal", portion: "1 katori", calories: 150, protein_g: 9, carbs_g: 20, fat_g: 4 },
        ],
        slot: "lunch",
        confidence: "medium",
        question: "Is that paneer or tofu?",
        hand_detected: true,
      })
    ).not.toThrow();
    expect(() =>
      MealLogResult.parse({ items: [], slot: "lunch", confidence: "high", question: "", hand_detected: false })
    ).toThrow();
  });
});
