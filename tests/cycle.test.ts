import { describe, expect, it } from "vitest";
import {
  computeCycle,
  phaseForDay,
  cycleCoachingNote,
  DEFAULT_CYCLE_LENGTH,
} from "@/lib/cycle";

describe("phaseForDay", () => {
  it("maps days to phases on a 28-day cycle", () => {
    expect(phaseForDay(1, 28)).toBe("menstrual");
    expect(phaseForDay(5, 28)).toBe("menstrual");
    expect(phaseForDay(9, 28)).toBe("follicular");
    expect(phaseForDay(14, 28)).toBe("ovulation"); // 28-14=14
    expect(phaseForDay(22, 28)).toBe("luteal");
  });

  it("keeps ovulation after the period on short cycles", () => {
    // 21-day cycle: ovulation clamped to >= periodLength+2 = 7.
    expect(phaseForDay(3, 21)).toBe("menstrual");
    expect(phaseForDay(7, 21)).toBe("ovulation");
  });
});

describe("computeCycle", () => {
  it("returns no-data defaults with no logged starts", () => {
    const c = computeCycle([], "2026-06-19");
    expect(c.hasData).toBe(false);
    expect(c.avgLengthDays).toBe(DEFAULT_CYCLE_LENGTH);
    expect(c.phase).toBeNull();
    expect(c.predictedNextStart).toBeNull();
  });

  it("computes cycle day and phase from a single start (default length)", () => {
    // Started 2026-06-10; today 2026-06-19 → day 10 → follicular.
    const c = computeCycle(["2026-06-10"], "2026-06-19");
    expect(c.hasData).toBe(true);
    expect(c.cycleDay).toBe(10);
    expect(c.phase).toBe("follicular");
    expect(c.predictedNextStart).toBe("2026-07-08"); // +28
    expect(c.daysUntilNext).toBe(19);
  });

  it("averages cycle length across multiple starts", () => {
    // Gaps: 30 then 30 → avg 30.
    const c = computeCycle(
      ["2026-04-01", "2026-05-01", "2026-05-31"],
      "2026-06-05"
    );
    expect(c.avgLengthDays).toBe(30);
    expect(c.cyclesMeasured).toBe(2);
    expect(c.lastStartDate).toBe("2026-05-31");
    expect(c.cycleDay).toBe(6);
  });

  it("ignores implausible gaps when averaging", () => {
    // A 3-day duplicate-ish gap is ignored; only the 28 counts.
    const c = computeCycle(["2026-05-01", "2026-05-04", "2026-06-01"], "2026-06-02");
    expect(c.avgLengthDays).toBe(28);
  });

  it("flags an overdue period with a negative daysUntilNext path", () => {
    const c = computeCycle(["2026-05-01"], "2026-06-05"); // 35 days later
    expect(c.daysUntilNext).toBeLessThan(0);
  });
});

describe("cycleCoachingNote", () => {
  it("gives non-medical, phase-specific guidance", () => {
    expect(cycleCoachingNote("menstrual")).toMatch(/iron/i);
    expect(cycleCoachingNote("follicular")).toMatch(/energy|strength/i);
    expect(cycleCoachingNote("luteal")).toMatch(/cravings|magnesium/i);
  });
});
