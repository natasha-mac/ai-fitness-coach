import { describe, expect, it } from "vitest";
import { estimateCostInr } from "@/lib/ai/cost";
import { config } from "@/lib/config";

describe("AI cost estimator (FR-9.3 spend meter)", () => {
  it("matches hand-computed cost for a typical call", () => {
    // 10k input + 2k output at $0.30/$2.50 per MTok, ₹90/$.
    const inr = estimateCostInr(10_000, 2_000);
    const expected = ((10_000 / 1e6) * 0.3 + (2_000 / 1e6) * 2.5) * 90;
    expect(inr).toBeCloseTo(expected, 3);
  });

  it("an aggressive month at the call cap stays well within the ₹1,000 budget", () => {
    // Per day at the 40-call cap: one big nightly batch (state doc + full
    // next-day plan) plus 39 small calls (meal photos, voice parses).
    // The spend meter (FR-9.3) is the backstop if usage ever drifts heavier.
    const nightlyBatch = estimateCostInr(10_000, 6_000);
    const smallCall = estimateCostInr(2_000, 500);
    const monthly = 30 * (nightlyBatch + 39 * smallCall);
    expect(monthly).toBeLessThan(config.ai.monthlyBudgetInr * 0.5);
  });

  it("is zero for zero tokens", () => {
    expect(estimateCostInr(0, 0)).toBe(0);
  });
});
