import { prisma } from '../lib/prisma.js';
import { AppError } from '../errors/app-error.js';
import { canManageProjectAccess, canWriteTaskAccess } from '../policies/workspace.policy.js';
import { assertProjectNotArchived, resolveProjectAccess } from './project-access.js';
import type {
  CreateTaskCommentInput,
  MentionCandidatesQueryInput,
  TaskCommentListQueryInput,
  UpdateTaskCommentInput,
} from '../schemas/task-comment.schemas.js';
import { recordTaskActivity } from './task-activity.service.js';
import { assertWorkspaceWritable } from './workspace-lifecycle.service.js';
import { publishCommentChanged } from '../realtime/comment-realtime.publisher.js';
import { createNotificationsForRecipients } from './notification.service.js';

const REACTION_EMOJIS = ['👍', '❤️', '😄', '🎉', '😕', '👀'] as const;
type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

interface CommentRow {
  id: string;
  taskId: string;
  body: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  author: { id: string; displayName: string };
  mentions: { user: { id: string; displayName: string } }[];
  reactions: { userId: string; emoji: string; user: { id: string; displayName: string } }[];
}

export interface CommentDto {
  id: string;
  taskId: string;
  author: { id: string; displayName: string };
  body: string | null;
  mentions: { id: string; displayName: string }[];
  reactions: {
    emoji: ReactionEmoji;
    count: number;
    reactedByCurrentUser: boolean;
    reactors: { id: string; displayName: string }[];
  }[];
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isDeleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canReact: boolean;
}

export interface CommentListResult {
  items: CommentDto[];
  page: number;
  limit: number;
  total: number;
}

const commentSelect = {
  id: true,
  taskId: true,
  body: true,
  editedAt: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, displayName: true } },
  mentions: { select: { user: { select: { id: true, displayName: true } } } },
  reactions: {
    select: { userId: true, emoji: true, user: { select: { id: true, displayName: true } } },
  },
} as const;

function isReactionEmoji(value: string): value is ReactionEmoji {
  return (REACTION_EMOJIS as readonly string[]).includes(value);
}

function toReactionSummary(
  rows: { userId: string; emoji: string; user: { id: string; displayName: string } }[],
  actorUserId: string,
) {
  const byEmoji = new Map<
    ReactionEmoji,
    {
      count: number;
      reactedByCurrentUser: boolean;
      reactors: { id: string; displayName: string }[];
    }
  >();
  for (const row of rows) {
    if (!isReactionEmoji(row.emoji)) continue;
    const current = byEmoji.get(row.emoji) ?? {
      count: 0,
      reactedByCurrentUser: false,
      reactors: [],
    };
    current.count += 1;
    current.reactors.push(row.user);
    if (row.userId === actorUserId) current.reactedByCurrentUser = true;
    byEmoji.set(row.emoji, current);
  }
  return REACTION_EMOJIS.filter((emoji) => byEmoji.has(emoji)).map((emoji) => ({
    emoji,
    ...byEmoji.get(emoji)!,
  }));
}

function toDto(
  row: CommentRow,
  actorUserId: string,
  permissions: { canWrite: boolean; canManage: boolean },
): CommentDto {
  const isDeleted = row.deletedAt !== null;
  const isAuthor = row.author.id === actorUserId;
  return {
    id: row.id,
    taskId: row.taskId,
    author: row.author,
    body: isDeleted ? null : row.body,
    mentions: isDeleted
      ? []
      : row.mentions
          .map((m) => m.user)
          .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id)),
    reactions: isDeleted ? [] : toReactionSummary(row.reactions, actorUserId),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    isDeleted,
    canEdit: !isDeleted && isAuthor && permissions.canWrite,
    canDelete:
      !isDeleted &&
      (isAuthor || permissions.canManage) &&
      (isAuthor ? permissions.canWrite : permissions.canManage),
    canReact: !isDeleted && permissions.canWrite,
  };
}

async function assertTaskInProject(workspaceId: string, projectId: string, taskId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId, workspaceId },
    select: { id: true, archivedAt: true },
  });
  if (!task) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  return task;
}

async function getAccess(workspaceId: string, projectId: string, actorUserId: string) {
  const access = await resolveProjectAccess(workspaceId, projectId, actorUserId);
  const canWrite = canWriteTaskAccess(
    access.workspaceRole,
    access.projectRole,
    access.isCreatorWithoutRow,
  );
  const canManage = canManageProjectAccess(
    access.workspaceRole,
    access.projectRole,
    access.isCreatorWithoutRow,
  );
  return { access, canWrite, canManage };
}

async function assertMentionEligibility(
  workspaceId: string,
  projectId: string,
  mentionUserIds: string[],
) {
  if (mentionUserIds.length === 0) return;

  const memberships = await prisma.workspaceMembership.findMany({
    where: { workspaceId, userId: { in: mentionUserIds }, status: 'ACTIVE' },
    select: { userId: true },
  });
  const activeWorkspaceMemberIds = new Set(memberships.map((m) => m.userId));

  const projectMemberships = await prisma.projectMembership.findMany({
    where: { projectId, userId: { in: mentionUserIds }, status: 'ACTIVE' },
    select: { userId: true, role: true },
  });
  const projectByUser = new Map(projectMemberships.map((m) => [m.userId, m]));

  for (const userId of mentionUserIds) {
    const pm = projectByUser.get(userId);
    const isEligibleProjectMember =
      !!pm &&
      activeWorkspaceMemberIds.has(userId) &&
      (pm.role === 'MANAGER' || pm.role === 'CONTRIBUTOR' || pm.role === 'VIEWER');
    if (!isEligibleProjectMember) {
      throw new AppError(
        400,
        'INVALID_MENTION',
        'Mentioned user is not eligible for this project',
        [
          {
            path: 'mentionUserIds',
            message: `User ${userId} is not an eligible project participant`,
          },
        ],
      );
    }
  }
}

async function findCommentOr404(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
) {
  const row = await prisma.taskComment.findFirst({
    where: { id: commentId, taskId, projectId, workspaceId },
    select: commentSelect,
  });
  if (!row) throw new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
  return row;
}

export async function getTaskCommentCount(workspaceId: string, projectId: string, taskId: string) {
  return prisma.taskComment.count({ where: { workspaceId, projectId, taskId, deletedAt: null } });
}

export async function listTaskComments(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  query: TaskCommentListQueryInput,
): Promise<CommentListResult> {
  const { canWrite, canManage } = await getAccess(workspaceId, projectId, actorUserId);
  await assertTaskInProject(workspaceId, projectId, taskId);

  const where = { workspaceId, projectId, taskId };
  const [total, rows] = await Promise.all([
    prisma.taskComment.count({ where }),
    prisma.taskComment.findMany({
      where,
      select: commentSelect,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);

  return {
    items: rows.map((row) => toDto(row, actorUserId, { canWrite, canManage })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function listMentionCandidates(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  query: MentionCandidatesQueryInput,
) {
  await getAccess(workspaceId, projectId, actorUserId); // read access check
  await assertTaskInProject(workspaceId, projectId, taskId);

  const members = await prisma.projectMembership.findMany({
    where: {
      projectId,
      status: 'ACTIVE',
      role: { in: ['MANAGER', 'CONTRIBUTOR', 'VIEWER'] },
      user: {
        ...(query.q ? { displayName: { contains: query.q } } : {}),
        workspaceMemberships: {
          some: { workspaceId, status: 'ACTIVE' },
        },
      },
    },
    select: {
      userId: true,
      user: { select: { id: true, displayName: true } },
    },
    orderBy: { user: { displayName: 'asc' } },
    take: query.limit,
  });

  return {
    items: members.map((m) => ({ id: m.user.id, displayName: m.user.displayName })),
  };
}

export async function createTaskComment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  input: CreateTaskCommentInput,
) {
  const { access, canWrite, canManage } = await getAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  if (!canWrite)
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to comment on this task');

  const task = await assertTaskInProject(workspaceId, projectId, taskId);
  if (task.archivedAt)
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');

  const mentionUserIds = [...new Set(input.mentionUserIds)];
  await assertMentionEligibility(workspaceId, projectId, mentionUserIds);

  const created = await prisma.$transaction(async (tx) => {
    const comment = await tx.taskComment.create({
      data: {
        workspaceId,
        projectId,
        taskId,
        authorUserId: actorUserId,
        body: input.body,
        ...(mentionUserIds.length > 0
          ? { mentions: { createMany: { data: mentionUserIds.map((userId) => ({ userId })) } } }
          : {}),
      },
      select: { id: true },
    });

    await recordTaskActivity(tx, {
      workspaceId,
      projectId,
      taskId,
      actorUserId,
      eventType: 'TASK_COMMENT_CREATED',
      metadata: { commentId: comment.id },
    });

    return tx.taskComment.findUniqueOrThrow({ where: { id: comment.id }, select: commentSelect });
  });

  const result = { comment: toDto(created, actorUserId, { canWrite, canManage }) };
  publishCommentChanged({
    v: 1,
    action: 'created',
    workspaceId,
    projectId,
    taskId,
    commentId: created.id,
    actorUserId,
    occurredAt: result.comment.createdAt,
  });

  if (mentionUserIds.length > 0) {
    await createNotificationsForRecipients(
      mentionUserIds.map((recipientUserId) => ({
        recipientUserId,
        actorUserId,
        type: 'TASK_MENTION' as const,
        workspaceId,
        projectId,
        taskId,
        commentId: created.id,
        dedupeKey: `task-mention:${created.id}:${recipientUserId}`,
        payload: { commentId: created.id },
      })),
    );
  }

  return result;
}

export async function updateTaskComment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  actorUserId: string,
  input: UpdateTaskCommentInput,
) {
  const { access, canWrite, canManage } = await getAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  if (!canWrite)
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to edit this comment');

  const task = await assertTaskInProject(workspaceId, projectId, taskId);
  if (task.archivedAt)
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');

  const existing = await findCommentOr404(workspaceId, projectId, taskId, commentId);
  if (existing.deletedAt) throw new AppError(409, 'COMMENT_DELETED', 'Comment has been deleted');
  if (existing.author.id !== actorUserId)
    throw new AppError(403, 'FORBIDDEN', 'Only the author can edit this comment');

  const mentionUserIds = input.mentionUserIds ? [...new Set(input.mentionUserIds)] : undefined;
  if (mentionUserIds) await assertMentionEligibility(workspaceId, projectId, mentionUserIds);

  const updated = await prisma.$transaction(async (tx) => {
    if (mentionUserIds) {
      await tx.taskCommentMention.deleteMany({ where: { commentId } });
      if (mentionUserIds.length > 0) {
        await tx.taskCommentMention.createMany({
          data: mentionUserIds.map((userId) => ({ commentId, userId })),
        });
      }
    }
    await tx.taskComment.update({
      where: { id: commentId },
      data: {
        ...(input.body !== undefined ? { body: input.body } : {}),
        editedAt: new Date(),
      },
      select: { id: true },
    });
    return tx.taskComment.findUniqueOrThrow({ where: { id: commentId }, select: commentSelect });
  });

  const result = { comment: toDto(updated, actorUserId, { canWrite, canManage }) };
  publishCommentChanged({
    v: 1,
    action: 'updated',
    workspaceId,
    projectId,
    taskId,
    commentId: updated.id,
    actorUserId,
    occurredAt: result.comment.editedAt ?? result.comment.updatedAt,
  });

  if (mentionUserIds && mentionUserIds.length > 0) {
    await createNotificationsForRecipients(
      mentionUserIds.map((recipientUserId) => ({
        recipientUserId,
        actorUserId,
        type: 'TASK_MENTION' as const,
        workspaceId,
        projectId,
        taskId,
        commentId: updated.id,
        dedupeKey: `task-mention:${updated.id}:${recipientUserId}`,
        payload: { commentId: updated.id },
      })),
    );
  }

  return result;
}

export async function deleteTaskComment(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  actorUserId: string,
) {
  const { access, canWrite, canManage } = await getAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);

  const task = await assertTaskInProject(workspaceId, projectId, taskId);
  if (task.archivedAt)
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');

  const existing = await findCommentOr404(workspaceId, projectId, taskId, commentId);
  if (existing.deletedAt) throw new AppError(409, 'COMMENT_DELETED', 'Comment has been deleted');

  const isAuthor = existing.author.id === actorUserId;
  const canDelete = (isAuthor && canWrite) || canManage;
  if (!canDelete)
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to delete this comment');

  const deleted = await prisma.$transaction(async (tx) => {
    await tx.taskCommentMention.deleteMany({ where: { commentId } });
    await tx.taskCommentReaction.deleteMany({ where: { commentId } });
    await tx.taskComment.update({
      where: { id: commentId },
      data: {
        body: '',
        deletedAt: new Date(),
        deletedByUserId: actorUserId,
        editedAt: existing.editedAt ?? null,
      },
      select: { id: true },
    });
    return tx.taskComment.findUniqueOrThrow({ where: { id: commentId }, select: commentSelect });
  });

  const result = { comment: toDto(deleted, actorUserId, { canWrite, canManage }) };
  publishCommentChanged({
    v: 1,
    action: 'deleted',
    workspaceId,
    projectId,
    taskId,
    commentId: deleted.id,
    actorUserId,
    occurredAt: result.comment.deletedAt ?? result.comment.updatedAt,
  });
  return result;
}

async function getCommentForReaction(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
) {
  const row = await prisma.taskComment.findFirst({
    where: { id: commentId, taskId, projectId, workspaceId },
    select: { id: true, deletedAt: true },
  });
  if (!row) throw new AppError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
  if (row.deletedAt) throw new AppError(409, 'COMMENT_DELETED', 'Comment has been deleted');
  return row;
}

async function reactionSummary(commentId: string, actorUserId: string) {
  const rows = await prisma.taskCommentReaction.findMany({
    where: { commentId },
    select: { userId: true, emoji: true, user: { select: { id: true, displayName: true } } },
  });
  return toReactionSummary(rows, actorUserId);
}

export async function addTaskCommentReaction(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  actorUserId: string,
  emoji: ReactionEmoji,
) {
  const { access, canWrite } = await getAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  if (!canWrite)
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to react to this comment');
  const task = await assertTaskInProject(workspaceId, projectId, taskId);
  if (task.archivedAt)
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');
  await getCommentForReaction(workspaceId, projectId, taskId, commentId);

  await prisma.taskCommentReaction.upsert({
    where: { commentId_userId_emoji: { commentId, userId: actorUserId, emoji } },
    create: { commentId, userId: actorUserId, emoji },
    update: {},
  });

  const result = { commentId, reactions: await reactionSummary(commentId, actorUserId) };
  publishCommentChanged({
    v: 1,
    action: 'reaction_updated',
    workspaceId,
    projectId,
    taskId,
    commentId,
    actorUserId,
    occurredAt: new Date().toISOString(),
  });
  return result;
}

export async function removeTaskCommentReaction(
  workspaceId: string,
  projectId: string,
  taskId: string,
  commentId: string,
  actorUserId: string,
  emoji: ReactionEmoji,
) {
  const { access, canWrite } = await getAccess(workspaceId, projectId, actorUserId);
  await assertWorkspaceWritable(workspaceId);
  assertProjectNotArchived(access);
  if (!canWrite)
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to react to this comment');
  const task = await assertTaskInProject(workspaceId, projectId, taskId);
  if (task.archivedAt)
    throw new AppError(409, 'TASK_ARCHIVED', 'Archived tasks cannot be modified');
  await getCommentForReaction(workspaceId, projectId, taskId, commentId);

  await prisma.taskCommentReaction.deleteMany({ where: { commentId, userId: actorUserId, emoji } });
  const result = { commentId, reactions: await reactionSummary(commentId, actorUserId) };
  publishCommentChanged({
    v: 1,
    action: 'reaction_updated',
    workspaceId,
    projectId,
    taskId,
    commentId,
    actorUserId,
    occurredAt: new Date().toISOString(),
  });
  return result;
}
