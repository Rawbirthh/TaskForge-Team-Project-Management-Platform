import type {
  CalendarArchivedFilter,
  CalendarStatusCategory,
  CalendarView,
} from '@/types/calendar';
import type { TaskPriority } from '@/types/task';

export const CALENDAR_VIEWS: CalendarView[] = ['month', 'week', 'agenda'];
export const CALENDAR_ARCHIVED: CalendarArchivedFilter[] = ['ACTIVE', 'ARCHIVED', 'ALL'];
export const CALENDAR_STATUS_CATEGORIES: CalendarStatusCategory[] = ['TODO', 'IN_PROGRESS', 'DONE'];
export const CALENDAR_PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

export interface CalendarUrlState {
  from: string;
  to: string;
  view: CalendarView;
  assigneeId: string;
  priority: TaskPriority | '';
  statusCategory: CalendarStatusCategory | '';
  statusId: string;
  milestoneId: string;
  archived: CalendarArchivedFilter;
  projectId: string;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function toDateOnlyLocal(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateOnly(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return value;
}

export function addDays(dateOnly: string, days: number): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function startOfMonth(dateOnly: string): string {
  return `${dateOnly.slice(0, 7)}-01`;
}

export function endOfMonth(dateOnly: string): string {
  const d = new Date(`${dateOnly.slice(0, 7)}-01T00:00:00.000Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

export function startOfWeek(dateOnly: string): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  const day = d.getUTCDay(); // 0 Sun
  const diff = (day + 6) % 7; // Monday start
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

export function endOfWeek(dateOnly: string): string {
  return addDays(startOfWeek(dateOnly), 6);
}

export function getDefaultCalendarRange(
  view: CalendarView,
  now = new Date(),
): { from: string; to: string } {
  const today = toDateOnlyLocal(now);
  if (view === 'week') {
    return { from: startOfWeek(today), to: endOfWeek(today) };
  }
  // month and agenda default to current month
  return { from: startOfMonth(today), to: endOfMonth(today) };
}

export function clampRangeToMaxDays(
  from: string,
  to: string,
  maxDays = 62,
): { from: string; to: string } {
  if (to < from) return { from, to: from };
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const toMs = Date.parse(`${to}T00:00:00.000Z`);
  const days = Math.floor((toMs - fromMs) / 86_400_000) + 1;
  if (days <= maxDays) return { from, to };
  return { from, to: addDays(from, maxDays - 1) };
}

function enumOrEmpty<T extends string>(value: string | null, allowed: readonly T[]): T | '' {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : '';
}

function enumOrDefault<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseCalendarParams(params: URLSearchParams, now = new Date()): CalendarUrlState {
  const view = enumOrDefault(params.get('view'), CALENDAR_VIEWS, 'month');
  const defaults = getDefaultCalendarRange(view, now);
  const from = parseDateOnly(params.get('from')) ?? defaults.from;
  const rawTo = parseDateOnly(params.get('to')) ?? defaults.to;
  const to = rawTo < from ? from : rawTo;

  return {
    from,
    to,
    view,
    assigneeId: (params.get('assigneeId') ?? '').slice(0, 64),
    priority: enumOrEmpty(params.get('priority'), CALENDAR_PRIORITIES),
    statusCategory: enumOrEmpty(params.get('statusCategory'), CALENDAR_STATUS_CATEGORIES),
    statusId: (params.get('statusId') ?? '').slice(0, 64),
    milestoneId: (params.get('milestoneId') ?? '').slice(0, 64),
    archived: enumOrDefault(params.get('archived'), CALENDAR_ARCHIVED, 'ACTIVE'),
    projectId: (params.get('projectId') ?? '').slice(0, 64),
  };
}

export function buildCalendarSearchParams(state: CalendarUrlState): URLSearchParams {
  const params = new URLSearchParams();
  params.set('from', state.from);
  params.set('to', state.to);
  if (state.view !== 'month') params.set('view', state.view);
  if (state.assigneeId) params.set('assigneeId', state.assigneeId);
  if (state.priority) params.set('priority', state.priority);
  if (state.statusCategory) params.set('statusCategory', state.statusCategory);
  if (state.statusId) params.set('statusId', state.statusId);
  if (state.milestoneId) params.set('milestoneId', state.milestoneId);
  if (state.archived !== 'ACTIVE') params.set('archived', state.archived);
  if (state.projectId) params.set('projectId', state.projectId);
  return params;
}

export function formatDateLabel(dateOnly: string): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function monthLabel(dateOnly: string): string {
  const d = new Date(`${dateOnly}T00:00:00.000Z`);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function shiftRange(
  state: CalendarUrlState,
  direction: -1 | 1,
): { from: string; to: string } {
  if (state.view === 'week') {
    const from = addDays(state.from, direction * 7);
    return { from, to: addDays(from, 6) };
  }
  // month/agenda: shift by one month based on from
  const base = new Date(`${startOfMonth(state.from)}T00:00:00.000Z`);
  base.setUTCMonth(base.getUTCMonth() + direction);
  const from = base.toISOString().slice(0, 10);
  return { from, to: endOfMonth(from) };
}
