import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import {
  getWorkspace,
  transferOwnership,
  updateWorkspace,
} from '@/features/workspaces/workspace-api';
import { listMembers } from '@/features/workspaces/membership-api';
import {
  archiveWorkspace,
  cancelWorkspaceDeletion,
  createWorkspaceExportDownload,
  getWorkspaceLifecycle,
  listWorkspaceExports,
  requestWorkspaceDeletion,
  requestWorkspaceExport,
  unarchiveWorkspace,
} from '@/features/workspaces/workspace-lifecycle-api';
import { ApiError } from '@/lib/api-client';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ErrorState, LoadingState } from '@/components/ui/page-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const details = Array.isArray(error.details) ? error.details : [];
    const first = details.find((detail) => detail && typeof detail === 'object') as
      { message?: unknown } | undefined;
    if (first && typeof first.message === 'string') return first.message;
    return error.message;
  }
  return fallback;
}

export function WorkspaceSettingsPage() {
  const { workspaceId: routeWorkspaceId } = useParams<{ workspaceId: string }>();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (routeWorkspaceId && routeWorkspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(routeWorkspaceId);
    }
  }, [routeWorkspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  const workspaceId = routeWorkspaceId ?? selectedWorkspaceId ?? undefined;

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [targetMembershipId, setTargetMembershipId] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [transferSearch, setTransferSearch] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [isTransferring, setIsTransferring] = useState(false);

  const workspaceQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: () => getWorkspace(workspaceId ?? ''),
    enabled: Boolean(workspaceId),
  });

  const transferMembersQuery = useQuery({
    queryKey: ['workspace-transfer-members', workspaceId, transferSearch],
    queryFn: () => {
      const filters: Parameters<typeof listMembers>[3] = {};
      if (transferSearch) filters.q = transferSearch;
      return listMembers(workspaceId ?? '', 1, 50, filters);
    },
    enabled: Boolean(workspaceId) && transferOpen,
    // Keep the previous results while a new search loads so the dialog height
    // stays stable while the owner types in the search field.
    placeholderData: (previousData) => previousData,
  });

  const workspace = workspaceQuery.data?.workspace;
  const currentRole = workspaceQuery.data?.membership.role;
  const isOwner = currentRole === 'OWNER';
  const canManage = currentRole === 'OWNER' || currentRole === 'ADMIN';

  const lifecycleQuery = useQuery({
    queryKey: ['workspace-lifecycle', workspaceId],
    queryFn: () => getWorkspaceLifecycle(workspaceId ?? ''),
    enabled: Boolean(workspaceId),
  });
  const exportsQuery = useQuery({
    queryKey: ['workspace-exports', workspaceId],
    queryFn: () => listWorkspaceExports(workspaceId ?? '', 1, 10),
    enabled: Boolean(workspaceId) && isOwner,
  });

  const [lifecycleBusy, setLifecycleBusy] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteSlug, setDeleteSlug] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);

  useEffect(() => {
    if (!workspace) return;
    setName(workspace.name);
    setSlug(workspace.slug);
    setDescription(workspace.description ?? '');
    setLogoUrl(workspace.logoUrl ?? '');
  }, [workspace]);

  if (!workspaceId) {
    return (
      <ErrorState title="Missing workspace" description="Open a workspace from the dashboard." />
    );
  }

  if (workspaceQuery.isLoading) {
    return <LoadingState label="Loading workspace settings…" />;
  }

  if (workspaceQuery.isError || !workspace) {
    return (
      <ErrorState
        title="Failed to load workspace"
        description="This workspace may be unavailable or you may not have access."
        onRetry={() => void workspaceQuery.refetch()}
      />
    );
  }

  if (!canManage) {
    return (
      <ErrorState
        title="Permission denied"
        description="Only workspace owners and admins can manage settings."
      />
    );
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSettingsError(null);
    setIsSaving(true);
    try {
      await updateWorkspace(workspaceId ?? '', {
        name,
        ...(isOwner ? { slug } : {}),
        description: description.trim() ? description : null,
        logoUrl: logoUrl.trim() ? logoUrl : null,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
      ]);
      toast.success('Workspace settings saved.');
    } catch (error) {
      const message = errorMessage(error, 'Failed to save settings.');
      setSettingsError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleTransfer() {
    if (!targetMembershipId) {
      setTransferError('Select a new owner.');
      return;
    }
    if (!currentPassword) {
      setTransferError('Enter your current password.');
      return;
    }
    setTransferError(null);
    setIsTransferring(true);
    try {
      await transferOwnership(workspaceId ?? '', {
        targetMembershipId,
        currentPassword,
      });
      setTransferOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] }),
      ]);
      toast.success('Ownership transferred.');
    } catch (error) {
      const message = errorMessage(error, 'Failed to transfer ownership.');
      setTransferError(message);
      toast.error(message);
    } finally {
      setCurrentPassword('');
      setIsTransferring(false);
    }
  }

  const transferCandidates =
    transferMembersQuery.data?.items.filter(
      (item) => item.membership.status === 'ACTIVE' && item.membership.role !== 'OWNER',
    ) ?? [];

  async function runLifecycleAction(name: string, fn: () => Promise<unknown>) {
    setLifecycleError(null);
    setLifecycleBusy(name);
    try {
      await fn();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workspace-lifecycle', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-exports', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] }),
      ]);
    } catch (error) {
      const message = errorMessage(error, 'Workspace lifecycle action failed.');
      setLifecycleError(message);
      toast.error(message);
    } finally {
      setLifecycleBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <nav aria-label="Workspace settings sections" className="flex flex-wrap gap-3 text-sm">
        <span className="font-medium text-ink" aria-current="page">
          General
        </span>
        <Link className="text-brand hover:underline" to={`/app/workspaces/${workspaceId}/members`}>
          Members
        </Link>
        <Link
          className="text-brand hover:underline"
          to={`/app/workspaces/${workspaceId}/members#invitations`}
        >
          Invitations
        </Link>
        {canManage ? (
          <Link
            className="text-brand hover:underline"
            to={`/app/workspaces/${workspaceId}/audit-logs`}
          >
            Audit log
          </Link>
        ) : null}
      </nav>

      <Card>
        <CardHeader>
          <CardTitle>General settings</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="max-w-xl space-y-4">
            <div className="space-y-1">
              <label htmlFor="workspace-name" className="text-sm font-medium text-ink">
                Name
              </label>
              <Input
                id="workspace-name"
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                disabled={isSaving}
              />
            </div>
            {isOwner ? (
              <div className="space-y-1">
                <label htmlFor="workspace-slug" className="text-sm font-medium text-ink">
                  Slug
                </label>
                <Input
                  id="workspace-slug"
                  value={slug}
                  maxLength={48}
                  onChange={(event) => setSlug(event.target.value)}
                  disabled={isSaving}
                />
                <p className="text-xs text-muted">Used in workspace links. Owner only.</p>
              </div>
            ) : null}
            <div className="space-y-1">
              <label htmlFor="workspace-description" className="text-sm font-medium text-ink">
                Description
              </label>
              <textarea
                id="workspace-description"
                value={description}
                maxLength={500}
                rows={3}
                onChange={(event) => setDescription(event.target.value)}
                disabled={isSaving}
                className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="workspace-logo" className="text-sm font-medium text-ink">
                Logo URL
              </label>
              <Input
                id="workspace-logo"
                type="url"
                value={logoUrl}
                maxLength={500}
                placeholder="https://example.com/logo.png"
                onChange={(event) => setLogoUrl(event.target.value)}
                disabled={isSaving}
              />
              <p className="text-xs text-muted">A public image URL. File upload is added later.</p>
            </div>
            {settingsError ? <p className="text-sm text-danger">{settingsError}</p> : null}
            <Button type="submit" isLoading={isSaving}>
              Save settings
            </Button>
          </form>
          <dl className="mt-6 border-t border-line pt-4 text-xs text-muted">
            <div className="flex gap-2">
              <dt>Created:</dt>
              <dd>{new Date(workspace.createdAt).toLocaleString()}</dd>
            </div>
            <div className="flex gap-2">
              <dt>Last updated:</dt>
              <dd>{new Date(workspace.updatedAt).toLocaleString()}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {isOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>Workspace lifecycle</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {lifecycleQuery.isLoading ? (
              <p className="text-sm text-muted">Loading lifecycle…</p>
            ) : null}
            {lifecycleQuery.data ? (
              <div className="space-y-2 text-sm">
                <p>
                  <span className="font-medium text-ink">Status:</span>{' '}
                  {lifecycleQuery.data.lifecycle.status}
                </p>
                {lifecycleQuery.data.lifecycle.deletionScheduledFor ? (
                  <p className="text-danger">
                    Deletion scheduled for{' '}
                    {new Date(lifecycleQuery.data.lifecycle.deletionScheduledFor).toLocaleString()}
                  </p>
                ) : null}
              </div>
            ) : null}
            {lifecycleError ? (
              <p className="text-sm text-danger" role="alert">
                {lifecycleError}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={lifecycleBusy !== null}
                isLoading={lifecycleBusy === 'archive'}
                onClick={() =>
                  void runLifecycleAction('archive', async () => {
                    await archiveWorkspace(workspaceId ?? '');
                    toast.success('Workspace archived.');
                  })
                }
              >
                Archive
              </Button>
              <Button
                variant="secondary"
                disabled={lifecycleBusy !== null}
                isLoading={lifecycleBusy === 'unarchive'}
                onClick={() =>
                  void runLifecycleAction('unarchive', async () => {
                    await unarchiveWorkspace(workspaceId ?? '');
                    toast.success('Workspace unarchived.');
                  })
                }
              >
                Unarchive
              </Button>
              <Button
                variant="secondary"
                disabled={lifecycleBusy !== null}
                isLoading={lifecycleBusy === 'export'}
                onClick={() =>
                  void runLifecycleAction('export', async () => {
                    await requestWorkspaceExport(workspaceId ?? '');
                    toast.success('Export requested.');
                  })
                }
              >
                Request export
              </Button>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">Exports</p>
              {exportsQuery.data?.items?.length ? (
                <ul className="space-y-2 text-sm">
                  {exportsQuery.data.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-3 py-2"
                    >
                      <span>
                        {new Date(item.requestedAt).toLocaleString()} — {item.status}
                      </span>
                      {item.downloadAvailable ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={lifecycleBusy !== null}
                          onClick={() =>
                            void runLifecycleAction(`download:${item.id}`, async () => {
                              const dl = await createWorkspaceExportDownload(
                                workspaceId ?? '',
                                item.id,
                              );
                              window.open(dl.downloadUrlPath, '_blank', 'noopener,noreferrer');
                            })
                          }
                        >
                          Download
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No exports yet.</p>
              )}
            </div>

            <div className="space-y-3 rounded border border-danger/30 p-3">
              <p className="text-sm font-medium text-danger">Danger zone: delete workspace</p>
              <p className="text-sm text-muted">
                Requires password + workspace slug. Deletion is scheduled after the recovery window.
              </p>
              <Input
                placeholder="Current password"
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
              />
              <Input
                placeholder={`Type workspace slug (${workspace.slug})`}
                value={deleteSlug}
                onChange={(e) => setDeleteSlug(e.target.value)}
              />
              <label className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.checked)}
                />
                I understand this schedules permanent deletion.
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="danger"
                  disabled={lifecycleBusy !== null || !deleteConfirm}
                  isLoading={lifecycleBusy === 'delete-request'}
                  onClick={() =>
                    void runLifecycleAction('delete-request', async () => {
                      await requestWorkspaceDeletion(workspaceId ?? '', {
                        currentPassword: deletePassword,
                        workspaceSlug: deleteSlug,
                        confirm: true,
                      });
                      setDeletePassword('');
                      setDeleteSlug('');
                      setDeleteConfirm(false);
                      toast.success('Workspace deletion scheduled.');
                    })
                  }
                >
                  Request deletion
                </Button>
                <Button
                  variant="secondary"
                  disabled={lifecycleBusy !== null || !deleteConfirm}
                  isLoading={lifecycleBusy === 'delete-cancel'}
                  onClick={() =>
                    void runLifecycleAction('delete-cancel', async () => {
                      await cancelWorkspaceDeletion(workspaceId ?? '', {
                        currentPassword: deletePassword,
                        workspaceSlug: deleteSlug,
                        confirm: true,
                      });
                      setDeletePassword('');
                      setDeleteSlug('');
                      setDeleteConfirm(false);
                      toast.success('Workspace deletion cancelled.');
                    })
                  }
                >
                  Cancel deletion
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {isOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>Transfer ownership</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-muted">
              Transfer ownership to another active member. You will become an admin.
            </p>
            <Button variant="secondary" onClick={() => setTransferOpen(true)}>
              Transfer ownership
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transfer ownership</DialogTitle>
            <DialogDescription>
              Confirm with your current password. This takes effect immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* Absorb browser/password-manager autofill so the visible fields stay empty. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden"
            >
              <input type="text" autoComplete="username" tabIndex={-1} />
              <input type="password" autoComplete="current-password" tabIndex={-1} />
            </div>
            <div className="space-y-1">
              <label htmlFor="transfer-search" className="text-sm font-medium text-ink">
                Find a member
              </label>
              <Input
                id="transfer-search"
                name="workspace-member-search"
                value={transferSearch}
                maxLength={100}
                placeholder="Search by name or email"
                onChange={(event) => setTransferSearch(event.target.value)}
                onFocus={(event) => {
                  if (transferSearch === '' && event.target.value !== '') event.target.value = '';
                }}
                disabled={isTransferring}
                autoComplete="off"
                data-form-type="other"
              />
              <p className="min-h-4 text-xs text-muted" aria-live="polite">
                {transferMembersQuery.isFetching ? 'Searching…' : ''}
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor="transfer-target" className="text-sm font-medium text-ink">
                New owner
              </label>
              <select
                id="transfer-target"
                value={targetMembershipId}
                onChange={(event) => setTargetMembershipId(event.target.value)}
                disabled={isTransferring}
                className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
              >
                <option value="">Select a member…</option>
                {transferCandidates.map((item) => (
                  <option key={item.membership.id} value={item.membership.id}>
                    {item.user.displayName} ({item.user.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="transfer-password" className="text-sm font-medium text-ink">
                Current password
              </label>
              <Input
                id="transfer-password"
                name="workspace-ownership-password"
                type="password"
                value={currentPassword}
                placeholder="Enter your current password"
                onChange={(event) => setCurrentPassword(event.target.value)}
                onFocus={(event) => {
                  if (currentPassword === '' && event.target.value !== '') event.target.value = '';
                }}
                disabled={isTransferring}
                autoComplete="new-password"
                data-form-type="other"
              />
            </div>
            {transferError ? <p className="text-sm text-danger">{transferError}</p> : null}
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setTransferOpen(false)}
              disabled={isTransferring}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleTransfer()} isLoading={isTransferring}>
              Confirm transfer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
