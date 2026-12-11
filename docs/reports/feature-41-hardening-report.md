# Feature 41 — Hardening, Observability, and Performance Verification Report

Date: 2026-12-11
Scope: Feature 41 release-gate verification/hardening (no new product domain features).

## Summary

- Reviewed F41 spec (`docs/specs/feature-41-production-hardening-observability-and-performance-verification.md`) and implemented a focused hardening slice.
- Added F40/F41 lifecycle integration coverage for owner authz, archived-workspace write blocking, deletion confirmation, and export download token scoping.
- Added a repeatable local perf smoke script and documented ops/backup/restore notes in README.
- No schema migration, no dependency install, no destructive command.

## Baseline / checks run

| Command | Result |
|---|---|
| `git status --short` (before edits) | Clean except later untracked F41 spec during this work (`?? docs/specs/feature-41-...md`) |
| `pnpm lint` | PASS (0 errors, 3 preexisting warnings: `react-refresh/only-export-components` in `apps/web/src/features/auth/auth-context.tsx`, `apps/web/src/features/workspaces/selected-workspace-context.tsx`) |
| `pnpm typecheck` | PASS (API + web) |
| `pnpm --filter @taskforge/web test` | FAIL (2 preexisting/unrelated failures observed before code fixes: `tests/profile-pagination.test.tsx` timeout; `tests/project-detail-page.test.tsx` expected "Labels" heading not found). Not caused by F41 changes. |
| `pnpm --filter @taskforge/api typecheck` (after adding test/script) | PASS |
| `pnpm --filter @taskforge/api test -- --run tests/workspace-lifecycle.test.ts` | PASS (4 tests) |
| `pnpm --filter @taskforge/api build` / `pnpm build` | NOT RUN in this pass (typecheck passed; build not rerun) |
| Full `pnpm test` | NOT RUN (web suite has known unrelated failures; API full suite not rerun in this pass) |
| `pnpm test:e2e` | NOT RUN / unverified (Playwright/browser env not verified) |

## Security review (targeted, code evidence)

| Area | Evidence | Result |
|---|---|---|
| Auth/session | `apps/api/src/middleware/auth.ts` requires Bearer token and resolves via `authenticateAccessToken`; `apps/api/src/services/auth.service.ts` verifies access token and checks DB session revocation/expiry (existing F5 model). | No new issue found in reviewed path. |
| CSRF/origin for cookie-auth | `requireVerifiedOrigin` used for refresh/logout flows; CORS allowlist explicit in `apps/api/src/app.ts` + `config/env.ts`. | No new issue found in reviewed path. |
| Request validation | Zod env validation at startup (`config/env.ts`); routes use `validate()`/Zod schemas; centralized error handler maps Zod/body-parser errors safely. | No new issue found in reviewed path. |
| Error/log safety | Pino redacts auth/token/password/cookie fields (`lib/logger.ts`); request IDs in logs/responses (`lib/http-logger.ts`, `lib/request-id.ts`, error handler). | No new issue found in reviewed path. |
| Socket authz | Socket handshake uses `handshake.auth.token` only; JWT+DB session verification; workspace/project room joins require active membership / `resolveProjectAccess`; per-user connection cap; eviction handlers registered (`realtime/realtime-server.ts`). | No new issue found in reviewed path. |
| Workspace lifecycle / exports (F40 high-risk) | Owner-only lifecycle/export operations enforced by service; archive sets read-only state; deletion requires password + slug + confirm; export download uses signed token containing `exportId/workspaceId/userId/exp`, re-checks owner access, and validates token scope/expiry. | Covered by new integration test. |
| Archived workspace write blocking | `assertWorkspaceWritable` exists (F40); representative write (project create) blocked after archive. | Covered by new integration test. |

## Fixes / additions in this pass

- Added `apps/api/tests/workspace-lifecycle.test.ts` (F41 hardening test) covering:
  - owner-only lifecycle/export access; non-owner/non-member denied (403/404 as appropriate)
  - archive blocks representative write (`WORKSPACE_ARCHIVED`), unarchive restores writes
  - deletion request/cancel requires confirmation/password/slug; cancel keeps archived safe state
  - export request/list, ready export download token scoping, invalid token rejection, revoked owner access denied
- Added `apps/api/src/scripts/perf-smoke.ts` + `pnpm --filter @taskforge/api perf:smoke` for repeatable local latency smoke checks (health/ready/projects/search/notifications/analytics/board).
- Updated `README.md` with production hardening/operations notes: env/secrets, health/logs/worker visibility, MySQL backup/restore drill, attachment/export storage backup, migration order, perf smoke usage.
- Added F41 spec/report artifacts.

## Findings / disposition

| Finding | Severity | Disposition |
|---|---|---|
| F40 lifecycle lacked automated API integration tests for owner authz/export/download/archive-write blocking | High | **Fixed/mitigated in this pass** with `tests/workspace-lifecycle.test.ts` (passes). |
| Full web test suite currently has 2 failing tests unrelated to F41 (`profile-pagination.test.tsx` timeout, `project-detail-page.test.tsx` missing "Labels" heading) | Medium | **Open / preexisting.** Not modified; blocks green full `pnpm --filter @taskforge/web test`. Needs separate triage. |
| F39 review warnings (no-op settings audit, metadata minimization, audit UI filters, `q` coverage, test gaps) | Medium | **Open / unaddressed in this pass.** No code changes made; requires focused follow-up. |
| Archived/deletion-pending workspace web mutation UX audit across all screens | Medium | **Partially known/open.** API guards exist (F40); UI audit not completed in this pass. |
| Repeatable perf measurements against representative dataset | Medium | **Tooling added, measurement not executed.** `perf:smoke` script added; no live API/token/dataset measurements run. |
| Redis/worker/Playwright/manual browser verification | Low/Operational | **Unverified.** Environment not exercised in this pass. |

## Performance / bounds notes (code review)

- Existing list endpoints use Zod-bounded pagination/limits (e.g., projects/search/tasks/notifications/exports/audit lists reviewed in codebase patterns). No unbounded user-facing list endpoint identified during targeted review.
- Board/search/notifications/analytics remain scoped by workspace/project access and bounded limits (per existing feature implementations). No new query shape changes made.
- Added local perf smoke script for representative endpoint latency checks; actual numbers must be captured in the target environment.

## Acceptance criteria status (Feature 41)

- **High-risk authorization and tenant-isolation paths have integration tests:** **Partially met / improved.** Added F40 lifecycle/export/authz integration coverage; broader matrix (all workspace-scoped endpoints + socket revocation cases) remains partly covered by existing suites but not exhaustively re-verified in this pass.
- **No known critical/high security issue is knowingly ignored without a documented reason and mitigation:** **Partially met.** No new critical/high issue found in targeted review; high-risk F40 test gap mitigated. Open medium F39/F40 UX/test gaps documented.
- **Representative endpoints have measured response/query behavior and no obvious unbounded loading:** **Partially met.** Bounds reviewed; repeatable perf smoke tooling added; no measured run captured.
- **Error monitoring and worker failures are observable without leaking secrets:** **Met (baseline).** Request IDs, sanitized errors, Pino redaction, worker failure logs, jobs inspect/retry scripts documented/confirmed.
- **Backup/restore and environment setup instructions are documented and tested to the extent the environment permits:** **Partially met.** README updated with backup/restore/env/ops instructions; restore drill not executed.

## Remaining blockers / next actions

1. Triage/fix the 2 preexisting web test failures, then rerun `pnpm --filter @taskforge/web test` and `pnpm test`.
2. Run full quality gates when convenient: `pnpm build`, full `pnpm test`, and (if DB/Redis/browser available) `pnpm --filter @taskforge/api db:migrate:test`, worker smoke, `pnpm test:e2e`.
3. Execute `pnpm --filter @taskforge/api perf:smoke` against a running local API with representative data and record results.
4. Address F39 review warnings (audit metadata/filters/tests) and complete archived/deletion-pending web mutation UX audit.
5. Optional: add API integration tests for workspace export worker/finalize idempotency and more cross-tenant negative cases.
