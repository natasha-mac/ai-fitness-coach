/**
 * XP, daily goal, and levels — the motivation layer (client request
 * 2026-07-14: "more gamification, I'm not motivated to log"). All derived
 * from the existing logs; nothing new persists, no AI cost.
 *
 * Design intent:
 * - You "win the day" by hitting a small XP goal, NOT by logging everything.
 *   One daily check-in ("I followed the plan") clears it.
 * - The workout is worth the most because that's the thing most often skipped.
 * - Pure + unit-tested; never guilt-based (missing a day just earns 0, never
 *   a penalty).
 */

export const XP_VALUES = {
  meal: 10,
  workout: 20,
  weight: 10,
  sleep: 5,
  waterPerGlass: 2,
  activity: 5,
} as const;

/** Per-day caps so the goal stays meaningful (no snack- or water-spamming). */
export const DAILY_MEAL_CAP = 40;
export const DAILY_WATER_CAP = 6;

export type XpLog = { type: string; payload: unknown };

/**
 * XP for one day from an explicit set of facts. Single source of truth so the
 * Today screen (which computes live from its own state) and the server (which
 * computes from log rows) can never disagree.
 */
export function composeDayXp(opts: {
  mealCount: number;
  workoutDone: boolean;
  glasses: number;
  sleep?: boolean;
  weight?: boolean;
  activity?: boolean;
}): number {
  const meals = Math.min(opts.mealCount * XP_VALUES.meal, DAILY_MEAL_CAP);
  const water = Math.min(opts.glasses * XP_VALUES.waterPerGlass, DAILY_WATER_CAP);
  const workout = opts.workoutDone ? XP_VALUES.workout : 0;
  const sleep = opts.sleep ? XP_VALUES.sleep : 0;
  const weight = opts.weight ? XP_VALUES.weight : 0;
  const activity = opts.activity ? XP_VALUES.activity : 0;
  return meals + water + workout + sleep + weight + activity;
}

/** XP for one day's worth of log rows. */
export function dayXp(logs: XpLog[]): number {
  let mealCount = 0;
  let glasses = 0;
  let workoutDone = false;
  let sleep = false;
  let weight = false;
  let activity = false;

  for (const log of logs) {
    switch (log.type) {
      case "meal":
        mealCount++;
        break;
      case "workout": {
        const exercises =
          (log.payload as { exercises?: { done: boolean }[] }).exercises ?? [];
        if (exercises.some((e) => e.done)) workoutDone = true;
        break;
      }
      case "water":
        glasses += (log.payload as { glasses?: number }).glasses ?? 0;
        break;
      case "sleep":
        sleep = true;
        break;
      case "weight":
        weight = true;
        break;
      case "activity":
        activity = true;
        break;
    }
  }

  return composeDayXp({ mealCount, workoutDone, glasses, sleep, weight, activity });
}

/** Lifetime XP from all log rows, grouped by day so the per-day caps apply. */
export function totalXp(logs: (XpLog & { log_date: string })[]): number {
  const byDate = new Map<string, XpLog[]>();
  for (const log of logs) {
    const bucket = byDate.get(log.log_date);
    if (bucket) bucket.push(log);
    else byDate.set(log.log_date, [log]);
  }
  let sum = 0;
  for (const dayLogs of byDate.values()) sum += dayXp(dayLogs);
  return sum;
}

/**
 * The day's XP goal. A little higher on workout days so the workout is part of
 * "winning" — but always small enough that one honest check-in clears it.
 */
export function dailyGoal(
  plan?: { workout?: { kind?: string } } | null
): number {
  return plan?.workout?.kind === "workout" ? 40 : 25;
}

// ---------------------------------------------------------------------------
// Levels — warm, aspirational names; fast early so momentum builds.
// ---------------------------------------------------------------------------

const LEVELS: { name: string; at: number }[] = [
  { name: "Spark", at: 0 },
  { name: "Starter", at: 40 },
  { name: "Regular", at: 120 },
  { name: "Committed", at: 250 },
  { name: "Steady", at: 450 },
  { name: "Strong", at: 700 },
  { name: "Resilient", at: 1000 },
  { name: "Relentless", at: 1400 },
  { name: "Elite", at: 1900 },
  { name: "Legend", at: 2500 },
];
const XP_PER_LEVEL_AFTER = 800;

export type LevelInfo = {
  level: number;
  name: string;
  total: number;
  /** XP at which this level began. */
  floor: number;
  /** XP at which the next level begins, or null at the current top. */
  ceil: number | null;
  /** XP earned into the current level. */
  intoLevel: number;
  /** Size of the current level band, or null if open-ended. */
  span: number | null;
  /** XP still needed to level up, or null at the top. */
  toNext: number | null;
};

function roman(n: number): string {
  const table: [number, string][] = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let out = "";
  let x = n;
  for (const [value, symbol] of table) {
    while (x >= value) {
      out += symbol;
      x -= value;
    }
  }
  return out;
}

export function levelFromXp(total: number): LevelInfo {
  const top = LEVELS[LEVELS.length - 1];

  // Beyond the named table: keep leveling every XP_PER_LEVEL_AFTER as "Legend II", "Legend III"…
  if (total >= top.at) {
    const extra = Math.floor((total - top.at) / XP_PER_LEVEL_AFTER);
    const floor = top.at + extra * XP_PER_LEVEL_AFTER;
    return {
      level: LEVELS.length + extra,
      name: extra === 0 ? top.name : `${top.name} ${roman(extra + 1)}`,
      total,
      floor,
      ceil: floor + XP_PER_LEVEL_AFTER,
      intoLevel: total - floor,
      span: XP_PER_LEVEL_AFTER,
      toNext: floor + XP_PER_LEVEL_AFTER - total,
    };
  }

  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (total >= LEVELS[i].at) idx = i;
  }
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1];
  return {
    level: idx + 1,
    name: cur.name,
    total,
    floor: cur.at,
    ceil: next?.at ?? null,
    intoLevel: total - cur.at,
    span: next ? next.at - cur.at : null,
    toNext: next ? next.at - total : null,
  };
}
