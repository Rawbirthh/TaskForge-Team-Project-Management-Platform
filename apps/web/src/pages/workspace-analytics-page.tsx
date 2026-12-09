import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { getWorkspaceAnalyticsSummary } from '@/features/analytics/analytics-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';

function toDateInputValue(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function defaultRange() {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - 29);
  return { from: toDateInputValue(from), to: toDateInputValue(to) };
}

export function WorkspaceAnalyticsPage() {
  const { selectedWorkspaceId } = useSelectedWorkspace();
  const workspaceId = selectedWorkspaceId ?? undefined;
  const defaults = useMemo(() => defaultRange(), []);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [applied, setApplied] = useState(defaults);
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['workspace-analytics-summary', workspaceId, applied.from, applied.to, page],
    queryFn: () =>
      getWorkspaceAnalyticsSummary(workspaceId!, {
        ...applied,
        page,
        limit: 20,
        sort: 'overdue',
        direction: 'desc',
      }),
    enabled: Boolean(workspaceId),
    placeholderData: keepPreviousData,
  });

  if (!workspaceId) {
    return (
      <EmptyState
        title="Select a workspace"
        description="Choose a workspace to view analytics summary."
      />
    );
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Workspace analytics</h1>
        <p className="mt-1 text-sm text-muted">Read-only summary across projects you can access.</p>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle>Summary</CardTitle>
            <p className="mt-1 text-xs text-muted">
              Guests do not have access. Private projects are included only when you have access.
            </p>
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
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
          {query.isLoading ? <LoadingState label="Loading workspace analytics..." /> : null}
          {query.isError ? (
            <ErrorState
              title="Could not load analytics"
              description="You may not have permission, or the request failed."
              onRetry={() => void query.refetch()}
            />
          ) : null}
          {query.data ? (
            <>
              <p className="text-xs text-muted">
                Range: {query.data.range.from} to {query.data.range.to} ({query.data.range.timezone}
                ).
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="bg-panel/40 rounded-lg border border-line p-3">
                  <p className="text-xs text-muted">Accessible projects</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {query.data.totals.accessibleProjectCount}
                  </p>
                </div>
                <div className="bg-panel/40 rounded-lg border border-line p-3">
                  <p className="text-xs text-muted">Active tasks</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {query.data.totals.activeTaskCount}
                  </p>
                </div>
                <div className="bg-panel/40 rounded-lg border border-line p-3">
                  <p className="text-xs text-muted">Overdue</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {query.data.totals.overdueTaskCount}
                  </p>
                </div>
                <div className="bg-panel/40 rounded-lg border border-line p-3">
                  <p className="text-xs text-muted">Created in range</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {query.data.totals.createdInRangeCount}
                  </p>
                </div>
                <div className="bg-panel/40 rounded-lg border border-line p-3">
                  <p className="text-xs text-muted">Completed in range</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {query.data.totals.completedInRangeCount}
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs text-muted">
                      <th className="px-3 py-2">Project</th>
                      <th className="px-3 py-2">Active</th>
                      <th className="px-3 py-2">Overdue</th>
                      <th className="px-3 py-2">Created</th>
                      <th className="px-3 py-2">Completed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.length === 0 ? (
                      <tr>
                        <td className="px-3 py-4 text-muted" colSpan={5}>
                          No accessible projects.
                        </td>
                      </tr>
                    ) : (
                      query.data.items.map((item) => (
                        <tr key={item.project.id} className="border-t border-line/60">
                          <td className="px-3 py-2">
                            <Link
                              className="text-brand underline-offset-2 hover:underline"
                              to={`/app/projects/${item.project.id}?workspaceId=${encodeURIComponent(workspaceId)}`}
                            >
                              {item.project.name}
                            </Link>{' '}
                            <span className="text-xs text-muted">({item.project.key})</span>
                          </td>
                          <td className="px-3 py-2">{item.activeTaskCount}</td>
                          <td className="px-3 py-2">{item.overdueTaskCount}</td>
                          <td className="px-3 py-2">{item.createdInRangeCount}</td>
                          <td className="px-3 py-2">{item.completedInRangeCount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between gap-2 text-sm">
                <p className="text-muted">
                  Page {query.data.page} of{' '}
                  {Math.max(1, Math.ceil(query.data.total / query.data.limit))}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page * query.data.limit >= query.data.total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
