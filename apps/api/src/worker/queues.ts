import { Queue } from 'bullmq';
import { createRedisConnection } from '../lib/redis.js';

export const EMAIL_QUEUE_NAME = 'taskforge-email';
export const MAINTENANCE_QUEUE_NAME = 'taskforge-maintenance';

export type WorkerQueues = {
  email: Queue;
  maintenance: Queue;
  close: () => Promise<void>;
};

export function createWorkerQueues(): WorkerQueues {
  const connection = createRedisConnection();
  const email = new Queue(EMAIL_QUEUE_NAME, { connection });
  const maintenance = new Queue(MAINTENANCE_QUEUE_NAME, { connection });

  return {
    email,
    maintenance,
    async close() {
      await Promise.allSettled([email.close(), maintenance.close(), connection.quit()]);
    },
  };
}
