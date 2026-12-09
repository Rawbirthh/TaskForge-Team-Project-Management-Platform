export type DueDateStatus = 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING' | null;

function calendarDateInTimeZone(timeZone: string, date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }
}

export function getDueDateStatus(
  dueDate: string | null | undefined,
  timeZone: string,
): DueDateStatus {
  if (!dueDate) return null;
  const today = calendarDateInTimeZone(timeZone);
  if (dueDate < today) return 'OVERDUE';
  if (dueDate === today) return 'DUE_TODAY';
  // upcoming within next 7 days
  const [y, m, d] = today.split('-').map(Number);
  const next7 = new Date(Date.UTC(y!, m! - 1, d! + 7)).toISOString().slice(0, 10);
  if (dueDate <= next7) return 'UPCOMING';
  return null;
}

export function dueDateStatusLabel(status: DueDateStatus): string | null {
  switch (status) {
    case 'OVERDUE':
      return 'Overdue';
    case 'DUE_TODAY':
      return 'Due today';
    case 'UPCOMING':
      return 'Upcoming';
    default:
      return null;
  }
}
