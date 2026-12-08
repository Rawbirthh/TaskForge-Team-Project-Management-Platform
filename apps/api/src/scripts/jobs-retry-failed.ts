import 'dotenv/config';
import { prisma } from '../lib/prisma.js';

function getLimit(): number {
  const arg = process.argv.find((a) => a.startsWith('--limit='));
  const n = arg ? Number(arg.split('=')[1]) : 20;
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 100) : 20;
}

async function main() {
  const limit = getLimit();
  const dead = await prisma.outboxEvent.findMany({
    where: { status: 'DEAD' },
    orderBy: [{ failedAt: 'desc' }],
    take: limit,
    select: { id: true, type: true },
  });

  let updated = 0;
  for (const row of dead) {
    const res = await prisma.outboxEvent.updateMany({
      where: { id: row.id, status: 'DEAD' },
      data: {
        status: 'FAILED',
        availableAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        lastErrorCode: 'MANUAL_RETRY',
        lastErrorSafe: 'Manually requeued by operator',
      },
    });
    updated += res.count;
  }

  console.log(JSON.stringify({ requeued: updated, scanned: dead.length }));
}

main()
  .catch((err) => {
    console.error('jobs:retry-failed failed', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
