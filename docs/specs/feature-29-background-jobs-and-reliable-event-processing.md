# Feature 29 — Background jobs and reliable event processing

## 1. Overview alignment

- **Feature number / title:** Feature 29 — Background jobs and reliable event processing (Phase 5 — Real-time collaboration and notifications).
- **Product source:** `project-overview.md` Feature 29 section (read for this spec), plus shared business/engineering rules and Feature 2/3/28 dependency sections. F30 was consulted only to avoid scope collision (reminders/email notification product behavior remains F30).
- **Roadmap position:** Phase 5; completes reliable side-effect processing before Feature 30 (due-date reminders and email notifications). Features 1–28 are recorded as implemented/committed in `memory.md` except F28.
- **Dependency status (evidence):**
  - **Feature 2 — Backend API foundation and application architecture:** SATISFIED. `memory.md` records F2 implemented. Repo evidence: `apps/api/src/app.ts`, `/api/v1` routing, centralized errors (`errors/app-error.ts`, middleware), Zod validation (`middleware/validate.ts`), env parsing (`config/env.ts`), Pino logging (`lib/logger.ts`), request ID/CORS/Helmet/rate limits.
  - **Feature 3 — MySQL and Prisma database foundation:** SATISFIED. `memory.md` records F3 implemented (Prisma 7 + MariaDB adapter, migrations/seed/test DB). Repo evidence: `apps/api/prisma/schema.prisma`, migrations under `apps/api/prisma/migrations/`, `apps/api/src/lib/prisma.ts`, test DB scripts (`db:migrate:test`).
  - **Feature 28 — In-app notification center:** SATISFIED FOR DESIGN BASELINE (user-confirmed). `memory.md` records F28 implemented in working tree (spec approved), not committed. Current conversation: user reported manual Feature 28 verification passed ("manual the feature 28 and it is okay"). This is user-reported verification, not an agent-run check. Repo evidence in working tree: `Notification` model/migration `20261208010000_notifications`, notification service/controller/routes/schemas, realtime notification publisher (`notification:created`/`notification:unread-count`), F28 web bell/panel/realtime hook, notification tests. Remaining F28 hygiene (independent `/review`, commit) is not a Feature 29 product blocker but is a rollout risk noted below.
- **In scope (this feature, per overview):** introduce Redis and BullMQ when queue-backed processing is required; separate API process lifecycle from worker process lifecycle; define typed job payloads, retry/backoff policy, timeouts, job IDs/idempotency keys, and failure visibility; process reliable side effects such as notification fan-out, email delivery, reminder scheduling, and attachment cleanup; add a transactional outbox or equivalent durable dispatch mechanism for important events that originate in database transactions; add safe job status/failed-job inspection for development and operations; document local Redis and worker startup requirements.
- **Out of scope (per overview):** distributed workflow engine, Kafka/RabbitMQ, general-purpose microservices, and user-accessible arbitrary job execution.
- **Deferred by roadmap / not added here:** due-date reminder business rules, recipient preference rules, and reminder email templates (F30); admin audit-log export/deletion jobs (F39/F40) beyond making the job system extensible; Slack/Teams/webhooks/public API; Redis Socket.IO adapter (only when multi-instance realtime delivery is deployed); S3 migration (F21 local-first remains).

### Overview-rule refinements (documented before implementation)

1. **Outbox + BullMQ hybrid (durable intent + reliable execution):** Overview allows "transactional outbox or equivalent durable dispatch mechanism" and also requires BullMQ/Redis. F29 uses both: a MySQL `outbox_events` row is the durable, transactional dispatch record (written in the same DB transaction as the originating business change whenever the change is transactional). A worker-side outbox dispatcher claims due outbox rows and enqueues BullMQ jobs with `jobId = outboxEvent.id` (idempotent). BullMQ provides retries/backoff/timeouts/concurrency/failure visibility. This prevents the "DB committed but enqueue lost" gap and the "enqueued but business change rolled back" gap.
2. **Notification fan-out meaning (F28-compatible):** F28 already persists notification rows and emits realtime signals. For F29, "notification fan-out" means durable dispatch of notification realtime delivery (`notification:created` + `notification:unread-count`) for already-persisted notification rows. The DB notification row remains the source of truth and is still created before realtime dispatch. F29 moves realtime publish from best-effort request-path calls to outbox-backed worker dispatch for covered event sources, preserving F28 payload/auth/room rules. Request paths may still return success after the business transaction commits; realtime delivery becomes eventually consistent (normally near-immediate).
3. **Email delivery scope:** F29 makes existing transactional email side effects reliable where safe (workspace invitation email send). Existing auth emails (verification/reset/email-change) remain direct sends in F29 unless a small refactor is needed for shared job infrastructure; they are not listed as F29 roadmap side effects. F30 will add reminder/notification emails through the same job system. Email job payloads contain recipient email + template key + minimal template variables/IDs already allowed by current mailer; no secrets, tokens in logs, or large bodies.
4. **Reminder scheduling scope boundary:** F29 provides the generic delayed/repeatable job and outbox primitives that F30 will use (including stable idempotency keys and delayed execution). F29 does NOT implement due-date reminder business logic, reminder recipient policy, or notification preferences; those remain F30.
5. **Attachment cleanup scope:** F29 adds a reliable scheduled worker job that invokes the existing idempotent `cleanupStalePendingAttachments()` service (F21). It does not add S3 deletion jobs beyond the existing local-storage cleanup behavior.
6. **Ops inspection surface (safe/minimal):** "Safe job status/failed-job inspection for development and operations" is satisfied by worker logs + BullMQ queue inspection scripts/CLI commands (no public HTTP endpoint). This avoids a new privileged API surface. Scripts require Redis/DB env config and are intended for developers/operators only. No secrets are printed.
7. **Redis scope:** Redis is introduced only for BullMQ (F29). It is NOT used for Socket.IO adapter, sessions, caching, or request-path state. API HTTP requests do not require Redis for normal CRUD/notification reads; only worker/job dispatch features require Redis.

## 2. Goal / non-goals

**Goal:** Provide a small, reliable background-processing foundation (MySQL outbox + BullMQ/Redis worker) so committed side effects are durably dispatched, retried safely, and observable, while keeping the Express API and React app simple.

**Non-goals:**
- No Kafka/RabbitMQ/event-stream platform, no microservice split.
- No generic user-defined job API.
- No F30 reminder/notification-preference business logic.
- No public/admin web UI for job queues.
- No Redis-backed Socket.IO adapter, rate-limit store, or cache.
- No exactly-once delivery claim; handlers must be idempotent.

## 3. User flows

1. **Developer runs system locally:** starts MySQL, API, web, Redis, and worker as separate processes. README/dev docs show exact commands.
2. **Business action commits:** API writes domain rows and an outbox event in one DB transaction (or records outbox after confirmed commit for already-nontransactional flows explicitly documented). API responds without waiting for slow side effects.
3. **Worker dispatches outbox:** worker polls due outbox rows, claims them, enqueues/executes BullMQ jobs with idempotent job IDs, marks outbox dispatched/failed with bounded retry metadata.
4. **Notification realtime fan-out:** after notification rows exist, worker publishes `notification:created` and `notification:unread-count` to the recipient user room using existing F28 publisher rules; disconnected users still see persisted notifications via REST.
5. **Invitation email delivery:** invitation row is committed; email send is durably dispatched. Worker sends through existing mailer; retries are bounded and idempotent per invitation/token context.
6. **Attachment cleanup:** worker repeatable job periodically deletes stale pending attachments using existing service logic.
7. **Operator inspects failures:** developer/operator runs safe CLI/script commands to list queue counts / failed jobs / outbox failures; no secrets or payload PII dumped by default.

## 4. Acceptance criteria

- AC1: API can start without Redis when background worker features are not running; worker process starts with validated Redis/DB config and exits with clear safe error when config is invalid/missing.
- AC2: Important side effects originating from DB transactions create an `outbox_events` row in the same transaction as the business change (notification fan-out for covered F28 notification sources; invitation email dispatch).
- AC3: Outbox dispatcher enqueues BullMQ jobs idempotently (`jobId` = outbox event id / stable dedupe key). Duplicate dispatch attempts do not create duplicate user-visible side effects.
- AC4: Worker processes supported jobs with bounded retries/backoff and timeout; permanent failures are visible in logs and via safe inspection commands.
- AC5: A committed outbox event is eventually dispatched after API restart/worker restart (no lost in-memory-only dispatch).
- AC6: Notification rows remain persisted before realtime delivery; realtime fan-out uses existing room/auth/payload safety rules and does not expose private content.
- AC7: Invitation email delivery is durable/idempotent enough that a transient mailer failure is retried and a duplicate job does not send a duplicate invitation token email beyond the bounded retry of the same invitation send request.
- AC8: Pending attachment cleanup runs as a repeatable background job and is safe on retries (idempotent deletes/no active-file deletion).
- AC9: Job payloads are typed (Zod) and contain IDs/minimal metadata only; no passwords/tokens/cookies/presigned URLs/large blobs.
- AC10: Local docs include Redis + worker startup commands and env vars.

## 5. Assumptions / unresolved questions

- **Assumption (blocking-safe):** Single API instance + single worker instance is the supported local/MVP deployment. BullMQ provides foundation for later scale-out but no multi-instance Socket.IO adapter is added.
- **Assumption:** F28 code in working tree is the accepted dependency baseline (user reported manual verification passed). F28 should still be reviewed/committed before/with F29 merge.
- **Assumption:** MySQL remains authoritative; Redis is ephemeral queue infrastructure. Losing Redis data must not lose committed outbox intents (outbox rows remain pending/dispatchable).
- **Assumption:** Existing auth verification/reset/email-change mails remain direct in F29 to limit blast radius; invitation email is migrated because it is a F28/F29 collaboration side effect and already has fire-and-forget post-commit behavior.
- **Assumption:** A small polling interval (e.g. 1000–5000ms, env-configured) is acceptable for outbox dispatch latency in portfolio MVP.
- **Unresolved (non-blocking, choose conservative default):** Whether to expose an authenticated ops HTTP endpoint later. Default: no HTTP endpoint in F29; CLI/scripts only.
- **Unresolved (non-blocking):** Whether notification fan-out should be moved for *all* existing F28 sources in one pass. Default: migrate all current `publishNotificationsCreated()` call sites to outbox-backed dispatch for consistency, keeping the same publisher function used by worker.

## 6. API / contract surface

No new public product API endpoints are required. Existing F28 notification endpoints remain unchanged.

### Internal/ops commands (development/operations only)

| Command | Purpose | Safety |
|---|---|---|
| `pnpm --filter @taskforge/api worker:dev` | Run worker in watch mode | Requires Redis+DB env; no secrets logged |
| `pnpm --filter @taskforge/api worker:start` | Run built worker | Same |
| `pnpm --filter @taskforge/api jobs:inspect` | Print safe queue/outbox summary (counts, oldest pending, recent failed IDs/types/attempts) | No payload secrets; redacted/minimal output |
| `pnpm --filter @taskforge/api jobs:retry-failed -- --limit=N` | Requeue selected failed outbox/BullMQ jobs by safe criteria | Explicit operator action; bounded limit |

(Exact script names may follow existing package.json style; final names documented in README/spec implementation.)

### Existing contract changes (behavioral)

- F28 notification creation endpoints/flows keep same response contracts.
- Realtime notification signals may arrive slightly after HTTP response (async worker) instead of same request tick; client already refetches on socket event / page load, so contract remains compatible.
## 7. Zod schemas / env

### Environment (Zod-validated in `apps/api/src/config/env.ts`)

Add optional/conditional Redis+worker settings (no secret values logged):

| Var | Type | Default | Notes |
|---|---|---|---|
| `REDIS_URL` | URL string (`redis://`/`rediss://`) | required only when worker/outbox dispatcher runs | validated when `WORKER_ENABLED=true` or worker entrypoint starts |
| `WORKER_ENABLED` | `true/false` | `false` | enables in-process dispatcher only if explicitly chosen; default false keeps API simple |
| `WORKER_CONCURRENCY` | int 1–50 | `5` | BullMQ worker concurrency |
| `OUTBOX_POLL_MS` | int 500–60000 | `2000` | dispatcher poll interval |
| `OUTBOX_BATCH_SIZE` | int 1–100 | `20` | max claimed outbox rows per poll |
| `OUTBOX_LOCK_TIMEOUT_MS` | int 10000–300000 | `60000` | reclaim stuck PROCESSING rows |
| `JOB_DEFAULT_ATTEMPTS` | int 1–10 | `5` | bounded retries |
| `JOB_DEFAULT_BACKOFF_MS` | int 1000–300000 | `5000` | exponential/fixed backoff base |
| `ATTACHMENT_CLEANUP_CRON` | cron/string or disabled | `*/30 * * * *` (or env-disabled) | repeatable cleanup schedule; validated |

Rules:
- API startup must not fail solely because `REDIS_URL` is absent when worker is not enabled.
- Worker startup must fail fast with safe config error when Redis config is missing/invalid.
- No wildcard/default secrets.

### Job payload schemas (`apps/api/src/schemas/job.schemas.ts` or `jobs/*.schema.ts`)

All payloads Zod-validated at enqueue boundary and before handler execution.

```ts
OutboxEventType =
  | 'NOTIFICATION_REALTIME_FANOUT'
  | 'EMAIL_DELIVERY'
  | 'ATTACHMENT_PENDING_CLEANUP'

NotificationRealtimeFanoutPayload = {
  v: 1,
  notificationIds: string[] (cuid, 1..100) // or dedupe refs
  recipientUserIds?: string[] // optional optimization only; handler re-reads DB
}

EmailDeliveryPayload = {
  v: 1,
  template: 'WORKSPACE_INVITATION',
  toEmail: string (email),
  workspaceInvitationId: string (cuid),
  workspaceName: string,
  inviterDisplayName: string,
  tokenRaw?: never // NEVER stored; see refinement
}

AttachmentPendingCleanupPayload = {
  v: 1,
  trigger: 'SCHEDULED' | 'MANUAL',
  olderThanMinutes: number (int)
}
```

**Invitation email token safety (documented refinement):** current mailer needs a raw invitation token to build the accept link, but raw tokens must NOT be persisted in outbox/job payloads/logs. F29 therefore uses this safe compromise:
- On invite create/resend, the API creates/updates the invitation row and writes an `INVITATION_EMAIL_SEND` outbox row in the same DB transaction with payload `{ invitationId, workspaceId, email, workspaceName, inviterDisplayName }` only (no token).
- The worker handler loads the invitation; if accepted/revoked/expired/missing, it no-ops (idempotent). If still pending, it calls a dedicated service method that **regenerates a fresh invitation token/hash for that same invitation and sends the email** atomically for that send attempt.
- Retries are safe (no duplicate DB side effect beyond token rotation) and durable (committed outbox row survives API restart). Tradeoff: a retry/regeneration invalidates the previously emailed token and the newest email contains the valid token. This is acceptable for MVP and must be covered by tests/docs.
- Existing direct `void mailer.sendWorkspaceInvitationEmail(...).catch(...)` path is removed/replaced by outbox dispatch.

## 8. Prisma / MySQL

### New model: `OutboxEvent` (additive migration)

```prisma
enum OutboxEventStatus {
  PENDING
  PROCESSING
  COMPLETED
  FAILED
  DEAD
}

enum OutboxEventType {
  NOTIFICATION_REALTIME_FANOUT
  INVITATION_EMAIL_SEND
  ATTACHMENT_PENDING_CLEANUP
}

model OutboxEvent {
  id             String            @id @default(cuid())
  type           OutboxEventType
  status         OutboxEventStatus @default(PENDING)
  dedupeKey      String?           @map("dedupe_key") @db.VarChar(255)
  payload        Json
  attempts       Int               @default(0)
  maxAttempts    Int               @default(5) @map("max_attempts")
  availableAt    DateTime          @default(now()) @map("available_at")
  lockedAt       DateTime?         @map("locked_at")
  lockedBy       String?           @map("locked_by") @db.VarChar(100)
  processedAt    DateTime?         @map("processed_at")
  failedAt       DateTime?         @map("failed_at")
  lastErrorCode  String?           @map("last_error_code") @db.VarChar(100)
  lastErrorSafe  String?           @map("last_error_safe") @db.VarChar(500)
  createdAt      DateTime          @default(now()) @map("created_at")
  updatedAt      DateTime          @updatedAt @map("updated_at")

  @@unique([type, dedupeKey])
  @@index([status, availableAt, createdAt])
  @@index([status, lockedAt])
  @@index([type, createdAt])
  @@map("outbox_events")
}
```

Notes:
- No tenant foreign keys required; outbox is system infrastructure. Payload contains IDs only; handlers re-authorize/re-read.
- `dedupeKey` prevents duplicate outbox rows for same logical event when source operation may retry.
- `lastErrorSafe` stores sanitized error code/message only (no stack/SQL/secrets).
- `lockedAt/lockedBy` support stale lock reclaim.

### Migration
- Additive only; no existing table rewrites.
- Index supports dispatcher query: `WHERE status IN (PENDING, FAILED) AND availableAt <= now() ORDER BY createdAt`.
- MySQL JSON payload column used for small typed payloads.

### Data lifecycle
- `COMPLETED` rows retained for short operational window (cleanup job optional later); default no automatic hard delete in F29.
- `DEAD` rows require operator inspection.

## 9. Query shape / transaction / concurrency

- **Outbox insert:** `tx.outboxEvent.create(...)` inside the same Prisma `$transaction` as business mutation. Use `skipDuplicates`/unique `(type,dedupeKey)` where duplicate creation is possible.
- **Dispatcher claim:** transactionally select due rows (`PENDING` or `FAILED` with `availableAt<=now`, or stale `PROCESSING` lock) ordered by `createdAt asc` limit batch size, then mark `PROCESSING` with `lockedBy` worker instance id and `lockedAt=now()`. Use conditional update (`where status in allowed AND (lockedAt is null OR lockedAt < staleThreshold)`) to avoid double-claim.
- **No unbounded findMany:** always bounded by batch size.
- **Handler idempotency:** every handler checks current DB state before side effect. Notification fan-out reads notification rows by IDs and publishes only existing rows; publish is safe to repeat. Invitation send checks invitation still pending/not expired; regeneration+send is idempotent per latest token. Attachment cleanup is naturally idempotent.
- **After-commit rule:** no BullMQ enqueue / network side effect inside business transaction. Durable dispatch comes from outbox rows committed in DB. API dispatcher polls for socket-local notification fan-out; worker polls/consumes BullMQ jobs for queue-backed side effects.
- **Concurrency:** multiple dispatcher/worker instances safe by claim condition + unique outbox id + BullMQ jobId = outbox event id.

## 10. Service / module design

### New modules (API)

- `apps/api/src/jobs/job-types.ts` — typed job/outbox type constants and payload TS types.
- `apps/api/src/schemas/job.schemas.ts` — Zod payload schemas.
- `apps/api/src/services/outbox.service.ts` — create/list/claim/mark-completed/mark-failed helpers. **Service needed** (reused by producers + dispatcher + tests).
- `apps/api/src/jobs/handlers/*` — one handler per job type; small focused functions.
- `apps/api/src/jobs/registry.ts` — maps type -> schema/handler/options.
- `apps/api/src/lib/redis.ts` — lazy Redis connection factory for worker (BullMQ connection options), validated config.
- `apps/api/src/worker.ts` — worker entrypoint (separate process lifecycle).
- `apps/api/src/worker/outbox-dispatcher.ts` — polls/claims queue-backed outbox rows (email/cleanup/future) and enqueues BullMQ jobs.
- `apps/api/src/outbox/notification-outbox-dispatcher.ts` (or equivalent) — API-process poller for `NOTIFICATION_REALTIME_FANOUT` rows; uses Socket.IO publisher.
- `apps/api/src/worker/queues.ts` — BullMQ queue/worker setup.

### Repository/query helper decision
- No generic repository layer. Outbox access is a small query helper/service (`outbox.service.ts`) because claim/update queries are reused and concurrency-sensitive. This is justified.
- No base repository.

### Existing code touch points (minimal)

- `notification.service.ts`: add helper to create notifications + outbox event in same tx (`createNotificationsAndOutbox` or extend existing function with optional outbox write). Preserve existing return shape.
- `notification-realtime.publisher.ts`: keep publish functions; worker will call them.
- `task.service.ts`, `task-comment.service.ts`, `membership.service.ts`, `project-membership.service.ts`, `invitation.service.ts`: stop direct post-commit realtime publish for migrated notification flows; instead ensure outbox row is written in same tx. Invitation email path uses outbox invitation-email job.
- `task-attachment.service.ts`: expose existing cleanup service for worker handler (already exists).
- `config/env.ts`: add Redis/worker vars with safe defaults.
- `server.ts`: unchanged except no worker startup. Optional graceful Redis close only if in-process dispatcher ever enabled (default off).
- `package.json`: add scripts and deps (`bullmq`, `ioredis`) after approval.

## 11. React / UI

No new React pages/routes/components required. F28 notification UI already consumes REST + realtime events and remains source of truth.

Small compatibility notes:
- `useNotificationRealtime` continues to invalidate on `notification:created` / `notification:unread-count`.
- Because delivery may be async via worker, UI may show notification on next poll/socket event slightly later; this is acceptable and matches "Realtime delivery updates..." (eventual).
- No UI claim of "background job completed" is added.

## 12. Socket.IO / realtime

- No new socket event types.
- Existing events reused: `notification:created`, `notification:unread-count` to `user:<recipientUserId>` only.
- Emits remain server-side only, after notification DB row exists, using existing F28 payload/room rules.

### Final realtime-safe design (explicit constraint)

Socket.IO server lives in the API process. A separate worker process cannot emit to in-process Socket.IO rooms without a Redis adapter/pubsub (out of scope).

Chosen design:
- **Durable source:** `OutboxEvent` rows in MySQL (transactional, authoritative dispatch intent).
- **API process (socket-local dispatcher):** runs a small bounded poller that claims due `NOTIFICATION_REALTIME_FANOUT` outbox rows and executes the existing notification publisher in-process. This is durable (DB-backed), idempotent, restart-safe, and keeps Socket.IO in the API process.
- **Worker process (separate, BullMQ/Redis):** owns queue-backed non-socket side effects (`INVITATION_EMAIL_SEND`, `ATTACHMENT_PENDING_CLEANUP`, and future F30 jobs). Worker also hosts BullMQ queue/worker registration, retries/backoff, and repeatable schedules.
- **Optional simplification allowed in implementation:** worker may also dispatch notification outbox rows by enqueuing no-op? (not used). Prefer the clear split above.

This satisfies F29 requirements: separate worker process lifecycle exists; Redis+BullMQ are introduced for queue-backed processing; transactional outbox provides durable dispatch for committed DB changes; notification fan-out remains safe and durable. Future multi-instance Socket.IO can move fan-out to Redis adapter/pubsub as a separate feature.

## 13. Background jobs / outbox

### Outbox event types (initial)

| Type | Producer (same tx) | Handler | Execution |
|---|---|---|---|
| `NOTIFICATION_REALTIME_FANOUT` | notification creation flows (task/comment/membership/project-membership/invitation) | API outbox dispatcher: load notifications by IDs, publish via existing realtime publisher | Durable outbox poller in API process (socket-local) |
| `INVITATION_EMAIL_SEND` | invitation create/resend (tx) | Worker: load invitation; no-op if invalid/accepted/revoked/expired; regenerate token+hash via service, send mailer | BullMQ `email` queue (worker process) |
| `ATTACHMENT_PENDING_CLEANUP` | scheduler/worker startup repeatable registration | Worker: call `cleanupStalePendingAttachments()` | BullMQ `maintenance` repeatable job (worker process) |

### Retry/backoff
- Default attempts: 5.
- Backoff: exponential, base 5s, max ~5m (BullMQ builtin).
- Timeout: 30s email, 60s cleanup, 10s fanout handler.
- Permanent failure: mark outbox `DEAD` when attempts exhausted; BullMQ job moves to failed set.

### Idempotency keys
- Outbox unique `(type, dedupeKey)`.
- Notification fanout dedupe: `notification-fanout:${batchId}` (batch id = deterministic hash/uuid created at source) or one outbox row per notification batch.
- Invitation email dedupe: `invitation-email:${invitationId}:${requestNonce}` where requestNonce is created at create/resend action; retries of same outbox row reuse same row/job.
- Cleanup dedupe: per scheduled slot (`attachment-cleanup:${scheduledIsoMinute}`) or single repeatable job id.

## 14. Security / privacy

- Job payloads: IDs/minimal metadata only. No raw invitation tokens, no passwords, no session/JWT secrets, no presigned URLs, no file bytes, no comment bodies.
- Logs: structured, safe error code/message only; no payload dumps containing email tokens or secrets.
- Worker handlers re-read current DB state and re-check eligibility where applicable (invitation still pending; notification rows exist; attachment still pending).
- No user-accessible job execution endpoint.
- Inspection commands/scripts are operator-only local commands.

## 15. Tests / verification

### Unit/integration
- Outbox service: create in tx, dedupe unique, claim batch, mark complete/fail/dead, stale lock reclaim.
- Job schema validation rejects malformed payloads/unknown templates.
- Notification producer integration: business action creates notification row + outbox row in same tx; duplicate producer call does not duplicate outbox/notification rows.
- Notification fanout handler: publishes for existing rows; no-op for missing rows; safe when realtime unavailable.
- Invitation email handler: pending invitation sends; accepted/revoked/expired no-ops; mailer failure retries; no raw token persisted.
- Attachment cleanup handler: deletes stale pending only; idempotent.

### API integration (real MySQL)
- F28 notification flows still pass existing tests.
- New outbox rows created for assignment/mention/invitation/watched/access/project-member-added cases.
- Outbox dispatcher processes pending rows and marks completed.

### Worker/process tests
- Worker boots with valid config (mock Redis/BullMQ test harness or isolated Redis in test env if available; otherwise unit-test handlers/dispatcher and gate Redis integration).
- Duplicate delivery/idempotency: same outbox/job processed twice => no duplicate user-visible side effect.

### Regression commands (repo-actual)
- `pnpm --filter @taskforge/api exec prisma generate`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web test`

## 16. Risks / rollout

- **F28 uncommitted baseline:** F29 touches F28 notification producer paths; review/commit discipline required.
- **Email token durability constraint:** invitation token cannot be safely persisted raw; regeneration-on-retry is the chosen safe compromise (documented).
- **Socket delivery in API process:** notification fanout dispatcher runs in API process (durable via outbox) while BullMQ worker handles non-socket jobs; acceptable for single-instance MVP.
- **Redis availability:** worker requires Redis; docs must be explicit.
- **Migration safety:** additive outbox table only.

## 17. Implementation order

1. Spec approval.
2. Add env/config for Redis/worker/outbox (Zod).
3. Prisma outbox model + migration + generate.
4. Outbox service + job schemas/registry.
5. Notification fan-out outbox producer refactor (all current F28 sources) + API dispatcher.
6. Worker process + BullMQ queues + invitation email handler + attachment cleanup repeatable job.
7. Inspection scripts/docs.
8. Tests (unit/integration/real MySQL; Redis-gated where needed).
9. Full checks, diff review, report.
