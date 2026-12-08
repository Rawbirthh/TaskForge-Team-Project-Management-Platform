import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import { parseOutboxPayload, type OutboxEventTypeValue } from '../schemas/job.schemas.js';

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface CreateOutboxEventInput {
  type: OutboxEventTypeValue;
  dedupeKey?: string | null;
  payload: unknown;
  availableAt?: Date;
  maxAttempts?: number;
}

export interface ClaimedOutboxEvent {
  id: string;
  type: OutboxEventTypeValue;
  dedupeKey: string | null;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
}

const CLAIMABLE_STATUSES = ['PENDING', 'FAILED'] as const;

function safeErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code.slice(0, 100);
  }
  return 'OUTBOX_JOB_FAILED';
}

function safeErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 500);
  return 'Job failed'.slice(0, 500);
}

export function newOutboxBatchDedupeKey(prefix: string): string {
  return `${prefix}:${randomUUID()}`;
}

export async function createOutboxEvent(
  input: CreateOutboxEventInput,
  db: DbClient = prisma,
): Promise<{ id: string; deduped: boolean } | null> {
  // Validate payload shape before persisting.
  parseOutboxPayload(input.type, input.payload);

  const dedupeKey = input.dedupeKey ?? null;
  if (dedupeKey) {
    const existing = await db.outboxEvent.findUnique({
      where: { type_dedupeKey: { type: input.type, dedupeKey } },
      select: { id: true },
    });
    if (existing) return { id: existing.id, deduped: true };
  }

  const created = await db.outboxEvent.create({
    data: {
      type: input.type,
      status: 'PENDING',
      dedupeKey,
      payload: input.payload as Prisma.InputJsonValue,
      availableAt: input.availableAt ?? new Date(),
      maxAttempts: input.maxAttempts ?? env.JOB_DEFAULT_ATTEMPTS,
    },
    select: { id: true },
  });

  return { id: created.id, deduped: false };
}

export async function createOutboxEvents(
  inputs: CreateOutboxEventInput[],
  db: DbClient = prisma,
): Promise<void> {
  for (const input of inputs) {
    await createOutboxEvent(input, db);
  }
}

export async function claimDueOutboxEvents(options: {
  types: OutboxEventTypeValue[];
  limit: number;
  workerId: string;
  lockTimeoutMs?: number;
}): Promise<ClaimedOutboxEvent[]> {
  const now = new Date();
  const staleBefore = new Date(
    now.getTime() - (options.lockTimeoutMs ?? env.OUTBOX_LOCK_TIMEOUT_MS),
  );
  const limit = Math.max(1, Math.min(options.limit, 100));

  const candidates = await prisma.outboxEvent.findMany({
    where: {
      type: { in: options.types },
      OR: [
        { status: { in: [...CLAIMABLE_STATUSES] }, availableAt: { lte: now } },
        { status: 'PROCESSING', lockedAt: { lt: staleBefore } },
      ],
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: {
      id: true,
      type: true,
      dedupeKey: true,
      payload: true,
      attempts: true,
      maxAttempts: true,
      status: true,
      lockedAt: true,
    },
  });

  const claimed: ClaimedOutboxEvent[] = [];
  for (const row of candidates) {
    const updated = await prisma.outboxEvent.updateMany({
      where: {
        id: row.id,
        OR: [
          { status: { in: [...CLAIMABLE_STATUSES] } },
          { status: 'PROCESSING', lockedAt: { lt: staleBefore } },
        ],
      },
      data: {
        status: 'PROCESSING',
        lockedAt: now,
        lockedBy: options.workerId,
        attempts: { increment: 1 },
      },
    });
    if (updated.count !== 1) continue;
    claimed.push({
      id: row.id,
      type: row.type,
      dedupeKey: row.dedupeKey,
      payload: row.payload,
      attempts: row.attempts + 1,
      maxAttempts: row.maxAttempts,
    });
  }

  return claimed;
}

export async function markOutboxEventCompleted(id: string): Promise<void> {
  await prisma.outboxEvent.update({
    where: { id },
    data: {
      status: 'COMPLETED',
      processedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastErrorCode: null,
      lastErrorSafe: null,
    },
  });
}

export async function markOutboxEventFailed(
  event: { id: string; attempts: number; maxAttempts: number },
  error: unknown,
): Promise<'FAILED' | 'DEAD'> {
  const dead = event.attempts >= event.maxAttempts;
  const nextAvailableAt = new Date(
    Date.now() + Math.min(env.JOB_DEFAULT_BACKOFF_MS * Math.max(1, event.attempts), 300_000),
  );

  await prisma.outboxEvent.update({
    where: { id: event.id },
    data: {
      status: dead ? 'DEAD' : 'FAILED',
      failedAt: new Date(),
      availableAt: dead ? new Date() : nextAvailableAt,
      lockedAt: null,
      lockedBy: null,
      lastErrorCode: safeErrorCode(error),
      lastErrorSafe: safeErrorMessage(error),
    },
  });

  return dead ? 'DEAD' : 'FAILED';
}

export async function getOutboxSummary() {
  const [pending, processing, failed, dead, completed] = await Promise.all([
    prisma.outboxEvent.count({ where: { status: 'PENDING' } }),
    prisma.outboxEvent.count({ where: { status: 'PROCESSING' } }),
    prisma.outboxEvent.count({ where: { status: 'FAILED' } }),
    prisma.outboxEvent.count({ where: { status: 'DEAD' } }),
    prisma.outboxEvent.count({ where: { status: 'COMPLETED' } }),
  ]);
  const oldestPending = await prisma.outboxEvent.findFirst({
    where: { status: { in: ['PENDING', 'FAILED'] } },
    orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, type: true, availableAt: true, attempts: true, lastErrorCode: true },
  });
  const recentDead = await prisma.outboxEvent.findMany({
    where: { status: 'DEAD' },
    orderBy: [{ failedAt: 'desc' }],
    take: 10,
    select: { id: true, type: true, attempts: true, lastErrorCode: true, failedAt: true },
  });
  return { counts: { pending, processing, failed, dead, completed }, oldestPending, recentDead };
}
