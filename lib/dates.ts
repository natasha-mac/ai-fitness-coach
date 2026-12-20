/** Returns YYYY-MM-DD for "now" in the user's timezone. */
export function todayInTz(timeZone: string, now: Date = new Date()): string {
  // en-CA formats as ISO YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

/** The 7 dates of the user's first plan week, starting today in their timezone. */
export function weekDatesFrom(startIso: string): string[] {
  const [y, m, d] = startIso.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d);
  return Array.from({ length: 7 }, (_, i) =>
    new Date(start + i * 86_400_000).toISOString().slice(0, 10)
  );
}

/** ISO date N days before the given ISO date. */
export function daysBefore(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - n * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Monday-based start of the ISO week containing `iso`. */
export function weekStart(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = (date.getUTCDay() + 6) % 7; // Mon=0
  return new Date(date.getTime() - dow * 86_400_000).toISOString().slice(0, 10);
}

/** First day of the month containing `iso`. */
export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}
