import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  CalendarMilestoneItem,
  CalendarResponse,
  CalendarTaskItem,
  CalendarView as CalendarViewMode,
} from '@/types/calendar';
import type { WorkflowStatusCategory } from '@/types/project';
import {
  addDays,
  endOfMonth,
  endOfWeek,
  formatDateLabel,
  monthLabel,
  startOfMonth,
  startOfWeek,
} from './calendar-params';

interface Props {
  calendar: CalendarResponse;
  view: CalendarViewMode;
  showProject: boolean;
  onViewChange: (view: CalendarViewMode) => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
}

interface DayGroup {
  date: string;
  tasks: CalendarTaskItem[];
  milestones: CalendarMilestoneItem[];
}

function groupByDate(calendar: CalendarResponse): DayGroup[] {
  const map = new Map<string, DayGroup>();
  const ensure = (date: string) => {
    const existing = map.get(date);
    if (existing) return existing;
    const created: DayGroup = { date, tasks: [], milestones: [] };
    map.set(date, created);
    return created;
  };

  for (const item of calendar.items) ensure(item.effectiveDate).tasks.push(item);
  for (const m of calendar.milestones) ensure(m.targetDate).milestones.push(m);

  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function priorityLabel(priority: string): string {
  return priority.charAt(0) + priority.slice(1).toLowerCase();
}

function statusCategoryLabel(category: WorkflowStatusCategory): string {
  if (category === 'IN_PROGRESS') return 'In progress';
  if (category === 'DONE') return 'Done';
  return 'To do';
}

function statusStyles(category: WorkflowStatusCategory): {
  chip: string;
  dot: string;
  badge: string;
} {
  switch (category) {
    case 'DONE':
      return {
        chip: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100',
        dot: 'bg-emerald-500',
        badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
      };
    case 'IN_PROGRESS':
      return {
        chip: 'border-sky-300 bg-sky-50 text-sky-900 dark:bg-sky-950/30 dark:text-sky-100',
        dot: 'bg-sky-500',
        badge: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
      };
    case 'TODO':
    default:
      return {
        chip: 'border-slate-300 bg-slate-50 text-slate-900 dark:bg-slate-900/40 dark:text-slate-100',
        dot: 'bg-slate-400',
        badge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
      };
  }
}

function StatusLegend() {
  const items: WorkflowStatusCategory[] = ['TODO', 'IN_PROGRESS', 'DONE'];
  return (
    <div
      className="text-muted-foreground flex flex-wrap items-center gap-3 text-xs"
      aria-label="Status legend"
    >
      <span className="text-foreground font-medium">Legend:</span>
      {items.map((category) => (
        <span key={category} className="inline-flex items-center gap-1.5">
          <span
            className={`h-2.5 w-2.5 rounded-full ${statusStyles(category).dot}`}
            aria-hidden="true"
          />
          <span>{statusCategoryLabel(category)}</span>
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
        <span>Milestone</span>
      </span>
    </div>
  );
}

function TaskRow({ item, showProject }: { item: CalendarTaskItem; showProject: boolean }) {
  const styles = statusStyles(item.status.category);
  return (
    <li className={`rounded-md border p-2 ${styles.chip}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${styles.dot}`} aria-hidden="true" />
        <Link
          to={`/app/projects/${item.projectId}/tasks/${item.id}`}
          className="text-primary font-medium hover:underline"
        >
          {item.key}
        </Link>
        <span className="text-foreground text-sm font-medium">{item.title}</span>
        <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${styles.badge}`}>
          {item.status.name} ({statusCategoryLabel(item.status.category)})
        </span>
        {item.isOverdue ? (
          <span className="bg-destructive/10 text-destructive rounded px-1.5 py-0.5 text-xs font-medium">
            Overdue
          </span>
        ) : null}
        {item.isStartDateOnly ? (
          <span className="bg-background/80 text-muted-foreground rounded px-1.5 py-0.5 text-xs">
            Start only
          </span>
        ) : null}
      </div>
      <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {showProject ? (
          <span>
            <span className="text-foreground font-medium">Project:</span> {item.project.key} ·{' '}
            {item.project.name}
          </span>
        ) : null}
        <span>
          <span className="text-foreground font-medium">Priority:</span>{' '}
          {priorityLabel(item.priority)}
        </span>
        <span>
          <span className="text-foreground font-medium">Assignee:</span>{' '}
          {item.assignee ? item.assignee.displayName : 'Unassigned'}
        </span>
        {item.milestone ? (
          <span>
            <span className="text-foreground font-medium">Milestone:</span> {item.milestone.name}
          </span>
        ) : (
          <span>
            <span className="text-foreground font-medium">Milestone:</span> None
          </span>
        )}
        {item.dueDate ? (
          <span>
            <span className="text-foreground font-medium">Due:</span> {item.dueDate}
          </span>
        ) : null}
        {item.startDate ? (
          <span>
            <span className="text-foreground font-medium">Start:</span> {item.startDate}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function MilestoneRow({
  item,
  showProject,
}: {
  item: CalendarMilestoneItem;
  showProject: boolean;
}) {
  return (
    <li className="rounded-md border border-amber-300/60 bg-amber-50/40 p-2 dark:bg-amber-950/10">
      <div className="flex flex-wrap items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
        <Link
          to={`/app/projects/${item.projectId}`}
          className="text-primary font-medium hover:underline"
        >
          {item.name}
        </Link>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
          Milestone
        </span>
        <span className="bg-background/80 text-muted-foreground rounded px-1.5 py-0.5 text-xs">
          {item.status}
        </span>
        {item.isOverdue ? (
          <span className="bg-destructive/10 text-destructive rounded px-1.5 py-0.5 text-xs font-medium">
            Overdue
          </span>
        ) : null}
      </div>
      <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {showProject ? (
          <span>
            <span className="text-foreground font-medium">Project:</span> {item.project.key} ·{' '}
            {item.project.name}
          </span>
        ) : null}
        <span>
          <span className="text-foreground font-medium">Target:</span> {item.targetDate}
        </span>
      </div>
    </li>
  );
}

function DaySection({
  group,
  showProject,
  today,
}: {
  group: DayGroup;
  showProject: boolean;
  today: string;
}) {
  const isToday = group.date === today;
  return (
    <section aria-labelledby={`day-${group.date}`} className="border-border rounded-lg border p-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 id={`day-${group.date}`} className="text-sm font-semibold">
          {formatDateLabel(group.date)}
        </h3>
        <span className="text-muted-foreground text-xs">{group.date}</span>
        {isToday ? (
          <span className="bg-primary/10 text-primary rounded px-1.5 py-0.5 text-xs">Today</span>
        ) : null}
      </div>
      <ul className="space-y-2">
        {group.milestones.map((m) => (
          <MilestoneRow key={`m-${m.id}`} item={m} showProject={showProject} />
        ))}
        {group.tasks.map((t) => (
          <TaskRow key={`t-${t.id}`} item={t} showProject={showProject} />
        ))}
      </ul>
    </section>
  );
}

function buildGridDays(from: string, to: string): string[] {
  const days: string[] = [];
  const gridStart = startOfWeek(from);
  const gridEnd = endOfWeek(to);
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) {
    days.push(d);
    if (days.length > 70) break;
  }
  return days;
}

function MonthGrid({
  calendar,
  showProject,
}: {
  calendar: CalendarResponse;
  showProject: boolean;
}) {
  const groups = groupByDate(calendar);
  const byDate = new Map(groups.map((g) => [g.date, g]));
  const monthStart = startOfMonth(calendar.from);
  const monthEnd = endOfMonth(calendar.from);
  const days = buildGridDays(monthStart, monthEnd);
  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <div>
      <div className="text-muted-foreground grid grid-cols-7 gap-1 text-center text-xs font-medium">
        {weekDays.map((d) => (
          <div key={d} className="p-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((date) => {
          const group = byDate.get(date);
          const inMonth = date >= monthStart && date <= monthEnd;
          const isToday = date === calendar.today;
          const count = (group?.tasks.length ?? 0) + (group?.milestones.length ?? 0);
          return (
            <div
              key={date}
              className={[
                'min-h-28 rounded-md border p-2',
                inMonth ? 'bg-background' : 'text-muted-foreground bg-muted/30',
                isToday ? 'border-primary' : 'border-border',
              ].join(' ')}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className={`text-xs ${isToday ? 'text-primary font-bold' : ''}`}>
                  {date.slice(8, 10)}
                </span>
                {count > 0 ? (
                  <span className="text-muted-foreground text-[10px]">{count}</span>
                ) : null}
              </div>
              <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
                {group?.milestones.map((m) => (
                  <Link
                    key={m.id}
                    to={`/app/projects/${m.projectId}`}
                    className="block truncate rounded border border-amber-300 bg-amber-100 px-1 py-0.5 text-[10px] text-amber-900 hover:underline dark:bg-amber-900/40 dark:text-amber-100"
                    title={`Milestone: ${m.name}${showProject ? ` (${m.project.key})` : ''}`}
                  >
                    ◆ {showProject ? `${m.project.key}: ` : ''}
                    {m.name}
                  </Link>
                ))}
                {group?.tasks.map((t) => {
                  const styles = statusStyles(t.status.category);
                  return (
                    <Link
                      key={t.id}
                      to={`/app/projects/${t.projectId}/tasks/${t.id}`}
                      className={`block truncate rounded border px-1 py-0.5 text-[10px] hover:underline ${styles.chip}`}
                      title={`${t.key} ${t.title} · ${t.status.name}${showProject ? ` · ${t.project.key}` : ''}${t.milestone ? ` · Milestone: ${t.milestone.name}` : ''}`}
                    >
                      <span
                        className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${styles.dot}`}
                        aria-hidden="true"
                      />
                      {showProject ? `${t.project.key} · ` : ''}
                      {t.key}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CalendarView({
  calendar,
  view,
  showProject,
  onViewChange,
  onPrev,
  onNext,
  onToday,
}: Props) {
  const groups = groupByDate(calendar);
  const hasItems = calendar.items.length > 0 || calendar.milestones.length > 0;
  const rangeLabel =
    view === 'week'
      ? `${formatDateLabel(calendar.from)} - ${formatDateLabel(calendar.to)}`
      : monthLabel(calendar.from);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5" />
              Calendar
            </CardTitle>
            <p className="text-muted-foreground mt-1 text-sm">
              {rangeLabel} · {calendar.timeZone} · Today {calendar.today}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onPrev}
              aria-label="Previous range"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={onToday}>
              Today
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onNext}
              aria-label="Next range"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Calendar view mode">
            {(['month', 'week', 'agenda'] as const).map((mode) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant={view === mode ? 'primary' : 'secondary'}
                aria-pressed={view === mode}
                onClick={() => onViewChange(mode)}
              >
                {mode[0]!.toUpperCase() + mode.slice(1)}
              </Button>
            ))}
          </div>
          <StatusLegend />
        </div>
        {calendar.truncated ? (
          <div
            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-200"
            role="status"
          >
            Results are truncated (showing {calendar.counts.taskItems} tasks,{' '}
            {calendar.counts.milestoneItems} milestones). Narrow the date range or filters to see
            everything.
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        {!hasItems ? (
          <div className="border-border text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
            No dated tasks or milestones in this range.
            <div className="mt-1">
              Tasks without a start/due date are available in List and Board views.
            </div>
          </div>
        ) : view === 'agenda' ? (
          <div className="space-y-3">
            {groups.map((group) => (
              <DaySection
                key={group.date}
                group={group}
                showProject={showProject}
                today={calendar.today}
              />
            ))}
          </div>
        ) : view === 'week' ? (
          <div className="space-y-3">
            {Array.from({ length: 7 }, (_, i) => addDays(calendar.from, i)).map((date) => {
              const group = groups.find((g) => g.date === date) ?? {
                date,
                tasks: [],
                milestones: [],
              };
              return (
                <DaySection
                  key={date}
                  group={group}
                  showProject={showProject}
                  today={calendar.today}
                />
              );
            })}
          </div>
        ) : (
          <MonthGrid calendar={calendar} showProject={showProject} />
        )}
      </CardContent>
    </Card>
  );
}
