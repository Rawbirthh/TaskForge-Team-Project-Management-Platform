import type { QueryClient } from '@tanstack/react-query';
import type { ProjectAccess } from '@/types/project';

/**
 * UX-only mirror of the backend task write policy. The server re-checks this on
 * every request; hiding controls here is never an authorization boundary.
 * A workspace GUEST stays read-only even with an explicit project role.
 */
export function canWriteTasks(access: ProjectAccess): boolean {
  if (access.workspaceRole === 'GUEST') return false;
  return (
    access.canManageProject ||
    access.projectRole === 'MANAGER' ||
    access.projectRole === 'CONTRIBUTOR'
  );
}

/** Keep task detail, list, board, project overview, and project DTOs in sync after task writes. */
export async function invalidateTaskData(
  queryClient: QueryClient,
  workspaceId: string,
  projectId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['task', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['task-subtasks', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['task-activity', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['tasks', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['project-overview', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['project', workspaceId, projectId] }),
    queryClient.invalidateQueries({ queryKey: ['projects', workspaceId] }),
  ]);
}
