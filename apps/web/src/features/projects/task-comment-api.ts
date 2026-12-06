import { apiRequest } from '@/lib/api-client';
import type {
  MentionCandidate,
  ReactionEmoji,
  TaskComment,
  TaskCommentListResponse,
} from '@/types/task-comment';

function commentsPath(workspaceId: string, projectId: string, taskId: string): string {
  return `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/comments`;
}

export function listTaskComments(
  workspaceId: string,
  projectId: string,
  taskId: string,
  page = 1,
  limit = 20,
): Promise<TaskCommentListResponse> {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  return apiRequest<TaskCommentListResponse>(
    `${commentsPath(workspaceId, projectId, taskId)}?${params.toString()}`,
  );
}

export function listMentionCandidates(
  workspaceId: string,
  projectId: string,
  taskId: string,
  q?: string,
): Promise<{ items: MentionCandidate[] }> {
  const params = new URLSearchParams({ limit: '20' });
  if (q?.trim()) params.set('q', q.trim());
  return apiRequest<{ items: MentionCandidate[] }>(
    `/workspaces/${workspaceId}/projects/${projectId}/tasks/${taskId}/mention-candidates?${params.toString()}`,
  );
}

export function createTaskComment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  input: { body: string; mentionUserIds: string[] },
): Promise<{ comment: TaskComment }> {
  return apiRequest<{ comment: TaskComment }>(commentsPath(workspaceId, projectId, taskId), {
    method: 'POST',
    body: input,
  });
}

export function updateTaskComment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  input: { body?: string; mentionUserIds?: string[] },
): Promise<{ comment: TaskComment }> {
  return apiRequest<{ comment: TaskComment }>(
    `${commentsPath(workspaceId, projectId, taskId)}/${commentId}`,
    {
      method: 'PATCH',
      body: input,
    },
  );
}

export function deleteTaskComment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
): Promise<{ comment: TaskComment }> {
  return apiRequest<{ comment: TaskComment }>(
    `${commentsPath(workspaceId, projectId, taskId)}/${commentId}`,
    {
      method: 'DELETE',
    },
  );
}

export function addCommentReaction(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  emoji: ReactionEmoji,
): Promise<{ commentId: string; reactions: TaskComment['reactions'] }> {
  return apiRequest(`${commentsPath(workspaceId, projectId, taskId)}/${commentId}/reactions`, {
    method: 'POST',
    body: { emoji },
  });
}

export function removeCommentReaction(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  emoji: ReactionEmoji,
): Promise<{ commentId: string; reactions: TaskComment['reactions'] }> {
  return apiRequest(
    `${commentsPath(workspaceId, projectId, taskId)}/${commentId}/reactions/${encodeURIComponent(emoji)}`,
    { method: 'DELETE' },
  );
}
