import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  createTaskRecurrence,
  endTaskRecurrence,
  listTaskRecurrences,
  pauseTaskRecurrence,
  resumeTaskRecurrence,
} from '@/features/projects/task-recurrence-api';
import type { CreateTaskRecurrenceInput, TaskRecurrence } from '@/types/task-recurrence';

function fmtDateTime(value: string | null) {
  if (!value) return 'none';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}
function scheduleLabel(r: TaskRecurrence) {
  const base =
    r.frequency === 'DAILY'
      ? `Every ${r.interval} day(s)`
      : r.frequency === 'WEEKLY'
        ? `Every ${r.interval} week(s)`
        : `Every ${r.interval} month(s)`;
  const end =
    r.endType === 'NEVER'
      ? 'never ends'
      : r.endType === 'ON_DATE'
        ? `ends ${r.endDate ?? ''}`
        : `ends after ${r.maxOccurrences ?? 0} occurrences`;
  return `${base}, ${end}`;
}

export function RecurringTasksPanel({
  workspaceId,
  projectId,
  canManage,
  isArchivedProject,
}: {
  workspaceId: string;
  projectId: string;
  canManage: boolean;
  isArchivedProject: boolean;
}) {
  const qc = useQueryClient();
  const key = useMemo(() => ['task-recurrences', workspaceId, projectId], [workspaceId, projectId]);
  const q = useQuery({
    queryKey: key,
    queryFn: () => listTaskRecurrences(workspaceId, projectId, { page: 1, limit: 20 }),
    enabled: !!workspaceId && !!projectId,
  });
  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('WEEKLY');
  const [interval, setInterval] = useState(1);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: key });
  };
  const createMut = useMutation({
    mutationFn: (input: CreateTaskRecurrenceInput) =>
      createTaskRecurrence(workspaceId, projectId, input),
    onSuccess: async () => {
      setTitle('');
      setError(null);
      await invalidate();
    },
    onError: (e: unknown) =>
      setError(e instanceof Error ? e.message : 'Failed to create recurrence'),
  });
  const pauseMut = useMutation({
    mutationFn: (id: string) => pauseTaskRecurrence(workspaceId, projectId, id),
    onSuccess: invalidate,
  });
  const resumeMut = useMutation({
    mutationFn: (id: string) => resumeTaskRecurrence(workspaceId, projectId, id),
    onSuccess: invalidate,
  });
  const endMut = useMutation({
    mutationFn: (id: string) => endTaskRecurrence(workspaceId, projectId, id),
    onSuccess: invalidate,
  });

  const items = q.data?.items ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recurring tasks</CardTitle>
        <CardDescription>
          Automatically generate routine tasks on a schedule (daily/weekly/monthly).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage && !isArchivedProject ? (
          <form
            className="grid gap-3 md:grid-cols-5"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              if (!title.trim()) {
                setError('Title is required');
                return;
              }
              const input: CreateTaskRecurrenceInput = {
                title: title.trim(),
                frequency,
                interval: Math.max(1, interval),
                startDate,
                endType: 'NEVER',
                dueOffsetDays: 0,
                ...(frequency === 'WEEKLY' ? { daysOfWeek: ['MO'] } : {}),
              };
              createMut.mutate(input);
            }}
          >
            <div className="space-y-1 md:col-span-2">
              <label htmlFor="rec-title" className="text-sm font-medium text-ink">
                Title
              </label>
              <Input
                id="rec-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                placeholder="Weekly status update"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rec-freq" className="text-sm font-medium text-ink">
                Frequency
              </label>
              <select
                id="rec-freq"
                className="border-border h-10 w-full rounded-md border bg-surface px-3 text-sm"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as 'DAILY' | 'WEEKLY' | 'MONTHLY')}
              >
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="rec-interval" className="text-sm font-medium text-ink">
                Interval
              </label>
              <Input
                id="rec-interval"
                type="number"
                min={1}
                max={365}
                value={interval}
                onChange={(e) => setInterval(Number(e.target.value || 1))}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rec-start" className="text-sm font-medium text-ink">
                Start date
              </label>
              <Input
                id="rec-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="text-xs text-muted md:col-span-4">
              Default: {frequency === 'WEEKLY' ? 'Monday' : 'same day'} at 09:00 in recurrence
              timezone, no end (minimal v1 UI).
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={createMut.isPending}>
                {createMut.isPending ? 'Creating...' : 'Create recurrence'}
              </Button>
            </div>
            {error ? <p className="text-sm text-danger md:col-span-5">{error}</p> : null}
          </form>
        ) : (
          <p className="text-sm text-muted">
            {isArchivedProject
              ? 'Archived projects cannot create recurrences.'
              : 'You need project write access to manage recurrences.'}
          </p>
        )}

        {q.isLoading ? <p className="text-sm text-muted">Loading recurrences...</p> : null}
        {q.isError ? <p className="text-sm text-danger">Failed to load recurrences.</p> : null}
        {!q.isLoading && items.length === 0 ? (
          <p className="text-sm text-muted">No recurring tasks yet.</p>
        ) : null}
        <div className="space-y-2">
          {items.map((r: TaskRecurrence) => (
            <div key={r.id} className="border-border rounded-md border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-ink">
                    {r.title} <span className="text-xs text-muted">({r.status.toLowerCase()})</span>
                  </p>
                  <p className="text-xs text-muted">
                    {scheduleLabel(r)} · TZ {r.timeZone}
                  </p>
                  <p className="text-xs text-muted">
                    Next: {fmtDateTime(r.nextOccurrenceAt)} · Generated: {r.occurrenceCount}
                    {r.lastGeneratedAt ? ` · Last ${fmtDateTime(r.lastGeneratedAt)}` : ''}
                  </p>
                </div>
                {canManage && !isArchivedProject ? (
                  <div className="flex gap-2">
                    {r.status === 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => pauseMut.mutate(r.id)}
                        disabled={pauseMut.isPending}
                      >
                        Pause
                      </Button>
                    ) : null}
                    {r.status === 'PAUSED' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => resumeMut.mutate(r.id)}
                        disabled={resumeMut.isPending}
                      >
                        Resume
                      </Button>
                    ) : null}
                    {r.status !== 'ENDED' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => endMut.mutate(r.id)}
                        disabled={endMut.isPending}
                      >
                        End
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
