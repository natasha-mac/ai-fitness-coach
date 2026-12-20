import { describe, expect, it } from "vitest";
import {
  SYSTEM_PROMPT,
  buildProfilePrompt,
  buildStateDoc,
  buildWeekPlanPrompt,
} from "@/lib/ai/prompts";
import { emptyPayload, type OnboardingPayload } from "@/lib/onboarding";
import type { BaselineProfileT } from "@/lib/ai/schemas";

const payload: OnboardingPayload = {
  ...emptyPayload,
  basics: {
    ...emptyPayload.basics,
    height_cm: 160,
    weight_kg: 62,
    age: 26,
    sex: "female",
    injuries: "left knee clicks on deep squats",
  },
  goals: {
    ...emptyPayload.goals,
    primary_goal: "fat_loss",
    non_negotiables: "chai with sugar twice a day",
    strictness: "flexible",
    motivation: "wedding in November",
  },
  food: { ...emptyPayload.food, dietary_pattern: "vegetarian", allergies: "peanuts", meals_per_day: 3 },
};

const baseline: BaselineProfileT = {
  summary_plain: "x".repeat(50),
  estimated_tdee_kcal: 1900,
  target_calories: 1500,
  macro_targets: { protein_g: 100, carbs_g: 150, fat_g: 50 },
  training_split: ["A", "Rest", "B", "Rest", "C", "Rest", "Rest"],
  weekly_workout_days: 3,
  safety_notes: [],
  hand_calibration: { palm_width_cm: 7, hand_length_cm: 17, confidence: "high", note: "" },
};

describe("prompt construction (PRD §7 requirements)", () => {
  it("system prompt encodes the safety rails and Indian units", () => {
    expect(SYSTEM_PROMPT).toMatch(/1200 kcal/);
    expect(SYSTEM_PROMPT).toMatch(/non-negotiable/i);
    expect(SYSTEM_PROMPT).toMatch(/katori/);
    expect(SYSTEM_PROMPT).toMatch(/not medical advice/i);
  });

  it("profile prompt carries the coin constant and the user's injuries", () => {
    const p = buildProfilePrompt(payload, ["body_front", "calibration"]);
    expect(p).toContain("21.93");
    expect(p).toContain("left knee clicks");
  });

  it("week plan prompt pins exact dates and respects corrections", () => {
    const dates = ["2026-06-11", "2026-06-12", "2026-06-13", "2026-06-14", "2026-06-15", "2026-06-16", "2026-06-17"];
    const p = buildWeekPlanPrompt({ payload, baseline, dates, corrections: "no oats please" });
    expect(p).toContain("2026-06-11, 2026-06-12");
    expect(p).toContain("no oats please");
    expect(p).toMatch(/override/i);
  });

  it("state doc is compact and carries the load-bearing facts", () => {
    const doc = buildStateDoc(payload, baseline);
    expect(doc).toContain("chai with sugar");
    expect(doc).toContain("peanuts");
    expect(doc).toContain("knee");
    expect(doc).toContain("palm 7cm");
    // ≤ ~2K tokens (PRD §7); ~4 chars/token leaves big headroom at 4000 chars.
    expect(doc.length).toBeLessThan(4000);
  });
});
