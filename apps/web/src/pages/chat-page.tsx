import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessagesSquare, Pencil, SendHorizontal, Trash2, UserRoundPlus } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';
import { useSelectedWorkspace } from '@/features/workspaces/selected-workspace-context';
import {
  createOrGetDm,
  deleteChatMessage,
  editChatMessage,
  listChatConversations,
  listChatMessages,
  sendChatMessage,
} from '@/features/chat/chat-api';
import { useChatRealtime } from '@/features/chat/use-chat-realtime';
import { ApiError, apiRequest } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import type { ChatConversationSummary, ChatMessage } from '@/types/chat';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-state';

const MESSAGE_PAGE_SIZE = 30;

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

interface WorkspaceMemberOption {
  userId: string;
  displayName: string;
  email: string;
}

interface MembersResponse {
  items: Array<{
    membership: { userId: string; status: string };
    user: { id: string; displayName: string; email: string };
  }>;
}

async function listActiveWorkspaceMembers(workspaceId: string): Promise<WorkspaceMemberOption[]> {
  const data = await apiRequest<MembersResponse>(
    `/workspaces/${workspaceId}/members?status=ACTIVE&limit=50&page=1`,
  );
  return data.items.map((item) => ({
    userId: item.user.id,
    displayName: item.user.displayName,
    email: item.user.email,
  }));
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function conversationLabel(
  conversation: ChatConversationSummary,
  currentUserId: string | undefined,
  currentUserDisplayName?: string,
): string {
  if (conversation.type === 'WORKSPACE_CHANNEL') return conversation.name ?? 'General';

  const others = conversation.participants.filter((p) => {
    if (currentUserId && p.userId === currentUserId) return false;
    if (!currentUserId && currentUserDisplayName && p.displayName === currentUserDisplayName) {
      return false;
    }
    return true;
  });

  if (others.length === 1) return others[0]!.displayName;
  if (others.length > 1) return others.map((p) => p.displayName).join(', ');

  // Identity not resolved yet: show a neutral label instead of the current user's name.
  return 'Direct message';
}

export function ChatPage() {
  const { user } = useAuth();
  const { selectedWorkspaceId, setSelectedWorkspaceId } = useSelectedWorkspace();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedConversationId = searchParams.get('conversation');
  const requestedWorkspaceId = searchParams.get('workspace');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(
    requestedConversationId,
  );
  const [draft, setDraft] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [dmTargetUserId, setDmTargetUserId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const prevScrollHeightRef = useRef<number | null>(null);

  // Deep-link from notification: switch workspace / open target conversation.
  useEffect(() => {
    if (requestedWorkspaceId && requestedWorkspaceId !== selectedWorkspaceId) {
      setSelectedWorkspaceId(requestedWorkspaceId);
    }
  }, [requestedWorkspaceId, selectedWorkspaceId, setSelectedWorkspaceId]);

  useEffect(() => {
    if (!requestedConversationId) return;
    setSelectedConversationId(requestedConversationId);
    const next = new URLSearchParams(searchParams);
    next.delete('conversation');
    next.delete('workspace');
    setSearchParams(next, { replace: true });
  }, [requestedConversationId, searchParams, setSearchParams]);

  const workspaceId = selectedWorkspaceId;

  const conversationsQuery = useQuery({
    queryKey: ['chat-conversations', workspaceId],
    queryFn: () => listChatConversations(workspaceId!),
    enabled: Boolean(workspaceId),
  });

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId, 'active-chat'],
    queryFn: () => listActiveWorkspaceMembers(workspaceId!),
    enabled: Boolean(workspaceId),
  });

  const conversations = useMemo(() => conversationsQuery.data ?? [], [conversationsQuery.data]);

  useEffect(() => {
    if (!conversations.length) return;
    if (selectedConversationId && conversations.some((c) => c.id === selectedConversationId))
      return;
    // If a deep-linked conversation was requested but isn't in this workspace list
    // (stale link / wrong workspace still switching), fall back to General.
    const general = conversations.find((c) => c.type === 'WORKSPACE_CHANNEL');
    setSelectedConversationId((general ?? conversations[0])!.id);
  }, [conversations, selectedConversationId]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedConversationId) ?? null,
    [conversations, selectedConversationId],
  );

  useChatRealtime(workspaceId, selectedConversationId);

  const messagesQuery = useInfiniteQuery({
    queryKey: ['chat-messages', workspaceId, selectedConversationId],
    queryFn: ({ pageParam }) =>
      listChatMessages(workspaceId!, selectedConversationId!, {
        limit: MESSAGE_PAGE_SIZE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
    enabled: Boolean(workspaceId && selectedConversationId),
  });

  // Pages arrive newest-first; each page's items are oldest-to-newest.
  const messageItems = useMemo(
    () => [...(messagesQuery.data?.pages ?? [])].reverse().flatMap((page) => page.items),
    [messagesQuery.data],
  );

  const loadOlderMessages = async () => {
    const el = messagesScrollRef.current;
    if (!el || !messagesQuery.hasNextPage || messagesQuery.isFetchingNextPage) return;
    prevScrollHeightRef.current = el.scrollHeight;
    await messagesQuery.fetchNextPage();
  };

  const handleMessagesScroll = () => {
    const el = messagesScrollRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 80 && messagesQuery.hasNextPage && !messagesQuery.isFetchingNextPage) {
      void loadOlderMessages();
    }
  };

  useEffect(() => {
    atBottomRef.current = true;
    prevScrollHeightRef.current = null;
  }, [selectedConversationId]);

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    if (prevScrollHeightRef.current !== null) {
      // Keep the reader's position when older messages are prepended.
      el.scrollTop = el.scrollHeight - prevScrollHeightRef.current;
      prevScrollHeightRef.current = null;
      return;
    }
    if (atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [selectedConversationId, messageItems.length]);

  const invalidateChat = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['chat-conversations', workspaceId] }),
      queryClient.invalidateQueries({
        queryKey: ['chat-messages', workspaceId, selectedConversationId],
      }),
    ]);
  };

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!workspaceId || !selectedConversationId) throw new Error('No conversation selected');
      return sendChatMessage(workspaceId, selectedConversationId, draft.trim());
    },
    onSuccess: async () => {
      setDraft('');
      setActionError(null);
      await invalidateChat();
    },
    onError: (error) => setActionError(getErrorMessage(error, 'Could not send message.')),
  });

  const editMutation = useMutation({
    mutationFn: async (messageId: string) => {
      if (!workspaceId || !selectedConversationId) throw new Error('No conversation selected');
      return editChatMessage(workspaceId, selectedConversationId, messageId, editDraft.trim());
    },
    onSuccess: async () => {
      setEditingMessageId(null);
      setEditDraft('');
      setActionError(null);
      await invalidateChat();
    },
    onError: (error) => setActionError(getErrorMessage(error, 'Could not edit message.')),
  });

  const deleteMutation = useMutation({
    mutationFn: async (messageId: string) => {
      if (!workspaceId || !selectedConversationId) throw new Error('No conversation selected');
      return deleteChatMessage(workspaceId, selectedConversationId, messageId);
    },
    onSuccess: async () => {
      setActionError(null);
      await invalidateChat();
    },
    onError: (error) => setActionError(getErrorMessage(error, 'Could not delete message.')),
  });

  const dmMutation = useMutation({
    mutationFn: async () => {
      if (!workspaceId || !dmTargetUserId) throw new Error('Select a member');
      return createOrGetDm(workspaceId, dmTargetUserId);
    },
    onSuccess: async (result) => {
      setActionError(null);
      setDmTargetUserId('');
      await queryClient.invalidateQueries({ queryKey: ['chat-conversations', workspaceId] });
      setSelectedConversationId(result.conversation.id);
    },
    onError: (error) => setActionError(getErrorMessage(error, 'Could not start direct message.')),
  });

  const memberOptions = (membersQuery.data ?? []).filter((m) => m.userId !== user?.id);

  if (!workspaceId) {
    return <EmptyState title="Select a workspace" description="Choose a workspace to use chat." />;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-ink">
          <MessagesSquare className="h-6 w-6" aria-hidden="true" />
          Team chat
        </h1>
        <p className="text-sm text-muted">
          Workspace-scoped General channel and 1:1 direct messages. Messages are visible only to
          authorized workspace members.
        </p>
      </div>

      {actionError ? (
        <div
          className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
          role="alert"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="min-h-[560px]">
          <CardHeader>
            <CardTitle>Conversations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted" htmlFor="dm-member">
                Start direct message
              </label>
              <div className="flex gap-2">
                <select
                  id="dm-member"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-canvas/40 px-3 text-sm text-ink"
                  value={dmTargetUserId}
                  onChange={(e) => setDmTargetUserId(e.target.value)}
                  disabled={membersQuery.isPending || memberOptions.length === 0}
                >
                  <option value="">
                    {membersQuery.isPending
                      ? 'Loading members...'
                      : memberOptions.length === 0
                        ? 'No other active members'
                        : 'Select active member...'}
                  </option>
                  {memberOptions.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!dmTargetUserId || dmMutation.isPending}
                  onClick={() => dmMutation.mutate()}
                  aria-label="Start direct message"
                >
                  <UserRoundPlus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              {!membersQuery.isPending && !membersQuery.isError && memberOptions.length === 0 ? (
                <p className="text-xs text-muted">
                  Invite or add another active workspace member to start a 1:1 DM.
                </p>
              ) : null}
            </div>

            {conversationsQuery.isPending ? (
              <LoadingState label="Loading conversations..." />
            ) : null}
            {conversationsQuery.isError ? (
              <ErrorState
                title="Could not load conversations"
                description={getErrorMessage(conversationsQuery.error, 'Please try again.')}
                onRetry={() => void conversationsQuery.refetch()}
              />
            ) : null}

            {!conversationsQuery.isPending && !conversationsQuery.isError ? (
              <div className="space-y-1">
                {conversations.map((conversation) => (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() => setSelectedConversationId(conversation.id)}
                    className={cn(
                      'w-full rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                      selectedConversationId === conversation.id
                        ? 'border-brand/40 bg-brand/10 text-ink'
                        : 'border-transparent bg-canvas/30 text-muted hover:border-line hover:text-ink',
                    )}
                  >
                    <div className="font-medium">
                      {conversationLabel(conversation, user?.id, user?.displayName)}
                    </div>
                    <div className="text-xs text-muted">
                      {conversation.type === 'WORKSPACE_CHANNEL'
                        ? 'Workspace channel'
                        : 'Direct message'}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="flex h-[calc(100vh-220px)] min-h-[560px] flex-col">
          <CardHeader>
            <CardTitle>
              {selectedConversation
                ? conversationLabel(selectedConversation, user?.id, user?.displayName)
                : 'Messages'}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col">
            {!selectedConversationId ? (
              <EmptyState
                title="No conversation selected"
                description="Pick a conversation to start chatting."
              />
            ) : (
              <>
                <div
                  ref={messagesScrollRef}
                  onScroll={handleMessagesScroll}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto rounded-lg border border-line bg-canvas/20 p-3"
                  aria-live="polite"
                >
                  {messagesQuery.hasNextPage ? (
                    <div className="flex justify-center pb-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void loadOlderMessages()}
                        disabled={messagesQuery.isFetchingNextPage}
                      >
                        {messagesQuery.isFetchingNextPage
                          ? 'Loading older messages...'
                          : 'Load older messages'}
                      </Button>
                    </div>
                  ) : null}
                  {messagesQuery.isPending ? <LoadingState label="Loading messages..." /> : null}
                  {messagesQuery.isError ? (
                    <ErrorState
                      title="Could not load messages"
                      description={getErrorMessage(messagesQuery.error, 'Please try again.')}
                      onRetry={() => void messagesQuery.refetch()}
                    />
                  ) : null}
                  {!messagesQuery.isPending &&
                  !messagesQuery.isError &&
                  messageItems.length === 0 ? (
                    <EmptyState
                      title="No messages yet"
                      description="Send the first message to start the conversation."
                    />
                  ) : null}

                  {messageItems.map((message) => (
                    <MessageRow
                      key={message.id}
                      message={message}
                      isOwn={message.authorUserId === user?.id}
                      isEditing={editingMessageId === message.id}
                      editDraft={editDraft}
                      onEditDraftChange={setEditDraft}
                      onStartEdit={() => {
                        setEditingMessageId(message.id);
                        setEditDraft(message.body ?? '');
                        setActionError(null);
                      }}
                      onCancelEdit={() => {
                        setEditingMessageId(null);
                        setEditDraft('');
                      }}
                      onSaveEdit={() => editMutation.mutate(message.id)}
                      onDelete={() => {
                        if (window.confirm('Delete this message?'))
                          deleteMutation.mutate(message.id);
                      }}
                      isSaving={editMutation.isPending}
                      isDeleting={deleteMutation.isPending}
                    />
                  ))}
                </div>

                <form
                  className="mt-3 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!draft.trim() || sendMutation.isPending) return;
                    sendMutation.mutate();
                  }}
                >
                  <Input
                    aria-label="Message"
                    placeholder="Write a message..."
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={2000}
                  />
                  <Button type="submit" disabled={!draft.trim() || sendMutation.isPending}>
                    <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                    <span className="ml-2">Send</span>
                  </Button>
                </form>
                <p className="mt-1 text-xs text-muted">Plain text only. Max 2000 characters.</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function MessageRow(props: {
  message: ChatMessage;
  isOwn: boolean;
  isEditing: boolean;
  editDraft: string;
  onEditDraftChange: (value: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onDelete: () => void;
  isSaving: boolean;
  isDeleting: boolean;
}) {
  const { message, isOwn } = props;
  const deleted = Boolean(message.deletedAt);

  return (
    <div className={cn('flex', isOwn ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl border px-3 py-2 shadow-sm',
          isOwn
            ? 'rounded-br-md border-brand/20 bg-brand/10'
            : 'rounded-bl-md border-line bg-surface/80',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div
              className={cn(
                'flex flex-wrap items-center gap-x-2 gap-y-1 text-xs',
                isOwn && 'justify-end',
              )}
            >
              <span className="font-medium text-ink">
                {isOwn ? 'You' : message.authorDisplayName}
              </span>
              <span className="text-muted">{formatTime(message.createdAt)}</span>
              {message.editedAt && !deleted ? <span className="text-muted">(edited)</span> : null}
            </div>

            {props.isEditing ? (
              <div className="mt-2 space-y-2">
                <Input
                  aria-label="Edit message"
                  value={props.editDraft}
                  onChange={(e) => props.onEditDraftChange(e.target.value)}
                  maxLength={2000}
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={props.onSaveEdit}
                    disabled={!props.editDraft.trim() || props.isSaving}
                  >
                    Save
                  </Button>
                  <Button type="button" size="sm" variant="secondary" onClick={props.onCancelEdit}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <p
                className={cn(
                  'mt-1 text-sm break-words whitespace-pre-wrap',
                  deleted ? 'text-muted italic' : 'text-ink',
                )}
              >
                {deleted ? 'Message deleted' : message.body}
              </p>
            )}
          </div>

          {isOwn && !deleted && !props.isEditing ? (
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                className="rounded-md p-1 text-muted hover:bg-canvas hover:text-ink"
                aria-label="Edit message"
                onClick={props.onStartEdit}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="rounded-md p-1 text-muted hover:bg-danger/10 hover:text-danger"
                aria-label="Delete message"
                onClick={props.onDelete}
                disabled={props.isDeleting}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
