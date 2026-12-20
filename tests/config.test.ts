import { describe, expect, it } from "vitest";
import { config } from "@/lib/config";

describe("config (PRD hard constraints)", () => {
  it("pins the ₹1 coin diameter for portion calibration (FR-2.5)", () => {
    expect(config.calibration.coinDiameterMm).toBe(21.93);
  });

  it("caps daily AI calls (PRD §7 cost control)", () => {
    expect(config.ai.dailyCallCap).toBeGreaterThan(0);
    expect(config.ai.dailyCallCap).toBeLessThanOrEqual(100);
  });

  it("keeps the monthly AI budget at the ₹1,000 ceiling", () => {
    expect(config.ai.monthlyBudgetInr).toBe(1000);
  });

  it("archives meal photos after 90 days (FR-9.4)", () => {
    expect(config.retention.mealPhotoArchiveDays).toBe(90);
  });

  it("uses a Gemini Flash-class model by default (PRD §7)", () => {
    expect(config.ai.model).toMatch(/flash/i);
  });
});
