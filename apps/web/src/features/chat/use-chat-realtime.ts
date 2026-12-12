import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  connectRealtime,
  getRealtimeSocket,
  joinConversationRoom,
  leaveConversationRoom,
} from '@/lib/realtime-client';
import type { ChatMessageChangedPayload } from '@/types/realtime';

export function useChatRealtime(workspaceId: string | null, conversationId: string | null) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!workspaceId || !conversationId) return;

    let cancelled = false;
    const socket = connectRealtime();
    if (!socket) return;

    const invalidate = () => {
      void queryClient.invalidateQueries({
        queryKey: ['chat-messages', workspaceId, conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ['chat-conversations', workspaceId] });
    };

    const onChanged = (payload: ChatMessageChangedPayload) => {
      if (payload.workspaceId !== workspaceId || payload.conversationId !== conversationId) return;
      invalidate();
    };

    const onConnect = () => {
      void joinConversationRoom(workspaceId, conversationId).then((result) => {
        if (cancelled) return;
        if (result.ok) invalidate();
      });
    };

    socket.on('chat:message-created', onChanged);
    socket.on('chat:message-updated', onChanged);
    socket.on('chat:message-deleted', onChanged);
    socket.on('connect', onConnect);

    void joinConversationRoom(workspaceId, conversationId).then((result) => {
      if (cancelled) return;
      if (result.ok) invalidate();
    });

    return () => {
      cancelled = true;
      socket.off('chat:message-created', onChanged);
      socket.off('chat:message-updated', onChanged);
      socket.off('chat:message-deleted', onChanged);
      socket.off('connect', onConnect);
      void leaveConversationRoom(workspaceId, conversationId);
      // keep socket shared; do not disconnect globally
      void getRealtimeSocket();
    };
  }, [conversationId, queryClient, workspaceId]);
}
