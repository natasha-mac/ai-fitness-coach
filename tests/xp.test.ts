import { describe, expect, it } from "vitest";
import {
  composeDayXp,
  dayXp,
  totalXp,
  dailyGoal,
  levelFromXp,
  DAILY_MEAL_CAP,
  DAILY_WATER_CAP,
} from "@/lib/xp";

describe("composeDayXp", () => {
  it("adds up the parts", () => {
    // 2 meals (20) + workout (20) + 2 glasses (4) = 44
    expect(
      composeDayXp({ mealCount: 2, workoutDone: true, glasses: 2 })
    ).toBe(44);
  });

  it("caps meals so snacking can't inflate the goal", () => {
    // 10 meals would be 100, capped at 40.
    expect(composeDayXp({ mealCount: 10, workoutDone: false, glasses: 0 })).toBe(
      DAILY_MEAL_CAP
    );
  });

  it("caps water XP", () => {
    // 20 glasses would be 40, capped at 6.
    expect(composeDayXp({ mealCount: 0, workoutDone: false, glasses: 20 })).toBe(
      DAILY_WATER_CAP
    );
  });

  it("counts sleep, weight and activity", () => {
    expect(
      composeDayXp({
        mealCount: 0,
        workoutDone: false,
        glasses: 0,
        sleep: true,
        weight: true,
        activity: true,
      })
    ).toBe(5 + 10 + 5);
  });
});

describe("dayXp from log rows", () => {
  it("gives workout XP only when an exercise is actually done", () => {
    const notDone = dayXp([
      { type: "workout", payload: { exercises: [{ done: false }] } },
    ]);
    const done = dayXp([
      { type: "workout", payload: { exercises: [{ done: true }] } },
    ]);
    expect(notDone).toBe(0);
    expect(done).toBe(20);
  });

  it("scores a realistic day", () => {
    const xp = dayXp([
      { type: "meal", payload: {} },
      { type: "meal", payload: {} },
      { type: "meal", payload: {} },
      { type: "workout", payload: { exercises: [{ done: true }] } },
      { type: "water", payload: { glasses: 3 } },
    ]);
    // 3 meals (30) + workout (20) + 3 glasses (6) = 56
    expect(xp).toBe(56);
  });
});

describe("totalXp", () => {
  it("applies the daily caps per day, not across the whole history", () => {
    // 6 meals on one day = capped 40; 6 on another = capped 40 → 80.
    const logs = [
      ...Array.from({ length: 6 }, () => ({ type: "meal", payload: {}, log_date: "2026-07-10" })),
      ...Array.from({ length: 6 }, () => ({ type: "meal", payload: {}, log_date: "2026-07-11" })),
    ];
    expect(totalXp(logs)).toBe(80);
  });
});

describe("dailyGoal", () => {
  it("is higher on workout days than rest days", () => {
    expect(dailyGoal({ workout: { kind: "workout" } })).toBe(40);
    expect(dailyGoal({ workout: { kind: "rest" } })).toBe(25);
    expect(dailyGoal(null)).toBe(25);
  });
});

describe("levelFromXp", () => {
  it("starts at level 1 Spark", () => {
    const l = levelFromXp(0);
    expect(l.level).toBe(1);
    expect(l.name).toBe("Spark");
    expect(l.toNext).toBe(40);
  });

  it("crosses to level 2 exactly at the threshold", () => {
    expect(levelFromXp(39).level).toBe(1);
    expect(levelFromXp(40).level).toBe(2);
    expect(levelFromXp(40).name).toBe("Starter");
  });

  it("reports progress within a level", () => {
    // 180 XP: level 3 (Regular) starts at 120, next (Committed) at 250.
    const l = levelFromXp(180);
    expect(l.level).toBe(3);
    expect(l.intoLevel).toBe(60);
    expect(l.span).toBe(130);
    expect(l.toNext).toBe(70);
  });

  it("reaches Legend at 2500 and keeps going with roman numerals", () => {
    expect(levelFromXp(2500).name).toBe("Legend");
    expect(levelFromXp(2500).level).toBe(10);
    // 2500 + 800 = 3300 → Legend II, level 11.
    expect(levelFromXp(3300).name).toBe("Legend II");
    expect(levelFromXp(3300).level).toBe(11);
    expect(levelFromXp(3300).toNext).toBe(800);
  });
});
