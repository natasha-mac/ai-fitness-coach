import { describe, expect, it } from "vitest";
import {
  BaselineProfile,
  DailyPlan,
  WeekPlan,
  applyCalorieFloor,
  type BaselineProfileT,
} from "@/lib/ai/schemas";

const validBaseline: BaselineProfileT = {
  summary_plain:
    "You want steady fat loss while keeping your chai — totally doable. We'll train four days a week at home with dumbbells and keep meals familiar.",
  estimated_tdee_kcal: 1900,
  target_calories: 1550,
  macro_targets: { protein_g: 110, carbs_g: 150, fat_g: 50 },
  training_split: [
    "Lower body strength",
    "Rest",
    "Upper body strength",
    "Active recovery",
    "Full body strength",
    "Rest",
    "Rest",
  ],
  weekly_workout_days: 3,
  safety_notes: ["Avoiding deep squats due to knee history."],
  hand_calibration: {
    palm_width_cm: 7.4,
    hand_length_cm: 16.8,
    confidence: "medium",
    note: "Coin clearly visible beside palm.",
  },
};

const validDay = {
  date: "2026-06-11",
  workout: {
    kind: "workout",
    title: "Lower body strength",
    est_minutes: 40,
    exercises: [
      { name: "Goblet squat", sets: 3, reps: "10-12", rest_seconds: 90 },
      { name: "Glute bridge", sets: 3, reps: "15", rest_seconds: 60 },
    ],
  },
  meals: [
    {
      slot: "breakfast",
      dishes: [
        { name: "Poha", portion: "1.5 katori", calories: 280, protein_g: 6, carbs_g: 50, fat_g: 7 },
      ],
    },
    {
      slot: "lunch",
      dishes: [
        { name: "Roti", portion: "2 rotis", calories: 200, protein_g: 6, carbs_g: 36, fat_g: 4 },
        { name: "Dal", portion: "1 katori", calories: 150, protein_g: 9, carbs_g: 20, fat_g: 4 },
      ],
    },
  ],
  targets: { calories: 1550, protein_g: 110, carbs_g: 150, fat_g: 50 },
  rationale: "Lighter carbs tonight because tomorrow is a rest day.",
};

describe("AI output schemas (PRD §7 strict JSON)", () => {
  it("accepts a valid baseline profile", () => {
    expect(() => BaselineProfile.parse(validBaseline)).not.toThrow();
  });

  it("rejects a profile with a malformed training split", () => {
    expect(() =>
      BaselineProfile.parse({ ...validBaseline, training_split: ["Mon only"] })
    ).toThrow();
  });

  it("rejects nonsense hand measurements", () => {
    expect(() =>
      BaselineProfile.parse({
        ...validBaseline,
        hand_calibration: { ...validBaseline.hand_calibration, palm_width_cm: 40 },
      })
    ).toThrow();
  });

  it("accepts a valid daily plan and rejects a date in the wrong format", () => {
    expect(() => DailyPlan.parse(validDay)).not.toThrow();
    expect(() =>
      DailyPlan.parse({ ...validDay, date: "11/06/2026" })
    ).toThrow();
  });

  it("requires exactly 7 days in a week plan", () => {
    expect(() => WeekPlan.parse({ days: [validDay] })).toThrow();
    const week = Array.from({ length: 7 }, (_, i) => ({
      ...validDay,
      date: `2026-06-1${1 + i}`,
    }));
    expect(() => WeekPlan.parse({ days: week })).not.toThrow();
  });
});

describe("calorie floor (risk R6)", () => {
  it("clamps an unsafe target up to the floor and explains why", () => {
    const unsafe = { ...validBaseline, target_calories: 900 };
    const fixed = applyCalorieFloor(unsafe, "female");
    expect(fixed.target_calories).toBe(1200);
    expect(fixed.safety_notes.join(" ")).toMatch(/1200/);
  });

  it("uses the male floor for men", () => {
    const unsafe = { ...validBaseline, target_calories: 1300 };
    expect(applyCalorieFloor(unsafe, "male").target_calories).toBe(1500);
  });

  it("leaves safe targets untouched", () => {
    expect(applyCalorieFloor(validBaseline, "female").target_calories).toBe(1550);
  });
});
