# Deployment Runbook (TaskForge)

This runbook is provider-agnostic. TaskForge runs as **one Express API**, **one React web build**, **one MySQL/MariaDB database**, and **one Redis-backed worker** (required for BullMQ jobs/reminders/exports/cleanup).

## Architecture / services

| Service | What it runs | Start/build | Notes |
|---|---|---|---|
| Web | Static Vite build (`apps/web/dist`) | `pnpm --filter @taskforge/web build` | Set `VITE_API_BASE_URL` at build time. |
| API | Express + Socket.IO HTTP server | `pnpm --filter @taskforge/api build` then `pnpm --filter @taskforge/api start` | Health: `/api/v1/health`, readiness: `/api/v1/health/ready`. |
| Worker | BullMQ worker | `pnpm --filter @taskforge/api build` then `pnpm --filter @taskforge/api worker:start` | Needs `DATABASE_URL` + `REDIS_URL`. |
| MySQL/MariaDB | Primary data store | managed DB | Run Prisma migrations before new API/worker rollout. |
| Redis | Queue backend | managed Redis | Required for worker; API can run without worker features only in limited local cases. |

## Environment / secrets

Configure secrets in the hosting platform secret manager (never in git). Use `apps/api/.env.example` and `apps/web/.env.example` as the variable reference.

Minimum production API settings:
- `NODE_ENV=production`
- `PORT` (platform-provided or fixed)
- `DATABASE_URL` (managed MySQL/MariaDB)
- `CORS_ORIGINS` (exact frontend origin(s), comma-separated)
- `JWT_ACCESS_SECRET` (strong random, >= 32 chars)
- `JWT_ISSUER`, `JWT_AUDIENCE`
- `APP_PUBLIC_URL` (frontend URL)
- `REDIS_URL` (managed Redis)
- SMTP settings (`MAIL_PROVIDER=smtp` + SMTP vars) for real email delivery
- storage settings (`STORAGE_PROVIDER=local` or future S3-compatible config; local needs persistent disk on single instance)

Web build setting:
- `VITE_API_BASE_URL=https://<api-host>/api/v1` (or same-origin `/api/v1` behind reverse proxy)

## Release order (safe)

1. **Back up DB** (and attachment/export storage if used).
2. **Apply migrations** against target DB:
   - `pnpm install --frozen-lockfile`
   - `pnpm db:deploy`
3. **Deploy API** (new code) and confirm health/readiness.
4. **Deploy worker** (same commit).
5. **Deploy web** with correct `VITE_API_BASE_URL`.
6. **Smoke test** (see checklist below).

Do not use `prisma db push` in production. Do not edit applied migrations.

## Reference deployment path (example)

This is a reference shape, not a required vendor:
- Managed MySQL/MariaDB (Aiven/PlanetScale-compatible MySQL option/RDS-like/etc., provider-specific)
- Managed Redis (Upstash/Redis Cloud/etc.)
- API web service (Render/Railway/Fly/VPS/container)
- Worker service (same repo/image as API, different start command)
- Static web hosting (Vercel/Netlify/Cloudflare Pages/static container) or same-origin reverse proxy

For a single VPS, run API + worker as separate processes/services (systemd/PM2/Docker Compose) behind HTTPS reverse proxy.

## Smoke checklist

- [ ] `GET /api/v1/health` returns OK
- [ ] `GET /api/v1/health/ready` returns ready (DB OK)
- [ ] Web loads and can call API (no CORS errors)
- [ ] Register/login/refresh/logout works
- [ ] Create/open workspace and project
- [ ] Board/task detail loads; task move persists
- [ ] Socket.IO connects (authenticated) and receives an update
- [ ] Worker is running and can process a queued job (e.g. export/cleanup/reminder path)
- [ ] No secrets in logs; request IDs present on errors

## Demo environment notes

- Seed demo data only into a disposable/demo DB:
  - `DEMO_SEED_ALLOW=yes pnpm db:seed:demo`
  - optional: `DEMO_SEED_PASSWORD=<demo-only-password>`
- The command prints demo credentials once. Do not commit them.
- If `NODE_ENV=production`, demo seed also requires `DEMO_SEED_CONFIRM=YES`.
- For public demos, keep rate limits enabled and rotate/disable demo accounts after use.

## Limitations

- No Redis Socket.IO adapter: realtime is single-instance safe by default.
- Local attachment/export storage requires persistent disk and is not multi-instance.
- No paid infrastructure/SLA claims.
