import 'dotenv/config';
import { Worker } from 'bullmq';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { createRedisConnection, getRedisUrl } from './lib/redis.js';
import { createWorkerQueues, EMAIL_QUEUE_NAME, MAINTENANCE_QUEUE_NAME } from './worker/queues.js';
import {
  dispatchQueueBackedOutboxOnce,
  startQueueBackedOutboxDispatcher,
} from './worker/outbox-dispatcher.js';
import { handleInvitationEmailSend } from './jobs/handlers/invitation-email.handler.js';
import { handleAttachmentPendingCleanup } from './jobs/handlers/attachment-cleanup.handler.js';
import { handleNotificationEmailSend } from './jobs/handlers/notification-email-send.handler.js';
import { handleDueDateReminderDispatch } from './jobs/handlers/due-date-reminder-dispatch.handler.js';
import { handleTaskRecurrenceDispatch } from './jobs/handlers/task-recurrence-dispatch.handler.js';
import { handleWorkspaceExportGenerate } from './jobs/handlers/workspace-export-generate.handler.js';
import { handleWorkspaceDeletionFinalize } from './jobs/handlers/workspace-deletion-finalize.handler.js';
import { createOutboxEvent } from './services/outbox.service.js';

async function main(): Promise<void> {
  getRedisUrl(); // fail fast, safe message

  const queues = createWorkerQueues();
  const emailConnection = createRedisConnection();
  const maintenanceConnection = createRedisConnection();

  const emailWorker = new Worker(
    EMAIL_QUEUE_NAME,
    async (job) => {
      if (job.name === 'invitation-email-send') {
        await handleInvitationEmailSend(job.data);
        return;
      }
      if (job.name === 'notification-email-send') {
        await handleNotificationEmailSend(job.data);
        return;
      }
      throw new Error(`Unknown email job: ${job.name}`);
    },
    { connection: emailConnection, concurrency: env.WORKER_CONCURRENCY },
  );

  const maintenanceWorker = new Worker(
    MAINTENANCE_QUEUE_NAME,
    async (job) => {
      if (job.name === 'attachment-pending-cleanup') {
        return handleAttachmentPendingCleanup(job.data);
      }
      if (job.name === 'due-date-reminder-dispatch') {
        return handleDueDateReminderDispatch(job.data);
      }
      if (job.name === 'task-recurrence-dispatch') {
        return handleTaskRecurrenceDispatch(job.data);
      }
      if (job.name === 'workspace-export-generate') {
        return handleWorkspaceExportGenerate(job.data);
      }
      if (job.name === 'workspace-deletion-finalize') {
        return handleWorkspaceDeletionFinalize(job.data);
      }
      throw new Error(`Unknown maintenance job: ${job.name}`);
    },
    { connection: maintenanceConnection, concurrency: 1 },
  );

  emailWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err }, 'Email job failed');
  });
  maintenanceWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err }, 'Maintenance job failed');
  });

  // Feature 30: periodic due-date reminder dispatch (durable reminder rows -> notifications/emails)
  let reminderTimer: NodeJS.Timeout | null = null;
  if (env.REMINDERS_ENABLED) {
    const enqueueReminderDispatch = async () => {
      await createOutboxEvent({
        type: 'TASK_DUE_REMINDER_DISPATCH',
        dedupeKey: `due-reminder-dispatch:${Math.floor(Date.now() / 60000)}`,
        payload: { v: 1, trigger: 'SCHEDULED', limit: env.REMINDER_DISPATCH_BATCH_SIZE },
      });
    };
    void enqueueReminderDispatch().catch((err) =>
      logger.error({ err }, 'Initial reminder dispatch enqueue failed'),
    );
    reminderTimer = setInterval(() => {
      void enqueueReminderDispatch().catch((err) =>
        logger.error({ err }, 'Reminder dispatch enqueue failed'),
      );
    }, env.REMINDER_DISPATCH_INTERVAL_MS);
    reminderTimer.unref?.();
    logger.info(
      { intervalMs: env.REMINDER_DISPATCH_INTERVAL_MS },
      'Due-date reminder dispatch scheduled',
    );
  }

  // Feature 37: periodic recurring-task dispatch (durable recurrence rows -> task generation)
  {
    const enqueueRecurrenceDispatch = async () => {
      await createOutboxEvent({
        type: 'TASK_RECURRENCE_DISPATCH',
        dedupeKey: `task-recurrence-dispatch:${Math.floor(Date.now() / 60000)}`,
        payload: { v: 1, trigger: 'SCHEDULED', limit: 100 },
      });
    };
    void enqueueRecurrenceDispatch().catch((err) =>
      logger.error({ err }, 'Initial task recurrence dispatch enqueue failed'),
    );
    const recurrenceTimer = setInterval(() => {
      void enqueueRecurrenceDispatch().catch((err) =>
        logger.error({ err }, 'Task recurrence dispatch enqueue failed'),
      );
    }, 60_000);
    recurrenceTimer.unref?.();
    logger.info({ intervalMs: 60_000 }, 'Task recurrence dispatch scheduled');
  }

  // Schedule attachment cleanup (idempotent handler). Uses interval to avoid BullMQ scheduler API drift.
  let cleanupTimer: NodeJS.Timeout | null = null;
  if (env.ATTACHMENT_CLEANUP_ENABLED) {
    const enqueueCleanup = async () => {
      await queues.maintenance.add(
        'attachment-pending-cleanup',
        { v: 1, trigger: 'SCHEDULED', olderThanMinutes: env.ATTACHMENT_PENDING_CLEANUP_MINUTES },
        {
          jobId: `attachment-pending-cleanup-${Math.floor(Date.now() / 60000)}`,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 100,
          removeOnFail: 1000,
        },
      );
    };
    void enqueueCleanup().catch((err) =>
      logger.error({ err }, 'Initial attachment cleanup enqueue failed'),
    );
    cleanupTimer = setInterval(
      () => {
        void enqueueCleanup().catch((err) =>
          logger.error({ err }, 'Attachment cleanup enqueue failed'),
        );
      },
      30 * 60 * 1000,
    );
    cleanupTimer.unref?.();
    logger.info('Attachment cleanup scheduled (30m interval)');
  }

  // Drain once on startup, then poll.
  await dispatchQueueBackedOutboxOnce(queues).catch((err) =>
    logger.error({ err }, 'Initial outbox dispatch failed'),
  );
  const timer = startQueueBackedOutboxDispatcher(queues);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Worker shutting down');
    clearInterval(timer);
    if (cleanupTimer) clearInterval(cleanupTimer);
    if (reminderTimer) clearInterval(reminderTimer);
    await Promise.allSettled([emailWorker.close(), maintenanceWorker.close(), queues.close()]);
    await prisma
      .$disconnect()
      .catch((err) => logger.error({ err }, 'Worker prisma disconnect failed'));
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  logger.info({ concurrency: env.WORKER_CONCURRENCY }, 'TaskForge worker started');
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Worker failed to start');
  process.exit(1);
});
