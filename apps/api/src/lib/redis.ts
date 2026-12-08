import { Redis } from 'ioredis';
import { env } from '../config/env.js';

export function getRedisUrl(): string {
  const url = env.REDIS_URL;
  if (!url) {
    throw new Error('REDIS_URL is required for worker/background queue processing');
  }
  return url;
}

export function createRedisConnection(): Redis {
  return new Redis(getRedisUrl(), {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });
}
