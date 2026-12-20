/**
 * Decides which reminders are due for one user at their current local time
 * (FR-8.1/8.2). Pure + unit-tested; the cron route supplies the live context
 * and handles once-per-day idempotency and quiet hours.
 */

export type ReminderPrefs = {
  morning_plan: boolean;
  workout: boolean;
  meal_nudge: boolean;
  evening: boolean;
};

export type ReminderContext = {
  /** Minutes since local midnight. */
  nowMin: number;
  prefs: ReminderPrefs;
  quietStartMin: number;
  quietEndMin: number;
  wakeMin: number;
  workoutMin: number | null;
  planReady: boolean;
  loggedSlots: Set<string>;
  anyLogToday: boolean;
};

export type DueReminder = { kind: string; title: string; body: string };

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function inQuietHours(
  nowMin: number,
  startMin: number,
  endMin: number
): boolean {
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Wraps past midnight (e.g. 22:00 → 07:00).
  return nowMin >= startMin || nowMin < endMin;
}

const within = (now: number, start: number, end: number) =>
  now >= start && now < end;

export function dueReminders(ctx: ReminderContext): DueReminder[] {
  if (inQuietHours(ctx.nowMin, ctx.quietStartMin, ctx.quietEndMin)) {
    return [];
  }
  const out: DueReminder[] = [];
  const { nowMin, prefs } = ctx;

  if (
    prefs.morning_plan &&
    ctx.planReady &&
    within(nowMin, ctx.wakeMin, ctx.wakeMin + 120)
  ) {
    out.push({
      kind: "morning_plan",
      title: "Your plan is ready ☀️",
      body: "Today's workout and meals are waiting. Have a great one!",
    });
  }

  if (prefs.workout && ctx.workoutMin !== null) {
    if (within(nowMin, ctx.workoutMin - 15, ctx.workoutMin + 45)) {
      out.push({
        kind: "workout",
        title: "Workout time 💪",
        body: "Your session is ready when you are.",
      });
    }
  }

  if (prefs.meal_nudge) {
    const windows: { slot: string; start: number; end: number; label: string }[] = [
      { slot: "breakfast", start: 9 * 60 + 30, end: 11 * 60, label: "breakfast" },
      { slot: "lunch", start: 14 * 60, end: 15 * 60 + 30, label: "lunch" },
      { slot: "dinner", start: 21 * 60, end: 22 * 60, label: "dinner" },
    ];
    for (const w of windows) {
      if (within(nowMin, w.start, w.end) && !ctx.loggedSlots.has(w.slot)) {
        out.push({
          kind: `meal_${w.slot}`,
          title: "Quick log? 🍽️",
          body: `Did you have ${w.label}? A photo or a sentence keeps your plan sharp.`,
        });
      }
    }
  }

  if (
    prefs.evening &&
    !ctx.anyLogToday &&
    within(nowMin, 21 * 60 + 30, 22 * 60 + 30)
  ) {
    out.push({
      kind: "evening",
      title: "Log your day 🌙",
      body: "A few taps now and tomorrow's plan adapts to today.",
    });
  }

  return out;
}
