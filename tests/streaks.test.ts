import { describe, expect, it } from "vitest";
import { computeStreaks, streakChip } from "@/lib/streaks";

describe("computeStreaks (gentle streaks)", () => {
  it("counts consecutive logged days ending today", () => {
    const s = computeStreaks(
      ["2026-06-20", "2026-06-21", "2026-06-22"],
      "2026-06-22"
    );
    expect(s.current).toBe(3);
    expect(s.todayLogged).toBe(true);
  });

  it("gives today a grace period — an unlogged today doesn't break it", () => {
    const s = computeStreaks(["2026-06-20", "2026-06-21"], "2026-06-22");
    expect(s.current).toBe(2);
    expect(s.todayLogged).toBe(false);
  });

  it("a gap two days ago does break it", () => {
    const s = computeStreaks(["2026-06-18", "2026-06-19", "2026-06-21"], "2026-06-22");
    expect(s.current).toBe(1); // only the 21st counts from yesterday back
  });

  it("backdating a missed day repairs the streak", () => {
    const before = computeStreaks(["2026-06-19", "2026-06-21", "2026-06-22"], "2026-06-22");
    expect(before.current).toBe(2);
    const after = computeStreaks(
      ["2026-06-19", "2026-06-20", "2026-06-21", "2026-06-22"],
      "2026-06-22"
    );
    expect(after.current).toBe(4);
  });

  it("tracks the best-ever run and duplicate dates don't inflate it", () => {
    const s = computeStreaks(
      ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-03", "2026-06-10", "2026-06-22"],
      "2026-06-22"
    );
    expect(s.best).toBe(3);
    expect(s.current).toBe(1);
  });

  it("handles no logs at all", () => {
    const s = computeStreaks([], "2026-06-22");
    expect(s).toEqual({ current: 0, best: 0, todayLogged: false });
  });
});

describe("streakChip", () => {
  it("stays quiet under 2 days — no pressure to start", () => {
    expect(streakChip({ current: 0, best: 5, todayLogged: false })).toBe("");
    expect(streakChip({ current: 1, best: 5, todayLogged: true })).toBe("");
  });
  it("celebrates a full week", () => {
    expect(streakChip({ current: 7, best: 7, todayLogged: true })).toMatch(/full week/);
    expect(streakChip({ current: 5, best: 7, todayLogged: true })).toBe("🔥 5-day streak");
  });
});
