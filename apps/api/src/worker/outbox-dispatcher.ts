import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';
import {
  claimDueOutboxEvents,
  markOutboxEventCompleted,
  markOutboxEventFailed,
} from '../services/outbox.service.js';
import type { WorkerQueues } from './queues.js';

const workerId = `worker-dispatch-${randomUUID()}`;

export async function dispatchQueueBackedOutboxOnce(
  queues: WorkerQueues,
  limit = env.OUTBOX_BATCH_SIZE,
): Promise<number> {
  const events = await claimDueOutboxEvents({
    types: [
      'INVITATION_EMAIL_SEND',
      'ATTACHMENT_PENDING_CLEANUP',
      'TASK_DUE_REMINDER_DISPATCH',
      'NOTIFICATION_EMAIL_SEND',
      'TASK_RECURRENCE_DISPATCH',
      'WORKSPACE_EXPORT_GENERATE',
      'WORKSPACE_DELETION_FINALIZE',
    ],
    limit,
    workerId,
    lockTimeoutMs: env.OUTBOX_LOCK_TIMEOUT_MS,
  });

  for (const event of events) {
    try {
      if (event.type === 'INVITATION_EMAIL_SEND') {
        await queues.email.add('invitation-email-send', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      } else if (event.type === 'ATTACHMENT_PENDING_CLEANUP') {
        await queues.maintenance.add('attachment-pending-cleanup', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      } else if (event.type === 'TASK_DUE_REMINDER_DISPATCH') {
        await queues.maintenance.add('due-date-reminder-dispatch', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      } else if (event.type === 'NOTIFICATION_EMAIL_SEND') {
        await queues.email.add('notification-email-send', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      } else if (event.type === 'TASK_RECURRENCE_DISPATCH') {
        await queues.maintenance.add('task-recurrence-dispatch', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      } else if (event.type === 'WORKSPACE_EXPORT_GENERATE') {
        await queues.maintenance.add('workspace-export-generate', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      } else if (event.type === 'WORKSPACE_DELETION_FINALIZE') {
        await queues.maintenance.add('workspace-deletion-finalize', event.payload, {
          jobId: event.id,
          attempts: env.JOB_DEFAULT_ATTEMPTS,
          backoff: { type: 'exponential', delay: env.JOB_DEFAULT_BACKOFF_MS },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        });
      }

      await markOutboxEventCompleted(event.id);
    } catch (error) {
      const outcome = await markOutboxEventFailed(
        { id: event.id, attempts: event.attempts, maxAttempts: event.maxAttempts },
        error,
      );
      logger.error(
        { err: error, outboxEventId: event.id, type: event.type, outcome },
        'Outbox dispatch to queue failed',
      );
    }
  }

  return events.length;
}

export function startQueueBackedOutboxDispatcher(queues: WorkerQueues): NodeJS.Timeout {
  const timer = setInterval(() => {
    void dispatchQueueBackedOutboxOnce(queues).catch((error) => {
      logger.error({ err: error }, 'Queue-backed outbox dispatcher poll failed');
    });
  }, env.OUTBOX_POLL_MS);
  timer.unref?.();
  logger.info({ intervalMs: env.OUTBOX_POLL_MS }, 'Queue-backed outbox dispatcher started');
  return timer;
}
