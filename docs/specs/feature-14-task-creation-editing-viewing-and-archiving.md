# Feature 14 — Task creation, editing, viewing, and archiving

Spec status: Draft for review. No application code, migration, or package change is produced by this spec.

## Overview alignment

- Feature number/title: Feature 14 — Task creation, editing, viewing, and archiving.
- Dependencies: Feature 10, Feature 11, Feature 13.
  - Dependency status: **met**.
  - Evidence: Feature 10 committed as `39d12bf feat(project): add project CRUD and lifecycle management`; Feature 11 committed as `c1f14c3 feat(project): add project membership and visibility controls`; Feature 13 committed as `6a69aa3 feat(project): add workflow statuses and board configuration (Feature 13)`. `memory.md` records F10/F11/F13 as approved, implemented, and verified. Working tree is clean (`git status --short` empty), HEAD `6a69aa3`.
  - Repository evidence: `apps/api/prisma/schema.prisma` (`Project`, `ProjectMembership`, `ProjectWorkflowStatus`, `WorkflowStatusCategory`); `apps/api/src/services/workflow-status.service.ts` (F13 default statuses, `resolveProjectAccess`, the documented task-migration branch at lines 509–518); `apps/api/src/services/project.service.ts` (`createProject` transaction, `getProjectRow`, `getProjectOverview` placeholder `taskSummary`); `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`, `canManageProjectAccess`); `apps/api/src/services/membership.service.ts` (`getActiveMembership`); F13 spec `docs/specs/feature-13-project-workflow-statuses-and-board-configuration.md` (default-status contract, deletion/migration contract).
- In scope honored: create a task with title and description in an authorized project; generate a stable server-side task key; view task detail and update editable fields; set the initial workflow status from the project's active statuses; archive and restore tasks with appropriate permissions; show creator/reporter and created/updated timestamps; basic task detail UI with a summary and collaboration areas reserved for later features.
- Out of scope honored: assignments, labels, dates, estimates (Feature 15); task list view/filters/sorting/pagination (Feature 16); Kanban board view (Feature 17) and drag-and-drop (Feature 18); subtasks (Feature 19); comments (Feature 20); attachments/S3 (Feature 21); activity history (Feature 22); project activity feed (Feature 23); watchers (Feature 24); Socket.IO/realtime (Features 25–27); analytics (Features 12/34); workspace export/deletion (Feature 40); new infrastructure dependencies.
- Overview acceptance criteria → test matrix:
  - "Authorized users can create and update tasks in projects they can edit" → T4, T5, T6, T7, T8, T13.
  - "A task cannot be created in a private project by a non-member" → T13, T14.
  - "Generated task keys are unique under concurrent creation" → T2, T3.
  - "Cross-project and cross-workspace ID tampering is rejected" → T15, T16.
  - "Invalid status IDs, oversized content, and missing required fields are rejected" → T9, T10, T11.
  - "Archived tasks cannot be changed through normal update endpoints" → T12, T18.
  - Overview test list (create/read/update/archive/restore, task key concurrency/uniqueness, project authorization, status ownership, input validation, forged IDs) → T1–T20.
- Documented refinements of overview rules (must be implemented as written if approved):
  1. **Task key format and scope:** a task key is `${project.key}-<n>` (for example `ALPHA-1`), where `n` is a per-project counter stored as `Project.taskCounter` (`Int @default(0)`). Uniqueness scope is the project (`@@unique([projectId, key])`), which refines the overview's "unique within the agreed scope" and its `TF-123` example. The counter is allocated inside a transaction that first locks the project row with `SELECT ... FOR UPDATE` (the same pattern already used in `apps/api/src/services/workspace.service.ts:226`); the unique constraint is a backstop with a bounded retry. Keys are immutable and never accepted from a request body.
  2. **Tenant consistency constraint:** `Task.workspaceId` is derived from the authorized project row, never from the client. To make "the workspace relationship must be consistent with the project's workspace" a database invariant rather than only a service rule, the task's `(projectId, workspaceId)` pair is a composite foreign key to a new redundant unique key `@@unique([id, workspaceId])` on `Project`. This is additive and must be verified in the generated migration SQL. No client can assign `workspaceId`.
  3. **Write-permission map:** task writes require workspace `OWNER`/`ADMIN` override, or an active project `MANAGER`/`CONTRIBUTOR` with a non-guest workspace role, or the creator-without-membership-row fallback (treated as `MANAGER`, matching Feature 11). `VIEWER` is read-only. A workspace `GUEST` is read-only by default even when explicitly granted a project role; a future approved spec may grant a narrow write action. This refines the overview's "contributors create and update permitted tasks" and "guests read-only unless a narrow action is explicitly granted" without introducing a new role (see unresolved Q1).
  4. **Initial status:** `POST` accepts an optional `statusId`. When supplied it must belong to the task's project and be `ACTIVE`; otherwise the server selects the first `ACTIVE` status with category `TODO` ordered by `position` (the contract documented in F13 assumption and refinement 2). Invalid, foreign, or inactive statuses are rejected. `statusId` is never taken as a trusted label.
  5. **Status changes and history sequencing:** `PATCH` may change `statusId` under the same validation as creation. The overview requires status changes to be "recorded in task history"; the append-only history table is Feature 22's scope and is out of scope here. F14 validates and persists the change; Feature 22 will record it from the same service boundary. This is a documented sequencing decision, not a bypass of the rule.
  6. **Archive semantics:** tasks use a nullable `archivedAt` timestamp, not `deletedAt` and not a `DELETE` endpoint, matching Feature 10's project lifecycle. Archive/restore are explicit `POST .../archive` and `POST .../restore` actions (the repository's existing action-route convention). Normal `PATCH` on an archived task returns `409 TASK_ARCHIVED`; archive/restore require the same write permission. Restoring an archived task does not change its status.
  7. **Plain-text content:** `title` and `description` are validated plain text. F14 renders them as text/React escapes; no Markdown or HTML rendering and no `dangerouslySetInnerHTML`. Feature 20 may add a deliberately limited, sanitized Markdown subset later.
  8. **No task list in this feature:** F14 exposes only task detail reads and mutations. Paginated list/search/sort/filter is Feature 16. This avoids an unbounded `findMany` and keeps the slice small.
  9. **Project overview metrics unchanged:** `getProjectOverview`'s `taskSummary` placeholder (`available: false`) is deliberately left as-is; wiring real counts is deferred to Feature 16 (or a separately approved small follow-up) because it is outside F14's in-scope list. See unresolved Q2.
  10. **No deferred columns yet:** assignee, priority, labels, start/due dates, estimate, parent task, and task relationships are not added as placeholder columns; Features 15/19 add them with their own migrations and rules.
  11. **F13 contracts activated here:** the `migrateToStatusId` deletion branch documented in F13 refinement 6/7 and the zero-task deletion path become live with the `Task` model (see "Cross-feature contracts activated in F14"). Status `category` changes remain a read-time concern for future analytics, not a stored task field.
  12. **No new environment variables, Socket.IO events, S3 objects, queue jobs, or dependencies.** Task state is synchronous REST + committed MariaDB state. Future features publish events after commit (Feature 26) and record activity (Feature 22).

## Goal

Deliver the first persisted task vertical slice: a manager or contributor creates a task in an authorized project, the server assigns a stable unique key and a valid default workflow status, the task can be viewed and its editable fields updated with server-side validation, and tasks can be archived and restored without physical deletion. Establish the `Task` model and policy that Features 15–19, 22, and 26 build on.

## Non-goals

- Task metadata (assignee, priority, labels, dates, estimates), list view, board, drag-and-drop, subtasks.
- Comments, attachments, activity, watchers, notifications, realtime delivery.
- Analytics/dashboard metric wiring, saved views, search.
- New infrastructure (Redis, BullMQ, S3, Socket.IO) or dependency upgrades.
- Permanent task deletion and workspace data lifecycle (Feature 40).

## User flows

1. **Create:** an authorized manager/contributor opens a project and clicks "New task"; enters a title and optional description; the status picker shows the project's active statuses with the first active `TODO` preselected. On submit the server generates the key, stores the task, and the UI navigates to task detail.
2. **View:** the user opens task detail and sees key, title, description, status (name/category/color), creator display name, created/updated timestamps, and empty placeholders labeled for future comments/activity/attachments.
3. **Edit:** an authorized user changes the title, description, or status; invalid or oversized input is shown as field-level errors; a stale/foreign status is rejected.
4. **Read-only:** a viewer (or a user without project read access) sees detail without edit controls; writes return `403` (or `404` for non-readers).
5. **Archive:** an authorized user archives a task; it becomes read-only, is excluded from active task views later (Feature 16), and still appears via its direct URL with a read-only banner.
6. **Restore:** an authorized user restores an archived task; editing is re-enabled; status is unchanged.
7. **Status deletion interaction:** when a manager deletes a workflow status that has tasks, they must supply a same-project active migration target; F14 reassigns those tasks in the same transaction (F13 previously shipped only validation + zero-task deletion).

## Acceptance criteria

1. A `Task` row is created with a server-generated `${project.key}-<n>` key unique within the project; concurrent creates never collide (refinement 1).
2. `workspaceId` and creator identity are derived from the authorized project and authenticated session, never from the body (refinement 2).
3. Initial status is a valid active status of the same project; omitted status uses the first active `TODO` by position (refinement 4).
4. Create/update require write access per refinement 3; read requires Feature 11 project read access with uniform 404 for non-readers.
5. `title` is required and bounded; `description` is bounded; invalid/oversized/missing fields return `400 VALIDATION_ERROR` with field details.
6. Foreign, inactive, or unknown `statusId` is rejected; no task can reference another project's status.
7. Archived tasks reject `PATCH` with `409 TASK_ARCHIVED`; archive/restore are authorized explicit actions and are idempotent in effect (repeat archive/restore resolves to the same state without creating duplicates).
8. No task list endpoint or unbounded query is introduced; only bounded single-record reads.
9. Responses use explicit DTOs with no password hashes, tokens, session fields, or internal flags.
10. All new endpoints require authentication and re-check membership/project access on every request; cross-workspace/cross-project ID tampering yields 404 with no data leak.
11. No `deletedAt`; archive is reversible, and physical deletion of tasks is not exposed.

## Assumptions

- **Title/description limits:** `title` is 1–200 characters (trimmed); `description` is optional, at most 5000 characters (trimmed, empty → null). These are portfolio-scale guards; the overview does not specify lengths. Non-blocking.
- **Key counter ownership:** `Project.taskCounter` is incremented only by the create-task transaction; archiving/restoring and manual task edits never change it. Deleted tasks (none in F14) would leave gaps, which are acceptable because keys are identifiers, not a dense sequence.
- **Counter lock:** `SELECT ... FOR UPDATE` on the project row is used rather than an atomic increment because Prisma's `increment` does not return the new value and MariaDB 10.4 lacks `UPDATE ... RETURNING`. This matches the existing row-lock pattern in `workspace.service.ts`. Non-blocking implementation detail.
- **Retry bound:** on `P2002` key collision (concurrent create racing a stale counter read), retry the allocate-and-create transaction up to 3 times, then return `409 TASK_KEY_CONFLICT`. Non-blocking.
- **Description storage:** `VarChar(5000)` (MySQL row size acceptable for this field count). If a longer description is needed later, migrate to `TEXT` with a reviewed migration. Non-blocking.
- **Created/updated timestamps:** stored in UTC (Prisma `DateTime`); the UI formats them with the authenticated user's IANA time zone from Feature 6. Date-only task fields are deferred to Feature 15.
- **Detail route:** new frontend route `/app/projects/:projectId/tasks/:taskId`, keeping the existing `?workspaceId=` deep-link convention used by `project-detail-page.tsx`; the tenant is still authorized server-side.
- **No optimistic task store:** task detail and edits use TanStack Query like the rest of the app; no second client data store.
- **Guest write restriction (currently read-only)** is the conservative default; see unresolved Q1.
- **Status-change activity** is recorded by Feature 22, not F14; see refinement 5.

## Unresolved questions (non-blocking; do not implement without a decision)

- **Q1 — Guest project write access:** should a workspace `GUEST` explicitly granted project `CONTRIBUTOR` be allowed to create/edit tasks? Current plan: no (read-only by default, refinement 3). Overriding this needs an approved change because it touches the Feature 11 permission model.
- **Q2 — Project overview task counts:** should F14 wire `getProjectOverview.taskSummary` to real counts now, or defer to Feature 16? Current plan: defer (refinement 9). Deferral keeps F14 inside its in-scope list; F12's placeholder remains honest (`available: false`).
- **Q3 — Description rendering:** F14 is plain text; Feature 20 may introduce a sanitized Markdown subset. No Markdown rendering is added here.
- **Q4 — Status deletion with tasks:** F14 activates the migration path. If a project has tasks in a status and no migration target is supplied, the request returns `409 WORKFLOW_STATUS_IN_USE` as F13 documented. This is not a new question, but confirm the message/code are acceptable.
- No blocking questions: the overview and F13 supply enough direction to design a safe slice with the refinements above.

## API endpoints (`/api/v1`)

All routes are nested under `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks` and require `requireAuth`. Each handler re-resolves the actor's active workspace membership via `getActiveMembership(workspaceId, userId)` (404 if absent), verifies `projectId` belongs to that workspace (404 otherwise), then enforces Feature 11 read access and the refinement-3 write policy. Success envelope `{ data: ... }`; errors `{ error: { code, message, requestId, details? } }`.

| Method | Path | Status | Response `data` | Notes |
|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` | 200 | `{ task: TaskDto }` | Requires project read access. Single bounded record; `taskId` must belong to the project (404 otherwise). Archived tasks are readable. |
| POST | `/workspaces/:workspaceId/projects/:projectId/tasks` | 201 | `{ task: TaskDto }` | Requires task write access. Body `{ title, description?, statusId? }`. Allocates key in a locked transaction; resolves default status; archived project guard applies. |
| PATCH | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` | 200 | `{ task: TaskDto }` | Requires task write access. Body `{ title?, description?, statusId? }`, at least one field. Archived task → `409 TASK_ARCHIVED`. |
| POST | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/archive` | 200 | `{ task: TaskDto }` | Requires task write access. Sets `archivedAt`; repeat call is a no-op returning the same state. Archived project guard applies. |
| POST | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/restore` | 200 | `{ task: TaskDto }` | Requires task write access. Clears `archivedAt`; repeat call is a no-op. Archived project guard applies. |

Error codes (sanitized): `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `VALIDATION_ERROR` 400, `WORKSPACE_NOT_FOUND` 404, `PROJECT_NOT_FOUND` 404, `TASK_NOT_FOUND` 404, `WORKFLOW_STATUS_NOT_FOUND` 404, `INVALID_STATUS` 400, `TASK_ARCHIVED` 409, `PROJECT_ARCHIVED` 409, `TASK_KEY_CONFLICT` 409. Reuse the global `/api/v1` rate limiter; no dedicated limiter (task CRUD is not in the overview's abuse-prone set).

DTO (defined in the new `apps/api/src/services/task.service.ts` and mirrored in `apps/web/src/types/task.ts`):

```ts
export interface TaskDto {
  id: string;
  workspaceId: string;
  projectId: string;
  key: string;
  title: string;
  description: string | null;
  statusId: string;
  status: { id: string; key: string; name: string; category: WorkflowStatusCategory; color: string | null };
  createdBy: { id: string; displayName: string };
  archivedAt: string | null; // serialized ISO or null
  createdAt: string;
  updatedAt: string;
}
```

Notes: `status` is a nested safe projection (id/key/name/category/color) so the UI can render the column badge without a second request; it is not a raw Prisma `ProjectWorkflowStatus`. No assignee/priority/label/date fields exist yet — Features 15/16 add them as optional additions rather than breaking changes.

## Zod schemas

New file `apps/api/src/schemas/task.schemas.ts`, used through the existing `validate({ params, query, body })` middleware (`apps/api/src/middleware/validate.ts`):

```ts
export const taskParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  taskId: z.string().min(1).max(64),
});

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  statusId: z.string().min(1).max(64).optional(),
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    statusId: z.string().min(1).max(64).optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'At least one task field is required',
  });
```

- `projectIdParamSchema` (existing, F10) is reused for POST on the collection route.
- `taskParamSchema` is used for GET/PATCH/archive/restore.
- `statusId` is only a candidate reference; it is validated against the task's project and `isActive` in the service. It is never trusted as a label or cross-project identifier.
- `workspaceId`, `projectId`, `createdByUserId`, `key`, `archivedAt`, `id`, and timestamps are not accepted from any body.
- No new environment variables and no external-payload/webhook schemas.

## Authentication and authorization

### Auth middleware

Unchanged from F10–F13: `requireAuth` verifies the bearer JWT and the server-side session on every request and sets `req.auth = { userId, sessionId }`. Roles, membership, and project access are always read from MySQL, never from JWT claims.

### Resource-level authorization

1. `getActiveMembership(workspaceId, req.auth.userId)` — 404 `WORKSPACE_NOT_FOUND` when there is no active membership; immediate revocation applies (F8).
2. Verify `projectId` belongs to `workspaceId` via the existing `getProjectRow`-style lookup — 404 `PROJECT_NOT_FOUND` otherwise.
3. Resolve project access as in F13's `resolveProjectAccess`: active `ProjectMembership` row, creator-without-row fallback (`isCreatorWithoutRow`), and workspace role.
4. Read: `canReadProjectAccess(...)` — non-readers get uniform 404 `PROJECT_NOT_FOUND` (no enumeration, including private projects).
5. Write: new pure helper `canWriteTaskAccess(workspaceRole, projectRole, isCreatorWithoutRow)` in `apps/api/src/policies/workspace.policy.ts` — returns true for workspace `OWNER`/`ADMIN`, for active `projectRole` of `MANAGER`/`CONTRIBUTOR` when the workspace role is not `GUEST`, and for `isCreatorWithoutRow`. `VIEWER` and `GUEST` return false. Denial → 403 `FORBIDDEN`.
6. Archived project: all five endpoints return `409 PROJECT_ARCHIVED` when the project is archived (consistent with F13). Archived tasks are still readable.
7. Archived task guard: `PATCH` on a task with `archivedAt != null` returns `409 TASK_ARCHIVED` even for writers; archive/restore actions are the only way to change that state.
8. Status ownership: `statusId` must resolve to a `ProjectWorkflowStatus` row with the same `projectId` and `isActive = true`; otherwise 404/400 as specified.

### Trusted server-derived fields

`workspaceId` comes from the authorized project row (not the submitted body); `projectId` and `taskId` from validated URL params; `actorUserId` from `req.auth.userId`; `key` from the locked per-project counter; `createdByUserId` from the actor; `statusId` from a validated same-project active status (or the documented default selector); `archivedAt`, `id`, `createdAt`, `updatedAt` are server-managed. Body data is parsed by Zod and explicitly mapped into Prisma `data`; no `req.body` spread.

### Permission matrix

| Capability | Workspace OWNER/ADMIN | Project MANAGER (non-guest) | Project CONTRIBUTOR (non-guest) | Project VIEWER | Implicit workspace MEMBER (WORKSPACE project) | Workspace GUEST |
|---|---|---|---|---|---|---|
| View task detail | ✓ (override) | ✓ | ✓ | ✓ | ✓ | only with explicit project access |
| Create/edit/archive/restore task | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ (Q1) |

### Mass-assignment protection

Controllers pass only validated params/body plus `req.auth.userId` to the service. Services construct explicit Prisma `data` objects with allowlisted fields. No client-supplied workspace, creator, key, status label, timestamp, or archived state is ever persisted.

## Prisma models, relations, constraints, indexes

Add to `apps/api/prisma/schema.prisma`:

```prisma
model Task {
  id              String    @id @default(cuid())
  workspaceId     String    @map("workspace_id")
  projectId       String    @map("project_id")
  key             String    @db.VarChar(32)
  title           String    @db.VarChar(200)
  description     String?   @db.VarChar(5000)
  statusId        String    @map("status_id")
  createdByUserId String    @map("created_by_user_id")
  archivedAt      DateTime? @map("archived_at")
  createdAt       DateTime  @default(now()) @map("created_at")
  updatedAt       DateTime  @updatedAt @map("updated_at")

  workspace Workspace            @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project   Project               @relation(fields: [projectId, workspaceId], references: [id, workspaceId], onDelete: Cascade)
  status    ProjectWorkflowStatus @relation(fields: [statusId], references: [id], onDelete: Restrict)
  createdBy User                  @relation(fields: [createdByUserId], references: [id], onDelete: Restrict)

  @@unique([projectId, key])
  @@index([projectId, statusId])
  @@index([projectId, archivedAt, createdAt, id])
  @@map("tasks")
}
```

Changes to existing models (all additive):
- `Project`: add `taskCounter Int @default(0) @map("task_counter")`, back-relation `tasks Task[]`, and `@@unique([id, workspaceId])` as the composite-FK target (refinement 2).
- `Workspace`: add back-relation `tasks Task[]`.
- `User`: add back-relation `createdTasks Task[]`.
- `ProjectWorkflowStatus`: add back-relation `tasks Task[]` (already has `project`).

Constraints/deletion semantics:
- `@@unique([projectId, key])` enforces the per-project key invariant at the database level and is the concurrency backstop.
- Composite FK `(projectId, workspaceId) → Project(id, workspaceId)` prevents a task from claiming a workspace inconsistent with its project. The extra unique key on `Project` exists solely to make this relation legal; verify it is not redundant with an existing index in the generated SQL.
- `status onDelete: Restrict` prevents deleting a workflow status that still has tasks (the F13/F14 migration contract's DB backstop). `createdBy onDelete: Restrict` preserves authorship; Feature 40 will define the controlled behavior for deleting a user with authored tasks.
- No `deletedAt`; `archivedAt` models the reversible archive lifecycle, consistent with Feature 10. No physical DELETE endpoint for tasks.
- Indexes: `(projectId, statusId)` serves board/status filtering (F17); `(projectId, archivedAt, createdAt, id)` serves bounded active-task lists with stable ordering (F16). No speculative indexes.

Migration: additive-only. Proposed directory `apps/api/prisma/migrations/20261203000000_task_core_lifecycle/`. Generate SQL with `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, review the composite FK and unique index, then apply with `pnpm db:deploy` + `pnpm db:migrate:test`, regenerate with `pnpm db:generate`, and verify `pnpm db:status` / `pnpm db:status:test`. Never edit an applied migration. No data rewrite or destructive operation.

## Query shape, selected fields, pagination, transaction/concurrency concerns, scale risks

- **Detail read:** one `prisma.task.findFirst({ where: { id: taskId, projectId }, select: { ...explicit fields, status: { select: ... }, createdBy: { select: { id, displayName } } } })`. No per-row queries, no N+1, no unbounded `findMany`.
- **Create transaction:** (a) row-lock project with `tx.$queryRaw\`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE\``; (b) read `key` and `taskCounter`; (c) `tx.project.update` increment counter; (d) resolve/validate the status row inside the same transaction; (e) `tx.task.create` with the generated key. On `P2002` for `(projectId, key)`, retry the whole transaction up to 3 times, then `409 TASK_KEY_CONFLICT`. The row lock makes the normal path collision-free; the unique constraint is defense in depth.
- **Update:** verify task by `(id, projectId)` (404 if absent); check `archivedAt` guard; if `statusId` supplied, validate same-project + active; `updateMany` with `where: { id, projectId, archivedAt: null }` so a concurrent archive cannot be overwritten; if count is 0, re-read to distinguish 404 vs `TASK_ARCHIVED` (the same `resolveEmptyUpdate` pattern used in `project.service.ts`).
- **Archive/restore:** conditional `updateMany` keyed on current `archivedAt` state; re-read and return the DTO. Idempotent in effect; no duplicate rows.
- **Status deletion interaction (F13 contract):** inside the existing `deleteWorkflowStatus` transaction, when tasks reference the status: with a valid `migrateToStatusId`, `tx.task.updateMany({ where: { projectId, statusId }, data: { statusId: target.id } })` before deleting the status; without a target, `tx.task.count({ where: { statusId } })` and reject `409 WORKFLOW_STATUS_IN_USE` if > 0. Minimum-status protection stays inside that transaction.
- **Pagination:** none in F14 (detail-only reads). Feature 16 will add bounded, allowlisted pagination using `(projectId, archivedAt, createdAt, id)`. No unbounded endpoint is introduced here.
- **Scale risks:** key allocation serializes creates per project via the row lock — acceptable for portfolio scale and justified by the uniqueness requirement; document it rather than claiming high write throughput. Reads are single-record and indexed. No analytics aggregation is added.

## Service/repository decision

- **Service — needed, new file:** `apps/api/src/services/task.service.ts` owns access resolution reused by five endpoints, the locked key allocation with retry, initial/default status resolution, update guards, archive/restore, and explicit DTO mapping. The concurrency and invariant logic is substantial and would be unsafe duplicated in controllers.
- **Policy — extend existing:** add the pure helper `canWriteTaskAccess(...)` to `apps/api/src/policies/workspace.policy.ts`, alongside `canReadProjectAccess`/`canManageProjectAccess`, so the matrix stays DB-free and unit-testable. No new policy class or role system.
- **Repository — not needed:** queries are short single-record reads/writes with no complex joins or reused aggregations. A repository interface/implementation would add ceremony without a demonstrated benefit (AGENTS.md §3). Revisit only if Feature 16/34 produces genuinely reused complex queries.
- **Controller — thin:** new `apps/api/src/controllers/task.controller.ts` (validate params/body, call service, shape `{ data }`), new `apps/api/src/routes/tasks.routes.ts` with `mergeParams: true`, mounted in `apps/api/src/routes/index.ts` at `/workspaces/:workspaceId/projects/:projectId/tasks` (before the broader `/workspaces/:workspaceId/projects` mount, matching F13 ordering).
- **Cross-feature edit:** `apps/api/src/services/workflow-status.service.ts` — activate the documented task branch in `deleteWorkflowStatus`; no other F13 service changes.

## React routes/pages/components, API client, server-state/cache behavior, forms, shared types, UI states

- Routes: new detail route `/app/projects/:projectId/tasks/:taskId` registered in the existing React Router configuration that already declares `/app/projects/:projectId`; preserve the `?workspaceId=` deep-link convention from `project-detail-page.tsx`.
- Entry points: a "New task" button on the project detail page (`apps/web/src/pages/project-detail-page.tsx`), gated by `access.canManageProject` / the write policy; and a task detail link target from the future board/list. Do not add a global route or duplicate the project page.
- New components under `apps/web/src/components/tasks/`:
  - `task-detail.tsx` — key, title, description, status badge, creator, timestamps; read-only banner when archived; reserved labeled sections for comments/activity/attachments ("available in a later release").
  - `task-form.tsx` — create/edit dialog with title, description, and status select; the status list comes from `['workflow-statuses', workspaceId, projectId]` already populated by F13; preselect first active `TODO`.
  - `task-status-control.tsx` — accessible select for changing status from detail (the keyboard-accessible way to change status; board DnD is Feature 18).
  - Reuse existing primitives (`Dialog`, `Button`, `Badge`, `Skeleton`, `Toast`, `Select`/`Field`, `LoadingState`, `ErrorState`). No second component system.
- API client: new `apps/web/src/features/projects/task-api.ts` with `getTask`, `createTask`, `updateTask`, `archiveTask`, `restoreTask`, mirroring `workflow-status-api.ts` and using the shared `apiRequest`.
- Shared types: new `apps/web/src/types/task.ts` with `Task`, `TaskDto`, `CreateTaskInput`, `UpdateTaskInput` (string timestamps), plus a re-export/import of `WorkflowStatusCategory` from `types/project.ts`. Avoid importing server code into the browser.
- Server state (TanStack Query): detail key `['task', workspaceId, projectId, taskId]`; create/archive/restore invalidate `['task', ...]`, `['project-overview', workspaceId, projectId]`, and the project key on success (matching `project-detail-page.tsx` conventions); status edits invalidate the task key. The workspace switch already clears the cache. No hand-rolled fetch-in-effect and no second client store.
- Forms: accessible labels, field-level API `details` errors, pending/disabled submit with a double-submit guard, success/error toasts, and a confirmation for archive. `title`/`description` rendered as text (React escapes) — no HTML injection.
- States: loading skeleton, 404 not-found panel with back link, error banner with retry, 403 permission-denied/hidden edit controls, archived read-only banner, empty description placeholder. Responsive single-column detail that stacks on narrow widths; visible focus and semantic headings.
- Accessibility: status select is keyboard operable; color/status conveyed by text and badge, not color alone; archive confirmation is keyboard accessible.

## Socket.IO events/auth/rooms/after-commit behavior

No new events in F14. This feature defines the task records that later realtime features publish:

- Feature 26 must emit task-created/updated/archived only after the database transaction commits, with minimal identifiers; clients refetch `['task', ...]` and board/list keys.
- No socket room joins, client-to-server events, or payload schemas are added here; connection auth/rooms remain Feature 25's contract.
- No transactional outbox is introduced: task writes are synchronous and fully committed in one transaction; side effects (activity/notifications) belong to Features 22/28/29.

## S3 / BullMQ / Redis

Not needed. No file storage, background jobs, or queue infrastructure is introduced. The row lock uses the existing MariaDB connection; no new service is required.

## Cross-feature contracts activated in F14

1. **Status deletion with tasks (F13 refinement 6/7):** activate the `tx.task` branch in `workflow-status.service.ts` — migrate to a validated same-project active target in the same transaction, or reject `409 WORKFLOW_STATUS_IN_USE` when tasks exist and no target is given.
2. **Default initial status (F13 assumption):** first active `TODO` status by `position` when `statusId` is omitted.
3. **Category changes (F13 assumption):** a status `category` change does not mutate tasks; future analytics derives "done" from the current status row at read time. No F14 schema change.
4. **F12 placeholder:** `taskSummary.available` stays `false` in F14 (refinement 9).

## Test matrix

Backend integration tests (Supertest + isolated real `taskforge_test` MariaDB, following `apps/api/tests/workflow-statuses.test.ts` and `projects.test.ts`): new file `apps/api/tests/tasks.test.ts`, plus a small update to `apps/api/tests/workflow-statuses.test.ts` for the activated deletion contract.

| ID | Case | Expected |
|---|---|---|
| T1 | Create then GET task detail | 201 then 200; key format `${project.key}-1`, correct title/description/status/creator/timestamps; DTO exact. |
| T2 | Create N tasks sequentially → keys increase monotonically | Keys `ALPHA-1..N`; no duplicates; `Project.taskCounter` equals N. |
| T3 | Concurrent creates (parallel POSTs) in one project | All succeed (or bounded retry); keys are unique; count matches successful creates. |
| T4 | Create omits `statusId` | Status is first active `TODO` by position (F13 default set → `BACKLOG`/`TODO` first). |
| T5 | Create with a valid same-project active `statusId` | Task uses that status; nested status DTO has id/key/name/category/color. |
| T6 | Update title/description/status by authorized manager/contributor | 200; persisted; `updatedAt` changes; key/creator/workspace unchanged. |
| T7 | Update with empty body / oversized title / oversized description | 400 `VALIDATION_ERROR` with field details; no row change. |
| T8 | Update with `description: null` | 200; description becomes null. |
| T9 | Create/update with unknown, foreign-project, or inactive `statusId` | 404 `WORKFLOW_STATUS_NOT_FOUND` / 400 `INVALID_STATUS`; no task references a foreign/inactive status. |
| T10 | Missing title / blank title | 400 `VALIDATION_ERROR`. |
| T11 | `workspaceId`, `projectId`, `createdByUserId`, `key`, `archivedAt` submitted in body | Ignored/stripped by Zod; server-derived values win. |
| T12 | `PATCH` an archived task | 409 `TASK_ARCHIVED`; no change. |
| T13 | Non-member on PRIVATE project and guest without project access cannot create | 404 `PROJECT_NOT_FOUND` (read gate) / 403 as appropriate; no task created. |
| T14 | VIEWER and non-member workspace MEMBER attempt create/update/archive | 403 `FORBIDDEN`. |
| T15 | GET/PATCH with a `taskId` from another project (same workspace) | 404 `TASK_NOT_FOUND`; no data leak. |
| T16 | Guessed workspace/project IDs, replayed cross-workspace request | 404 `WORKSPACE_NOT_FOUND`/`PROJECT_NOT_FOUND`; no cross-tenant data. |
| T17 | Archive → read shows read-only state; repeat archive is idempotent | 200; `archivedAt` set; second call unchanged. |
| T18 | Restore archived task → edit succeeds | 200; `archivedAt` null; `PATCH` now 200. |
| T19 | Unauthenticated on all new endpoints | 401 `UNAUTHENTICATED`. |
| T20 | Response DTO inspection | No password hashes, tokens, session fields, or raw Prisma records. |
| T21 | Delete workflow status with tasks and no `migrateToStatusId` | 409 `WORKFLOW_STATUS_IN_USE`; status and tasks intact. |
| T22 | Delete workflow status with tasks + valid same-project active target | Tasks reassigned to target in one transaction; status deleted; no orphaned task. |
| T23 | Archived project: create/update/archive/restore | 409 `PROJECT_ARCHIVED`; GET still 200. |

Frontend tests (Vitest + Testing Library, jsdom): new `apps/web/tests/task-detail.test.tsx` and `apps/web/tests/task-form.test.tsx`; update `apps/web/tests/project-api.test.ts` for the new client calls. Cover create/edit validation and field errors, status picker defaults, double-submit guard, read-only rendering for viewers, archived banner, loading/404/error states, archive confirmation, and query invalidation after mutations.

E2E: a critical Playwright journey (`create task → view detail → edit title/status → archive → restore`) may be added under `apps/web/e2e/`; currently blocked locally by missing browser binaries (see `memory.md`, F13 handoff).

## Security/performance risks

- Tenant isolation: every task route resolves workspace membership + project-by-`(id, workspaceId)` + task-by-`(id, projectId)`; all reads/writes are project-scoped. Tests T13–T16.
- Private-project enumeration: uniform 404 for wrong workspace, unknown project, unknown task, and non-reader; no counts or titles leak. Tests T13/T15/T16.
- Authorization: write policy is server-side and DB-free in `workspace.policy.ts`; UI hiding is not enforcement. Tests T13/T14.
- Mass assignment / trusted fields: explicit DTO mapping; no `req.body` spread; workspace/creator/key/timestamps server-derived. Test T11.
- Key concurrency: row lock + unique constraint + bounded retry; no duplicate keys under parallel creates. Tests T2/T3.
- Status ownership: status must belong to the same project and be active; no cross-project status references. Test T9.
- Archived integrity: conditional `updateMany` guards prevent a stale PATCH from overwriting a concurrent archive. Tests T12/T17/T18/T23.
- Deletion safety: `onDelete: Restrict` on status + service migration contract; no orphaned tasks. Tests T21/T22.
- Query bounds: single-record reads only; no unbounded `findMany`; F16 adds pagination. Documented.
- Content safety: plain-text rendering only; no `dangerouslySetInnerHTML`; Zod limits bound stored content. Test T7/T10.
- Response leakage: explicit DTOs; no password/session/token fields. Test T20.
- Logs: existing Pino redaction of authorization/cookies/tokens/passwords remains; no task content or secrets logged.
- Rollout: additive-only migration with a composite FK and redundant project unique key — review generated SQL before deploy; regenerate the Prisma client before typecheck/build. Older clients simply do not show the new task UI. No data rewrite.

## Implementation sequence

1. Prisma: add `Task` model, `Project.taskCounter` + `@@unique([id, workspaceId])` + `tasks` back-relation, back-relations on `Workspace`/`User`/`ProjectWorkflowStatus`, unique key and indexes. Generate and review migration SQL (especially the composite FK).
2. Apply migration to dev/test DBs (`db:deploy`, `db:migrate:test`), regenerate client (`db:generate`), verify `db:status` / `db:status:test`.
3. Zod schemas in new `apps/api/src/schemas/task.schemas.ts`.
4. Pure policy helper `canWriteTaskAccess` in `apps/api/src/policies/workspace.policy.ts`.
5. Service `apps/api/src/services/task.service.ts`: access resolution, locked key allocation + retry, default/validated status, DTO mapping, create/read/update/archive/restore with guards.
6. Activate the task branch in `apps/api/src/services/workflow-status.service.ts` `deleteWorkflowStatus` (migration/reject-with-tasks).
7. Controller `apps/api/src/controllers/task.controller.ts` + route `apps/api/src/routes/tasks.routes.ts`; mount in `apps/api/src/routes/index.ts` before the broader projects mount.
8. Frontend: types (`types/task.ts`), API client (`features/projects/task-api.ts`), detail page route, task form, status control, "New task" entry point on the project detail page, query invalidation and all UI states.
9. Backend + frontend tests (including the F13 deletion-contract regression).
10. Run checks, inspect final diff, report; **no commit, push, or migration against shared data without explicit approval**.

## Actual verification commands (repository)

- `pnpm test` (API + web)
- `pnpm --filter @taskforge/api exec vitest run tests/tasks.test.ts tests/workflow-statuses.test.ts`
- `pnpm --filter @taskforge/web exec vitest run tests/task-detail.test.tsx tests/task-form.test.tsx tests/project-api.test.ts`
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`
- `pnpm db:status`, `pnpm db:status:test`
- Migration: `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, then `pnpm db:deploy`, `pnpm db:migrate:test`, `pnpm db:generate`
- Optional E2E: `pnpm test:e2e` (currently blocked locally by missing Playwright browser binaries)

## Known blockers/unverified items carried into implementation

- Nothing in this spec has been executed; the commands above are available in the repository, not results.
- Playwright browser binaries are unavailable locally, so E2E cannot be run until installed.
- The composite FK `(projectId, workspaceId) → Project(id, workspaceId)` and the redundant `@@unique([id, workspaceId])` must be verified in the generated migration SQL; Prisma/MariaDB adapter behavior is the main technical risk.
- Status-change activity recording is deferred to Feature 22; this spec does not create a history table.
- `getProjectOverview.taskSummary` remains a placeholder (Q2); no dashboard metrics are wired in F14.
- Guest write access (Q1) remains denied by default pending an approved decision.

---

Spec written; implementation requires explicit user approval via a later `/develop` request. STOP.
