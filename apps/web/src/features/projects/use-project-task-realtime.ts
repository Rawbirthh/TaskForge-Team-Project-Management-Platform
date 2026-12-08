import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { connectRealtime, getRealtimeSocket } from '@/lib/realtime-client';
import type { TaskChangedPayload } from '@/types/realtime';

interface UseProjectTaskRealtimeOptions {
  workspaceId: string | undefined;
  projectId: string | undefined;
  enabled?: boolean;
  currentUserId?: string | undefined;
  onTaskChanged?: ((payload: TaskChangedPayload) => void) | undefined;
}

export function useProjectTaskRealtime({
  workspaceId,
  projectId,
  enabled = true,
  currentUserId,
  onTaskChanged,
}: UseProjectTaskRealtimeOptions): void {
  const queryClient = useQueryClient();
  const onTaskChangedRef = useRef(onTaskChanged);

  useEffect(() => {
    onTaskChangedRef.current = onTaskChanged;
  }, [onTaskChanged]);

  useEffect(() => {
    if (!enabled || !workspaceId || !projectId) return;

    const socket = connectRealtime();
    if (!socket) return;

    let active = true;

    const invalidateProjectTaskQueries = async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['board', workspaceId, projectId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks', workspaceId, projectId] }),
      ]);
    };

    const handleConnect = () => {
      void socket.emitWithAck('realtime:join-project', { v: 1, workspaceId, projectId });
      void invalidateProjectTaskQueries();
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

    socket.on('connect', handleConnect);
    socket.on('task:changed', handleTaskChanged);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      active = false;
      socket.off('connect', handleConnect);
      socket.off('task:changed', handleTaskChanged);
      const current = getRealtimeSocket();
      if (current?.connected) {
        void current.emitWithAck('realtime:leave-project', { v: 1, workspaceId, projectId });
      }
    };
  }, [currentUserId, enabled, projectId, queryClient, workspaceId]);
}
