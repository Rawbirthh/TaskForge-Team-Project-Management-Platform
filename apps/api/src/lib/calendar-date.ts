const DEFAULT_TIME_ZONE = 'UTC';

function formatCalendarDate(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const value = (type: 'year' | 'month' | 'day'): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${value('year')}-${value('month')}-${value('day')}`;
}

/**
 * Returns `YYYY-MM-DD` for the given instant in the actor's IANA time zone.
 * Date-only task fields (due/start) are calendar dates, so "today" must be
 * derived from the user's zone rather than the server's UTC clock. An invalid
 * or missing zone falls back to UTC instead of throwing a 500.
 */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  try {
    return formatCalendarDate(timeZone, now);
  } catch {
    return formatCalendarDate(DEFAULT_TIME_ZONE, now);
  }
}
