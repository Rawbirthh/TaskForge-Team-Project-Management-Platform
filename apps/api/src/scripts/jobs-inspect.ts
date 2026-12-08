import 'dotenv/config';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { getRedisUrl } from '../lib/redis.js';
import { getOutboxSummary } from '../services/outbox.service.js';
import { EMAIL_QUEUE_NAME, MAINTENANCE_QUEUE_NAME } from '../worker/queues.js';

async function main() {
  const summary = await getOutboxSummary();
  console.log(JSON.stringify({ outbox: summary }, null, 2));

  if (env.REDIS_URL) {
    const connection = new Redis(getRedisUrl(), { maxRetriesPerRequest: null });
    try {
      for (const name of [EMAIL_QUEUE_NAME, MAINTENANCE_QUEUE_NAME]) {
        const q = new Queue(name, { connection });
        const counts = await q.getJobCounts('wait', 'active', 'delayed', 'failed', 'completed');
        console.log(JSON.stringify({ queue: name, counts }, null, 2));
        await q.close();
      }
    } finally {
      await connection.quit();
    }
  } else {
    console.log(JSON.stringify({ queues: 'skipped (REDIS_URL not set)' }));
  }
}

main()
  .catch((err) => {
    console.error('jobs:inspect failed', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
