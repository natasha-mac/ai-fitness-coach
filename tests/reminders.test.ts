import { describe, expect, it } from "vitest";
import {
  dueReminders,
  inQuietHours,
  toMinutes,
  type ReminderContext,
} from "@/lib/reminders";
import { sleepHours } from "@/lib/logs";

const base: ReminderContext = {
  nowMin: 10 * 60,
  prefs: { morning_plan: true, workout: true, meal_nudge: true, evening: true },
  quietStartMin: toMinutes("22:00"),
  quietEndMin: toMinutes("07:00"),
  wakeMin: toMinutes("07:00"),
  workoutMin: toMinutes("18:00"),
  planReady: true,
  loggedSlots: new Set<string>(),
  anyLogToday: false,
};

describe("inQuietHours", () => {
  it("handles overnight quiet windows", () => {
    expect(inQuietHours(toMinutes("23:30"), toMinutes("22:00"), toMinutes("07:00"))).toBe(true);
    expect(inQuietHours(toMinutes("06:00"), toMinutes("22:00"), toMinutes("07:00"))).toBe(true);
    expect(inQuietHours(toMinutes("12:00"), toMinutes("22:00"), toMinutes("07:00"))).toBe(false);
  });
});

describe("dueReminders (FR-8.1/8.2)", () => {
  it("sends nothing during quiet hours", () => {
    expect(dueReminders({ ...base, nowMin: toMinutes("23:00") })).toEqual([]);
  });

  it("fires the morning plan nudge in the wake window when a plan exists", () => {
    const due = dueReminders({ ...base, nowMin: toMinutes("07:30") });
    expect(due.map((d) => d.kind)).toContain("morning_plan");
  });

  it("does not nudge about the morning plan if no plan is ready", () => {
    const due = dueReminders({ ...base, nowMin: toMinutes("07:30"), planReady: false });
    expect(due.map((d) => d.kind)).not.toContain("morning_plan");
  });

  it("fires a workout reminder around the configured time", () => {
    const due = dueReminders({ ...base, nowMin: toMinutes("18:00") });
    expect(due.map((d) => d.kind)).toContain("workout");
  });

  it("nudges for an unlogged lunch but not a logged one", () => {
    const unlogged = dueReminders({ ...base, nowMin: toMinutes("14:30") });
    expect(unlogged.map((d) => d.kind)).toContain("meal_lunch");
    const logged = dueReminders({
      ...base,
      nowMin: toMinutes("14:30"),
      loggedSlots: new Set(["lunch"]),
    });
    expect(logged.map((d) => d.kind)).not.toContain("meal_lunch");
  });

  it("evening catch-all only when nothing logged all day", () => {
    expect(
      dueReminders({ ...base, nowMin: toMinutes("21:45") }).map((d) => d.kind)
    ).toContain("evening");
    expect(
      dueReminders({ ...base, nowMin: toMinutes("21:45"), anyLogToday: true }).map((d) => d.kind)
    ).not.toContain("evening");
  });

  it("respects per-type toggles", () => {
    const due = dueReminders({
      ...base,
      nowMin: toMinutes("18:00"),
      prefs: { ...base.prefs, workout: false },
    });
    expect(due.map((d) => d.kind)).not.toContain("workout");
  });
});

describe("sleepHours", () => {
  it("computes overnight duration", () => {
    expect(sleepHours("23:00", "07:00")).toBe(8);
    expect(sleepHours("23:30", "06:00")).toBe(6.5);
  });
  it("handles same-day naps", () => {
    expect(sleepHours("13:00", "14:30")).toBe(1.5);
  });
});
