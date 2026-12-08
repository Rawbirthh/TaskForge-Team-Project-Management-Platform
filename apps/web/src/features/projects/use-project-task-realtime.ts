import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { connectRealtime, getRealtimeSocket } from '@/lib/realtime-client';
import type {
  CommentChangedPayload,
  PresenceViewer,
  ProjectPresencePayload,
  RealtimeAuthorizationRevokedPayload,
  TaskChangedPayload,
} from '@/types/realtime';

interface UseProjectTaskRealtimeOptions {
  workspaceId: string | undefined;
  projectId: string | undefined;
  enabled?: boolean;
  currentUserId?: string | undefined;
  taskId?: string | undefined;
  onTaskChanged?: ((payload: TaskChangedPayload) => void) | undefined;
  onCommentChanged?: ((payload: CommentChangedPayload) => void) | undefined;
}

export interface ProjectRealtimeState {
  viewers: PresenceViewer[];
  viewerCount: number;
}

export function useProjectTaskRealtime({
  workspaceId,
  projectId,
  enabled = true,
  currentUserId,
  taskId,
  onTaskChanged,
  onCommentChanged,
}: UseProjectTaskRealtimeOptions): ProjectRealtimeState {
  const queryClient = useQueryClient();
  const [viewers, setViewers] = useState<PresenceViewer[]>([]);
  const [viewerCount, setViewerCount] = useState(0);
  const onTaskChangedRef = useRef(onTaskChanged);
  const onCommentChangedRef = useRef(onCommentChanged);

  useEffect(() => {
    onTaskChangedRef.current = onTaskChanged;
  }, [onTaskChanged]);

  useEffect(() => {
    onCommentChangedRef.current = onCommentChanged;
  }, [onCommentChanged]);

  useEffect(() => {
    if (!enabled || !workspaceId || !projectId) {
      setViewers([]);
      setViewerCount(0);
      return;
    }

    const socket = connectRealtime();
    if (!socket) {
      setViewers([]);
      setViewerCount(0);
      return;
    }

    let active = true;

    const clearPresence = () => {
      setViewers([]);
      setViewerCount(0);
    };

    const invalidateProjectTaskQueries = async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks', workspaceId, projectId] }),
      ]);
    };

    const invalidateTaskScopedQueries = async () => {
      if (!taskId) return;
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['task-comments', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({ queryKey: ['task', workspaceId, projectId, taskId] }),
        queryClient.invalidateQueries({
          queryKey: ['task-activity', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['workspaces', workspaceId, 'projects', projectId, 'activity'],
        }),
      ]);
    };

    const handleConnect = () => {
      clearPresence();
      void socket.emitWithAck('realtime:join-project', { v: 1, workspaceId, projectId });
      void invalidateProjectTaskQueries();
      void invalidateTaskScopedQueries();
    };

    const handleTaskChanged = (payload: TaskChangedPayload) => {
      if (!active) return;
      if (payload.workspaceId !== workspaceId || payload.projectId !== projectId) return;

      const isSelf = !!currentUserId && payload.actorUserId === currentUserId;

      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks', workspaceId, projectId] }),
        queryClient.invalidateQueries({
          queryKey: ['task', workspaceId, projectId, payload.taskId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['task-activity', workspaceId, projectId, payload.taskId],
        }),
      ]);

      if (!isSelf) {
        onTaskChangedRef.current?.(payload);
      }
    };

    const handleCommentChanged = (payload: CommentChangedPayload) => {
      if (!active) return;
      if (payload.workspaceId !== workspaceId || payload.projectId !== projectId) return;
      if (!taskId || payload.taskId !== taskId) return;

      void Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['task-comments', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({ queryKey: ['task', workspaceId, projectId, taskId] }),
        queryClient.invalidateQueries({
          queryKey: ['task-activity', workspaceId, projectId, taskId],
        }),
        queryClient.invalidateQueries({
          queryKey: ['workspaces', workspaceId, 'projects', projectId, 'activity'],
        }),
      ]);

      const isSelf = !!currentUserId && payload.actorUserId === currentUserId;
      if (!isSelf) {
        onCommentChangedRef.current?.(payload);
      }
    };

    const handlePresenceUpdated = (payload: ProjectPresencePayload) => {
      if (!active) return;
      if (payload.workspaceId !== workspaceId || payload.projectId !== projectId) return;

      const uniqueByUserId = new Map<string, PresenceViewer>();
      for (const viewer of payload.viewers) {
        if (!uniqueByUserId.has(viewer.userId)) {
          uniqueByUserId.set(viewer.userId, viewer);
        }
      }
      const uniqueViewers = [...uniqueByUserId.values()].slice(0, 20);
      setViewers(uniqueViewers);
      setViewerCount(Math.max(payload.viewerCount, uniqueViewers.length));
    };

    const handleAuthorizationRevoked = (payload: RealtimeAuthorizationRevokedPayload) => {
      if (!active) return;
      if (payload.scope === 'session') {
        clearPresence();
        return;
      }
      if (payload.scope === 'workspace' && payload.workspaceId === workspaceId) {
        clearPresence();
        return;
      }
      if (payload.scope === 'project' && payload.projectId === projectId) {
        clearPresence();
      }
    };

    const handleDisconnect = () => {
      clearPresence();
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('task:changed', handleTaskChanged);
    socket.on('comment:changed', handleCommentChanged);
    socket.on('presence:updated', handlePresenceUpdated);
    socket.on('realtime:authorization-revoked', handleAuthorizationRevoked);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      active = false;
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('task:changed', handleTaskChanged);
      socket.off('comment:changed', handleCommentChanged);
      socket.off('presence:updated', handlePresenceUpdated);
      socket.off('realtime:authorization-revoked', handleAuthorizationRevoked);
      clearPresence();
      const current = getRealtimeSocket();
      if (current?.connected) {
        void current.emitWithAck('realtime:leave-project', { v: 1, workspaceId, projectId });
      }
    };
  }, [currentUserId, enabled, projectId, queryClient, taskId, workspaceId]);

  return { viewers, viewerCount };
}
