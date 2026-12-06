# Feature 18 — Drag-and-drop task movement and ordering

Spec status: Draft for review. No application code, migration, or package change is produced by this spec. Implementation requires explicit approval in a later `/develop` request.

## Overview alignment

- Feature number/title: Feature 18 — Drag-and-drop task movement and ordering.
- Dependencies: Feature 17, Feature 13, Feature 14.
  - Dependency status: **met**.
  - Evidence: Feature 13 committed as `6a69aa3` (`ProjectWorkflowStatus`, active-status ordering/config, `PATCH /tasks/:taskId` status change path). Feature 14 committed as `b6a4fc0` (task CRUD/archive/restore, project/workspace-scoped task routes, `Task` model, `canWriteTaskAccess`). Feature 17 committed as `10b10d3` (bounded board projection `GET /api/v1/workspaces/:workspaceId/projects/:projectId/board`, board UI with accessible status `<select>` per card, `taskListItemSelect`/`toBaseDto`, `invalidateTaskData`). `memory.md` records F13/F14/F17 as approved/implemented/verified (F17 agent-verified; commit confirmed in repo). `git status --short` is clean at spec time.
  - Repository evidence inspected: `apps/api/prisma/schema.prisma` (`Task` has no position/rank field; has `updatedAt`, `statusId`, `archivedAt`, `(projectId,statusId)` index), `apps/api/src/services/task.service.ts` (`updateTask` changes `statusId` with no ordering; `getProjectBoard` orders by `updatedAt desc,id desc`; `createTask` sets no position), `apps/api/src/controllers/task.controller.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/schemas/task.schemas.ts`, `apps/api/src/schemas/board.schemas.ts`, `apps/api/src/services/workflow-status.service.ts` (`canManageProjectAccess`), `apps/api/src/services/project-access.ts`, `apps/web/src/pages/task-board-page.tsx` (status-change mutation via `updateTask`), `apps/web/src/components/tasks/task-board-column.tsx`, `apps/web/src/components/tasks/task-board-card.tsx` (accessible status `<select>`), `apps/web/src/features/projects/task-api.ts`, `apps/web/src/features/projects/board-params.ts`, `apps/web/src/types/task.ts`, `docs/specs/feature-17-kanban-board-view.md`.
- In scope honored: accessible drag-and-drop on the Kanban board (maintained library after compatibility review); move to another status and reorder within a status; optimistic UI updates with rollback/refetch on API failure; persisted order using a documented ordering strategy (integer gap positions); concurrent updates using an optimistic concurrency mechanism (`expectedUpdatedAt`); success/conflict feedback when another user changed the task/order.
- Out of scope honored: cross-project drag-and-drop, bulk movement, complex automation, offline-first editing, real-time board events (Feature 26), saved views, global search, new Socket.IO/S3/BullMQ/Redis, and new backend packages.
- Dependency contracts reused: F13 owns workflow statuses and validates that a status belongs to the project/is active; F14 owns task lifecycle, archive rules, `PATCH` status-change path, and write access (`canWriteTaskAccess`); F17 owns bounded board projection/filters and the existing accessible non-drag status control. Feature 18 extends the same task domain; it does not create a second lifecycle.

### Overview acceptance criteria → test matrix

| Overview acceptance criterion | Covered by |
|---|---|
| Authorized users can move and reorder task cards. | API move success (same-column reorder + cross-column move); UI DnD mutation; manual drag smoke. |
| Board order persists after refresh and across sessions. | DB `boardPosition` persisted; board/list refetch reads position order; integration reload assertion. |
| Concurrent or stale moves are handled without silent data corruption. | `expectedUpdatedAt` conflict (`409 TASK_MOVE_CONFLICT`); neighbor/task changed during move; conditional update guard. |
| Failed optimistic updates restore the correct server state. | UI rollback on mutation error + refetch/invalidate; conflict/error toast/banner. |
| Keyboard and accessible alternative actions remain available. | Existing status `<select>` remains; DnD keyboard sensor + keyboard move instructions; focus-visible controls; no drag-only path. |

### Overview rule refinements (documented before implementation)

1. **Ordering strategy (overview allows “fractional/rank keys or controlled integer positions”)** — use integer `boardPosition` (MySQL `INT`, Prisma `Int`, default `0`) with a server-managed gap step (`1024`). The server computes the new position from validated neighbor task IDs; the client never submits an arbitrary rank. When no integer gap remains between neighbors, the server rebalances positions for active non-archived tasks in the target status column inside the same transaction (deterministic order: current `boardPosition asc, updatedAt desc, id asc`). This is simple, explainable, and avoids a lexorank dependency.
2. **Optimistic concurrency mechanism (overview allows “version numbers, updated timestamps, or another optimistic concurrency mechanism”)** — use `expectedUpdatedAt` (ISO datetime string, the task's current `updatedAt` returned by the API). The move service compares/guards on it atomically (`WHERE id/projectId/archivedAt IS NULL AND updatedAt = expected`). A mismatch returns `409 TASK_MOVE_CONFLICT` with a safe “refresh and retry” message. No `version` column is added (avoids schema churn; `updatedAt` is already the API contract). Implementation must pass the exact Date value parsed from the validated ISO string.
3. **Neighbor context (overview: “Do not accept a client-supplied arbitrary rank without checking the neighboring/order context”)** — move request accepts `statusId`, optional `beforeTaskId`, optional `afterTaskId`, and required `expectedUpdatedAt`. Neighbors are validated as same-project, same-target-status, active (not archived), not the moved task, and currently visible in that column context. The server derives position only from those neighbors (or column end when both absent in an empty column). The client does not send a numeric position.
4. **Existing `PATCH /tasks/:taskId` status change** — to keep board ordering consistent (and satisfy “board is a visual representation of task status, not a second lifecycle”), when `statusId` changes via the existing PATCH endpoint the server assigns a deterministic board position at the **top** of the target status column (`min(boardPosition) - STEP`, or `STEP` when empty) inside the same transaction. This preserves the current “recently changed appears prominent” behavior without requiring clients to know positions. A PATCH that does not change status leaves `boardPosition` unchanged.
5. **Create-task placement** — new tasks receive a board position at the **top** of their initial status column (`min - STEP`), preserving the current board’s “newest/most recently updated first” visual expectation before manual reorder.
6. **Bounded-column DnD with `hasMore` (F17 rule: bounded per-column loading)** — DnD drop targets are computed only from loaded visible cards/neighbors. Dropping “after the last loaded card” is allowed and means “immediately after that visible neighbor” (server uses that neighbor; hidden cards remain after the moved task). The UI does not invent positions beyond loaded data. When a column has `hasMore`, the column shows a small note (“Showing first N — reorder within visible cards or use View all for full list”) and DnD remains enabled for visible cards; no fake “end of whole column” sentinel is rendered. This is a conservative MVP tradeoff.
7. **Board order change (F17 previously `updatedAt desc,id desc`)** — board projection switches to `boardPosition asc, updatedAt desc, id desc` so manual order wins, with a stable tie-breaker for legacy-equal positions. This is an intentional F18 behavior change; task list sorting remains user-selectable and unchanged.
8. **Scope boundary** — no board search, no saved/manual WIP limits, no drag between projects, no bulk drag, no touch-gesture-specific tuning beyond the library defaults (pointer + keyboard sensors), no realtime broadcast.

## Goal

Allow authorized project members to move task cards between Kanban columns and reorder them within a column with persisted, concurrency-safe ordering, while keeping the existing accessible status-change path and API authorization rules authoritative.

## Non-goals

- Drag-and-drop for workflow-status columns (Feature 13 already handles status reorder) or for list view.
- Cross-project/workspace moves, bulk moves, or multi-select drag.
- Real-time board sync (Feature 26), presence/conflict cursors (Feature 27), notifications.
- Manual WIP limits, swimlanes, board search, saved views, or analytics.
- New queue/job, S3, email, or background processing.
- Rewriting the whole board to a canvas/virtualized implementation.

## User flows

1. **Reorder within a column**: an authorized user drags a card up/down within the same status column (or uses keyboard drag sensors). The UI optimistically reorders, calls move endpoint with target status = current status and visible neighbors + `expectedUpdatedAt`. On success, cache invalidates/refetches; on conflict/error, UI rolls back and shows a refresh/conflict message.
2. **Move across columns**: an authorized user drags a card to another active status column. UI optimistically moves card, calls move endpoint with new `statusId` and neighbor context in target column. Server validates status belongs to project/is active and user can write tasks.
3. **Keyboard / non-drag move**: user uses the existing status `<select>` on the card (or task detail status control). Status changes through existing PATCH/move-compatible path; board order remains valid (server assigns top position on status change). Keyboard DnD (dnd-kit KeyboardSensor) is also supported for drag-capable interactions.
4. **Stale conflict**: another user moved/edited the same task. The move returns 409; UI shows conflict, rolls back optimistic state, and refetches board.
5. **Read-only/archived**: viewers, guests-without-write, or archived projects see the board without drag handles/mutation; existing read-only behavior remains.
6. **Partial column**: column shows “Showing X of Y” (`hasMore`). User can still reorder/move using visible cards as anchors; “View all” remains available.

## Acceptance criteria

- [ ] Authorized writers (`canWriteTaskAccess`, project not archived) can reorder a task within its current status column and move it to another active status column in the same project.
- [ ] Board order persists across refresh/reload/session and is driven by persisted `boardPosition` (not only `updatedAt`).
- [ ] Moving/reordering updates only the intended task’s status/position (and rebalance rows only when necessary) and does not affect tasks in other projects/workspaces.
- [ ] Move API validates workspace/project/task scope, write permission, project-not-archived, task-not-archived, active target status belongs to the same project, neighbor validity, and `expectedUpdatedAt` concurrency token.
- [ ] Stale `expectedUpdatedAt` (or concurrent position conflict detected by guard) returns 409 with stable code `TASK_MOVE_CONFLICT`; no silent overwrite.
- [ ] Invalid neighbor/target status/cross-project IDs return 400/404/409 as appropriate; no information leak across tenants.
- [ ] Failed optimistic UI move restores correct server state (rollback + refetch/invalidate) and shows actionable feedback.
- [ ] Existing status `<select>` remains functional as a non-drag status-change path; drag is not the only way to change status.
- [ ] Keyboard-accessible DnD path works (focusable handle/control, keyboard sensor, visible focus) and passes basic a11y checks.
- [ ] Board/list/detail caches invalidate after move; counts/columns remain consistent.
- [ ] Bounded board loading remains in effect (`limit` per column, no unbounded task load).

## Assumptions (non-blocking)

- Feature 18 may ship a dedicated move endpoint plus small compatibility handling in existing task update/create paths; this is within F18 scope because F18 requires persisted ordering/concurrency and overview says “board... must not bypass the task update service” (interpreted as shared authorization/validation/service rules, not a single HTTP verb).
- `@dnd-kit/core`, `@dnd-kit/sortable`, and `@dnd-kit/utilities` are acceptable after compatibility review for React 19/Vite 8; install requires explicit user approval before the command is run (spec approval counts as package proposal).
- Rebalance is rare (only when integer gap exhausted) and bounded to one project/status column’s active non-archived tasks; acceptable for portfolio scale.
- Moving a task via drag to a `hasMore` column’s visible end means “after last loaded visible card”, not “after every hidden card”. Full-column-end positioning beyond loaded cards is deferred (use task list / load strategy later if needed).
- No new notification/activity/audit event is required by Feature 18 (F22/F26 own history/realtime); service may leave a TODO comment only if consistent with existing codebase.

## Unresolved questions (non-blocking; recommended defaults)

- **Position when changing status via existing PATCH/task detail dropdown:** recommended default = move to top of target column (server-assigned). Alternative: bottom. (Top preserves recent-change prominence.)
- **Should board default sort remain position-based when filters are active?** recommended default = yes; filters narrow cards but do not replace manual order.
- **Touch/mobile drag polish:** recommended default = rely on dnd-kit PointerSensor/TouchSensor defaults and keep select fallback; do not add custom gesture tuning in F18.

## API endpoints

All endpoints remain under `/api/v1`, workspace/project scoped, and require `requireAuth`.

### Existing (unchanged contract, behavior refined)

- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/board`
  - Purpose: bounded Kanban projection.
  - Change: order cards by `boardPosition asc, updatedAt desc, id asc` (was `updatedAt desc, id desc`). Response shape unchanged (`TaskBoardColumn.items` remain `TaskListItemDto`).
  - Status/errors unchanged (`200/400/401/403/404`).

- `PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`
  - Purpose: existing task edit/status change.
  - Change: when `statusId` changes to a different active same-project status, server also assigns a top-of-column `boardPosition` in the same transaction. When status does not change, position unchanged. Existing validation/409 rules remain.
  - Status/errors unchanged.

- `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks`
  - Change: assigns initial top-of-column `boardPosition` for the resolved initial status.

- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks` / `GET /tasks/:taskId`
  - No contract change. Task list keeps its existing sort options; it does not expose manual board position in F18.

### New

- `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/move`
  - Purpose: reorder/move a task within/between active workflow statuses with concurrency guard.
  - Auth: `requireAuth` + existing project read/write authorization (`resolveProjectAccess` + `canWriteTaskAccess`); project must not be archived.
  - Params (Zod): `workspaceId`, `projectId`, `taskId` (string ids).
  - Body (Zod):
    - `statusId`: string, required, target workflow status id.
    - `beforeTaskId`: string or null, optional — visible neighbor that should come immediately before moved task in final order.
    - `afterTaskId`: string or null, optional — visible neighbor that should come immediately after moved task.
    - `expectedUpdatedAt`: ISO datetime string, required.
  - Response `200`: `{ data: { task: TaskDto } }` (same DTO as existing task endpoints; includes updated `statusId`, `status`, `updatedAt`).
  - Errors:
    - `400 VALIDATION_ERROR` invalid body/params.
    - `400 TASK_MOVE_INVALID_ANCHOR` neighbor combination invalid (self-reference, both neighbors same as moved task, contradictory anchors) or anchor not in target column.
    - `401 UNAUTHENTICATED`.
    - `403 FORBIDDEN` no write access.
    - `404 WORKSPACE_NOT_FOUND` / `PROJECT_NOT_FOUND` / `TASK_NOT_FOUND` (tenant-safe).
    - `404 WORKFLOW_STATUS_NOT_FOUND` / `400 VALIDATION_ERROR` equivalent only if status not in project; prefer `404 WORKFLOW_STATUS_NOT_FOUND` for unknown status in project scope (consistent with existing status resolution pattern) — implementation must pick one consistent code and document it.
    - `409 PROJECT_ARCHIVED`.
    - `409 TASK_ARCHIVED`.
    - `409 TASK_MOVE_CONFLICT` stale `expectedUpdatedAt`, task changed concurrently, or neighbor/order context no longer valid.
    - `409 WORKFLOW_STATUS_INACTIVE` when target status exists but is inactive.
  - No pagination. Single-resource mutation.

## Zod schemas

- `taskParamSchema` (existing) reused for move params.
- New `moveTaskSchema` (`apps/api/src/schemas/task.schemas.ts` or a dedicated task-move schema file; prefer existing task schema module for cohesion):
  - `statusId: z.string().min(1).max(64)`
  - `beforeTaskId: z.string().min(1).max(64).nullable().optional()`
  - `afterTaskId: z.string().min(1).max(64).nullable().optional()`
  - `expectedUpdatedAt: z.string().datetime({ offset: true })` (accept ISO timestamps emitted by API; reject non-datetime)
  - refinement: at least not both `beforeTaskId` and `afterTaskId` referencing the same id as each other in an impossible way? minimal schema-level sanity only; semantic neighbor validation is service-level.
- No env schema changes.
- No new external-payload schema.

## Authentication and authorization

- All move/read/write endpoints require authenticated session (`requireAuth`); actor identity from verified session only.
- Project/workspace resolution uses existing `resolveProjectAccess` (workspace active membership + project access rules + tenant scoping). No `workspaceId`/`projectId` trust from body.
- Write authorization uses existing `canWriteTaskAccess` for task moves/status changes (same as create/update/archive/restore). No new role.
- Resource checks in service: task must belong to resolved project/workspace; target status must belong to same project and be active; neighbor tasks must belong to same project and target status and be non-archived.
- Archived project => 409. Archived task => 409 (cannot move archived task; restore first).
- No client-supplied actor/owner/position/rank accepted.

## Prisma models, relations, constraints, indexes, migration

### Schema change

Add to `Task`:

```prisma
boardPosition Int @default(0) @map("board_position")
```

No relation/enum change. No new table.

### Migration

- One Prisma migration (name to be determined at implementation, e.g. `task_board_position`).
- SQL must add `board_position INT NOT NULL DEFAULT 0` (or MySQL equivalent) to `tasks`.
- Backfill: assign deterministic positions per `(project_id, status_id)` for all tasks (including archived, for consistency) ordered by `updated_at DESC, id DESC` using a step of 1024. This preserves current board visual order for existing data. Backfill must be in migration SQL/reviewed script; document lock/runtime impact for large tables (portfolio scale is small).
- Index consideration: add `@@index([projectId, statusId, boardPosition, id])` (or `(projectId, statusId, archivedAt, boardPosition, id)` depending on query shape) only if justified by board query. Recommended default: add `@@index([projectId, statusId, archivedAt, boardPosition, id])` because board reads by project + status + archivedAt and orders by position; verify no redundant overlap with existing `(projectId, statusId)` before finalizing. Document decision in migration notes.
- No destructive rewrite. No `db push`.

### Deletion/retention semantics

No new deletion behavior. Task lifecycle remains archive/restore (`archivedAt`); boardPosition is retained.

## Query shape, selected fields, pagination, transaction/concurrency

- Board query remains bounded per column (`take: limit`, default 20 max 50) and active-status scoped. Update `orderBy` to `[{ boardPosition: 'asc' }, { updatedAt: 'desc' }, { id: 'desc' }]`.
- Board still uses existing `taskListItemSelect` (no description). No `boardPosition` needs to be exposed in DTO for F18; server owns ordering.
- Move service transaction (single Prisma `$transaction`):
  1. Resolve/authorize project write access (outside or before mutation; keep consistent with existing pattern).
  2. Read target task by `id+projectId` (select id, statusId, archivedAt, updatedAt, boardPosition).
  3. Validate not archived, expectedUpdatedAt matches.
  4. Resolve/validate target status (same project, active).
  5. Load/validate neighbor tasks (if any) for target status/project/not archived.
  6. Compute new position using gap strategy; if no gap, rebalance target column active non-archived tasks (ordered deterministic) and recompute.
  7. Conditional `updateMany`/`update` guarded by `id, projectId, archivedAt: null, updatedAt: expected` setting `statusId` (if changed) and `boardPosition` and letting `updatedAt` update.
  8. If count 0 / record missing => conflict/not found.
  9. Return full task DTO via existing `findTask`/`toDto`.
- Concurrency: stale expectedUpdatedAt => 409. Concurrent rebalance/move may also conflict; client refetches and retries.
- Neighbor validation prevents arbitrary rank injection. Position is server-computed integer only.
- Rebalance scope: only tasks where `projectId`, `statusId = targetStatusId`, `archivedAt IS NULL` (board-visible set). Archived tasks keep historical positions.
- Avoid N+1: neighbor lookup by ids in one query; rebalance uses one ordered `findMany` + batched updates in transaction (or `updateMany` per row; keep bounded). For portfolio scale acceptable; do not load unrelated columns.

## Service / repository / controller decision

- **Service:** extend `apps/api/src/services/task.service.ts` with a `moveTask(...)` service method (and small helpers for position calculation/rebalance). Reason: task move is core task-domain business logic with authorization, validation, concurrency, and transaction rules; must stay consistent with existing task write behavior.
- **Repository:** no new repository. Prisma access remains in service following existing codebase pattern.
- **Controller:** extend `task.controller.ts` with `move` action (or a tiny dedicated controller only if it improves clarity; prefer existing task controller for cohesion).
- **Route:** add `POST /:taskId/move` in `tasks.routes.ts`.
- **Schema:** add `moveTaskSchema` in task schemas.
- **Frontend API:** add `moveTask(...)` in `task-api.ts`; add `MoveTaskInput` type.
- **No generic drag-drop abstraction layer.**

## React routes, pages, components, server-state

- Route: existing `/app/projects/:projectId/board` remains; no new route.
- Pages/components:
  - `task-board-page.tsx`: add DnD context (`DndContext`/`SortableContext` or equivalent), optimistic move mutation, rollback/refetch, conflict handling, and disabled state when not writable.
  - `task-board-column.tsx`: render sortable droppable column container; keep count/empty/hasMore states.
  - `task-board-card.tsx`: render draggable/sortable card with an explicit drag handle (button/icon) and keep existing title link and status `<select>`.
  - Optional small component: `task-board-dnd.tsx` or hook if it keeps page readable; avoid over-abstraction.
- Server state: TanStack Query remains source of truth. On move success/invalidate: invalidate `['board', workspaceId, projectId]`, task list queries for project, task detail, and project overview summary as existing `invalidateTaskData` does. During optimistic update, use `queryClient.setQueryData` for the active board query key (or scoped keys) and snapshot previous data for rollback.
- Optimistic update strategy:
  - snapshot current board query data for the exact key.
  - optimistically remove card from source column and insert into target column at drop index; adjust totals/hasMore conservatively (recompute totals locally by +/- 1).
  - on error, restore snapshot and refetch board.
  - on success, refetch/invalidate authoritative data.
- UI states: loading/error/empty already exist; add pending/dragging disabled affordance, conflict banner/toast (`TASK_MOVE_CONFLICT` => “This task changed elsewhere. Board refreshed.”), and permission/read-only behavior.
- Accessibility:
  - Keep existing status `<select>` as non-drag alternative (required).
  - Drag handle is a focusable button with `aria-label` (e.g. “Drag task KEY”).
  - Use dnd-kit keyboard sensor (space/enter to pick up/drop, arrows to move) and screen-reader instructions/announcements per library guidance.
  - Visible focus ring on handle/select/links.
  - Do not rely on pointer drag alone.
- Forms: no new form; move is a direct action.

## Socket.IO, S3, BullMQ/Redis

- No Socket.IO events in F18 (real-time sync is Feature 26). No room/auth changes.
- No S3/file storage.
- No BullMQ/Redis/jobs.
- No outbox.

## Test matrix

### API integration (Vitest + Supertest + real MySQL test DB)

- [ ] Move within same column reorders persistently (board GET reflects new order after move).
- [ ] Move across columns updates status and position; board columns/counts reflect move.
- [ ] Authorized roles: OWNER/ADMIN/MANAGER/CONTRIBUTOR (as permitted by `canWriteTaskAccess`) succeed; VIEWER/GUEST/unauthenticated/foreign workspace denied.
- [ ] Invalid `statusId` (other project / unknown / inactive) rejected.
- [ ] Archived task cannot be moved; archived project cannot be moved within.
- [ ] Neighbor validation: unknown neighbor, neighbor in different status/project, neighbor archived, self neighbor, contradictory neighbors => 400/409.
- [ ] Stale `expectedUpdatedAt` => 409 `TASK_MOVE_CONFLICT`; DB unchanged.
- [ ] Concurrent move conflict (two moves using same expectedUpdatedAt / race) does not corrupt order or status.
- [ ] Existing PATCH status change assigns top position in target column; board order remains deterministic.
- [ ] Create task assigns initial top position.
- [ ] Cross-tenant/project ID tampering returns not-found/forbidden without leakage.
- [ ] Board order is `boardPosition asc, updatedAt desc, id desc`; pagination/bounds unchanged.

### Frontend unit/component (Vitest + Testing Library)

- [ ] Board renders drag handles only for writable non-archived context.
- [ ] Status `<select>` still works (non-drag fallback).
- [ ] Optimistic reorder moves card in UI before request resolves.
- [ ] Failed move rolls back and shows error/conflict feedback.
- [ ] Conflict (`TASK_MOVE_CONFLICT`) triggers refetch/rollback message.
- [ ] Keyboard-accessible drag handle has accessible name/focus.
- [ ] `hasMore` column still shows “View all” and note; no crash.

### E2E (Playwright, when environment available)

- [ ] Authorized user drags card to another column; reload shows persisted position.
- [ ] Non-drag status select still moves card.
- [ ] Unauthorized/read-only user cannot drag (or mutation denied safely).

### Regression

- [ ] Existing task list filters/sorts/pagination unaffected.
- [ ] Existing task detail status change still works.
- [ ] Existing board filter tests still pass (updated for order where needed).

## Security and performance risks

- **Tenant isolation:** every move read/write scoped by resolved workspace/project and task/neighbor/status ownership; no global task/status lookup by unscoped ID.
- **Mass assignment:** move body is Zod-validated and explicitly mapped (`statusId`, neighbor IDs, expectedUpdatedAt only); no raw body passthrough.
- **Arbitrary rank injection:** rejected by design (no rank field accepted; server computes position from validated neighbors).
- **Race conditions:** `expectedUpdatedAt` guard + transaction + row re-read prevent silent stale overwrite; rebalances are transactional.
- **Rebalance cost:** occasional O(n) updates for one status column; bounded by project task volume; acceptable for portfolio.
- **Index/ordering:** add reviewed index for `(projectId, statusId, archivedAt, boardPosition, id)` if query plan benefits; avoid duplicate indexes.
- **UI abuse/double submit:** disable drag mutation while pending per task; debounce not required but pending guard needed.
- **Accessibility:** no drag-only path; keep select and keyboard sensor.
- **No secrets/log leakage:** do not log request bodies/tokens; errors use existing safe handler.

## Rollout and compatibility

- Additive schema change (new `board_position` column with default + backfill). Existing rows get deterministic positions.
- Backfill preserves current board visual order (`updatedAt desc, id desc`) before first manual reorder.
- Existing clients that do not call move continue to work (PATCH/list/board remain compatible).
- Board order changes from updatedAt-based to position-based; this is intended and must be called out in release notes/PR.
- If dnd-kit install is approved, add only required packages; no unrelated upgrades.

## Implementation sequence (after approval)

1. Prisma: add `boardPosition` to `Task`, create migration SQL + deterministic backfill + reviewed index; run `db:generate`, `db:deploy` (dev/test DBs) after approval.
2. API schema/service: add `moveTaskSchema`; implement position helpers/rebalance + `moveTask` service; adjust createTask/updateTask status-change to assign positions; adjust board ordering.
3. API route/controller: add `POST /tasks/:taskId/move` with validation/auth middleware.
4. API tests: integration tests for move/reorder/conflicts/auth/tenancy/regressions.
5. Web types/API: add `MoveTaskInput` and `moveTask` client; update invalidation if needed.
6. Web UI: install approved dnd-kit packages; implement DnD board with keyboard sensor, optimistic update/rollback, and preserved status select fallback.
7. Web tests: component/unit tests for DnD fallback/optimistic/conflict behavior.
8. Run relevant checks; independent review (critical path: authz/tenancy/concurrency/mass assignment).

## Verification commands available in this repository

- `pnpm --filter @taskforge/api exec vitest run tests/board.test.ts`
- `pnpm --filter @taskforge/api exec vitest run tests/task.test.ts`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web exec vitest run tests/board-page.test.tsx`
- `pnpm --filter @taskforge/web test`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

(Exact new/updated test filenames may include a dedicated move-task test file; use the smallest relevant Vitest command first.)
