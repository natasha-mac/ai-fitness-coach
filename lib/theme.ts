/**
 * The app's light/dark theme follows the IST clock, not the device setting
 * (client request 2026-07-22): light from 08:00 to 21:00 IST, dark otherwise.
 * Pure + unit-tested; the same rule is mirrored in the inline no-flash script
 * in app/layout.tsx.
 */

export const DAY_START_HOUR = 8; // 08:00 IST — light begins
export const NIGHT_START_HOUR = 21; // 21:00 IST — dark begins

/** True if the given IST hour (0–23) falls in the dark window. */
export function isNightIstHour(hour: number): boolean {
  return hour < DAY_START_HOUR || hour >= NIGHT_START_HOUR;
}

/** Current hour (0–23) in Asia/Kolkata, regardless of device timezone. */
export function istHourNow(now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now)
  );
}

/** Whether the app should render dark right now (IST clock). */
export function shouldUseDark(now: Date = new Date()): boolean {
  return isNightIstHour(istHourNow(now));
}
