import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectTaskRealtime } from '@/features/projects/use-project-task-realtime';
import { connectRealtime, getRealtimeSocket } from '@/lib/realtime-client';
import type { CommentChangedAction, CommentChangedPayload } from '@/types/realtime';

vi.mock('@/lib/realtime-client', () => ({
  connectRealtime: vi.fn(),
  getRealtimeSocket: vi.fn(),
}));

type Handler = (payload?: unknown) => void;

function createFakeSocket() {
  const handlers = new Map<string, Set<Handler>>();
  const socket = {
    connected: true,
    on: vi.fn((event: string, handler: Handler) => {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(handler);
    }),
    off: vi.fn((event: string, handler: Handler) => {
      handlers.get(event)?.delete(handler);
    }),
    emitWithAck: vi.fn().mockResolvedValue({
      ok: true,
      data: { workspaceId: 'ws1', projectId: 'p1' },
    }),
  };

  return {
    socket,
    emit(event: string, payload?: unknown) {
      for (const handler of [...(handlers.get(event) ?? [])]) {
        handler(payload);
      }
    },
  };
}

function commentPayload(
  action: CommentChangedAction,
  actorUserId = 'u2',
  taskId = 't1',
): CommentChangedPayload {
  return {
    v: 1,
    action,
    workspaceId: 'ws1',
    projectId: 'p1',
    taskId,
    commentId: 'c1',
    actorUserId,
    occurredAt: '2026-12-08T12:00:00.000Z',
  };
}

describe('useProjectTaskRealtime (Feature 27)', () => {
  let fakeSocket: ReturnType<typeof createFakeSocket>;
  let queryClient: QueryClient;
  let invalidateSpy: ReturnType<typeof vi.spyOn>;

  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }

  beforeEach(() => {
    fakeSocket = createFakeSocket();
    vi.mocked(connectRealtime).mockReturnValue(fakeSocket.socket as never);
    vi.mocked(getRealtimeSocket).mockReturnValue(fakeSocket.socket as never);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('invalidates comment/task/activity queries for every action and ignores other tasks', async () => {
    const onCommentChanged = vi.fn();
    const { result } = renderHook(
      () =>
        useProjectTaskRealtime({
          workspaceId: 'ws1',
          projectId: 'p1',
          taskId: 't1',
          currentUserId: 'u1',
          onCommentChanged,
        }),
      { wrapper },
    );

    await waitFor(() =>
      expect(fakeSocket.socket.emitWithAck).toHaveBeenCalledWith('realtime:join-project', {
        v: 1,
        workspaceId: 'ws1',
        projectId: 'p1',
      }),
    );

    for (const action of ['created', 'updated', 'deleted'] as const) {
      invalidateSpy.mockClear();
      onCommentChanged.mockClear();

      act(() => {
        fakeSocket.emit('comment:changed', commentPayload(action));
      });

      await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(4));
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['task-comments', 'ws1', 'p1', 't1'],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['task', 'ws1', 'p1', 't1'] });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['task-activity', 'ws1', 'p1', 't1'],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['workspaces', 'ws1', 'projects', 'p1', 'activity'],
      });
      expect(onCommentChanged).toHaveBeenCalledWith(expect.objectContaining({ action }));
    }

    invalidateSpy.mockClear();
    onCommentChanged.mockClear();
    await act(async () => {
      fakeSocket.emit('comment:changed', commentPayload('created', 'u2', 't2'));
      await Promise.resolve();
    });
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(onCommentChanged).not.toHaveBeenCalled();
    expect(result.current.viewers).toEqual([]);
  });

  it('does not notify the actor but still invalidates self-originated events', async () => {
    const onCommentChanged = vi.fn();
    renderHook(
      () =>
        useProjectTaskRealtime({
          workspaceId: 'ws1',
          projectId: 'p1',
          taskId: 't1',
          currentUserId: 'u1',
          onCommentChanged,
        }),
      { wrapper },
    );

    await waitFor(() => expect(fakeSocket.socket.emitWithAck).toHaveBeenCalled());
    invalidateSpy.mockClear();

    act(() => {
      fakeSocket.emit('comment:changed', commentPayload('updated', 'u1'));
    });

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(4));
    expect(onCommentChanged).not.toHaveBeenCalled();
  });

  it('joins on connect/reconnect and invalidates task-scoped queries', async () => {
    renderHook(
      () =>
        useProjectTaskRealtime({
          workspaceId: 'ws1',
          projectId: 'p1',
          taskId: 't1',
          currentUserId: 'u1',
        }),
      { wrapper },
    );

    await waitFor(() => expect(fakeSocket.socket.emitWithAck).toHaveBeenCalled());
    fakeSocket.socket.emitWithAck.mockClear();
    invalidateSpy.mockClear();

    act(() => {
      fakeSocket.emit('connect');
    });

    await waitFor(() =>
      expect(fakeSocket.socket.emitWithAck).toHaveBeenCalledWith('realtime:join-project', {
        v: 1,
        workspaceId: 'ws1',
        projectId: 'p1',
      }),
    );
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledTimes(6));
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['task-comments', 'ws1', 'p1', 't1'],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['task', 'ws1', 'p1', 't1'] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['task-activity', 'ws1', 'p1', 't1'],
    });
  });

  it('stores deduplicated presence and clears it on disconnect or revocation', async () => {
    const { result } = renderHook(
      () =>
        useProjectTaskRealtime({
          workspaceId: 'ws1',
          projectId: 'p1',
          taskId: 't1',
          currentUserId: 'u1',
        }),
      { wrapper },
    );

    await waitFor(() => expect(fakeSocket.socket.emitWithAck).toHaveBeenCalled());

    act(() => {
      fakeSocket.emit('presence:updated', {
        v: 1,
        workspaceId: 'ws1',
        projectId: 'p1',
        viewers: [
          { userId: 'u2', displayName: 'Grace' },
          { userId: 'u2', displayName: 'Grace' },
          { userId: 'u3', displayName: 'Ada' },
        ],
        viewerCount: 3,
        occurredAt: '2026-12-08T12:00:00.000Z',
      });
    });

    expect(result.current.viewers).toEqual([
      { userId: 'u2', displayName: 'Grace' },
      { userId: 'u3', displayName: 'Ada' },
    ]);
    expect(result.current.viewerCount).toBe(3);

    act(() => {
      fakeSocket.emit('presence:updated', {
        v: 1,
        workspaceId: 'ws1',
        projectId: 'other-project',
        viewers: [{ userId: 'u4', displayName: 'Someone else' }],
        viewerCount: 1,
        occurredAt: '2026-12-08T12:00:00.000Z',
      });
    });
    expect(result.current.viewers).toHaveLength(2);

    act(() => {
      fakeSocket.emit('disconnect');
    });
    expect(result.current.viewers).toEqual([]);
    expect(result.current.viewerCount).toBe(0);

    act(() => {
      fakeSocket.emit('presence:updated', {
        v: 1,
        workspaceId: 'ws1',
        projectId: 'p1',
        viewers: [{ userId: 'u2', displayName: 'Grace' }],
        viewerCount: 1,
        occurredAt: '2026-12-08T12:00:00.000Z',
      });
    });
    expect(result.current.viewers).toHaveLength(1);

    act(() => {
      fakeSocket.emit('realtime:authorization-revoked', {
        v: 1,
        scope: 'project',
        workspaceId: 'ws1',
        projectId: 'p1',
        reason: 'PROJECT_ACCESS_REVOKED',
      });
    });
    expect(result.current.viewers).toEqual([]);
  });
});
