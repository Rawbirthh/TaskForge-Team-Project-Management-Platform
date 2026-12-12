import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const shadowDatabaseUrl = process.env.SHADOW_DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // Prisma 7 no longer loads .env automatically. Using process.env directly
    // (instead of the env() helper) keeps `prisma generate` working without a DB.
    url: process.env.DATABASE_URL ?? '',
    // Only include a shadow URL when configured. An empty string is rejected by
    // `prisma migrate deploy` in production, where a shadow DB is not needed.
    ...(shadowDatabaseUrl ? { shadowDatabaseUrl } : {}),
  },
});
