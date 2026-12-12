# TaskForge

TaskForge is a multi-tenant team project management platform (portfolio project) built with a single Express API, a single React app, MySQL/MariaDB + Prisma, Socket.IO, and BullMQ/Redis workers.

It supports workspaces, memberships/roles, projects, configurable task workflows, Kanban + list + calendar views, collaboration (comments/mentions/attachments/activity/watchers), notifications/reminders, workspace chat (channel + DMs), search/My Work/saved views/analytics, and workspace lifecycle/admin features.

> Product source of truth: `project-overview.md`. Engineering rules: `AGENTS.md`. Feature specs: `docs/specs/`.

## Feature highlights

- **Auth & accounts:** register/login/logout, email verification, JWT access token + rotating refresh cookie, DB-backed sessions, password reset/change, profile/preferences/time zone.
- **Workspaces:** create/switch workspaces, invitations, roles/permissions (owner/admin/member/guest), member admin, settings, audit log, archive/export/deletion lifecycle.
- **Projects:** CRUD/lifecycle (active/archived), visibility (workspace/private), project membership/roles, workflow statuses, labels, project templates, milestones.
- **Tasks:** create/edit/archive/restore, assignees, priority, start/due dates, labels, subtasks, checklists, dependencies/blockers, recurrence, watchers.
- **Views & planning:** project task list (filters/sort/pagination), Kanban board with drag-and-drop, project calendar + workspace calendar (read-only, date-range/task/milestone views), search, My Work, saved views, project/workspace analytics.
- **Collaboration:** task comments/mentions/reactions, task attachments, task/project activity history.
- **Chat:** workspace General channel and workspace-scoped 1:1 DMs (persisted messages, realtime delivery, authorized Socket.IO rooms).
- **Realtime & async:** Socket.IO task/comment/presence/notification/chat updates (authorized rooms), BullMQ + Redis workers for outbox fan-out, reminders/notification emails, exports/cleanup, and recurrence dispatch.

## Architecture

```text
Browser (React + Vite + TanStack Query)
   |  REST /api/v1 (JSON) + Socket.IO (JWT auth)
   v
Express API (TypeScript, Zod, authZ, services)
   |  Prisma
   +--------------------> MySQL/MariaDB (source of truth)
   |
   +--> Outbox / BullMQ jobs ----> Redis ----> Worker process
   |                                      |
   |                                      +--> email / reminders / exports / cleanup
   |
   +--> Local private storage (.data/*) for attachments/exports (S3-compatible path later)
```

Design rules:
- API + committed MySQL data are authoritative. Socket.IO is a delivery signal.
- Zod validates request/env boundaries; server-side authZ is required on every protected action.
- Multi-record invariants use transactions; side effects/notifications/realtime are dispatched after commit.

## Stack

| Layer | Technology |
|---|---|
| Runtime / language | Node.js 24, TypeScript (strict) |
| API | Express 5, Zod, Pino, Helmet, CORS allowlist, rate limiting |
| DB / ORM | MySQL/MariaDB, Prisma 7 + migrations |
| Frontend | React 19, Vite 8, React Router, TanStack Query, Tailwind 4, Radix UI |
| Realtime | Socket.IO (`socket.io`, `socket.io-client`) |
| Jobs | BullMQ + Redis, durable outbox |
| Tests | Vitest, Supertest, Testing Library, Playwright (smoke e2e) |
| Package manager | pnpm workspace (`apps/api`, `apps/web`) |

## Local setup

### Prerequisites
- Node.js >= 24
- pnpm >= 12 (`corepack enable`)
- MySQL/MariaDB (local dev uses XAMPP MariaDB on port 3309 by default)
- Redis (required for worker/jobs; local Docker is fine)

### 1) Install
```powershell
corepack enable
pnpm install
```

### 2) Create databases (dev/test/shadow)
Create `taskforge`, `taskforge_test`, and `taskforge_shadow` and a dedicated DB user (see `apps/api/.env.example` for names/URL shape). Do not use production credentials.

### 3) Configure env files
```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/api/.env.test.example apps/api/.env.test
Copy-Item apps/web/.env.example apps/web/.env
```
Fill placeholders locally. Never commit `.env` files or secrets.

### 4) Migrate and seed
```powershell
pnpm db:deploy
pnpm db:seed
pnpm db:status
pnpm db:migrate:test
pnpm db:status:test
```

### 5) Run
```powershell
pnpm dev
```
- Web: http://localhost:5173
- API: http://localhost:4000 (`/api/v1`)

Run worker (separate terminal, Redis required):
```powershell
pnpm dev:worker
```

## Environment variables

Source of truth: `apps/api/.env.example` and `apps/web/.env.example`.

| Area | Key variables (names only) | Notes |
|---|---|---|
| API runtime | `NODE_ENV`, `PORT`, `APP_VERSION`, `APP_PUBLIC_URL` | `APP_PUBLIC_URL` used for links/emails. |
| Database | `DATABASE_URL`, `SHADOW_DATABASE_URL`, `TEST_DATABASE_URL` (test env) | MySQL/MariaDB URLs. |
| Security/CORS | `CORS_ORIGINS`, `TRUST_PROXY` | Explicit allowlist; no wildcard in production. |
| Auth | `JWT_ACCESS_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, access/refresh/reset/verification TTLs | Access token in memory; refresh token HttpOnly cookie. |
| Rate limits | `RATE_LIMIT_*`, `AUTH_RATE_LIMIT_*`, `UPLOAD_SIGNING_RATE_LIMIT_*` | Abuse-prone endpoints limited. |
| Mail | `MAIL_PROVIDER`, `SMTP_*` | `console` for local/dev. |
| Storage | `STORAGE_PROVIDER`, `STORAGE_LOCAL_ROOT`, attachment limits/TTLs | Local-first private storage. |
| Realtime | `REALTIME_ENABLED`, `REALTIME_MAX_CONNECTIONS_PER_USER` | Socket.IO authZ + room checks. |
| Jobs/Redis | `REDIS_URL`, `WORKER_CONCURRENCY`, outbox/job settings | Worker requires Redis. |
| Reminders | `REMINDERS_ENABLED`, reminder dispatch settings | Background reminder delivery. |
| Web | `VITE_API_BASE_URL` | Defaults to `/api/v1` (Vite proxy in dev). |

## Database / Prisma workflow

- Schema: `apps/api/prisma/schema.prisma`
- Migrations: `apps/api/prisma/migrations/*`
- Generate client: `pnpm db:generate`
- Create migration (dev): `pnpm db:migrate` (uses shadow DB)
- Apply migrations: `pnpm db:deploy`
- Status: `pnpm db:status` / `pnpm db:status:test`
- Seed baseline: `pnpm db:seed`

Rules: never edit applied migrations; never use `db push` for production; review data-destructive migrations.

## Socket.IO design

- Socket.IO runs on the same HTTP server as the API.
- Handshake auth uses access token from `socket.handshake.auth.token` (not query params).
- Server verifies JWT + DB session revocation/expiry (same trust rules as API auth).
- Room joins are server-authorized (`user:*`, `workspace:*`, `project:*`); no client-trusted room access.
- Events are emitted after committed DB writes and contain minimal/safe payloads; clients refetch authoritative REST data.
- No Redis Socket.IO adapter by default (single-instance assumption).

## Worker / jobs

Start Redis, then run the worker:
```powershell
docker run --rm -p 6379:6379 redis:7
pnpm dev:worker
```

Worker responsibilities include outbox-driven notification fan-out, reminder dispatch, email jobs, attachment/export cleanup flows, and recurrence dispatch.

Useful commands:
```powershell
pnpm --filter @taskforge/api jobs:inspect
pnpm --filter @taskforge/api jobs:retry-failed
```

## Demo seed / recruiter walkthrough

Create safe demo data in a disposable/dev database (no real personal data):
```powershell
# PowerShell
$env:DEMO_SEED_ALLOW='yes'; pnpm db:seed:demo
```
Optional: set `DEMO_SEED_PASSWORD` to a demo-only password before running; otherwise a random password is generated and printed once.

The seed creates demo users (owner/admin/member), a demo workspace, a sample project, workflow statuses, labels, tasks, a comment, checklist item, and milestone. It is idempotent and refuses production unless `DEMO_SEED_CONFIRM=YES`.

Suggested walkthrough:
1. Sign in with a demo user printed by the seed command.
2. Open `TaskForge Demo` workspace and `DEMO` project.
3. View board/list/task detail; move a task.
4. Open comments/activity/notifications.
5. Try Search, My Work, Saved Views, Calendar, and Analytics.
6. Open Chat for the workspace General channel / DMs (if another demo member is available).

## Tests / quality checks

```powershell
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
pnpm build
```

CI (`.github/workflows/ci.yml`) runs install, Prisma validate, test DB migrate/status, tests, lint, typecheck, format check, and build.

## Deployment

See `docs/deployment.md` for the provider-agnostic runbook (API/web/worker/MySQL/Redis), secret-manager guidance, migration release order, and smoke checklist.

### Docker / AWS (free-tier portfolio path)

The repository includes a multi-stage `Dockerfile` (`api`, `worker`, `migrate`, `web` targets), a
`docker-compose.yml` for a production-like single instance, and a GitHub Actions workflow that
publishes images to GHCR. On AWS the deployment is configuration-only: set `.env` and run
`docker compose pull && docker compose up -d`.

For a free-tier setup matching an existing EC2 + RDS + SES + DuckDNS project, follow
[`docs/deployment-aws-ec2-free-tier.md`](docs/deployment-aws-ec2-free-tier.md). It covers EC2/RDS
sizing, DuckDNS + automatic HTTPS, SES SMTP, image publishing, the environment reference, operations,
and honest limitations. ECS Fargate / App Runner remain options if the budget grows.

## Screenshots / demo

- Demo URL: _add deployed URL here_
- Screenshots: _add screenshots under `docs/screenshots/` or link externally_

## Case study

See `docs/case-study.md` for architecture decisions, tradeoffs, and limitations.

## Limitations

- Portfolio project: no billing, SSO/SCIM, mobile apps, microservices, or multi-region claims.
- Single-instance realtime assumption (no Redis Socket.IO adapter).
- Local storage is not multi-instance durable; use persistent disk/S3-compatible design for real deployments.
- Some environment-dependent checks (Redis/worker/browser/manual smoke/perf measurements) must be run and reported truthfully.

## Docs

- `project-overview.md` - product scope/features
- `AGENTS.md` - engineering rules
- `docs/specs/` - feature specs
- `docs/architecture/baseline.md` - foundation audit
- `docs/deployment.md` - provider-agnostic deployment runbook
- `docs/deployment-aws-ec2-free-tier.md` - EC2 + RDS + DuckDNS + SES Docker deployment
- `docs/case-study.md` - case study
