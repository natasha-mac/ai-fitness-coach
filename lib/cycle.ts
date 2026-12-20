/**
 * Menstrual cycle math (opt-in feature). Pure + unit-tested. Estimates are
 * wellness guidance for training/nutrition — NOT medical or contraceptive
 * advice. Predictions are rough and improve as more cycles are logged.
 */

export type Flow = "light" | "medium" | "heavy";

export type PeriodEventPayload = {
  event: "start" | "end";
  flow?: Flow;
  symptoms?: string[];
};

export type CyclePhase = "menstrual" | "follicular" | "ovulation" | "luteal";

export const DEFAULT_CYCLE_LENGTH = 28;
export const DEFAULT_PERIOD_LENGTH = 5;

export type CycleStats = {
  hasData: boolean;
  /** Average length across logged cycles, or the 28-day default. */
  avgLengthDays: number;
  /** How many full cycles we've measured (gaps between starts). */
  cyclesMeasured: number;
  lastStartDate: string | null;
  /** 1-based day of the current cycle today, or null with no data. */
  cycleDay: number | null;
  phase: CyclePhase | null;
  predictedNextStart: string | null;
  daysUntilNext: number | null;
};

function toUTC(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDaysIso(iso: string, days: number): string {
  return new Date(toUTC(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

function diffDays(a: string, b: string): number {
  return Math.round((toUTC(a) - toUTC(b)) / 86_400_000);
}

export function phaseForDay(
  cycleDay: number,
  avgLength: number,
  periodLength = DEFAULT_PERIOD_LENGTH
): CyclePhase {
  if (cycleDay <= periodLength) return "menstrual";
  // Ovulation ~14 days before the next period; clamp so it can't precede the
  // period on very short cycles.
  const ovulation = Math.max(periodLength + 2, avgLength - 14);
  if (cycleDay >= ovulation - 1 && cycleDay <= ovulation + 1) return "ovulation";
  if (cycleDay < ovulation - 1) return "follicular";
  return "luteal";
}

/**
 * @param startDates ISO dates the user marked as a period START (any order).
 * @param today ISO "today" in the user's timezone.
 */
export function computeCycle(startDates: string[], today: string): CycleStats {
  const starts = [...new Set(startDates)].sort();
  if (starts.length === 0) {
    return {
      hasData: false,
      avgLengthDays: DEFAULT_CYCLE_LENGTH,
      cyclesMeasured: 0,
      lastStartDate: null,
      cycleDay: null,
      phase: null,
      predictedNextStart: null,
      daysUntilNext: null,
    };
  }

  // Average gap between consecutive starts (ignore implausible gaps).
  const gaps: number[] = [];
  for (let i = 1; i < starts.length; i++) {
    const gap = diffDays(starts[i], starts[i - 1]);
    if (gap >= 15 && gap <= 60) gaps.push(gap);
  }
  const avgLengthDays =
    gaps.length > 0
      ? Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length)
      : DEFAULT_CYCLE_LENGTH;

  const lastStartDate = starts[starts.length - 1];
  // cycleDay 1 = the start date itself.
  const cycleDay = diffDays(today, lastStartDate) + 1;
  const predictedNextStart = addDaysIso(lastStartDate, avgLengthDays);
  const daysUntilNext = diffDays(predictedNextStart, today);

  return {
    hasData: true,
    avgLengthDays,
    cyclesMeasured: gaps.length,
    lastStartDate,
    cycleDay: cycleDay >= 1 ? cycleDay : null,
    phase: cycleDay >= 1 ? phaseForDay(cycleDay, avgLengthDays) : null,
    predictedNextStart,
    daysUntilNext,
  };
}

export const PHASE_LABEL: Record<CyclePhase, string> = {
  menstrual: "Menstrual phase",
  follicular: "Follicular phase",
  ovulation: "Ovulation window",
  luteal: "Luteal phase",
};

/** Short, non-medical coaching note the AI can fold into a plan. */
export function cycleCoachingNote(phase: CyclePhase): string {
  switch (phase) {
    case "menstrual":
      return "Menstrual phase: honour lower energy — keep workouts lighter if needed; emphasise iron-rich foods (greens, rajma, dates).";
    case "follicular":
      return "Follicular phase: energy is rising — a good window for harder strength or higher-intensity sessions.";
    case "ovulation":
      return "Ovulation window: typically peak energy and strength — make the most of it, mind warm-ups.";
    case "luteal":
      return "Luteal phase: energy may dip and cravings/bloating are common — steady movement, a slightly higher calorie floor is fine, lean on magnesium-rich foods (nuts, seeds, dark chocolate).";
  }
}
