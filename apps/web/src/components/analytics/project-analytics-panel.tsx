import { useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { getProjectAnalytics } from '@/features/analytics/analytics-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ErrorState, LoadingState } from '@/components/ui/page-state';

function toDateInputValue(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultRange() {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - 29);
  return { from: toDateInputValue(from), to: toDateInputValue(to) };
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-panel/40 rounded-lg border border-line p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold text-ink">{value}</p>
    </div>
  );
}

export function ProjectAnalyticsPanel({
  workspaceId,
  projectId,
  canRead,
}: {
  workspaceId: string;
  projectId: string;
  canRead: boolean;
}) {
  const defaults = useMemo(() => defaultRange(), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [applied, setApplied] = useState(defaults);

  const query = useQuery({
    queryKey: ['project-analytics', workspaceId, projectId, applied.from, applied.to],
    queryFn: () => getProjectAnalytics(workspaceId, projectId, applied),
    enabled: canRead && Boolean(workspaceId) && Boolean(projectId),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
        <div>
          <CardTitle>Analytics</CardTitle>
          <p className="mt-1 text-sm text-muted">
            Delivery and workload metrics for this project (read-only).
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied({ from, to });
          }}
        >
          <label className="text-xs text-muted">
            From
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 w-40"
            />
          </label>
          <label className="text-xs text-muted">
            To
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 w-40"
            />
          </label>
          <Button type="submit" variant="secondary" size="sm">
            Apply
          </Button>
        </form>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isLoading ? <LoadingState label="Loading analytics..." /> : null}
        {query.isError ? (
          <ErrorState
            title="Could not load analytics"
            description="Try again."
            onRetry={() => void query.refetch()}
          />
        ) : null}
        {query.data ? (
          <>
            <p className="text-xs text-muted">
              Range: {query.data.range.from} to {query.data.range.to} ({query.data.range.days} days,{' '}
              {query.data.range.timezone}).
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                label="Total tasks (non-archived)"
                value={query.data.statusDistribution.totalTasks}
              />
              <Stat label="Overdue" value={query.data.overdue.count} />
              <Stat
                label="Created in range"
                value={query.data.createdVsCompleted.series.reduce((s, d) => s + d.createdCount, 0)}
              />
              <Stat
                label="Completed in range"
                value={query.data.createdVsCompleted.series.reduce(
                  (s, d) => s + d.completedCount,
                  0,
                )}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-line p-3">
                <h3 className="text-sm font-medium text-ink">Status distribution</h3>
                <p className="mt-1 text-xs text-muted">
                  {query.data.definitions.statusDistribution}
                </p>
                <div className="mt-3 space-y-2">
                  {query.data.statusDistribution.statuses.length === 0 ? (
                    <p className="text-sm text-muted">No statuses.</p>
                  ) : (
                    query.data.statusDistribution.statuses.map((s) => (
                      <div
                        key={s.statusId}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-muted">
                          {s.name} <span className="text-xs">({s.category})</span>
                        </span>
                        <span className="font-medium text-ink">{s.count}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-line p-3">
                <h3 className="text-sm font-medium text-ink">Workload (active tasks)</h3>
                <p className="mt-1 text-xs text-muted">{query.data.definitions.workload}</p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 pr-2">Assignee</th>
                        <th className="py-1 pr-2">Active</th>
                        <th className="py-1">Estimate total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.workload.assignees.map((row) => (
                        <tr key={row.assignee.id} className="border-t border-line/60">
                          <td className="py-1 pr-2 text-ink">{row.assignee.displayName}</td>
                          <td className="py-1 pr-2">{row.activeTaskCount}</td>
                          <td className="py-1">{row.estimateTotal}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-line/60">
                        <td className="py-1 pr-2 text-muted">Unassigned</td>
                        <td className="py-1 pr-2">
                          {query.data.workload.unassigned.activeTaskCount}
                        </td>
                        <td className="py-1">{query.data.workload.unassigned.estimateTotal}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-line p-3">
                <h3 className="text-sm font-medium text-ink">Created vs completed</h3>
                <p className="mt-1 text-xs text-muted">
                  {query.data.definitions.createdVsCompleted} History available:{' '}
                  {query.data.createdVsCompleted.historyAvailable ? 'yes' : 'no'}.
                </p>
                <div className="mt-3 max-h-56 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 pr-2">Date</th>
                        <th className="py-1 pr-2">Created</th>
                        <th className="py-1">Completed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.createdVsCompleted.series.map((d) => (
                        <tr key={d.date} className="border-t border-line/60">
                          <td className="py-1 pr-2">{d.date}</td>
                          <td className="py-1 pr-2">{d.createdCount}</td>
                          <td className="py-1">{d.completedCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-lg border border-line p-3">
                <h3 className="text-sm font-medium text-ink">Cycle / lead time</h3>
                <p className="mt-1 text-xs text-muted">
                  Based on task status history (first DONE transition in range). Null when no
                  qualifying samples.
                </p>
                <dl className="mt-3 grid gap-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Lead time avg (days)</dt>
                    <dd className="font-medium text-ink">
                      {query.data.cycleTime.leadTimeDaysAvg ?? '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Cycle time avg (days)</dt>
                    <dd className="font-medium text-ink">
                      {query.data.cycleTime.cycleTimeDaysAvg ?? '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Completed samples</dt>
                    <dd className="font-medium text-ink">
                      {query.data.cycleTime.completedSampleCount}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Cycle samples</dt>
                    <dd className="font-medium text-ink">
                      {query.data.cycleTime.cycleSampleCount}
                    </dd>
                  </div>
                </dl>
                <h4 className="mt-4 text-sm font-medium text-ink">Due-date trend</h4>
                <p className="mt-1 text-xs text-muted">
                  Tasks with due date on each day (open vs done by current status).
                </p>
                <div className="mt-2 max-h-40 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 pr-2">Date</th>
                        <th className="py-1 pr-2">Open</th>
                        <th className="py-1">Done</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.dueDateTrend.series.filter((d) => d.dueCount > 0).length === 0 ? (
                        <tr>
                          <td className="py-2 text-muted" colSpan={3}>
                            No due dates in range.
                          </td>
                        </tr>
                      ) : (
                        query.data.dueDateTrend.series
                          .filter((d) => d.dueCount > 0)
                          .map((d) => (
                            <tr key={d.date} className="border-t border-line/60">
                              <td className="py-1 pr-2">{d.date}</td>
                              <td className="py-1 pr-2">{d.openCount}</td>
                              <td className="py-1">{d.doneCount}</td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
