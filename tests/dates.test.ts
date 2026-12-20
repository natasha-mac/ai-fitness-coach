import { describe, expect, it } from "vitest";
import { todayInTz, weekDatesFrom } from "@/lib/dates";

describe("timezone-aware plan dates", () => {
  it("formats today as YYYY-MM-DD in the user's timezone", () => {
    // 20:30 UTC on Jun 10 is already Jun 11 in Kolkata (UTC+5:30).
    const lateUtc = new Date("2026-06-10T20:30:00Z");
    expect(todayInTz("Asia/Kolkata", lateUtc)).toBe("2026-06-11");
    expect(todayInTz("UTC", lateUtc)).toBe("2026-06-10");
  });

  it("produces 7 consecutive dates across a month boundary", () => {
    expect(weekDatesFrom("2026-06-28")).toEqual([
      "2026-06-28",
      "2026-06-29",
      "2026-06-30",
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
    ]);
  });
});
