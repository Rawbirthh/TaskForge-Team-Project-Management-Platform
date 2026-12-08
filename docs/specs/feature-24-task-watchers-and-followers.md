# Feature 24 — Task watchers and followers

## Overview alignment

- **Feature number / title:** Feature 24 — Task watchers and followers (Phase 4 — Collaboration and work history).
- **Product source:** `project-overview.md` Feature 24 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 11 and 14. Feature 28 dependency section was also read because Feature 24 declares it; see blocker/refinement below.
- **Roadmap position:** F20–F24 collaboration/work-history slice. F24 is the last item in the recommended MVP collaboration slice before Phase 5 realtime/notifications.
- **Dependency status (evidence):**
  - **Feature 11 — Project membership and visibility controls:** SATISFIED. `memory.md` records F11 implemented+verified, committed `c1f14c3`. Repo evidence: `apps/api/src/services/project-membership.service.ts`, project access resolution in `apps/api/src/services/task.service.ts` (`resolveProjectAccess`, `canReadProjectAccess`/`canWriteTaskAccess` in `apps/api/src/policies/workspace.policy.ts`), project-scoped task routes under `/api/v1/workspaces/:workspaceId/projects/:projectId/...`.
  - **Feature 14 — Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` records F14 implemented+verified, committed `b6a4fc0`. Repo evidence: `apps/api/prisma/schema.prisma` `Task` model; task routes/controller/service/schemas (`apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/task.service.ts`, `apps/api/src/schemas/task.schemas.ts`); web task detail/API/types (`apps/web/src/pages/task-detail-page.tsx`, `apps/web/src/features/projects/task-api.ts`, `apps/web/src/types/task.ts`).
  - **Feature 28 — In-app notification center:** **NOT IMPLEMENTED (known blocker / dependency cycle).** `memory.md` progress goes through F23 only; latest commit is `bff26b9` (F23). Repo evidence: no `docs/specs/feature-28-*`, no `*notification*` API source files, no notification schema/routes. Overview declares F24 depends on F28, and F28 depends on F24 (watched-task recipients). This spec records an explicit refinement (below) so F24 can be delivered safely without bypassing F28.
- **In scope (this feature, per overview):** watch/unwatch a task; list current watchers for users who are permitted to see the list; automatically watch a task's creator or assignee only if explicitly approved in the feature spec; use watcher relationships as recipient inputs for notification features; prevent duplicate watcher rows and support revoked membership cleanup/ineffective access.
- **Out of scope (per overview):** cross-workspace following, public follower lists, custom notification rules, and social features.
- **Later / deferred by platform roadmap:** notification persistence/delivery/UI (F28), background fan-out/outbox (F29), email reminders (F30), Socket.IO realtime watcher updates (F25-F27) — not required for F24.

### Documented refinement of overview rule (required before implementation)

The overview couples F24 and F28 bidirectionally. To preserve “one feature at a time”, dependency order, and the rule that incomplete dependencies are not bypassed:

1. **F24 delivers the watcher domain slice now:** schema, authorization, watch/unwatch/list APIs, task-detail watcher state/count, web UI, and tests.
2. **F28 owns notification side effects.** F24 does **not** create notification rows, does **not** emit notification socket events, and does **not** add BullMQ/Redis/outbox work. The overview item “Use watcher relationships as recipient inputs for notification features” is satisfied in F24 by providing a **safe, access-filtered watcher-recipient query/helper contract** that F28 will call when F28 implements watched-task notifications. The end-to-end “watched-task change creates notification” behavior is explicitly deferred to F28.
3. **Auto-watch is OFF by default.** The overview allows auto-watch of creator/assignee only if explicitly approved in the feature spec. This spec does **not** approve auto-watch (neither creator nor assignee). Rationale: avoids hidden writes, avoids surprise notification coupling when F28 lands, and keeps the first slice easy to reason about. A later approved spec/change may enable it.
4. **No F28 schema/API assumptions.** F24 must not invent Notification models/events. F28 will add them.

This refinement is intentionally narrow and preserves all F24 security rules (access-scoped watchers, no hidden-task enumeration, uniqueness, revoked-access ineffective).

## Goal

Allow an authorized project member to follow (watch) or unfollow a task they can access, see their own watch state and the task's watcher list/count, and persist watcher relationships safely so Feature 28 can later use them as notification-recipient inputs.

## Non-goals

- Notification center, unread counts, notification preferences, email/push (F28/F30).
- Socket.IO watcher/presence events (F25-F27).
- Auto-watching creator/assignee on task create/assign (not approved).
- Public follower lists, cross-workspace following, custom per-task notification rules.
- “Watching” projects/workspaces.
- Bulk watch management.

## User flows

1. **Watch a task:** An authenticated user with current read access to the task opens task detail and clicks “Watch”. The API validates access, creates a watcher row if missing (idempotent), and returns updated watcher state/count.
2. **Unwatch a task:** The user clicks “Watching/Unwatch”. The API validates access, removes the watcher row if present (idempotent), and returns updated state/count.
3. **View watchers:** An authorized user opens the watchers section/panel on task detail and sees a bounded list of current watchers (display name + minimal safe identity). Users without task access cannot list watchers.
4. **Revoked access:** A user removed from workspace/project membership (or otherwise losing project access) can no longer watch/unwatch/list watchers for that task; existing watcher rows do not grant access. F28 recipient selection (future) must filter by current access.
5. **Duplicate/retry:** Repeated watch requests do not create duplicate rows; repeated unwatch requests succeed safely when already not watching.

## Acceptance criteria

- AC1: An authenticated user with current project/task access can watch an accessible task.
- AC2: An authenticated user with current project/task access can unwatch a task they are watching.
- AC3: Watch is idempotent (no duplicate rows; repeated request returns success/current state).
- AC4: Unwatch is idempotent (already-not-watching returns success/current state).
- AC5: Users cannot watch, unwatch, or enumerate watchers for a task they cannot access (including guessed IDs / cross-workspace / cross-project / private project non-member / revoked membership).
- AC6: Watcher list is scoped to the authorized task/project/workspace and returns only safe public user fields (no email, no session/token/private fields).
- AC7: Watcher state is unique per user/task (`@@unique([taskId, userId])` or equivalent).
- AC8: Task detail exposes watcher count and current user's `isWatching` for authorized viewers; UI reflects state and handles loading/error/permission-denied states.
- AC9: Watcher list is bounded/paginated (no unbounded `findMany`).
- AC10: Revoked project/workspace access prevents future watch/unwatch/list access; watcher rows are not treated as authorization.
- AC11 (F28 contract, deferred delivery): task watcher storage and an access-filtered recipient-eligibility query/helper are implemented so F28 can use watchers as recipient inputs later; no notification rows/events are emitted by F24.

## Assumptions

- **A1 (confirmed by user):** Option 1 boundary applies — F24 ships watcher domain/API/UI; F28 ships notification side effects.
- **A2:** Auto-watch creator/assignee is **not** enabled (default off, not explicitly approved).
- **A3:** Any authenticated user who can read the task (`resolveProjectAccess` succeeds; i.e. authorized project access, including workspace owner/admin override and project roles that can read) may watch/unwatch that task for themselves. This is a personal preference, not a privileged content mutation. (If product wants stricter role gating, decide before implementation.)
- **A4:** Watcher list visibility follows the same read access as task detail (no separate “watcher list permission”); list contains only users who are currently watchers. Revoked users may remain in historical rows only if we choose cleanup-later policy, but list/recipient eligibility must filter by current project access.
- **A5:** Watch/unwatch is allowed for archived tasks when the user still has read access (following is read-adjacent; no task content mutation). This matches “read permitted project information” and avoids surprising 409s; can be tightened if desired.
- **A6:** Initial watcher list UI is a small panel/section on task detail (not a new page route).

## Unresolved questions (non-blocking)

- Should watcher list be visible to all task readers, or only managers/contributors? (Default: all task readers.)
- Should we hard-delete watcher rows on unwatch (recommended) vs soft-delete? Hard-delete is simplest because watcher rows have no product-history requirement.
- Should workspace/project membership removal also physically delete watcher rows? Not required for correctness because access checks filter; a cleanup job/trigger can be deferred. Spec chooses access-filtered reads + optional cleanup later.
- Should auto-watch be enabled later for creator/assignee? Separate explicit decision.

## API endpoints (all under `/api/v1`)

All endpoints require authentication (`requireAuth`), existing request-id/correlation middleware, Zod validation, and central error handling. Actor is derived from verified access token/session (`req.user.id` / existing auth context), never from body.

### 1) List task watchers

- **Method/path:** `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/watchers`
- **Purpose:** Return bounded watcher list for an authorized task.
- **Params (Zod):** `workspaceId`, `projectId`, `taskId` string min 1 max 64.
- **Query (Zod):** `page` int min 1 max 1000 default 1; `limit` int min 1 max 50 default 20.
- **AuthZ:** `resolveProjectAccess` (read access). Do not leak existence of task/project outside authorized scope (use existing not-found/forbidden behavior pattern).
- **Response 200:**
  ```json
  {
    "data": {
      "items": [
        {
          "userId": "usr_...",
          "displayName": "Ada Lovelace",
          "watchedAt": "2026-12-08T10:00:00.000Z"
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 1
    }
  }
  ```
- **Errors:** 400 validation, 401 unauthenticated, 403 forbidden (no project access), 404 task/project/workspace context not found per existing access rules.

### 2) Watch task

- **Method/path:** `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/watch`
- **Purpose:** Add current user as watcher (idempotent).
- **Params (Zod):** same task params.
- **Body:** empty / none (`z.object({}).strict().optional()` or no body). No client-supplied userId.
- **AuthZ:** `resolveProjectAccess` read access; actor is current user.
- **Behavior:** If watcher row exists, return current state (no duplicate). If not, create row with server-derived `workspaceId/projectId/taskId/userId/watchedAt`.
- **Response 200:**
  ```json
  {
    "data": {
      "taskId": "task_...",
      "isWatching": true,
      "watcherCount": 3
    }
  }
  ```
- **Errors:** 400, 401, 403, 404.

### 3) Unwatch task

- **Method/path:** `DELETE /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/watch`
- **Purpose:** Remove current user as watcher (idempotent).
- **Params/body:** same as watch.
- **AuthZ:** same as watch.
- **Behavior:** Delete row if present; if absent return success/current state.
- **Response 200:**
  ```json
  {
    "data": {
      "taskId": "task_...",
      "isWatching": false,
      "watcherCount": 2
    }
  }
  ```
- **Errors:** 400, 401, 403, 404.

### 4) Task detail extension (existing endpoint)

- **Method/path:** existing `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`
- **Change:** extend `TaskDto` with `watcherCount: number` and `isWatching: boolean` (for current actor). This avoids an extra request for initial task-detail render.
- **Compatibility:** additive response fields; existing clients ignore unknown fields.

## Zod schemas

Create `apps/api/src/schemas/task-watcher.schemas.ts` (or colocated task schema additions; prefer focused file):

- `taskWatcherParamSchema = taskParamSchema` (reuse existing `workspaceId/projectId/taskId` shape from `task.schemas.ts`).
- `taskWatcherListQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) })`.
- No body schema for watch/unwatch; if body is present, reject unknown keys with strict empty object schema.

Environment/config: **no new env vars**.

## Authentication and authorization

- **Authentication:** existing `requireAuth` middleware; actor from verified session-backed JWT identity. No anonymous access.
- **Resource authorization:** resolve task within project scope after `resolveProjectAccess(workspaceId, projectId, actorUserId)`. Use existing task lookup scoped by `taskId + projectId` (`findFirst`/select) to prevent cross-project ID access. Return 404 when task is not in project.
- **Tenant isolation:** every query includes `workspaceId` and `projectId` (or task/project relation constrained by resolved IDs). Never trust body userId/workspaceId/projectId.
- **Revoked membership:** enforced by `resolveProjectAccess` / existing membership checks on every request; no watcher-row bypass.
- **Role rule:** read-capable project access is sufficient (A3). No owner/admin-only restriction.
- **Trusted server-derived fields:** `userId` (actor), `workspaceId/projectId` (from validated path + resolved access), `watchedAt` (`now()`), `id` (cuid).
- **No mass assignment:** no `req.body` passed to Prisma. Watch/unwatch create uses explicit field map.

## Prisma models / migration

### Model (proposed)

```prisma
model TaskWatcher {
  id          String   @id @default(cuid())
  workspaceId String   @map("workspace_id")
  projectId   String   @map("project_id")
  taskId      String   @map("task_id")
  userId      String   @map("user_id")
  watchedAt   DateTime @default(now()) @map("watched_at")

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project   Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  task      Task      @relation(fields: [taskId], references: [id], onDelete: Cascade)
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([taskId, userId], map: "task_watchers_task_user_unique")
  @@index([userId, watchedAt])
  @@index([taskId, watchedAt])
  @@index([projectId, taskId])
  @@map("task_watchers")
}
```

Add reverse relations:
- `Task.watchers TaskWatcher[]`
- `User.taskWatchers TaskWatcher[]` (and named relation only if needed)
- `Project.taskWatchers TaskWatcher[]` / `Workspace.taskWatchers TaskWatcher[]` (optional but consistent with existing tenant-owned models).

### Constraints / integrity

- **Uniqueness:** `(taskId, userId)` prevents duplicates.
- **Tenant consistency:** store `workspaceId/projectId` for tenant-scoped queries/auditability. Enforce consistency in service by deriving from resolved task/project (not client). A composite FK `(taskId, projectId)` is possible if Task has `@@unique([id, projectId])` (it does) — preferred for stronger integrity:

```prisma
task    Task    @relation(fields: [taskId, projectId], references: [id, projectId], onDelete: Cascade)
project Project @relation(fields: [projectId, workspaceId], references: [id, workspaceId], onDelete: Cascade)
```

Use the same composite-FK style as Task/TaskComment where practical. Final SQL should be reviewed in migration.

- **Delete behavior:** `Cascade` when task/project/workspace/user is deleted to avoid orphan rows. This does not change task history; watchers have no separate history requirement.
- **No soft delete:** hard-delete row on unwatch.

### Indexes

- Unique `(taskId, userId)` covers watch lookup/toggle.
- `(taskId, watchedAt)` supports watcher list pagination/order.
- `(userId, watchedAt)` supports future “my watched tasks”/F28 recipient lookups (bounded by user).
- `(projectId, taskId)` supports project-scoped cleanup/queries.

### Migration

- Migration name pattern: `20261208000000_task_watchers` (or next available timestamp at implementation time).
- Additive only (new table, indexes, FKs). No destructive change.
- Review generated SQL for FK order and composite FK compatibility with existing MySQL/Prisma conventions.
- Backfill: none.
- Rollback: drop table in dev only if unreleased; do not edit applied migration.

## Query shape / pagination / performance

- **Watch check:** `findUnique` by `(taskId, userId)` or `findFirst` with `taskId+userId` select `id` only.
- **Count:** `count({ where: { taskId } })` for watcherCount; for list endpoint use `count` in parallel with paged `findMany`.
- **List query:** bounded `findMany` with `where: { taskId, projectId, workspaceId }`, `select` only safe fields (`userId, watchedAt, user: { select: { id, displayName } }`), `orderBy: [{ watchedAt: 'asc' }, { id: 'asc' }]`, `skip/take`.
- **DTO projection:** never return raw Prisma watcher row. Exclude email, password, session, role internals.
- **N+1:** no per-row loops; single list query with nested user select.
- **Task detail:** compute `watcherCount` and `isWatching` in parallel with existing subtask/comment count (`Promise.all`). Use `count` + `findUnique`/`count` filtered by user.
- **Recipient eligibility helper (F28 contract):** provide a service function (e.g. `listEligibleTaskWatcherRecipientIds` or `listTaskWatchersForRecipients`) that returns user IDs/watchers only for users with current project access. Implementation must join/filter against active workspace/project membership (or resolve per-user access) and be bounded/explicitly selected. Do not use it in F24 routes except maybe tests; no notification send.

## Service / repository decision

- **Service:** add `apps/api/src/services/task-watcher.service.ts` (new, focused). Reason: watcher rules are reused by task detail DTO enrichment and future F28 recipient lookup; contains authz-adjacent checks, idempotent create/delete, bounded list/count, and DTO mapping. Keeps `task.service.ts` from growing further.
- **Repository/query helper:** no new repository layer. Prisma queries are simple and local to the watcher service; existing `resolveProjectAccess`/task lookup helpers are reused. If task-detail enrichment needs one small helper (`getTaskWatcherSummary`), keep it in watcher service.
- **Controller/route/schema:** add `task-watcher.controller.ts`, `task-watcher.schemas.ts`, and either mount in `tasks.routes.ts` or a dedicated `task-watchers.routes.ts` mounted under tasks router. Follow existing task comments/activity route style.

## React routes/pages/components

- **Route:** no new page route. Watchers live on existing task detail page (`/app/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`).
- **Components:** add a small `TaskWatchersSection` component (or inline section) in `apps/web/src/components/tasks/` showing:
  - watch/unwatch button (toggle) with pending/disabled state;
  - watcher count;
  - bounded watcher list (names) with loading/empty/error states;
  - permission-safe error rendering.
- **API client:** extend `apps/web/src/features/projects/task-api.ts` with `listTaskWatchers`, `watchTask`, `unwatchTask`.
- **Types:** extend `apps/web/src/types/task.ts` with `watcherCount` and `isWatching`; add `apps/web/src/types/task-watcher.ts` for list DTO.
- **Server state:** TanStack Query. Keys include workspace/project/task IDs, e.g. `['task-watchers', workspaceId, projectId, taskId, page]` and reuse task detail key for `isWatching/count` updates. After watch/unwatch, invalidate/update task detail and watcher list queries.
- **UI states:** loading skeleton/spinner for list; empty (“No watchers yet”); error inline alert; 403/404 handled by existing page error pattern; button shows pending and prevents double-submit.
- **Accessibility:** button has accessible name (`Watch task` / `Unwatch task`), `aria-pressed` or clear label state, focus visible, keyboard operable; list uses semantic list markup.

## Socket.IO / S3 / BullMQ

- **Socket.IO:** none. No new events/rooms. (F25+ concern.)
- **S3:** none.
- **BullMQ/Redis:** none.
- **Outbox:** none for F24.

## Test matrix

### API integration (Vitest + Supertest + real MySQL test DB)

| Area | Cases |
|---|---|
| Success | Authorized project member can watch task; response shows `isWatching=true` and count increments. |
| Success | Authorized watcher can unwatch; count decrements; `isWatching=false`. |
| Idempotency | Watching twice does not create duplicate row; count stable. Unwatching twice succeeds. |
| List | GET watchers returns bounded paginated DTOs, ordered deterministically, safe fields only (no email/token). |
| Task detail | GET task includes `watcherCount` and `isWatching` for actor. |
| Validation | Invalid task/workspace/project IDs, invalid page/limit, unknown body keys rejected with 400. |
| Auth | Unauthenticated requests 401. |
| Authorization / tenant isolation | Non-member cannot watch/unwatch/list; cross-workspace/cross-project task ID mismatch returns 404/403 per existing pattern; guessed task ID in other project denied; private project non-member denied. |
| Revoked access | Removed workspace/project member cannot watch/unwatch/list afterwards. |
| Archived task | Watch/unwatch behavior matches A5 (document expected result; default allowed for read-access users). |
| Persistence | Row exists after watch; removed after unwatch; unique constraint prevents duplicate insert. |
| F28 contract helper | Recipient-eligibility helper excludes users without current project access / inactive membership (unit/service-level test). |

### Web (Vitest/RTL where configured)

- Task detail renders watch button and watcher count from task DTO.
- Watch/unwatch mutation calls correct endpoint, disables while pending, updates UI on success.
- Error state shown on failure.
- Watcher list renders empty/populated states.

### E2E (Playwright, if practical)

- User A watches task, sees watching state after reload; User B with access sees watcher count/list; unauthorized user cannot access.

### Regression / safety

- Existing task detail/comment/activity/subtask flows unchanged.
- No notification rows/events emitted (absence test / code-path inspection).

## Security / performance risks

- **Tenant isolation risk (high):** watcher endpoints must use same task/project access resolution and task-in-project scoping as other task subresources. Mitigation: reuse `resolveProjectAccess` + scoped task lookup; tests for cross-project/cross-workspace/guessed IDs.
- **Data exposure:** watcher list must not expose email or private user fields. Mitigation: explicit DTO select/map.
- **Mass assignment:** no body-derived userId/workspaceId. Mitigation: empty/strict schema and server-derived fields.
- **Duplicate rows/race:** concurrent watch requests. Mitigation: DB unique constraint + handle unique-conflict as idempotent success.
- **Revoked access stale rows:** historical watcher rows may remain but must not authorize access or produce recipient leaks. Mitigation: all reads/mutations require current access; F28 helper must filter by active memberships.
- **Unbounded list:** Mitigation: pagination max 50, `take/skip`, count query.
- **Migration risk:** additive table only; review composite FKs against MySQL.

## Rollout / compatibility notes

- Additive DB table and additive task-detail fields; safe for rolling deploy.
- No backfill.
- No new env vars.
- If deployed before F28, watcher UI works fully; notifications remain absent until F28.
- Existing clients tolerate extra task fields.

## Implementation sequence

1. **Spec approval** (this document) — confirm option 1 boundary and auto-watch-off assumption.
2. **Prisma:** add `TaskWatcher` model + relations + migration; regenerate client.
3. **Schemas:** add watcher param/query schemas.
4. **Service:** add `task-watcher.service.ts` (watch/unwatch/list/count/summary + F28 eligibility helper with access filter).
5. **Task DTO:** extend task detail select/service mapping with `watcherCount` and `isWatching` (actor-aware).
6. **Controller/routes:** add watcher endpoints under task routes; wire auth middleware.
7. **Web:** types, API client, query hooks/mutations, task-detail watcher UI section.
8. **Tests:** API integration first (success/auth/authz/validation/idempotency/pagination/revoked access), then web tests.
9. **Checks:** run relevant lint/typecheck/tests/build; record exact outcomes.
10. **Review:** request `/review` before commit (tenant-scoped new resource + access control).

## Verification commands (actual repo)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api db:deploy` (dev DB; only when migration is ready)
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/task-watchers.test.ts tests/tasks.test.ts`
- `pnpm --filter @taskforge/web test` (or targeted vitest command for task-detail tests if present)
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm test` (full suite / confidence pass before commit)

## Checklist

- [x] Overview alignment included (feature number, deps with evidence, scope, acceptance mapping, documented refinement)
- [x] In scope / out of scope honored; F28 coupling deferred by explicit written refinement
- [x] No application code / migration / package changes performed
- [x] No secrets or `.env` values recorded
- [x] Tenant isolation and resource authorization designed server-side
- [x] Bounded pagination / no unbounded `findMany`
- [x] Explicit DTOs / no raw Prisma records
- [x] Verification commands listed from actual repo scripts
- [ ] Awaiting explicit user approval before `/develop`
