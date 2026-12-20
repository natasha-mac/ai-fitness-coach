import { daysBefore } from "@/lib/dates";

/**
 * Gentle adherence streaks (PRD post-v1 #5): logging streaks only, no
 * competition. Two deliberate kindnesses:
 * - Today doesn't break the streak until it's over (grace until midnight).
 * - Streaks are computed from log DATES, so backdating a missed day repairs
 *   the streak retroactively. Catching up always counts.
 */

export type StreakStats = {
  /** Consecutive logged days ending today (or yesterday, if today is pending). */
  current: number;
  /** Longest run ever. */
  best: number;
  /** Whether anything is logged for today yet. */
  todayLogged: boolean;
};

export function computeStreaks(logDates: string[], today: string): StreakStats {
  const days = new Set(logDates);
  const todayLogged = days.has(today);

  let current = 0;
  let cursor = todayLogged ? today : daysBefore(today, 1);
  while (days.has(cursor)) {
    current++;
    cursor = daysBefore(cursor, 1);
  }

  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of [...days].sort()) {
    run = prev !== null && daysBefore(d, 1) === prev ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }

  return { current, best: Math.max(best, current), todayLogged };
}

/** Chip text for the Today header; empty when there's nothing worth showing. */
export function streakChip(stats: StreakStats): string {
  if (stats.current < 2) return "";
  if (stats.current === 7) return `🔥 ${stats.current}-day streak — a full week!`;
  return `🔥 ${stats.current}-day streak`;
}
