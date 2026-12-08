import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  addCommentReaction,
  createTaskComment,
  deleteTaskComment,
  listMentionCandidates,
  listTaskComments,
  removeCommentReaction,
  updateTaskComment,
} from '@/features/projects/task-comment-api';
import { ApiError } from '@/lib/api-client';
import { REACTION_EMOJIS, type TaskComment } from '@/types/task-comment';

interface Props {
  workspaceId: string;
  projectId: string;
  taskId: string;
  canWrite: boolean;
  commentCount: number;
}

function formatTimestamp(value: string | null): string {
  if (!value) return '';
  return new Date(value).toLocaleString();
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

function getMentionQuery(value: string, cursor: number): string | null {
  const before = value.slice(0, cursor);
  const match = before.match(/(?:^|\s)@([^\s@]*)$/);
  return match ? (match[1] ?? '') : null;
}

export function TaskCommentsSection({
  workspaceId,
  projectId,
  taskId,
  canWrite,
  commentCount,
}: Props) {
  const queryClient = useQueryClient();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const didInitialScrollRef = useRef(false);
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<TaskComment[]>([]);
  const [body, setBody] = useState('');
  const [mentionQuery, setMentionQuery] = useState('');
  const [showMentions, setShowMentions] = useState(false);
  const [selectedMentions, setSelectedMentions] = useState<{ id: string; displayName: string }[]>(
    [],
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TaskComment | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const commentsQuery = useQuery({
    queryKey: ['task-comments', workspaceId, projectId, taskId, page],
    queryFn: () => listTaskComments(workspaceId, projectId, taskId, page, 20),
  });

  const items = useMemo(() => {
    if (page === 1) return commentsQuery.data?.items ?? [];
    const seen = new Set(loaded.map((c) => c.id));
    const merged = [...loaded];
    for (const c of commentsQuery.data?.items ?? []) {
      if (!seen.has(c.id)) merged.push(c);
    }
    return merged;
  }, [commentsQuery.data, loaded, page]);

  function scrollToBottom() {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = listRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });
    });
  }

  async function loadToLatest() {
    const first = await queryClient.fetchQuery({
      queryKey: ['task-comments', workspaceId, projectId, taskId, 1],
      queryFn: () => listTaskComments(workspaceId, projectId, taskId, 1, 20),
    });
    const lastPage = Math.max(1, Math.ceil(first.total / first.limit));
    if (lastPage === 1) {
      setLoaded([]);
      setPage(1);
      scrollToBottom();
      return;
    }

    const all = [...first.items];
    for (let p = 2; p <= lastPage; p++) {
      const pageData = await queryClient.fetchQuery({
        queryKey: ['task-comments', workspaceId, projectId, taskId, p],
        queryFn: () => listTaskComments(workspaceId, projectId, taskId, p, 20),
      });
      for (const c of pageData.items) {
        if (!all.some((x) => x.id === c.id)) all.push(c);
      }
    }

    const lastPageItems = all.slice((lastPage - 1) * first.limit);
    const previousItems = all.slice(0, (lastPage - 1) * first.limit);
    // Keep previous pages in "loaded" and show last page as current page.
    setLoaded(previousItems);
    setPage(lastPage);
    // Ensure current page query has data available.
    queryClient.setQueryData(['task-comments', workspaceId, projectId, taskId, lastPage], {
      ...first,
      page: lastPage,
      items: lastPageItems,
    });
    scrollToBottom();
  }

  useEffect(() => {
    if (didInitialScrollRef.current) return;
    if (!commentsQuery.data || commentsQuery.isFetching) return;
    didInitialScrollRef.current = true;
    void loadToLatest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentsQuery.data, commentsQuery.isFetching]);

  const candidatesQuery = useQuery({
    queryKey: ['mention-candidates', workspaceId, projectId, taskId, mentionQuery],
    queryFn: () => listMentionCandidates(workspaceId, projectId, taskId, mentionQuery),
    enabled: canWrite && showMentions,
  });

  function resetComposer() {
    setBody('');
    setMentionQuery('');
    setShowMentions(false);
    setSelectedMentions([]);
    setFormError(null);
  }

  async function refreshComments(options?: { scrollToLatest?: boolean }) {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['task-comments', workspaceId, projectId, taskId],
      }),
      queryClient.invalidateQueries({ queryKey: ['task', workspaceId, projectId, taskId] }),
      queryClient.invalidateQueries({
        queryKey: ['task-activity', workspaceId, projectId, taskId],
      }),
    ]);

    if (options?.scrollToLatest) {
      await loadToLatest();
      return;
    }

    // Keep existing simple refresh behavior for edit/delete.
    setLoaded([]);
    setPage(1);
  }

  const createMutation = useMutation({
    mutationFn: () => {
      const mentionUserIds = selectedMentions
        .filter((m) => body.includes(`@${m.displayName}`))
        .map((m) => m.id);
      return createTaskComment(workspaceId, projectId, taskId, { body, mentionUserIds });
    },
    onSuccess: async () => {
      resetComposer();
      await refreshComments({ scrollToLatest: true });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const updateMutation = useMutation({
    mutationFn: (commentId: string) => {
      const mentionUserIds = selectedMentions
        .filter((m) => editBody.includes(`@${m.displayName}`))
        .map((m) => m.id);
      return updateTaskComment(workspaceId, projectId, taskId, commentId, {
        body: editBody,
        mentionUserIds,
      });
    },
    onSuccess: async () => {
      setEditingId(null);
      setEditBody('');
      setSelectedMentions([]);
      setShowMentions(false);
      await refreshComments();
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId: string) => deleteTaskComment(workspaceId, projectId, taskId, commentId),
    onSuccess: async () => {
      setDeleteTarget(null);
      await refreshComments();
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const reactionMutation = useMutation({
    mutationFn: ({
      comment,
      emoji,
    }: {
      comment: TaskComment;
      emoji: (typeof REACTION_EMOJIS)[number];
    }) => {
      const reacted = comment.reactions.find((r) => r.emoji === emoji)?.reactedByCurrentUser;
      return reacted
        ? removeCommentReaction(workspaceId, projectId, taskId, comment.id, emoji)
        : addCommentReaction(workspaceId, projectId, taskId, comment.id, emoji);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['task-comments', workspaceId, projectId, taskId],
      });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function handleBodyChange(value: string, cursor: number) {
    setBody(value);
    const q = getMentionQuery(value, cursor);
    if (q === null) {
      setShowMentions(false);
      setMentionQuery('');
    } else {
      setShowMentions(true);
      setMentionQuery(q);
    }
  }

  function handleEditBodyChange(value: string, cursor: number) {
    setEditBody(value);
    const q = getMentionQuery(value, cursor);
    if (q === null) {
      setShowMentions(false);
      setMentionQuery('');
    } else {
      setShowMentions(true);
      setMentionQuery(q);
    }
  }

  function insertMention(user: { id: string; displayName: string }, isEdit: boolean) {
    const current = isEdit ? editBody : body;
    const ref = textareaRef.current;
    const cursor = ref?.selectionStart ?? current.length;
    const before = current.slice(0, cursor);
    const after = current.slice(cursor);
    const replacedBefore = before.replace(/(?:^|\s)@([^\s@]*)$/, (m) =>
      m.replace(/@([^\s@]*)$/, `@${user.displayName} `),
    );
    const next = `${replacedBefore}${after}`;
    if (isEdit) setEditBody(next);
    else setBody(next);
    setSelectedMentions((prev) => (prev.some((m) => m.id === user.id) ? prev : [...prev, user]));
    setShowMentions(false);
    setMentionQuery('');
    requestAnimationFrame(() => ref?.focus());
  }

  function startEdit(comment: TaskComment) {
    setEditingId(comment.id);
    setEditBody(comment.body ?? '');
    setSelectedMentions(comment.mentions);
    setFormError(null);
    setShowMentions(false);
  }

  const canLoadMore = (commentsQuery.data?.total ?? 0) > items.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Comments</CardTitle>
        <CardDescription>
          {commentCount} comment{commentCount === 1 ? '' : 's'}. Use @ to mention project members.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {formError ? (
          <p
            role="alert"
            className="rounded-md border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
          >
            {formError}
          </p>
        ) : null}
        {commentsQuery.isLoading ? <p className="text-sm text-muted">Loading comments...</p> : null}
        {commentsQuery.isError ? (
          <p
            role="alert"
            className="rounded-md border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
          >
            {errorMessage(commentsQuery.error)}
          </p>
        ) : null}
        {!commentsQuery.isLoading && items.length === 0 ? (
          <p className="text-sm text-muted">No comments yet.</p>
        ) : null}

        <div ref={listRef} className="max-h-[28rem] overflow-y-auto pr-1">
          <ul className="space-y-4">
            {items.map((comment) => (
              <li key={comment.id} className="border-border rounded-md border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-ink">{comment.author.displayName}</p>
                    <p className="text-xs text-muted">
                      {formatTimestamp(comment.createdAt)}
                      {comment.editedAt ? ` (edited ${formatTimestamp(comment.editedAt)})` : ''}
                    </p>
                  </div>
                  {!comment.isDeleted ? (
                    <div className="flex gap-2">
                      {comment.canEdit ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => startEdit(comment)}
                        >
                          Edit
                        </Button>
                      ) : null}
                      {comment.canDelete ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteTarget(comment)}
                        >
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {comment.isDeleted ? (
                  <p className="mt-2 text-sm text-muted italic">Comment deleted.</p>
                ) : editingId === comment.id ? (
                  <div className="mt-3 space-y-3">
                    <textarea
                      ref={textareaRef}
                      aria-label="Edit comment"
                      className="min-h-24 w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink"
                      value={editBody}
                      onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                        handleEditBodyChange(
                          e.target.value,
                          e.target.selectionStart ?? e.target.value.length,
                        )
                      }
                    />
                    {showMentions && (candidatesQuery.data?.items?.length ?? 0) > 0 ? (
                      <div className="border-border rounded-md border bg-surface p-2">
                        <p className="mb-2 text-xs text-muted">Mention a project member</p>
                        <div className="flex flex-wrap gap-2">
                          {candidatesQuery.data!.items.map((candidate) => (
                            <button
                              key={candidate.id}
                              type="button"
                              className="border-border hover:border-accent rounded-full border px-2 py-1 text-xs text-ink"
                              onClick={() => insertMention(candidate, true)}
                            >
                              @{candidate.displayName}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        isLoading={updateMutation.isPending}
                        onClick={() => updateMutation.mutate(comment.id)}
                        disabled={editBody.trim().length === 0}
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingId(null);
                          setShowMentions(false);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="mt-2 text-sm whitespace-pre-wrap text-ink">{comment.body}</p>
                    {comment.mentions.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {comment.mentions.map((m) => (
                          <Badge key={m.id} variant="neutral">
                            @{m.displayName}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </>
                )}

                {!comment.isDeleted ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {REACTION_EMOJIS.map((emoji) => {
                      const reaction = comment.reactions.find((r) => r.emoji === emoji);
                      const active = reaction?.reactedByCurrentUser ?? false;
                      const names = reaction?.reactors.map((r) => r.displayName).join(', ');
                      const title = names ? `${emoji} by ${names}` : `React with ${emoji}`;
                      return (
                        <button
                          key={emoji}
                          type="button"
                          title={title}
                          aria-label={title}
                          aria-pressed={active}
                          disabled={!comment.canReact || reactionMutation.isPending}
                          className={`rounded-full border px-2 py-1 text-xs ${active ? 'border-accent bg-accent/10 text-ink' : 'border-border text-muted'} disabled:opacity-50`}
                          onClick={() => reactionMutation.mutate({ comment, emoji })}
                        >
                          {emoji} {reaction?.count ?? 0}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>

        {canLoadMore ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setLoaded(items);
              setPage((p) => p + 1);
            }}
            isLoading={commentsQuery.isFetching}
          >
            Load more
          </Button>
        ) : null}

        {canWrite ? (
          <div className="border-border space-y-3 border-t pt-4">
            <h3 className="text-sm font-medium text-ink">Add comment</h3>
            <textarea
              ref={editingId ? undefined : textareaRef}
              aria-label="Comment body"
              className="min-h-24 w-full rounded-lg border border-line bg-canvas/40 px-3 py-2 text-sm text-ink"
              value={body}
              onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                handleBodyChange(e.target.value, e.target.selectionStart ?? e.target.value.length)
              }
              placeholder="Write a comment... Use @ to mention a project member"
            />
            {showMentions && !editingId && (candidatesQuery.data?.items?.length ?? 0) > 0 ? (
              <div className="border-border rounded-md border bg-surface p-2">
                <p className="mb-2 text-xs text-muted">Mention a project member</p>
                <div className="flex flex-wrap gap-2">
                  {candidatesQuery.data!.items.map((candidate) => (
                    <button
                      key={candidate.id}
                      type="button"
                      className="border-border hover:border-accent rounded-full border px-2 py-1 text-xs text-ink"
                      onClick={() => insertMention(candidate, false)}
                    >
                      @{candidate.displayName}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <Button
              type="button"
              onClick={() => createMutation.mutate()}
              isLoading={createMutation.isPending}
              disabled={body.trim().length === 0}
            >
              Post comment
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted">
            You have read-only access to comments in this project.
          </p>
        )}
      </CardContent>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete comment?</DialogTitle>
            <DialogDescription>
              The comment will be replaced by a deleted tombstone. This preserves comment history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Delete comment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
