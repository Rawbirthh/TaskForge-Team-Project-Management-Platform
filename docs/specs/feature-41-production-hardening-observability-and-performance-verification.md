# Feature 41 - Production hardening, observability, and performance verification

## 1. Overview alignment

- **Feature:** 41 - Production hardening, observability, and performance verification (Phase 8, Production quality and portfolio completion).
- **Product source:** `project-overview.md` `## Feature 41 - Production hardening, observability, and performance verification` (lines 1493-1522), plus shared business rules (tenant boundary, auth/session revocation, Socket.IO delivery rules, files/notifications lifecycle, dates/time zones) and shared engineering rules (Zod boundaries, DTOs, pagination/bounds, transactions, indexes, tests/quality gates). Engineering baseline: root `AGENTS.md`.
- **Dependencies (evidence):**
  - **Features 2-40 as applicable - satisfied (recorded).** `memory.md` records F1-F40 implemented/committed milestones through F40; git history confirms latest commits `8007556` (F40) and `484d6d2` (F39) on `main` (2026-12-11 handoff restore verification). F41 is a release gate over existing core features, not a new domain feature.
  - **Core-priority confirmation:** F1-F12 foundation/auth/workspace/project, F13-F19 workflow/tasks/board, F20-F24 collaboration/history/watchers, F25-F30 realtime/notifications/jobs/reminders, F31-F34 search/my-work/saved-views/analytics, and F35-F40 planning/admin/lifecycle are all recorded as committed. No dependency blocker prevents a hardening/verification spec.
  - **Known open follow-ups carried into F41 (not blockers, must be dispositioned):** F39 review warnings remain unaddressed per memory (no-op settings audit, metadata minimization, audit UI filters, `q` coverage, test gaps). F40 verification gaps remain unverified (no F40 automated tests; full-suite status after last projects-page fix unconfirmed; migration apply/confirm on dev+test DBs not reported; no worker/Redis/manual browser verification; archived/deletion-pending web mutation UX audit incomplete). F41 must explicitly disposition these as fix-now, defer-with-risk, or verify-only items.
- **Repository evidence inspected (targeted):** `memory.md`, `git status --short`, `git log --oneline -5`, `project-overview.md` (shared rules + F41), `docs/architecture/baseline.md`, `README.md`, `package.json`, `apps/api/package.json`, `apps/web/package.json`, `apps/api/.env.example`, `apps/api/src/app.ts`, `apps/api/src/server.ts`, `apps/api/src/config/env.ts`, `apps/api/src/lib/logger.ts`, `apps/api/src/lib/http-logger.ts`, `apps/api/src/lib/request-id.ts`, `apps/api/src/middleware/error-handler.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/index.ts`, `apps/api/src/routes/health.routes.ts`, `apps/api/src/realtime/realtime-server.ts`, `apps/api/src/services/auth.service.ts` (session/access-token path evidence), `apps/api/src/worker.ts`, `apps/api/tests/*.test.ts` inventory, `docs/specs/feature-40-...md` naming convention.

### In scope (honored)
- Security review/hardening for auth/session security, tenant isolation, role enforcement, CORS, CSRF, security headers, input validation, rate limits, upload handling, and socket authorization.
- Observability hardening: structured logs, request IDs, safe error monitoring/visibility, health/readiness checks, and worker failure visibility.
- Representative performance verification for project lists, task boards, search, notifications, and analytics; inspect indexes, N+1 risks, pagination bounds, queue concurrency, connection pools, and large file handling.
- Basic repeatable load/performance checks for high-value endpoints.
- Backup/restore notes for MySQL and required storage configuration.
- Secrets/dependency vulnerability review, environment separation, and production error output review.
- Fix demonstrated critical/high issues found during the review before claiming hardening complete; document any accepted non-critical risk.

### Out of scope (honored)
- Claiming support for millions of concurrent users, multi-region active-active architecture, microservices migration, or formal third-party penetration certification.
- New product features, schema/domain redesign, paid/external monitoring SaaS, or infrastructure not already required.
- Replacing MySQL/Prisma/Express/React/Socket.IO/BullMQ choices.

### Overview acceptance criteria mapping

| Overview AC | Spec / verification coverage |
|---|---|
| High-risk authorization and tenant-isolation paths have integration tests. | Security matrix in section 12 requires integration tests for workspace/project/task/comment/attachment/notification/audit/export/socket tenant isolation and revoked-access cases; existing suites are inventoried and gaps become explicit test additions or documented blockers. |
| No known critical/high security issue is knowingly ignored without a documented reason and mitigation. | Findings register + fix-before-close rule; every critical/high gets fix, or explicit documented mitigation with owner/risk and follow-up. No silent ignore. |
| Representative endpoints have measured response/query behavior and no obvious unbounded loading. | Perf checklist covers list/board/search/notifications/analytics representative queries with Prisma query/log/EXPLAIN evidence where available, pagination-bound assertions, and recorded measurements/artifacts. |
| Error monitoring and worker failures are observable without leaking secrets. | Structured log/request-id/error-handler review, worker failure log/failed-job inspection path, health/readiness behavior, and redaction/security-log checks. |
| Backup/restore and environment setup instructions are documented and tested to the extent the environment permits. | README/docs runbook updates + backup/restore drill steps, required env/secrets separation notes, and explicit verification record of what was/was not executed. |

### Documented rule refinements (must be written before implementation)

1. **Release-gate feature, not a feature factory:** F41 may add focused hardening fixes, tests, docs, scripts, and small instrumentation when a demonstrated risk/gap is found. It must not widen product scope, add new domain endpoints/models, or refactor architecture for style.
2. **"Error monitoring" means safe operational visibility in this portfolio stack:** baseline is structured Pino logs with request IDs/redaction, centralized sanitized API errors, health/readiness endpoints, worker failure logs, and BullMQ failed-job inspection scripts. External error-monitoring SaaS (Sentry/etc.) is **not required** and must not be added without approval; the spec leaves an optional adapter note only.
3. **Performance claims are environment-scoped:** measurements must record machine/DB/runtime/data-size/command/date and are valid only for that environment. No "supports N users" claim without repeatable load evidence; F41 targets "no obvious unbounded loading / acceptable representative behavior".
4. **Production-like verification uses non-production data only:** load/perf/manual/security checks use local/dev/test DBs and synthetic or demo-safe data. Never run destructive reset/load scripts against shared/production data. Never copy secrets from `.env`.
5. **Fix-before-close for demonstrated critical/high issues:** a demonstrated critical/high authz, tenant-isolation, secret-leak, CSRF/origin, upload access, socket authz, or data-integrity issue blocks F41 completion unless explicitly mitigated and documented with user-visible risk.
6. **Redis/Playwright/browser availability is an environment blocker, not a silent skip:** Redis-dependent worker/queue checks, Playwright E2E, and DB-backed perf checks are run when available; otherwise the report marks them unverified with exact blocker.

## 2. Goal / non-goals

### Goal
Produce a release-hardening pass that makes TaskForge's existing F1-F40 behavior defensible: verify critical security boundaries, close demonstrated high-risk gaps, make failures observable without leaking secrets, prove representative endpoints are bounded/measured, and document operational/runbook realities for a portfolio deployment.

### Non-goals
- No new user-facing product capability except small safety/UX fixes required by a demonstrated hardening issue.
- No multi-instance scaling project (Redis Socket.IO adapter, horizontal autoscaling, Kubernetes, CDN, APM SaaS) unless a tiny existing-config fix is required.
- No schema migration unless a demonstrated integrity/performance issue requires it and the migration is separately reviewed/approved.
- No load-test marketing numbers.
- No penetration certification or external compliance program.

## 3. User flows

1. **Maintainer security review:** run the F41 checklist, inspect high-risk code paths (auth/session, workspace/project access, uploads, notifications, exports, audit, sockets), run targeted tests, record findings, fix critical/high issues, rerun affected checks.
2. **Operator health/debug:** operator calls `/api/v1/health` and `/api/v1/health/ready`; receives safe status. On request failure, logs contain `requestId` and redacted context; client receives sanitized error with same requestId.
3. **Operator worker failure triage:** worker logs failed job with safe metadata (job name/id/attempt/error class), no secrets/tokens/presigned URLs. Operator uses existing jobs inspect/retry scripts to inspect/retry failed jobs; outbox/API dispatcher health is visible through logs.
4. **Developer perf verification:** developer seeds representative local data (or uses existing dev dataset), runs documented repeatable checks for project list, board, search, notifications, analytics; captures timing/query-count/EXPLAIN notes; confirms pagination bounds and no obvious N+1.
5. **Release/backup operator:** follows README/runbook for env separation, required secrets/config, DB backup/restore drill, attachment/export storage backup notes, and migration order.

## 4. Assumptions and unresolved questions

### Assumptions (conservative)
- F41 is executed on `main` after F39/F40 commits (current repo state). Existing dirty-tree memory note is stale.
- Local MariaDB test/dev DBs and Redis may be available on developer machine, but availability is not guaranteed in this session; checks will be reported honestly.
- Existing rate limits/CORS/Helmet/JWT/session revocation/Socket.IO auth are the baseline; F41 hardens and verifies, only changing behavior for demonstrated issues.
- No external error-tracking SaaS is configured; logs + request IDs + failed-job scripts satisfy "observable" for portfolio scope.
- "Representative" dataset means a documented local fixture/seed size (e.g., 1 workspace, several projects, 1k-10k tasks total or equivalent generated fixtures) that is feasible on local MariaDB; exact size chosen during implementation based on machine/time.

### Questions that block safe implementation (needs user decision before /develop)
1. **Error monitoring surface:** is structured Pino logging + request IDs + worker failed-job inspection sufficient for F41 acceptance, or do you want an optional external integration (e.g., Sentry) added? Recommendation: keep Sentry out of scope; document adapter point only.
2. **Performance evidence depth:** do you want (A) code/query review + EXPLAIN/pagination-bound verification only, or (B) also a small repeatable local load script (autocannon/k6-style or Node script) committed for key endpoints? Recommendation: B, but local-only and minimal.
3. **F39/F40 open gaps disposition:** should F41 include fixes/tests for the already-known F39 review warnings and F40 verification gaps (listed above), or only record them? Recommendation: include the high-risk ones (tenant/authz/export/download/archive-readonly UX gaps and missing F40 authz tests) as F41 hardening items when they fit the same risk area; defer cosmetic/non-critical items with explicit notes.

If you do not answer, /develop should default to recommendations (log-only observability, minimal local perf script, and fix high-risk F39/F40 gaps encountered by the security/perf review).

## 5. Scope and deliverables

### 5.1 Security hardening/review (must cover)
- **Authentication/session:** confirm access-token verification (signature/alg/iss/aud/exp), DB session revocation check on every authenticated request, refresh rotation/reuse detection, password reset/change/session revoke behavior, and logout/session revocation semantics. Verify no token/password/secret in logs/responses.
- **Tenant isolation / authorization:** review workspace membership gate, project access checks, task/comment/attachment/activity/notification/audit/export/download/read-model scoping, and ID tampering/cross-tenant access. Confirm actor is derived from auth context only.
- **CORS/CSRF/security headers:** confirm explicit CORS allowlist, credentials behavior, Helmet, trust proxy setting, and CSRF origin check on cookie-auth refresh/logout endpoints; review any new cookie-auth endpoints added later.
- **Input validation:** confirm all route params/query/body use Zod schemas through validation middleware; confirm env schema covers required runtime config; confirm external payloads (Socket.IO, webhooks if any, upload tokens) validated.
- **Rate limits:** confirm global API limiter and sensitive endpoint limiters (auth, invitation, upload signing, export request as applicable). Document any missing limiter as finding.
- **Upload handling:** confirm private storage, opaque keys, server-generated keys/tokens, MIME/size limits, metadata confirmation, auth before signing/download, no public URLs/presigned URL logging, cleanup path.
- **Socket authorization:** confirm handshake auth uses `socket.handshake.auth.token` only, JWT+DB session revocation check, per-user connection cap, room join authorization (workspace membership/project access), revocation eviction, no sensitive global broadcasts.

### 5.2 Observability
- Keep/verify structured Pino logs (`apps/api/src/lib/logger.ts`) with redaction.
- Keep/verify request ID generation/propagation (`x-request-id`, pino-http genReqId, error responses include requestId).
- Keep/verify centralized sanitized error handling (`error-handler.ts`, AppError/Zod/body-parser/unknown).
- Verify health/readiness endpoints remain safe and useful (`/api/v1/health`, `/api/v1/health/ready`).
- Worker failure visibility: verify worker logs job failures with safe metadata; document `jobs:inspect` / `jobs:retry-failed` operational use; verify outbox dispatch logs failures without payload secrets.
- Optional small instrumentation only if needed (e.g., slow-request threshold log, Prisma query logging in dev/test only, queue depth snapshot script) - no SaaS.

### 5.3 Performance verification
- Representative endpoints (minimum):
  - Project list / overview: `GET /api/v1/workspaces/:workspaceId/projects` (+ overview/dashboard endpoints used by UI).
  - Board: `GET /api/v1/workspaces/:workspaceId/projects/:projectId/board` (and task move/list endpoints only if needed to explain board cost).
  - Search: `GET /api/v1/workspaces/:workspaceId/search`.
  - Notifications: `GET /api/v1/notifications`, unread count.
  - Analytics: `GET /api/v1/workspaces/:workspaceId/projects/:projectId/analytics`, `/api/v1/workspaces/:workspaceId/analytics/summary`.
- For each: confirm authz scope, pagination/bounds, selected fields/DTOs, no obvious N+1, relevant indexes exist/match query, and capture measured evidence (timing + query count or EXPLAIN summary).
- Review queue concurrency/idempotency bounds (`WORKER_CONCURRENCY`, outbox batch/lock/poll, cleanup/reminder intervals) and connection-pool/basic Prisma lifecycle.

### 5.4 Docs/runbooks
- Update `README.md` (and/or `docs/` runbook) with: production env/secrets checklist (no values), health/readiness checks, worker/Redis operation, backup/restore for MariaDB/MySQL and attachment/export local storage (`.data/attachments`, `.data/workspace-exports`), migration deploy order, log/request-id troubleshooting, and perf verification/how-to-run.
- Add a short F41 verification report artifact path in spec implementation notes (suggest `docs/reports/feature-41-hardening-report.md`) containing commands/results/findings.

## 6. API / contract impact

No new public product API endpoints are planned. F41 is verification-first. Allowed endpoint changes only when a demonstrated issue requires it:
- tighten validation/error mapping/rate limiting/authz on existing endpoints;
- add safe metadata to health/readiness responses only if non-sensitive and useful (e.g., dependency names already exposed) - do not expose secrets, internal hosts, or tokens;
- keep existing response envelope `{ data }` / `{ error: { code, message, requestId, details? } }`.

If a hardening fix requires contract change, document it in the spec addendum before implementation and keep backward compatibility where possible.

## 7. Zod schemas / validation

- No new domain schemas expected.
- Review coverage for existing request params/query/body schemas and env schema (`apps/api/src/config/env.ts`).
- Any new config needed for observability/perf scripts must be added to Zod env schema with safe defaults and startup validation.
- Any new/changed endpoint input must use existing `validate()` pattern and parsed values only.

## 8. Authentication / authorization / trusted fields

- No auth model changes. Existing JWT access + refresh cookie session model remains.
- Trusted fields remain server-derived: actor userId/sessionId from verified token + DB session; workspace/project membership/roles from DB; notification recipient/actor from server logic; export owner/download scope from DB + signed token claims; file object keys/storage paths from server.
- Security review checklist must explicitly confirm no route trusts client-supplied actor/owner/workspace/project/role IDs for authorization.

## 9. Prisma / MySQL / migration impact

- Default: no schema migration.
- If a demonstrated missing index or constraint is required for correctness/perf, add a focused Prisma migration with reviewed SQL, rollback note, and test/EXPLAIN evidence. Do not use `db push`.
- Performance review must inspect representative query paths against existing indexes from F16/F24/F28/F29/F30/F40-era migrations (task list/board, notifications, outbox, exports/lifecycle) before adding new indexes.

## 10. Query shape / pagination / transactions / scale risks

- All reviewed list endpoints must remain bounded (`limit` max enforced by Zod / service). No unbounded `findMany` for user-facing lists.
- Board/search/analytics must keep explicit selects and bounded result sets. Search uses escaped LIKE over key/title only (existing F31 decision) - verify no raw SQL wildcard injection and no unbounded scan beyond acceptable index/profile for representative data.
- Notifications use cursor pagination (existing F28) - verify stable ordering and bounded page size.
- Transactions/outbox: verify side effects (socket/email/export finalization/cleanup) occur after commit where required; idempotent job/outbox behavior remains.
- Scale risks to document: local-only perf evidence; MySQL/MariaDB query planner differences; worker single-process concurrency; no Redis Socket.IO adapter; local-disk attachment/export storage.

## 11. Service / repository / module decision

- **No new repository layer.** Existing services/query helpers are sufficient.
- **No new service by default.** Add a small utility/script only when justified:
  - `scripts/perf/*` or `apps/api/src/scripts/perf-*` (name decided by existing conventions) for repeatable local endpoint/query measurements - justified because F41 requires repeatable performance checks.
  - optional `docs/reports/feature-41-hardening-report.md` artifact - documentation, not runtime code.
- Keep fixes in existing route/controller/service/middleware modules that own the behavior.

## 12. React / frontend impact

- No new product pages/flows.
- Allowed only for demonstrated issues: error-state clarity for auth/session expiry, permission-denied handling, upload/export/download UX safety, and archived/deletion-pending workspace read-only affordances already partially implemented in F40.
- Any UI fix must preserve existing tokens/primitives/accessibility and server-state patterns (TanStack Query).

## 13. Socket.IO / S3 / queue impact

- **Socket.IO:** verify handshake auth, room authorization, revocation eviction, event payload minimalism, after-commit publish, no global private broadcasts. No Redis adapter added.
- **Storage:** local-first provider remains. Verify upload/download authorization, signed-token TTLs, object-key opacity, no URL/key logging, cleanup. No S3 SDK added.
- **BullMQ/Redis/outbox:** verify idempotency, bounded retries/backoff, safe job payloads, worker failure logs, inspect/retry scripts. No new queue unless a demonstrated reliability gap requires it.

## 14. Test matrix

### Existing suites/checks to run (baseline)
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- `pnpm test` (or targeted packages then full suite)
- `pnpm --filter @taskforge/api db:migrate:test` / `db:status:test` when DB available
- `pnpm test:e2e` only if Playwright/browser env is ready (otherwise unverified)

### Security / tenant isolation / authz (integration, real MySQL test DB where applicable)
- Auth/session: valid/invalid/expired/tampered access token; revoked session denied; refresh rotation/reuse detection; logout/password-reset/password-change revocation; cookie-auth CSRF origin enforcement on refresh/logout.
- Workspace/project tenant isolation: cross-workspace ID tampering denied (404/403 per existing contract) for projects/tasks/board/comments/attachments/activity/search/saved views/analytics/milestones/templates/recurrences/labels/members/notifications/audit/export endpoints.
- Revoked membership/access: removed/suspended workspace member loses protected API access and socket room access; removed project member loses project access.
- F40 lifecycle: non-owner denied export/archive/delete/cancel/finalize; archived workspace rejects representative ordinary writes; deletion request requires confirmation/password+slug as specified; export download requires valid scoped token and expiry; finalize cleans storage and is idempotent.
- Uploads: unauthorized upload/download/init/confirm denied; MIME/size/object mismatch rejected; no cross-task attachment access.
- Socket.IO: unauthenticated/invalid/revoked token handshake denied; unauthorized workspace/project join denied; cross-tenant event isolation; revocation disconnect/eviction.

### Validation / error safety
- Representative invalid params/query/body return 400 `VALIDATION_ERROR` with safe details.
- Unknown route 404; malformed JSON 400; oversized payload 413; unexpected error 500 sanitized with requestId.
- No stack traces/SQL/secrets/tokens/presigned URLs in responses/log snapshots.

### Performance / bounds (representative)
- Project list pagination bound enforced; no unbounded list route for audited endpoints.
- Board per-column limit/bounds enforced; counts/items consistent.
- Search bounded/paginated and allowlisted filters only.
- Notifications cursor pagination bounded; unread count scoped to user.
- Analytics date-range max enforced; workspace summary scoped to accessible projects.
- Query inspection/EXPLAIN or Prisma query log capture for representative board/search/analytics/notifications/list queries on local dataset.

### Worker / outbox
- Existing `outbox-jobs.test.ts` passes; add/extend only for demonstrated gap.
- Job retry/idempotency/failure visibility for email/export/cleanup/reminder/recurrence/deletion handlers where practical.
- Failed-job inspect/retry scripts operate against safe local Redis.

### Frontend
- Existing web tests pass. Add/extend only for demonstrated hardening UX issue (e.g., archived workspace action disabled/read-only state, session-expiry/error rendering).

## 15. Security / performance risks

| Risk | Severity | Mitigation / verification |
|---|---|---|
| Cross-tenant ID tampering on any workspace-scoped endpoint | Critical | Matrix-driven integration tests + code review of workspace/project access helpers and route param scoping. |
| Revoked session/member retains API/socket access | Critical | Session DB check on auth, revocation eviction tests, membership removal/socket tests. |
| Cookie-auth CSRF/origin bypass on refresh/logout | High | Origin-check tests, SameSite/Secure cookie review, no unsafe GET mutations. |
| Upload/download authorization or token leakage | High | Signed short-lived tokens, auth before sign/download, opaque keys, no URL/key logs, tests. |
| Export/download token scope/expiry flaw | High | F40 token claims include resource+user+expiry; tests for wrong user/expired/tampered token. |
| Unbounded list/search/analytics query | High | Zod max limits, pagination, EXPLAIN/query review, representative dataset check. |
| Secret/token leakage in logs/errors | High | Redaction review, error sanitizer review, test/log snapshot assertions where practical. |
| Worker duplicate side effects | Medium | Idempotency keys/dedupe/outbox tests, retry-safe handlers. |
| Missing operational backup/restore instructions | Medium | README/docs runbook + restore drill notes. |
| Perf claims overreach | Medium | Record environment/data size/commands; no user-capacity claim. |

## 16. Implementation sequence (after approval)

1. **Baseline inventory (no code):** run full relevant checks; capture current pass/fail/blockers; enumerate F39/F40 known gaps.
2. **Security review pass:** auth/session, tenant isolation, role enforcement, CORS/CSRF/Helmet, validation, rate limits, uploads, sockets. Produce findings list.
3. **Fix critical/high findings first:** minimal code fixes + regression tests.
4. **Observability pass:** confirm request IDs/log redaction/error sanitization/health/worker visibility; add only small safe instrumentation/docs if missing.
5. **Performance pass:** inspect representative endpoints/queries/indexes; add repeatable local measurement script and/or EXPLAIN evidence; fix obvious bounded-query/N+1 issues if demonstrated.
6. **Docs pass:** README/runbook updates, backup/restore notes, env separation, verification report.
7. **Final verification:** rerun affected checks, then full lint/typecheck/build/tests as available; report exact outcomes/blockers.

## 17. Verification commands (actual repo)

### Install / baseline
- `pnpm install`

### API / web / workspace quality gates
- `pnpm lint`
- `pnpm lint:fix` (only if needed)
- `pnpm typecheck`
- `pnpm build`
- `pnpm test`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web test`
- `pnpm test:e2e` (Playwright; requires browser install/env)
- `pnpm format:check`

### Database (real MySQL/MariaDB, safe test/dev only)
- `pnpm db:status`
- `pnpm db:migrate` (dev migration workflow; not for already-applied migrations)
- `pnpm db:deploy`
- `pnpm db:seed`
- `pnpm db:status:test`
- `pnpm db:migrate:test`

### Runtime / worker / jobs (local)
- `pnpm dev` / `pnpm dev:apps` / `pnpm dev:api` / `pnpm dev:web` / `pnpm dev:worker`
- `pnpm --filter @taskforge/api jobs:inspect`
- `pnpm --filter @taskforge/api jobs:retry-failed`
- `docker run --rm -p 6379:6379 redis:7` (local Redis prerequisite for worker/queue checks)

### Security/perf evidence (to be run/documented during implementation)
- Targeted Vitest suites for touched security areas, e.g. `pnpm --filter @taskforge/api test -- --run tests/auth.test.ts tests/workspaces.test.ts tests/workspace-settings.test.ts tests/notifications.test.ts tests/task-attachments.test.ts tests/realtime.test.ts tests/outbox-jobs.test.ts`
- Representative EXPLAIN/query-log capture via MySQL/MariaDB client against local test/dev DB (commands documented in report; never against production).
- Repeatable local perf script/command added by F41 implementation (TBD by recommendation B) for project list, board, search, notifications, analytics.

## 18. Deliverables

- This spec: `docs/specs/feature-41-production-hardening-observability-and-performance-verification.md`
- Implementation deliverables after approval: hardening fixes/tests as needed, perf/verification script(s), README/runbook updates, and `docs/reports/feature-41-hardening-report.md` (or equivalent) with exact command outcomes, findings, mitigations, and unverified blockers.

## 19. Approval gate

This document is the F41 design/verification plan only. **No application code, migrations, dependency installs, or destructive commands were executed.** Implementation requires explicit user approval in a later `/develop` request for Feature 41.
