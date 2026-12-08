import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { connectRealtime, getRealtimeSocket } from '@/lib/realtime-client';
import type { NotificationCreatedPayload, NotificationUnreadCountPayload } from '@/types/realtime';

export function useNotificationRealtime(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    const socket = connectRealtime();
    if (!socket) return;

    const onCreated = (_payload: NotificationCreatedPayload) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onUnreadCount = (_payload: NotificationUnreadCountPayload) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', 'unread-count'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    socket.on('notification:created', onCreated);
    socket.on('notification:unread-count', onUnreadCount);

    return () => {
      const active = getRealtimeSocket();
      active?.off('notification:created', onCreated);
      active?.off('notification:unread-count', onUnreadCount);
    };
  }, [enabled, queryClient]);
}
