import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { listMembers } from '@/features/workspaces/membership-api';
import {
  addProjectMember,
  listProjectMembers,
  removeProjectMember,
  updateProjectMember,
} from '@/features/projects/project-membership-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorState, LoadingState } from '@/components/ui/page-state';
import { getProjectErrorMessage } from '@/features/projects/project-form-utils';
import type { ProjectMember, ProjectRole } from '@/types/project';

const PROJECT_ROLES: ProjectRole[] = ['MANAGER', 'CONTRIBUTOR', 'VIEWER'];

interface ProjectMembersPanelProps {
  workspaceId: string;
  projectId: string;
  canManage: boolean;
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
}

export function ProjectMembersPanel({
  workspaceId,
  projectId,
  canManage,
  workspaceRole,
}: ProjectMembersPanelProps) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRole, setSelectedRole] = useState<ProjectRole>('CONTRIBUTOR');
  const [addError, setAddError] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['project-members', workspaceId, projectId, { page }],
    queryFn: () => listProjectMembers(workspaceId, projectId, page, 20),
  });

  const workspaceMembersQuery = useQuery({
    queryKey: ['workspace-members-for-project', workspaceId],
    queryFn: () => listMembers(workspaceId, 1, 50, { status: 'ACTIVE' }),
    enabled: dialogOpen,
  });

  const addMutation = useMutation({
    mutationFn: () =>
      addProjectMember(workspaceId, projectId, { userId: selectedUserId, role: selectedRole }),
    onSuccess: async () => {
      setDialogOpen(false);
      setSelectedUserId('');
      setSelectedRole('CONTRIBUTOR');
      setAddError(null);
      await queryClient.invalidateQueries({
        queryKey: ['project-members', workspaceId, projectId],
      });
      toast.success('Project member added.');
    },
    onError: (error: unknown) => {
      setAddError(getProjectErrorMessage(error, 'Failed to add member.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ membershipId, role }: { membershipId: string; role: ProjectRole }) =>
      updateProjectMember(workspaceId, projectId, membershipId, { role }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project-members', workspaceId, projectId],
      });
      toast.success('Role updated.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to update role.'));
    },
  });

  const removeMutation = useMutation({
    mutationFn: (membershipId: string) => removeProjectMember(workspaceId, projectId, membershipId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project-members', workspaceId, projectId],
      });
      toast.success('Member removed.');
    },
    onError: (error: unknown) => {
      toast.error(getProjectErrorMessage(error, 'Failed to remove member.'));
    },
  });

  if (membersQuery.isLoading) {
    return <LoadingState label="Loading members…" />;
  }
  if (membersQuery.isError || !membersQuery.data) {
    return (
      <ErrorState
        title="Could not load members"
        description="Try again."
        onRetry={() => void membersQuery.refetch()}
      />
    );
  }

  const data = membersQuery.data;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Members</CardTitle>
        {canManage ? (
          <Button size="sm" onClick={() => setDialogOpen(true)}>
            Add member
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted">No project members yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs tracking-wide text-muted uppercase">
                  <th className="py-2 pr-3">Member</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Status</th>
                  {canManage ? <th className="py-2 pr-3 text-right">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {data.items.map((member: ProjectMember) => (
                  <tr key={member.id} className="border-b border-line last:border-0">
                    <td className="py-2 pr-3">
                      <div className="font-medium text-ink">{member.user.displayName}</div>
                      <div className="text-xs text-muted">{member.user.email}</div>
                    </td>
                    <td className="py-2 pr-3">
                      {canManage ? (
                        <select
                          className="rounded-lg border border-line bg-canvas/40 px-2 py-1.5 text-sm text-ink transition-colors focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
                          value={member.role}
                          disabled={updateMutation.isPending || member.status === 'REMOVED'}
                          onChange={(event) =>
                            updateMutation.mutate({
                              membershipId: member.id,
                              role: event.target.value as ProjectRole,
                            })
                          }
                        >
                          {PROJECT_ROLES.filter(
                            (role) =>
                              workspaceRole === 'OWNER' ||
                              workspaceRole === 'ADMIN' ||
                              role !== 'MANAGER',
                          ).map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span>{member.role}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">{member.status}</td>
                    {canManage ? (
                      <td className="py-2 pr-3 text-right">
                        {member.status === 'ACTIVE' ? (
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={removeMutation.isPending}
                            onClick={() => removeMutation.mutate(member.id)}
                          >
                            Remove
                          </Button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data.total > data.limit ? (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">
              Page {data.page} of {Math.ceil(data.total / data.limit)}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= Math.ceil(data.total / data.limit)}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add project member</DialogTitle>
            <DialogDescription>
              Select an active workspace member and assign a role.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block text-sm font-medium text-ink" htmlFor="project-member-user">
              Workspace member
            </label>
            <select
              id="project-member-user"
              className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
              value={selectedUserId}
              onChange={(event) => setSelectedUserId(event.target.value)}
            >
              <option value="">Select a member…</option>
              {workspaceMembersQuery.data?.items.map((item) => (
                <option key={item.membership.userId} value={item.membership.userId}>
                  {item.user.displayName} ({item.user.email})
                </option>
              ))}
            </select>
            <label className="block text-sm font-medium text-ink" htmlFor="project-member-role">
              Role
            </label>
            <select
              id="project-member-role"
              className="w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink transition-colors placeholder:text-subtle focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand/70"
              value={selectedRole}
              onChange={(event) => setSelectedRole(event.target.value as ProjectRole)}
            >
              {PROJECT_ROLES.filter(
                (role) =>
                  workspaceRole === 'OWNER' || workspaceRole === 'ADMIN' || role !== 'MANAGER',
              ).map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
            {addError ? <p className="text-sm text-danger">{addError}</p> : null}
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setDialogOpen(false)}
              disabled={addMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => addMutation.mutate()}
              disabled={!selectedUserId || addMutation.isPending}
            >
              {addMutation.isPending ? 'Adding…' : 'Add member'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
