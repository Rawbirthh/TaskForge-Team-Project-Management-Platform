import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import { getWorkspace } from '@/features/workspaces/workspace-api';
import { listWorkspaceAuditLogs } from '@/features/audit-logs/audit-log-api';
import { ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ErrorState, LoadingState } from '@/components/ui/page-state';
import { Badge } from '@/components/ui/badge';

const ACTIONS = [
  'WORKSPACE_SETTINGS_UPDATED',
  'WORKSPACE_OWNERSHIP_TRANSFERRED',
  'WORKSPACE_MEMBER_ROLE_CHANGED',
  'WORKSPACE_MEMBER_SUSPENDED',
  'WORKSPACE_MEMBER_REACTIVATED',
  'WORKSPACE_MEMBER_REMOVED',
  'WORKSPACE_INVITATION_CREATED',
  'WORKSPACE_INVITATION_RESENT',
  'WORKSPACE_INVITATION_REVOKED',
  'PROJECT_ACCESS_ADDED',
  'PROJECT_ACCESS_ROLE_CHANGED',
  'PROJECT_ACCESS_REMOVED',
  'AUDIT_LOG_VIEWED',
] as const;

function formatAction(action: string) {
  return action.toLowerCase().split('_').join(' ');
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function auditMessage(action: string, metadata: Record<string, unknown> | null): string {
  const m = metadata ?? {};
  const role = asString(m.role) ?? asString(m.newRole);
  const oldRole = asString(m.oldRole);
  const email = asString(m.inviteeEmailMasked);
  const projectRole = asString(m.role);
  const changedFields = Array.isArray(m.changedFields)
    ? m.changedFields.filter((v): v is string => typeof v === 'string')
    : [];

  switch (action) {
    case 'WORKSPACE_SETTINGS_UPDATED':
      return changedFields.length > 0
        ? `Updated workspace settings (${changedFields.join(', ')})`
        : 'Updated workspace settings';
    case 'WORKSPACE_OWNERSHIP_TRANSFERRED':
      return 'Transferred workspace ownership';
    case 'WORKSPACE_MEMBER_ROLE_CHANGED':
      return oldRole && role
        ? `Changed a member role from ${oldRole} to ${role}`
        : 'Changed a member role';
    case 'WORKSPACE_MEMBER_SUSPENDED':
      return 'Suspended a workspace member';
    case 'WORKSPACE_MEMBER_REACTIVATED':
      return 'Reactivated a workspace member';
    case 'WORKSPACE_MEMBER_REMOVED':
      return 'Removed a workspace member from the workspace';
    case 'WORKSPACE_INVITATION_CREATED':
      return email && role ? `Invited ${email} as ${role}` : 'Created a workspace invitation';
    case 'WORKSPACE_INVITATION_RESENT':
      return email ? `Resent invitation to ${email}` : 'Resent a workspace invitation';
    case 'WORKSPACE_INVITATION_REVOKED':
      return email ? `Revoked invitation for ${email}` : 'Revoked a workspace invitation';
    case 'PROJECT_ACCESS_ADDED':
      return projectRole ? `Added project access as ${projectRole}` : 'Added project access';
    case 'PROJECT_ACCESS_ROLE_CHANGED':
      return oldRole && role
        ? `Changed project access role from ${oldRole} to ${role}`
        : 'Changed project access role';
    case 'PROJECT_ACCESS_REMOVED':
      return 'Removed project access';
    case 'AUDIT_LOG_VIEWED':
      return 'Viewed the audit log';
    default:
      return formatAction(action);
  }
}

function formatDate(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

export function WorkspaceAuditLogsPage() {
  const { workspaceId: routeWorkspaceId } = useParams<{ workspaceId: string }>();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (routeWorkspaceId && routeWorkspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(routeWorkspaceId);
    }
  }, [routeWorkspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  const workspaceId = routeWorkspaceId ?? selectedWorkspaceId ?? undefined;
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const action = searchParams.get('action') ?? '';
  const q = searchParams.get('q') ?? '';
  const [qInput, setQInput] = useState(q);

  useEffect(() => {
    setQInput(q);
  }, [q]);

  const workspaceQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => getWorkspace(workspaceId!),
    enabled: Boolean(workspaceId),
  });

  const auditQuery = useQuery({
    queryKey: ['workspace-audit-logs', workspaceId, page, action, q],
    queryFn: () =>
      listWorkspaceAuditLogs(workspaceId!, {
        page,
        limit: 20,
        ...(action ? { action } : {}),
        ...(q ? { q } : {}),
      }),
    enabled: Boolean(workspaceId),
    placeholderData: (prev) => prev,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  if (!workspaceId) {
    return <ErrorState title="No workspace selected" description="Select a workspace first." />;
  }

  if (workspaceQuery.isLoading) return <LoadingState label="Loading workspace..." />;
  if (workspaceQuery.error || !workspaceQuery.data) {
    return (
      <ErrorState
        title="Could not load workspace"
        description={
          workspaceQuery.error instanceof Error ? workspaceQuery.error.message : 'Unknown error'
        }
      />
    );
  }

  const role = workspaceQuery.data.membership.role;
  const canView = role === 'OWNER' || role === 'ADMIN';
  if (!canView) {
    return (
      <ErrorState
        title="Permission denied"
        description="Only workspace owners and admins can view audit logs."
      />
    );
  }

  const data = auditQuery.data;

  function updateParams(next: Record<string, string | null>) {
    const sp = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(next)) {
      if (!v) sp.delete(k);
      else sp.set(k, v);
    }
    setSearchParams(sp);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Audit log</h1>
          <p className="text-muted-foreground text-sm">
            Sensitive workspace admin actions for {workspaceQuery.data.workspace.name}.
          </p>
        </div>
        <Link
          to={`/app/workspaces/${workspaceId}/settings`}
          className="text-sm text-brand hover:underline"
        >
          Back to settings
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="space-y-1">
            <label className="text-sm font-medium" htmlFor="audit-action">
              Action
            </label>
            <select
              id="audit-action"
              className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
              value={action}
              onChange={(e) => updateParams({ action: e.target.value || null, page: '1' })}
            >
              <option value="">All actions</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {formatAction(a)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 space-y-1">
            <label className="text-sm font-medium" htmlFor="audit-q">
              Search
            </label>
            <Input
              id="audit-q"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Target ID, request ID, actor..."
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              onClick={() => updateParams({ q: qInput.trim() || null, page: '1' })}
            >
              Apply
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setQInput('');
                updateParams({ q: null, action: null, page: '1' });
              }}
            >
              Clear
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Events</CardTitle>
        </CardHeader>
        <CardContent>
          {auditQuery.isLoading ? <LoadingState label="Loading audit logs..." /> : null}
          {auditQuery.error ? (
            <ErrorState
              title="Could not load audit logs"
              description={
                auditQuery.error instanceof ApiError ? auditQuery.error.message : 'Unknown error'
              }
            />
          ) : null}
          {!auditQuery.isLoading && !auditQuery.error && data && data.items.length === 0 ? (
            <p className="text-muted-foreground text-sm">No audit events found.</p>
          ) : null}
          {!auditQuery.isLoading && !auditQuery.error && data && data.items.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b text-left">
                    <th className="py-2 pr-3 font-medium">Time</th>
                    <th className="py-2 pr-3 font-medium">Action</th>
                    <th className="py-2 pr-3 font-medium">Actor</th>
                    <th className="py-2 pr-3 font-medium">Target</th>
                    <th className="py-2 pr-3 font-medium">Request</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id} className="border-b align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDate(item.createdAt)}</td>
                      <td className="py-2 pr-3">
                        <div className="font-medium text-ink">
                          {auditMessage(item.action, item.metadata)}
                        </div>
                        <div className="mt-1">
                          <Badge variant="neutral">{formatAction(item.action)}</Badge>
                        </div>
                      </td>
                      <td className="py-2 pr-3">
                        {item.actor?.displayName ?? item.actorDisplayName ?? 'System/unknown'}
                      </td>
                      <td className="py-2 pr-3">
                        <div>{item.targetType}</div>
                        <div className="text-muted-foreground text-xs break-all">
                          {item.targetId ?? '—'}
                        </div>
                      </td>
                      <td className="text-muted-foreground py-2 pr-3 text-xs break-all">
                        {item.requestId ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {data ? (
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-sm">
                Page {data.page} · {data.total} total
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={data.page <= 1}
                  onClick={() => updateParams({ page: String(data.page - 1) })}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  disabled={data.page * data.limit >= data.total}
                  onClick={() => updateParams({ page: String(data.page + 1) })}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
