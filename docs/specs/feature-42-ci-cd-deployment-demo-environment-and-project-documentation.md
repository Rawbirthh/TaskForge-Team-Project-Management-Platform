# Feature 42 — CI/CD, deployment, demo environment, and project documentation

## 1. Overview alignment

- **Feature:** 42 — CI/CD, deployment, demo environment, and project documentation (Phase 8, Production quality and portfolio completion).
- **Product source:** `project-overview.md` `## Feature 42 — CI/CD, deployment, demo environment, and project documentation` (lines 1523-1556), plus shared rules/engineering rules and deployment baseline ("One Express API, one frontend build, MySQL, and Redis only when required by queued jobs or multi-instance real-time delivery"; "Keep the architecture straightforward for a portfolio project").
- **Dependencies (status + evidence):**
  - **F1 Existing project foundation audit and verification — satisfied.** `memory.md` records F1-F12 committed; `docs/architecture/baseline.md` present; repo structure/scripts/env examples verified.
  - **F2 Backend API foundation and application architecture — satisfied.** `apps/api/src/app.ts`, routes/middleware/config/logging/health/error conventions present; `/api/v1` envelope established.
  - **F3 MySQL and Prisma database foundation — satisfied.** `apps/api/prisma/schema.prisma`, migrations, `prisma.config.ts`, `prisma.test.config.ts`, seed/migrate scripts present.
  - **F4 React application foundation and shared UI system — satisfied.** `apps/web` Vite/React Router/TanStack Query/Tailwind/Radix shell present.
  - **F41 Production hardening, observability, and performance verification — treated as satisfied by explicit user decision for this spec.** Evidence: commit `1bcf434 test(hardening): add F41 verification artifacts and lifecycle coverage` on `main` (user stated pushed), spec `docs/specs/feature-41-...md`, report `docs/reports/feature-41-hardening-report.md`, lifecycle test + perf smoke script added. **Documented caveat (carried risk, not hidden):** F41 report/memory still record unverified items (full green suite/build confirmation after final state, migration/worker/browser manual verification, live perf measurements, backup/restore drill, remaining F39/F40 gaps). F42 implementation must not claim those items passed unless actually run.
- **Repository evidence inspected (targeted):** `memory.md`, `git status --short`, `git log --oneline -5`, `project-overview.md` (shared rules + F1-F4,F41,F42), `docs/architecture/baseline.md`, `README.md`, `package.json`, `apps/api/package.json`, `apps/web/package.json`, `apps/api/.env.example`, `apps/web/.env.example`, `.github/workflows/ci.yml`, `apps/api/prisma/seed.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts`, `apps/api/src/worker.ts`, `apps/api/src/config/env.ts`, `apps/web/src/app/routes.tsx`, `apps/web/src/pages/landing-page.tsx`, `docs/specs/*` naming, `docs/GETTING_STARTED.md` presence.

### In scope (honored)
- CI checks for install, lint, TypeScript, unit/integration tests, migrations validation where supported, and production builds.
- Deployment configuration/docs for frontend, API, MySQL, and Redis/worker where used.
- Production environment variables/secrets configured through hosting platform secret manager (not repository files).
- Database migration execution documented as a release step.
- Safe demo seed data and demo accounts (no real personal data, no predictable production admin credentials).
- Polished landing/login experience, sample workspace/projects/tasks, recruiter walkthrough.
- README completion (overview, feature highlights, architecture diagram, stack, local setup, env vars, DB/Prisma workflow, Socket.IO design, worker setup, tests, deployment, limitations, screenshots/demo link).
- Concise portfolio case study explaining major engineering decisions and tradeoffs.

### Out of scope (honored)
- Paid billing, production SLA claims, enterprise customer onboarding, unsupported infrastructure features.
- New product-domain features (no new task/workspace/project business capabilities beyond demo/seed/supporting polish).
- Microservices/modular-monolith redesign, multi-region/active-active, public file bucket, mobile app.
- Dependency upgrades/installs not required by the approved spec (none expected).

### Overview acceptance criteria mapped to test/verification matrix

| F42 acceptance criterion | Verification / test mapping |
|---|---|
| Pull requests or main-branch changes run the documented quality checks. | CI workflow review + GitHub Actions run evidence (PR/main trigger): install (`pnpm install --frozen-lockfile`), Prisma validate, `db:migrate:test`, `db:status:test`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm build`, Playwright e2e job. |
| The deployed frontend, API, database, socket server, and worker processes operate together where applicable. | Deployment smoke checklist (manual, environment-specific): API `/api/v1/health` + `/api/v1/health/ready`, web loads, login works, Socket.IO connects/authenticates, worker consumes Redis queue, notification/reminder/export side effect path smoke. Recorded in deployment report/checklist; not claimed without run. |
| Production secrets are configured outside source control. | Repo audit: no `.env` tracked secrets; `.env.example` placeholders only; docs instruct platform secret manager; CI uses ephemeral test env only. |
| Demo data allows recruiter to explore workspaces, projects, tasks, Kanban, collaboration, and analytics without exposing real personal data. | Seed script test/run against disposable DB: creates demo workspace/project/tasks/board/comments/activity/notification-safe sample data; demo accounts use documented non-production credentials policy; no real personal data. Manual walkthrough smoke. |
| README setup instructions work from a clean checkout or clearly identify external prerequisites. | Clean-checkout rehearsal checklist (local/CI): install, env copy, DB create/migrate/seed, dev/build/test commands; README marks external prerequisites (Node/pnpm/MySQL/Redis/Playwright browsers). |
| Portfolio materials accurately describe implemented features, architecture, tests, and known limitations. | Doc review checklist: case study + README map to actual implemented features (F1-F41), real stack/commands, known limitations/open gaps; no SLA/scale/mocked-feature claims. |

### Documented rule refinements (written before implementation)
1. **F41 dependency accepted by explicit user instruction:** F41 commit exists on `main` and user confirmed "already done/pushed". Spec records remaining F41 verification caveats as risk; F42 must not fabricate F41 verification evidence.
2. **CI already exists:** `.github/workflows/ci.yml` already runs the core checks. F42 will audit/adjust it only for gaps (trigger clarity, migration validation semantics, e2e DB/service needs, caching/install safety, secret safety). No duplicate workflow.
3. **Deployment provider is not fixed by overview:** overview requires deployable frontend/API/MySQL/Redis/worker and secret-manager configuration but names no provider. Spec defines a provider-agnostic deployment contract + one documented reference deployment path (recommended: managed MySQL + managed Redis + one API web service + one worker service + static frontend hosting, or equivalent). Exact host choice is an environment decision; docs must label host-specific steps.
4. **Demo credentials policy:** demo accounts may be created only by an explicit local/demo seed command (`pnpm db:seed:demo` or equivalent) against a disposable/demo DB. Passwords are not hardcoded in source as reusable production defaults; they are generated/randomized or supplied via explicit demo-only env vars documented as non-production. README/demo walkthrough states they are demo-only and must be rotated/disabled outside demo.
5. **No new domain schema/API for deployment/docs:** F42 should not add business tables/endpoints. Demo seeding uses existing services/Prisma models where safe; if a tiny internal seed-helper script is needed, it is dev/demo tooling, not a public API.
6. **Landing/login polish means truthful product-facing UX:** update stale copy (landing currently advertises "Feature 16"/foundation-only messaging) and improve recruiter/demo clarity. Do not claim unimplemented features or fake metrics.

## 2. Goal / non-goals

### Goal
Make TaskForge reproducibly verifiable and publicly demonstrable: CI proves quality gates on PR/main, deployment/runbooks make the existing one-API/one-web/MySQL/Redis-worker system operable, demo data enables a safe recruiter walkthrough, and README/case-study docs accurately explain what is built.

### Non-goals
- No new product features, schema changes, or API surface area.
- No paid infrastructure requirement, SLA/uptime guarantees, or "production scale" claims.
- No provider lock-in in code. No Kubernetes/microservice split.
- No fake screenshots/metrics/test results.

## 3. User flows

1. **Developer/CI flow:** developer opens PR or pushes main -> GitHub Actions installs deps, validates Prisma schema, applies migrations to ephemeral MariaDB test DB, runs tests/lint/typecheck/format/build and e2e job -> failure blocks merge/release.
2. **Release/deploy flow:** maintainer sets platform secrets/env vars -> deploy MySQL/Redis -> run `prisma migrate deploy` (`pnpm db:deploy`) against target DB as release step -> deploy API -> deploy worker -> deploy frontend build with `VITE_API_BASE_URL` pointing at API -> smoke test health/login/socket/basic flow.
3. **Recruiter demo flow:** recruiter opens deployed frontend -> sees truthful landing page -> signs in with demo account (or follows walkthrough) -> lands in sample workspace with projects/tasks/board/comments/activity/notifications/analytics visible -> can inspect Kanban, task detail, search/My Work/analytics safely.
4. **Local evaluator flow:** fresh clone -> follow README -> install/copy env/create DBs/migrate/seed/demo seed -> run API/web/worker -> run tests.

## 4. Assumptions and unresolved questions

### Assumptions (conservative)
- GitHub Actions remains the CI platform (existing `.github/workflows/ci.yml`).
- Hosting provider is selectable; spec gives provider-agnostic contract. Reference examples may mention common portfolio hosts (Render/Railway/Fly.io/Vercel/Netlify + managed MySQL/Redis) but implementation docs must not claim a chosen provider unless actually used.
- MySQL-compatible managed DB is available in deployment target; Prisma migrations remain the schema mechanism.
- Redis is required for BullMQ worker/reminders/exports/cleanup jobs; demo deployment includes Redis when worker features are demoed.
- Socket.IO uses same API origin/allowed CORS origin; no Redis adapter needed for single API instance demo.
- Existing Playwright e2e is lightweight and can run in CI with Chromium install; if it requires API/DB orchestration not currently present, CI job will be adjusted or explicitly split with documented reason.
- Demo seed will use fixed but non-sensitive demo identities (example domains like `demo.taskforge.local`) and passwords supplied/generated at seed time; no real emails sent in demo unless SMTP configured intentionally.

### Questions that block safe implementation (needs user decision before /develop)
1. **Deployment target:** which provider(s) will you actually use for portfolio demo (e.g. Render API+worker + Aiven/PlanetScale/MySQL-compatible DB + Upstash/Redis + Vercel/Netlify frontend; or a single VPS)? This affects concrete config files/scripts and smoke-test URLs.
2. **Demo account credential handling:** do you want demo passwords generated and printed once by `db:seed:demo` (recommended), or fixed demo passwords stored only in deployment secret manager / communicated in README as "set via env before seeding"? (Repo must not contain reusable production/demo secrets.)
3. **Public demo scope:** should the deployed demo be publicly self-signup enabled, or login-only with pre-seeded demo accounts? (Affects landing CTA, seed, and abuse/rate-limit notes.)
4. **Screenshots/case-study assets:** do you want screenshots committed under `docs/` (static images) and a `docs/case-study.md`, or README links only to externally hosted screenshots/demo video?

### Non-blocking assumptions (default if unanswered)
- Use provider-agnostic docs + one concrete reference path matching the chosen provider at implementation time; until then keep docs generic.
- `db:seed:demo` generates random demo passwords and prints them to stdout once; maintainer stores them in secret manager/demo notes outside git.
- Public demo allows normal registration but also includes seeded demo workspace; rate limits remain enabled.
- Add `docs/case-study.md` and `docs/deployment.md` (or README sections) with image placeholders/paths; actual screenshots can be added manually.

## 5. Scope and deliverables

### 5.1 CI/CD
- Audit and update `.github/workflows/ci.yml`:
  - keep `pull_request` and `push` (main) triggers; confirm branch filters if desired.
  - keep install/lint/typecheck/format/build/tests.
  - keep Prisma schema validation + test DB migrate/status (migration validation where supported).
  - ensure no secrets are printed; env files created from CI secrets/ephemeral values only.
  - ensure e2e job has required services/env or is clearly separated; currently e2e runs without DB/API services and may only cover static/browser flows - confirm/adjust.
  - add CI artifact/upload only if useful (Playwright report) and safe.
- Add optional `workflow_dispatch` for manual rerun (non-breaking).
- Document CI expectations in README.

### 5.2 Deployment
- Provide deployment contract/docs (and config files only if provider chosen):
  - **API service:** Node 24, `pnpm install --frozen-lockfile`, `pnpm --filter @taskforge/api build`, start `pnpm --filter @taskforge/api start`; env from secret manager; health check `/api/v1/health`.
  - **Worker service:** same build artifact/repo, start `pnpm --filter @taskforge/api worker:start`; requires `DATABASE_URL` + `REDIS_URL` + mail/storage settings as used.
  - **Web:** `pnpm --filter @taskforge/web build`, serve `apps/web/dist` statically; `VITE_API_BASE_URL` set at build time.
  - **MySQL:** managed MySQL/MariaDB-compatible; run migrations before app/worker rollout.
  - **Redis:** managed Redis for BullMQ worker.
  - **Storage:** local disk for demo only if single-instance persistent disk exists; otherwise document S3-compatible/private-bucket requirement for attachments/exports. (Current code supports local provider; S3 provider is not implemented.)
- Release steps: migrate deploy -> deploy API -> deploy worker -> deploy web -> smoke test.

### 5.3 Demo seed / walkthrough
- Add safe demo seed command/script (proposed `pnpm --filter @taskforge/api db:seed:demo` / root alias) using existing Prisma models/services where practical.
- Seed creates deterministic sample workspace/project/task graph for walkthrough (idempotent/upsert by stable keys/emails where safe): owner/admin/member/demo users (demo-only), one workspace, 1-2 projects, workflow statuses, labels, tasks across statuses, assignees, subtasks, comments, activity-generating actions, notification sample where feasible, board ordering, due dates, milestones/dependencies/recurrence/templates only if already supported and low-risk.
- No real personal data, no external webhooks, no secrets. Cleanup/reset instructions for demo DB only.
- Recruiter walkthrough in README/case study.

### 5.4 Docs / portfolio polish
- Update `README.md` to be complete and truthful (product overview, highlights, architecture diagram, stack, setup, env vars, Prisma workflow, Socket.IO design, worker setup, tests, deployment, limitations, screenshots/demo link).
- Add concise `docs/case-study.md` (or agreed path) with decisions/tradeoffs: monolith API+web, MySQL/Prisma, Zod, DB sessions/JWT, Socket.IO after commit, outbox/BullMQ, local-first storage, hardening/limits.
- Update landing page stale copy (currently "Feature 16/Shipped so far" foundation-era text) to truthful product/demo messaging.
- Add screenshots/demo link placeholders only if assets unavailable; do not claim live demo URL unless provided.

## 6. API / contract impact

No new public product API endpoints. No request/response contract changes expected.

Allowed only if required for deployment smoke/support (must be documented before implementation):
- no change to existing health endpoints unless strictly needed; prefer existing `GET /api/v1/health` and `GET /api/v1/health/ready`.
- no auth/session contract changes.

## 7. Zod schemas / validation / env changes

- No new request param/query/body schemas.
- No new env vars required by default. If demo seed needs demo-only env vars (e.g. `DEMO_SEED_PASSWORD`), add them to a **demo-seed-only** script config (not API runtime env schema) unless runtime needs them; document clearly.
- Existing env validation remains authoritative (`apps/api/src/config/env.ts`).
- Any CI/deployment script inputs must be validated/sanitized in scripts (no secret echo).

## 8. Authentication / authorization / trusted fields

- No auth model changes. Demo users are normal users created through existing hashing/session rules or controlled seed logic using the same password hashing (`argon2`) path.
- No endpoint may accept client-controlled role/ownership/workspace membership.
- Demo seed must not create owner/admin privileges beyond the demo workspace and must not expose secrets.
- Production/demo secrets live in platform secret manager / local ignored `.env`, never in repo.

## 9. Prisma / MySQL / migration impact

- **No Prisma schema change. No migration.**
- Demo seed uses existing models/tables only.
- Migration release rule (documented, not new code): run `pnpm db:deploy` (`prisma migrate deploy`) against target DB before starting/restarting API+worker with new code. Never use `db push` for deployment. Never edit applied migrations.
- CI migration validation remains: `prisma validate`, `pnpm db:migrate:test`, `pnpm db:status:test` against ephemeral MariaDB.

## 10. Query shape / pagination / transactions / scale risks

- No new user-facing list endpoints. No unbounded query changes.
- Demo seed must use bounded, explicit inserts/upserts and transactions where needed for consistency (workspace + owner membership + project bootstrap). It must be idempotent and safe to rerun against a disposable demo DB; it must refuse/guard against accidental production execution by requiring explicit demo flag/env and clear command name.
- Scale risks: single-instance demo only; local attachment/export storage is not multi-instance durable; Redis/worker required for async jobs; no CDN/DB tuning claims.

## 11. Service / repository / module decision

- **No new domain service/repository.** Do not add deployment abstractions to runtime code.
- **Demo seed script:** add a small script under `apps/api/src/scripts/` or `apps/api/prisma/` (implementation chooses existing convention; prefer `prisma/demo-seed.ts` or `src/scripts/demo-seed.ts` with package script) because seeding is multi-step and needs idempotency/transactions. Justified by reuse of Prisma client and safe deterministic setup; not a repository layer.
- **CI/deployment config:** edit existing `.github/workflows/ci.yml` / README / docs only as needed.
- **No new controller/route module.**

## 12. React / frontend impact

Routes/pages affected for polish (no new API):
- `apps/web/src/pages/landing-page.tsx` — update stale "Feature 16 / shipped so far" copy to truthful TaskForge product/demo overview; improve CTA hierarchy (Login/Register/Open app), recruiter demo entry point, and accessibility/responsive layout. Keep existing design system.
- `apps/web/src/pages/login-page.tsx` / `register-page.tsx` / public layout as needed — small copy/UX polish for demo clarity (no auth contract change).
- Optional `apps/web/src/app/routes.tsx` only if a dedicated public demo/help route is approved; default is no new route, use README/walkthrough.

Server-state/cache: none. API client: none. Forms: existing login/register/reset flows unchanged.
UI states: landing remains static/accessible; any demo walkthrough links handle missing demo env gracefully (docs-only). Maintain loading/empty/error/accessibility patterns.

## 13. Socket.IO / S3 / queue impact

- **Socket.IO:** no code changes. Deployment/smoke docs must verify socket handshake with allowed CORS origin and JWT auth; single-instance assumption documented.
- **S3/local storage:** no new provider. Demo docs must state current storage is local-first (`STORAGE_PROVIDER=local`) unless S3-compatible provider is implemented later; single-instance persistent volume required for attachment/export demo.
- **BullMQ/Redis:** no new jobs/queues. Worker deployment/startup documented; Redis required for worker; smoke verifies worker process starts and can process a safe queued job (e.g. export/cleanup/reminder in demo environment) when enabled.

## 14. Test matrix

### CI / automation
- Existing CI workflow passes on PR/main: install frozen lockfile, Prisma validate, test DB migrate/status, `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm build`, Playwright e2e.
- Migration validation: `prisma validate` + deploy/status against clean ephemeral MariaDB (already in CI).
- No secrets in CI logs: workflow review; no `echo` of secrets; use env files.

### Demo seed (new/updated tests or scripted verification)
- Success: seed command creates demo workspace/project/tasks/labels/members/comments/board-ready data; rerun is idempotent (no duplicate key explosions).
- Safety: refuses when explicit demo guard missing or when `NODE_ENV=production` without explicit override flag (exact guard decided in implementation, documented).
- Auth/authorization: seeded users are normal accounts with hashed passwords; no privileged role outside demo workspace.
- Data integrity: FKs/unique keys respected; task keys/statuses valid; no private cross-workspace leakage.

### Frontend
- Landing page render/content test updated for new truthful copy/CTA.
- Existing login/register route tests remain green.
- Accessibility: headings/links/buttons keyboard reachable; no broken landmark structure.

### Manual smoke (deployment/demo)
- Clean checkout setup using README.
- Deployed API health/readiness OK.
- Deployed web loads and uses configured API base URL.
- Demo login -> workspace -> project board/task detail/comments/notifications/analytics/search/My Work walkthrough.
- Socket.IO connection established after login (browser devtools/network) and receives live update in two-session smoke if feasible.
- Worker running; one safe background job path observed (export or reminder/cleanup) when environment supports.
- Migration deploy rehearsal on staging/demo DB.

### Regression
- `pnpm test` (all workspaces), `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test:e2e` as environment allows.

## 15. Security / performance risks

| Risk | Severity | Mitigation |
|---|---|---|
| Demo credentials leak or predictable admin password | High | No hardcoded reusable secrets; generate/randomize or require explicit demo-only env; document rotation/disable; never commit `.env`. |
| CI logs expose secrets/env | High | No secret echo; ephemeral CI env; review workflow steps; GitHub secrets masked. |
| Deployment uses missing/weak CORS/JWT/storage config | High | Document required envs and startup validation; smoke test CORS/auth/socket origin. |
| Migration run against wrong DB | High | Explicit release-step docs; separate DB URLs; no destructive commands; backup/restore note before migrate. |
| Public demo abuse (signup spam/email/reset) | Medium | Keep existing rate limits; consider demo login-only mode; document limitation. |
| Local storage on ephemeral disk loses attachments/exports | Medium | Document persistence requirement/S3 limitation; backup notes. |
| Stale docs/screenshots claim unimplemented features | Medium | Truthful README/case study tied to actual implemented scope; mark limitations. |
| Single-instance socket/worker assumptions | Low/Medium | Document no Redis adapter/multi-instance claim; health/smoke checks. |

Performance: no runtime query changes; CI/build time may increase slightly (acceptable). Demo seed should be bounded.

## 16. Implementation sequence (after approval)

1. **Confirm decisions:** deployment target, demo credential policy, public demo scope, screenshot/case-study asset location.
2. **CI audit/fix:** adjust `.github/workflows/ci.yml` only for real gaps (e2e service/env needs, artifact/report, trigger/doc alignment).
3. **Demo seed:** add safe idempotent demo seed script + package scripts + guardrails; add targeted tests/script verification.
4. **Frontend polish:** update landing/login/demo copy and CTA; update/add tests.
5. **Docs:** rewrite README sections, add deployment runbook/case study, add recruiter walkthrough and limitations; update baseline/memory only if needed by evidence.
6. **Verification:** run required local checks; run migration rehearsal on disposable DB; perform demo walkthrough; capture CI run/deployment smoke evidence.
7. **Report:** record exact commands/results and unverified items.

## 17. Verification commands (actual repo)

- Install: `pnpm install --frozen-lockfile`
- Dev/build: `pnpm dev`, `pnpm dev:api`, `pnpm dev:web`, `pnpm dev:worker`, `pnpm build`
- Quality: `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm --filter @taskforge/api test`, `pnpm --filter @taskforge/web test`, `pnpm test:e2e`
- Prisma/DB: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:deploy`, `pnpm db:seed`, `pnpm db:status`, `pnpm db:migrate:test`, `pnpm db:status:test`
- Runtime ops: `pnpm --filter @taskforge/api jobs:inspect`, `pnpm --filter @taskforge/api jobs:retry-failed`, `pnpm --filter @taskforge/api perf:smoke -- --baseUrl=... --token=... --workspaceId=... --projectId=...`
- Demo seed (proposed): `pnpm --filter @taskforge/api db:seed:demo` / root alias (to be added by implementation).
- Deployment smoke (manual): `GET /api/v1/health`, `GET /api/v1/health/ready`, login, open demo workspace/project board/task, Socket.IO connect, worker job smoke.

## 18. Deliverables

- Spec: `docs/specs/feature-42-ci-cd-deployment-demo-environment-and-project-documentation.md`
- Implementation (after approval): `.github/workflows/ci.yml` adjustments as needed; demo seed script + scripts; landing/login polish; `README.md`; `docs/case-study.md`; deployment runbook (`docs/deployment.md` or README section, per decision); screenshots/assets if provided; verification report/update in memory.

## 19. Approval gate

This is a **specification only**. No application code, migrations, dependency installs, CI/deployment config changes, seed data changes, or destructive commands were executed. Implementation requires explicit user approval in a later `/develop` request for Feature 42.

**STOP after spec review.**
