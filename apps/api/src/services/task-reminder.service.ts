import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { createOutboxEvent } from './outbox.service.js';
import { createNotificationsForRecipients } from './notification.service.js';
import { getNotificationPreferences } from './notification-preferences.service.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

type ReminderKind = 'DUE_TOMORROW' | 'DUE_TODAY';

interface TaskReminderSnapshot {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  dueDate: Date | null;
  assigneeId: string | null;
  archivedAt: Date | null;
  status: { category: 'TODO' | 'IN_PROGRESS' | 'DONE' };
  project: { name: string; workspace: { name: string } };
}

function toDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function isValidTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function getTimeZoneOffsetMinutes(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = dtf.formatToParts(date);
  const map = Object.fromEntries(
    parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return (asUtc - date.getTime()) / 60000;
}

function zonedLocalToUtc(dateOnly: string, hour: number, minute: number, timeZone: string): Date {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const naive = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, hour, minute, 0, 0);
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  let utcMs = naive;
  for (let i = 0; i < 3; i++) {
    const offset = getTimeZoneOffsetMinutes(tz, new Date(utcMs));
    const next = naive - offset * 60000;
    if (next === utcMs) break;
    utcMs = next;
  }
  return new Date(utcMs);
}

function addDays(dateOnly: string, days: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days, 0, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function reminderDedupeKey(
  taskId: string,
  recipientUserId: string,
  kind: ReminderKind,
  dueDate: string,
): string {
  return `task-reminder:v1:${taskId}:${recipientUserId}:${kind}:${dueDate}`;
}

function appTaskPath(projectId: string, taskId: string): string {
  return `/app/projects/${projectId}/tasks/${taskId}`;
}

async function getTaskSnapshot(taskId: string, db: DbClient): Promise<TaskReminderSnapshot | null> {
  return db.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      workspaceId: true,
      projectId: true,
      key: true,
      title: true,
      dueDate: true,
      assigneeId: true,
      archivedAt: true,
      status: { select: { category: true } },
      project: { select: { name: true, workspace: { select: { name: true } } } },
    },
  });
}

async function listEligibleRecipientIds(
  task: TaskReminderSnapshot,
  db: DbClient,
): Promise<string[]> {
  const ids = new Set<string>();
  if (task.assigneeId) ids.add(task.assigneeId);
  const watchers = await db.taskWatcher.findMany({
    where: { taskId: task.id, workspaceId: task.workspaceId, projectId: task.projectId },
    select: { userId: true },
  });
  for (const w of watchers) ids.add(w.userId);
  if (ids.size === 0) return [];

  // Active workspace members
  const members = await db.workspaceMembership.findMany({
    where: { workspaceId: task.workspaceId, userId: { in: [...ids] }, status: 'ACTIVE' },
    select: { userId: true },
  });
  const active = new Set(members.map((m) => m.userId));

  // Project access: PRIVATE requires active project membership (or owner/admin handled by project access in app; keep simple/strict here)
  const project = await db.project.findUnique({
    where: { id: task.projectId },
    select: { visibility: true, workspaceId: true },
  });
  if (!project) return [];
  if (project.visibility === 'PRIVATE') {
    const pm = await db.projectMembership.findMany({
      where: { projectId: task.projectId, userId: { in: [...active] }, status: 'ACTIVE' },
      select: { userId: true },
    });
    const allowed = new Set(pm.map((p) => p.userId));
    // Workspace OWNER/ADMIN also allowed by product rule
    const admins = await db.workspaceMembership.findMany({
      where: {
        workspaceId: task.workspaceId,
        userId: { in: [...active] },
        status: 'ACTIVE',
        role: { in: ['OWNER', 'ADMIN'] },
      },
      select: { userId: true },
    });
    for (const a of admins) allowed.add(a.userId);
    return [...active].filter((id) => allowed.has(id));
  }
  return [...active];
}

export async function scheduleTaskDueDateReminders(
  taskId: string,
  db: DbClient = prisma,
): Promise<void> {
  if (!env.REMINDERS_ENABLED) return;
  const task = await getTaskSnapshot(taskId, db);
  if (!task) return;

  // Cancel pending reminders if not schedulable.
  if (!task.dueDate || task.archivedAt || task.status.category === 'DONE') {
    await db.taskDueDateReminder.updateMany({
      where: { taskId: task.id, status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledAt: new Date(), skipReason: 'DUE_DATE_CHANGED' },
    });
    return;
  }

  const dueDate = toDateOnly(task.dueDate);
  const recipientIds = await listEligibleRecipientIds(task, db);

  // Cancel pending reminders that no longer match recipients/due date.
  await db.taskDueDateReminder.updateMany({
    where: {
      taskId: task.id,
      status: 'PENDING',
      OR: [
        { dueDate: { not: task.dueDate } },
        ...(recipientIds.length > 0 ? [{ recipientUserId: { notIn: recipientIds } }] : []),
      ],
    },
    data: { status: 'CANCELLED', cancelledAt: new Date(), skipReason: 'DUE_DATE_CHANGED' },
  });

  if (recipientIds.length === 0) {
    await db.taskDueDateReminder.updateMany({
      where: { taskId: task.id, status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledAt: new Date(), skipReason: 'NO_ACCESS' },
    });
    return;
  }

  const users = await db.user.findMany({
    where: { id: { in: recipientIds }, deactivatedAt: null, deletionRequestedAt: null },
    select: { id: true, timeZone: true },
  });

  const now = new Date();
  const rows: Prisma.TaskDueDateReminderCreateManyInput[] = [];
  for (const user of users) {
    const tz = isValidTimeZone(user.timeZone) ? user.timeZone : 'UTC';
    const candidates: Array<{ kind: ReminderKind; localDate: string }> = [
      { kind: 'DUE_TOMORROW', localDate: addDays(dueDate, -1) },
      { kind: 'DUE_TODAY', localDate: dueDate },
    ];
    for (const c of candidates) {
      const scheduledFor = zonedLocalToUtc(c.localDate, env.REMINDER_DEFAULT_HOUR_LOCAL, 0, tz);
      if (scheduledFor.getTime() <= now.getTime()) continue;
      rows.push({
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        taskId: task.id,
        recipientUserId: user.id,
        kind: c.kind,
        dueDate: task.dueDate,
        scheduledFor,
        status: 'PENDING',
        dedupeKey: reminderDedupeKey(task.id, user.id, c.kind, dueDate),
      });
    }
  }

  if (rows.length > 0) {
    await db.taskDueDateReminder.createMany({ data: rows, skipDuplicates: true });
  }
}

export async function enqueueDueReminderDispatchOutboxIfNeeded(): Promise<void> {
  if (!env.REMINDERS_ENABLED) return;
  const due = await prisma.taskDueDateReminder.findFirst({
    where: { status: 'PENDING', scheduledFor: { lte: new Date() } },
    select: { id: true },
  });
  if (!due) return;
  await createOutboxEvent({
    type: 'TASK_DUE_REMINDER_DISPATCH',
    dedupeKey: `due-reminder-dispatch:${Math.floor(Date.now() / 60000)}`,
    payload: { v: 1, trigger: 'SCHEDULED', limit: env.REMINDER_DISPATCH_BATCH_SIZE },
  });
}

async function markReminderSkipped(id: string, skipReason: string): Promise<void> {
  await prisma.taskDueDateReminder.updateMany({
    where: { id, status: { in: ['PENDING', 'PROCESSING'] } },
    data: { status: 'SKIPPED', skipReason, claimedAt: null },
  });
}

export async function dispatchDueTaskReminders(
  limit = env.REMINDER_DISPATCH_BATCH_SIZE,
): Promise<number> {
  if (!env.REMINDERS_ENABLED) return 0;
  const now = new Date();
  const rows = await prisma.taskDueDateReminder.findMany({
    where: { status: 'PENDING', scheduledFor: { lte: now } },
    orderBy: [{ scheduledFor: 'asc' }, { id: 'asc' }],
    take: Math.max(1, Math.min(limit, 500)),
    select: {
      id: true,
      taskId: true,
      recipientUserId: true,
      kind: true,
      dueDate: true,
      dedupeKey: true,
    },
  });

  let processed = 0;
  for (const row of rows) {
    const claimed = await prisma.taskDueDateReminder.updateMany({
      where: { id: row.id, status: 'PENDING' },
      data: { status: 'PROCESSING', claimedAt: now, claimedBy: 'worker' },
    });
    if (claimed.count !== 1) continue;
    processed++;

    const task = await getTaskSnapshot(row.taskId, prisma);
    if (!task || !task.dueDate || task.archivedAt || task.status.category === 'DONE') {
      await markReminderSkipped(
        row.id,
        !task
          ? 'NO_ACCESS'
          : task.archivedAt
            ? 'TASK_ARCHIVED'
            : task.status?.category === 'DONE'
              ? 'TASK_DONE'
              : 'DUE_DATE_CHANGED',
      );
      continue;
    }
    const currentDue = toDateOnly(task.dueDate);
    const rowDue = toDateOnly(row.dueDate);
    if (currentDue !== rowDue) {
      await markReminderSkipped(row.id, 'DUE_DATE_CHANGED');
      continue;
    }

    const eligible = (await listEligibleRecipientIds(task, prisma)).includes(row.recipientUserId);
    if (!eligible) {
      await markReminderSkipped(row.id, 'NO_ACCESS');
      continue;
    }

    const recipient = await prisma.user.findUnique({
      where: { id: row.recipientUserId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        deactivatedAt: true,
        deletionRequestedAt: true,
      },
    });
    if (!recipient || recipient.deactivatedAt || recipient.deletionRequestedAt) {
      await markReminderSkipped(row.id, 'USER_INACTIVE');
      continue;
    }

    const prefs = await getNotificationPreferences(recipient.id, prisma);
    const appPath = appTaskPath(task.projectId, task.id);
    const payload = {
      taskId: task.id,
      taskKey: task.key,
      taskTitle: task.title,
      projectId: task.projectId,
      projectName: task.project.name,
      workspaceId: task.workspaceId,
      workspaceName: task.project.workspace.name,
      dueDate: rowDue,
      kind: row.kind,
    };

    if (prefs.inAppDueDateReminders) {
      await createNotificationsForRecipients([
        {
          recipientUserId: recipient.id,
          actorUserId: null,
          type: 'TASK_DUE_REMINDER',
          workspaceId: task.workspaceId,
          projectId: task.projectId,
          taskId: task.id,
          dedupeKey: row.dedupeKey,
          payload,
        },
      ]);
    }

    if (prefs.emailDueDateReminders) {
      if (!recipient.emailVerifiedAt) {
        // no email channel; in-app may have been created
      } else {
        await createOutboxEvent({
          type: 'NOTIFICATION_EMAIL_SEND',
          dedupeKey: `notification-email:${row.dedupeKey}`,
          payload: {
            v: 1,
            notificationType: 'TASK_DUE_REMINDER',
            recipientUserId: recipient.id,
            recipientEmail: recipient.email,
            workspaceId: task.workspaceId,
            projectId: task.projectId,
            taskId: task.id,
            dedupeKey: row.dedupeKey,
            templateData: {
              taskKey: task.key,
              taskTitle: task.title,
              projectName: task.project.name,
              workspaceName: task.project.workspace.name,
              dueDate: rowDue,
              appPath,
            },
          },
        });
      }
    }

    await prisma.taskDueDateReminder.update({
      where: { id: row.id },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        claimedAt: null,
        claimedBy: null,
        skipReason: null,
      },
    });
  }

  return processed;
}
