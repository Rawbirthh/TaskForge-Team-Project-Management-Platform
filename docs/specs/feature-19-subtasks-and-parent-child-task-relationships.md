# Feature 19 — Subtasks and parent-child task relationships

Spec status: Approved and implemented (2026-12-06). User explicitly approved implementation in chat; this file remains the Feature 19 source of truth.

## Overview alignment

- Feature number/title: Feature 19 — Subtasks and parent-child task relationships.
- Dependencies: Feature 14, Feature 11.
  - Dependency status: **met**.
  - Evidence: Feature 14 is committed as `b6a4fc0` (`Task` model/routes/service/schemas/controller, task create/read/update/archive/restore, server-generated task keys, project/workspace-scoped access). Feature 11 is committed as `c1f14c3` (project membership/visibility and `resolveProjectAccess` / `canReadProjectAccess` / `canWriteTaskAccess`). `memory.md` records Features 11 and 14 as implemented+verified; Feature 18 (`72c595d`, HEAD at spec time) is the latest committed task feature on top of F14/F17.
  - Repository evidence inspected: `apps/api/prisma/schema.prisma` (`Task` has no `parentTaskId`; has `@@unique([id, projectId])`, `archivedAt`, `statusId`, project/workspace FKs), `apps/api/src/services/task.service.ts` (`createTask`/`updateTask`/`getTask`/`listTasks`/`moveTask`/archive-restore, `taskSelect`, `taskListItemSelect`, `toDto`/`toBaseDto`, `assertWriteAccess`), `apps/api/src/controllers/task.controller.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/schemas/task.schemas.ts`, `apps/api/src/services/project-access.ts`, `apps/api/src/policies/workspace.policy.ts`, `apps/api/tests/tasks.test.ts`, `apps/web/src/types/task.ts`, `apps/web/src/features/projects/task-api.ts`, `apps/web/src/pages/task-detail-page.tsx`, `apps/web/src/components/tasks/task-detail.tsx`, `apps/web/src/components/tasks/task-form.tsx`, `docs/specs/feature-14-task-creation-editing-viewing-and-archiving.md`, `docs/specs/feature-18-drag-and-drop-task-movement-and-ordering.md`.
- In scope honored: add a parent task reference within the same project; create, view, edit, complete, and archive subtasks; show subtask progress on the parent task; display parent/child navigation and a bounded subtask list; define and enforce initial hierarchy depth (one parent level).
- Out of scope honored: epic/story hierarchy, arbitrary nested levels, task dependencies (Feature 36), automatic roll-up of parent status, comments/attachments/activity/notifications/realtime, cross-project task moves, bulk subtask operations, new packages, S3/Redis/BullMQ/Socket.IO.
- Dependency contracts reused: F14 owns task lifecycle, task key generation, archive/restore, status changes, and project-scoped task routes; F11/F14 access helpers (`resolveProjectAccess`, `canReadProjectAccess`, `canWriteTaskAccess`) remain authoritative. Feature 19 extends the existing task domain; it does not create a second task lifecycle or a separate subtask table.

### Overview acceptance criteria → test matrix

| Overview acceptance criterion | Covered by |
|---|---|
| Authorized users can create and manage subtasks. | API create subtask (with `parentTaskId`) success; subtask is a normal task editable/archivable/restorable/movable via existing endpoints; UI create-subtask form on parent detail + subtask list rendering; manual browser smoke. |
| Cross-project parent IDs and cycles are rejected. | API tests: parent from another project/workspace -> 404/not found (scoped lookup), self-parent impossible on create / defensive guard, parent that is itself a subtask rejected (depth 1), task that already has subtasks cannot be used as a subtask target (reparenting not supported, create-only parent link). |
| Parent task shows an accurate completed/total subtask count. | API/service tests for progress counts: excludes archived subtasks, counts only direct children, `completed` = non-archived direct children whose status category is `DONE`; UI progress summary on parent detail. |
| Archiving a parent does not silently delete children or break historical references. | API test: archive parent succeeds; children remain present, still queryable by direct ID/list, keep `parentTaskId` reference, and are not archived/deleted; UI shows archived-parent context on child navigation. |

### Overview rule refinements (documented before implementation)

1. **Hierarchy depth (overview recommends one parent level)** — enforce exactly one level. A task may have a nullable `parentTaskId`; a task referenced as a parent must itself have `parentTaskId = null`. Creating a subtask under a task that already has a parent is rejected (`400 VALIDATION_ERROR` / domain error code `INVALID_PARENT_TASK`, message explains one-level limit). This makes cycles impossible for create-only parent links; service still rejects `parentTaskId === created target` defensively where applicable.
2. **Parent/child same project/workspace (overview rule)** — `parentTaskId` is resolved by `findFirst({ where: { id: parentTaskId, projectId } })` inside the project-scoped service/transaction. A parent in another project/workspace is treated as not found (`404 TASK_NOT_FOUND` for the parent lookup context, or a dedicated `PARENT_TASK_NOT_FOUND` 404; implementation should use a clear code and not leak cross-project existence). The child always uses the route's authorized `projectId`/derived `workspaceId`; client-supplied workspace/project on body is never trusted.
3. **Parent archival/deletion behavior (overview requires explicit)** — archiving a parent does **not** cascade to subtasks and does **not** delete them. Subtasks keep their `parentTaskId` and remain normal tasks (view/edit/move/archive/restore according to normal rules). Creating a new subtask under an archived parent is rejected (`409 PARENT_TASK_ARCHIVED`) because the parent is read-only context. Restoring a parent does not change children. Physical task deletion is not supported by the product; DB FK uses `onDelete: Restrict` to prevent accidental hard-delete of a parent row with children.
4. **Progress count rule (overview: exclude archived subtasks or follow documented rule)** — progress counts only direct, non-archived subtasks (`archivedAt IS NULL`, `parentTaskId = parent.id`, same `projectId`). `total` = number of those subtasks. `completed` = number of those subtasks whose current workflow status category is `DONE`. Archived subtasks are excluded from both numerator and denominator. This is a read-model count, not a stored denormalized counter.
5. **"Complete" meaning** — TaskForge has no boolean completion field; completion is represented by workflow status category (`DONE`) and/or archive. Feature 19 does not add a completion flag. "Complete subtasks" means users can move/edit a subtask to a DONE-category status through existing task status controls/endpoints, subject to normal validation.
6. **Subtask visibility in existing views** — subtasks remain normal Task rows and continue to appear in existing task list and Kanban board queries when they match existing filters/scope. Feature 19 does not add a new list/board "hide subtasks" filter (out of scope). The task detail page provides the dedicated bounded subtask list and parent/child navigation.
7. **No reparenting** — `parentTaskId` is set only at task creation. `PATCH /tasks/:taskId` does not accept `parentTaskId`, preventing reparenting/cycle complexity. Moving a task that has subtasks is allowed as a normal task move (its children stay linked by `parentTaskId`).
8. **Subtask creation surface** — reuse existing `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks` with optional `parentTaskId`. No separate "subtask" resource type is introduced. This keeps one task-creation authorization/validation path.

## Goal

Let authorized project users break a task into smaller same-project subtasks, navigate parent/child relationships, and see accurate subtask progress without introducing a second task model or weakening tenant/project authorization.

## Non-goals

- Reparenting existing tasks, converting tasks to subtasks after creation, or multi-parent links.
- Arbitrary nested subtask trees (only one level).
- Task dependencies/blockers (Feature 36), recurring tasks, templates/checklists, comments, attachments, activity history, watchers, notifications, realtime events.
- Automatic parent status roll-up when all subtasks are done.
- Bulk subtask creation/editing, drag-and-drop subtask ordering, or separate subtask board.
- New packages, env vars, background jobs, S3, Redis, or Socket.IO.

## User flows

1. **Create subtask from parent task**: an authorized project writer opens a parent task detail page and uses "Add subtask". The form submits `POST /tasks` with `parentTaskId=<parentTaskId>` and normal task fields (title required; description/status/metadata optional as today). Server validates parent is in same project, not archived, not itself a subtask, and user has write access. Success creates a normal child task and refreshes task detail/subtask list caches.
2. **View parent progress and subtasks**: any user who can read the project opens a parent task detail page. The page shows progress (`completed/total` non-archived direct subtasks) and a bounded paginated subtask list with key/title/status/priority/assignee/archived indicator and links to subtask detail.
3. **Navigate child to parent**: opening a subtask detail page shows a parent link (key/title) back to the parent task detail route. Parent summary is scoped to the same authorized project.
4. **Manage subtask**: subtasks use existing task detail controls (edit, status change, move on board, archive, restore) subject to existing permissions/archive rules. No special-case lifecycle.
5. **Archive parent**: archiving a parent task keeps children intact. Parent detail remains readable (archived/read-only state) and still shows subtask list/progress for authorized readers; children still link back to parent.
6. **Invalid relationship attempt**: attempting cross-project parent, subtask-as-parent, archived parent, or parentId on a task that would violate depth rules returns a clear 4xx error; no data mutation.

## Assumptions

- Subtask progress is computed on read (count query) rather than stored. This is simple and correct for portfolio scale; no denormalized counters.
- Subtask list default sort is `createdAt asc, id asc` (oldest first) for readable checklist-like progression; client may only page through it in F19.
- A subtask may itself appear on the Kanban board/list like any other task. This keeps existing views consistent and avoids hidden work; the parent detail is the dedicated relationship view.
- Task list item DTO will add `parentTaskId` (nullable) only; full parent summary/progress is included on task detail DTO and subtask-list responses where needed. This avoids widening list payloads unnecessarily.
- `DONE` category is the completion signal for progress. If a project has multiple DONE statuses, any DONE-category status counts as completed (consistent with existing workflow category model).
- No new audit/activity/notification/socket events are added in F19; those are owned by later features (F22/F26/F28).

## Acceptance criteria

- [ ] Authorized writers can create a subtask by providing `parentTaskId` for a parent task in the same authorized project.
- [ ] The created subtask is a normal task with server-generated key, normal status/metadata rules, and `parentTaskId` set.
- [ ] Creating a subtask with a missing/foreign-project/foreign-workspace parent returns 404 (no tenant leak).
- [ ] Creating a subtask under an archived parent returns 409 `PARENT_TASK_ARCHIVED`.
- [ ] Creating a subtask under a parent that is itself a subtask returns 400 `INVALID_PARENT_TASK` (depth 1 enforced).
- [ ] Self-parenting is rejected (defensive; impossible in normal create flow).
- [ ] `parentTaskId` cannot be changed via PATCH/update (no reparenting).
- [ ] Parent task detail includes `subtaskProgress` with accurate `total` and `completed` counts for direct non-archived subtasks.
- [ ] Progress excludes archived subtasks and counts DONE-category subtasks as completed.
- [ ] Task detail includes parent navigation data for subtasks (`parentTaskId` + parent summary) and a bounded subtask list for parent tasks.
- [ ] Subtask list endpoint is project/workspace scoped, requires read access, paginated/bounded, and returns only direct children of the requested parent task.
- [ ] Archiving a parent does not archive/delete/mutate children; children remain accessible and keep `parentTaskId`.
- [ ] Archiving/restoring/editing/moving a subtask works through existing task endpoints with normal authorization.
- [ ] Cross-project/cross-workspace task IDs cannot be used to read or create parent/child relationships.
- [ ] Private-project users without access cannot read parent/subtask relationships.
- [ ] UI shows parent link on subtask detail, subtask progress on parent detail, and create-subtask affordance only when user can write and task/project are editable.

## API design

All endpoints remain under `/api/v1`, workspace/project scoped, and require `requireAuth`. Existing task endpoints keep their contracts; fields are additive.

### Existing endpoints (additive changes)

| Method | Path | Change |
|---|---|---|
| POST | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks` | Accept optional `parentTaskId`. When present, validates parent relationship rules before create. |
| GET | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` | Response `data.task` adds `parentTaskId`, `parent`, `subtaskProgress`. |
| GET | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks` | List items add `parentTaskId` (nullable). No new filter required. |
| GET | `/api/v1/workspaces/:workspaceId/projects/:projectId/board` | Board items add `parentTaskId` (nullable) via shared base DTO. |
| PATCH | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` | No `parentTaskId` accepted; existing behavior unchanged. |
| POST | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/move` | Unchanged. |
| POST | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/archive` | Unchanged; no cascade to children. |
| POST | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/restore` | Unchanged. |

### New endpoint

| Method | Path | Purpose | Authz |
|---|---|---|---|
| GET | `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/subtasks` | Bounded paginated direct-subtask list for a parent task, plus progress summary | `requireAuth` + `resolveProjectAccess` read access (`canReadProjectAccess`) |

#### GET subtasks request

Params (Zod): `workspaceId`, `projectId`, `taskId` (same `taskParamSchema`).

Query (Zod `subtaskListQuerySchema`):

```ts
{
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  archived: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'),
}
```

Notes: bounded pagination required. No unbounded findMany. Sort is server-fixed to `createdAt asc, id asc` (stable, predictable). No search/filter expansion in F19.

#### GET subtasks response (200)

```json
{
  "data": {
    "parentTaskId": "task_123",
    "progress": { "total": 3, "completed": 1 },
    "items": [
      {
        "id": "task_456",
        "workspaceId": "ws_1",
        "projectId": "proj_1",
        "key": "TF-12",
        "title": "Child task",
        "statusId": "status_1",
        "status": { "id": "status_1", "key": "todo", "name": "To Do", "category": "TODO", "color": null },
        "createdBy": { "id": "user_1", "displayName": "Ada" },
        "assigneeId": null,
        "assignee": null,
        "priority": "MEDIUM",
        "startDate": null,
        "dueDate": null,
        "estimate": null,
        "labels": [],
        "parentTaskId": "task_123",
        "archivedAt": null,
        "createdAt": "2026-12-06T10:00:00.000Z",
        "updatedAt": "2026-12-06T10:00:00.000Z"
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 1
  }
}
```

`progress` is computed over direct non-archived subtasks for the whole parent (not just current page). `items.total` is the paginated total for the selected `archived` filter (consistent with existing list semantics). Both are documented to avoid ambiguity.

#### Error responses

- `400 VALIDATION_ERROR` — invalid params/query/body (including invalid `parentTaskId` format, invalid pagination).
- `400 INVALID_PARENT_TASK` — parent task is itself a subtask (depth limit) or other explicit parent-shape violation that is not a malformed field.
- `401 UNAUTHENTICATED` — missing/invalid auth.
- `403 FORBIDDEN` — authenticated but lacks project read/write access as required.
- `404 TASK_NOT_FOUND` — task/parent not found in authorized project scope (also used for cross-project parent IDs to avoid leak).
- `404 PROJECT_NOT_FOUND` / workspace/project access resolution errors as currently normalized.
- `409 PARENT_TASK_ARCHIVED` — cannot create subtask under archived parent.
- `409 TASK_ARCHIVED` — existing archived-task edit rule unchanged.
- `409 PROJECT_ARCHIVED` — existing project-archived rule unchanged.

## Zod schemas

### Extend `createTaskSchema`

```ts
parentTaskId: z.string().min(1).max(64).optional()
```

- Optional; omission means top-level task (backward compatible).
- No `null` needed (absence means no parent). If client sends `null`, schema may reject or normalize; prefer rejecting non-string to keep contract strict (implementation choice documented in code).

### Keep `updateTaskSchema` unchanged

- No `parentTaskId` field. Unknown/extra keys follow existing Zod object behavior used by the codebase; schema must not permit reparenting.

### New `subtaskListQuerySchema`

```ts
export const subtaskListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  archived: taskArchivedFilterSchema.default('ACTIVE'),
});
```

### Params

- Reuse existing `taskParamSchema` for `/tasks/:taskId/subtasks`.

### Env/config

- No environment variable changes.

## Authentication, authorization, and trust boundaries

- Every endpoint remains behind `requireAuth`.
- Actor identity comes only from verified session/auth middleware (`req.auth.userId`); never from body/query.
- Workspace/project access is resolved via existing `resolveProjectAccess(workspaceId, projectId, actorUserId)`.
- Read operations (`getTask`, subtask list): require `canReadProjectAccess`.
- Write operations (create subtask, edit/archive/restore/move existing subtask): require `canWriteTaskAccess` and project-not-archived checks via existing helpers.
- `workspaceId` and `projectId` come from route params and are validated by Zod; service scopes all task/parent lookups by `projectId` (and project access already binds project to workspace).
- `parentTaskId` is client-supplied untrusted input: validate as string ID, then resolve only within the authorized project. Never fetch parent globally by ID alone.
- No role/permission fields accepted in body. No mass assignment: create/update still map explicit parsed fields only.
- Private-project protection remains unchanged: users without project access get 403/404 per existing access policy; no existence leak for foreign-project parent IDs.

## Prisma / MySQL data model

### Task model change

Add to `Task`:

```prisma
parentTaskId String? @map("parent_task_id")
parentTask   Task?   @relation("TaskSubtasks", fields: [parentTaskId], references: [id], onDelete: Restrict)
subtasks     Task[]  @relation("TaskSubtasks")
```

Add index:

```prisma
@@index([projectId, parentTaskId, archivedAt, createdAt, id], map: "tasks_project_parent_archived_created_id_idx")
```

Rationale:
- `parentTaskId` nullable keeps existing top-level tasks valid.
- Self FK on `id` enforces parent existence.
- `onDelete: Restrict` prevents hard delete of a parent with children (app uses archive; physical delete is not exposed).
- Composite index supports bounded subtask list (`WHERE projectId=? AND parentTaskId=?` plus archived filter/order) without scanning project tasks.

### Constraints / integrity

- No DB-level "same project as parent" composite FK in this change (would require redundant parent project column). Same-project invariant is enforced in service transaction by project-scoped parent lookup before create.
- No DB-level depth constraint (MySQL/Prisma limitation for recursive rule). Depth 1 is enforced in service by rejecting parent rows where `parentTaskId !== null`.
- Existing `@@unique([projectId, key])` and `@@unique([id, projectId])` remain unchanged.
- Tenant isolation remains via existing project/workspace relations and project-scoped queries.

### Migration

- One Prisma migration adding nullable `parent_task_id` column, FK, and index.
- Migration is additive and backward compatible; existing rows get `NULL`.
- No data backfill required.
- Review generated SQL for FK name/index name and lock impact; expected low risk because nullable column add + index on existing table may still take metadata/lock time on large tables, but portfolio dataset is small. Document as low/medium operational note.

### Deletion/retention semantics

- No soft-delete field added (Task already uses `archivedAt` lifecycle; AGENTS rule: do not add `deletedAt` to entities whose lifecycle is already modeled).
- Parent archive does not cascade; children retain `parentTaskId`.
- Hard delete remains unsupported.

## Query shape, pagination, and performance

- `getTask`: extend existing select with `parentTaskId`, parent summary relation (`select { id, key, title, archivedAt }`), and subtask progress via separate count queries or a single grouped aggregate. Do not load full subtask rows for detail.
  - Progress query 1 (total non-archived): `count({ where: { projectId, parentTaskId: taskId, archivedAt: null } })`
  - Progress query 2 (completed non-archived DONE): `count({ where: { projectId, parentTaskId: taskId, archivedAt: null, status: { category: 'DONE' } } })`
  - These are two indexed count queries scoped by project+parentTaskId; acceptable. Can be combined later only if needed.
- Subtask list: `findMany` bounded by `take: limit` and `skip: (page-1)*limit`, `where: { projectId, parentTaskId: taskId, archivedAt... }`, `orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]`, select = list item select (no description).
- List total uses `count` with same where.
- `listTasks` / `getProjectBoard`: no new filters/joins required; only add `parentTaskId` to selected fields. Existing pagination/bounds remain unchanged.
- No N+1 per-row parent lookups in list/board; `parentTaskId` is a scalar column on the task row.
- No unbounded `findMany`.

## Service / repository decision

- **Service: extend existing `task.service.ts`**. Yes. Subtask rules are task-domain business rules (depth limit, archived-parent rule, same-project parent resolution, progress semantics) and belong with existing task create/read logic. No new service file needed.
- **Repository/query helper: no new repository layer**. Existing code uses Prisma directly in services; adding a repository abstraction would be unnecessary ceremony. Extract small local helpers inside `task.service.ts` only if they reduce duplication (e.g., `resolveParentTask`, `getSubtaskProgress`).
- **Controller/route: extend existing task controller/routes**. Add one controller method for subtask list; reuse existing create/get/update/archive/restore/move handlers.
- **No transaction for read-only subtask list/progress**. Create subtask remains inside existing create transaction (task key allocation already transactional) and should validate parent inside that transaction.

## React UI design

### Routes

- No new route. Reuse existing task detail route: `/app/projects/:projectId/tasks/:taskId?workspaceId=...`
- Parent/child navigation uses existing route with target task ID.

### Components/pages

- `apps/web/src/pages/task-detail-page.tsx` — fetch/render subtask section data (either from task detail payload + separate subtask list query, or separate query). Add query for subtasks when task is loaded.
- `apps/web/src/components/tasks/task-detail.tsx` — add:
  - parent link/banner when `task.parentTaskId` and `task.parent` exist ("Subtask of <key>: <title>" link).
  - subtask progress summary for the task (`completed/total`, simple text/progress bar only if trivial; keep simple).
  - bounded subtask list section with pagination/load more (or simple page controls) and "Add subtask" action.
  - empty state when no subtasks.
- New small component (recommended): `apps/web/src/components/tasks/task-subtasks-section.tsx` (or similar) to keep `task-detail.tsx` readable. It owns subtask list query + create-subtask dialog trigger.
- Reuse/extend `TaskForm` for subtask creation mode:
  - add optional `parentTaskId` prop and dialog title/submit label context ("Add subtask" / "Create subtask").
  - when `parentTaskId` is set, submit includes `parentTaskId`.
  - no status/metadata restrictions beyond existing behavior.

### API client / types

- `apps/web/src/types/task.ts`:
  - add `parentTaskId: string | null` to `Task` and `TaskListItem` base shape as appropriate.
  - add `parent: { id: string; key: string; title: string; archivedAt: string | null } | null`.
  - add `subtaskProgress: { total: number; completed: number }`.
  - add `CreateTaskInput.parentTaskId?: string`.
  - add `SubtaskListResponse` type.
- `apps/web/src/features/projects/task-api.ts`:
  - add `listSubtasks(workspaceId, projectId, taskId, { page, limit, archived })`.

### Server-state / cache

- TanStack Query keys:
  - task detail: existing `['task', workspaceId, projectId, taskId]`
  - subtasks: `['task-subtasks', workspaceId, projectId, taskId, { page, limit, archived }]`
- After create subtask / archive / restore / edit / move affecting subtasks: invalidate task detail for parent and child as needed, subtask list queries for parent, and existing task list/board queries (`invalidateTaskData` already covers broad task data; extend to also invalidate `task-subtasks` prefix for project/parent where practical).
- Keep server as source of truth; no client-only progress calculation except rendering returned counts.

### UI states

- Loading: skeleton/spinner for subtask section.
- Empty: "No subtasks yet" with add action when writable.
- Error: inline error with retry.
- Permission/read-only: hide/disable add-subtask when `!canWriteTasks(access)` or project archived or parent task archived.
- Archived parent: parent task remains visible (existing archived state) but add-subtask disabled.
- Archived subtasks: shown only when archived filter includes them (default ACTIVE); badge/label in list.

### Accessibility

- Add-subtask uses existing Dialog/Button patterns (focus trap, labels, keyboard).
- Parent/subtask links are real `<Link>` elements.
- Progress text is visible (`"1 of 3 subtasks completed"`) not color-only.
- Subtask list uses semantic list/table structure consistent with existing task list patterns; buttons/links have accessible names.

## Socket.IO / realtime / S3 / jobs

- No Socket.IO events in Feature 19.
- No S3/file storage changes.
- No BullMQ/Redis/background jobs.
- No new env vars.
- REST + committed MySQL remain source of truth.

## Test matrix

### API integration (Vitest + Supertest + real MySQL test DB)

- `tasks.test.ts` / new `subtasks.test.ts` (follow existing pattern):
  - create top-level task still works (regression, no `parentTaskId`).
  - create subtask success with valid parent in same project; response includes `parentTaskId`.
  - create subtask fails when parent not found in project (404) / cross-project parent ID (404, no leak).
  - create subtask fails for archived parent (409).
  - create subtask fails when parent is itself a subtask (400 depth rule).
  - cannot pass `parentTaskId` in PATCH (ignored/rejected per schema behavior; no reparenting).
  - get task detail includes `parent` summary and `subtaskProgress` for parent and subtask cases.
  - subtask list endpoint returns bounded direct children only; pagination works; archived filter works.
  - progress counts exclude archived subtasks and count DONE-category as completed.
  - archive parent does not archive/delete children.
  - archive/restore/edit/move subtask works via existing endpoints.
  - authz: unauthenticated 401; non-member/forbidden 403; private project non-member denied.
  - tenant isolation: user from workspace A cannot create/list/read subtasks in workspace B by guessed IDs.
  - validation: missing title, bad parentTaskId type, invalid page/limit.

### Frontend unit/component tests (Vitest + RTL where configured)

- task detail renders parent link for subtask.
- task detail renders progress summary and subtask list.
- add-subtask button hidden/disabled for read-only or archived parent/project.
- create subtask mutation calls API with `parentTaskId` and invalidates caches.
- subtask list empty/loading/error states.

### E2E (Playwright) — only if practical

- not required for this small feature if not already configured for task detail subtask flow; manual smoke acceptable.

### Regression

- existing task create/edit/list/board/move/archive/restore tests remain green.

## Security / performance / correctness risks

- **Tenant/cross-project leak**: parentTaskId from another project/workspace. Mitigation: project-scoped parent lookup, workspace/project access check before action, no global-by-ID fetch.
- **Hierarchy/cycle integrity**: depth > 1 or cycles. Mitigation: one-level rule enforced in service; no reparenting; self-reference guard.
- **Mass assignment**: client tries to set parent/owner/workspace via body. Mitigation: Zod picks explicit fields; PATCH omits `parentTaskId`.
- **Archived/read-only rules**: creating under archived parent or editing archived subtask. Mitigation: reuse existing project/task archived guards; explicit `PARENT_TASK_ARCHIVED`.
- **Unbounded subtask list**: mitigation: paginated endpoint with max limit 50.
- **N+1 / over-fetch**: mitigation: scalar `parentTaskId` in lists, separate bounded counts/selects, no full child rows in task detail.
- **Progress correctness**: archived subtasks or wrong completion definition. Mitigation: explicit rule (non-archived direct children, DONE category = completed), tests.
- **Schema migration risk**: additive nullable column + index/FK on `tasks`. Mitigation: review SQL, run on test DB first, no destructive change.

## Rollout / compatibility notes

- Additive DB migration (nullable `parent_task_id`); safe for existing data.
- Existing task API responses gain additive fields (`parentTaskId` and, on detail, `parent`/`subtaskProgress`); clients that ignore unknown fields remain compatible.
- No backfill, no env change, no feature flag.
- Deploy order: migration first (or with deploy) then API/web. API can tolerate column present before UI uses it.

## Implementation sequence (after approval)

1. Prisma schema: add `parentTaskId` self-relation + index; generate migration; review SQL; apply to dev/test DB.
2. Zod schemas: extend `createTaskSchema` with optional `parentTaskId`; add `subtaskListQuerySchema`.
3. Service: add parent resolution/validation helper, progress helper, subtask list query; extend `createTask` to accept/validate parent; extend task selects/DTOs.
4. Controller/routes: wire subtask list endpoint; keep existing handlers.
5. API tests for create/get/list/progress/authz/tenant isolation/archive behavior.
6. Web types/API client: add fields and `listSubtasks`.
7. Web UI: task detail parent link/progress/subtask list/create-subtask dialog; cache invalidation.
8. Web tests (component/unit) for key states.
9. Run verification commands; report exact outcomes.

## Verification commands (actual repo)

- `pnpm --filter @taskforge/api exec prisma migrate dev --name task_parent_subtasks --create-only` (generate SQL only; review before apply) or `prisma migrate diff` workflow per AGENTS/Feature 3 convention.
- `pnpm --filter @taskforge/api db:deploy` (apply dev DB migrations, after review)
- `pnpm --filter @taskforge/api db:migrate:test` (apply test DB)
- `pnpm --filter @taskforge/api exec prisma generate`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/tasks.test.ts tests/subtasks.test.ts`
- `pnpm --filter @taskforge/web exec vitest run tests/task-detail-page.test.tsx` (or actual matching test file)
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web test`
- `pnpm test:e2e` (only when relevant Playwright coverage is added/configured)

## Blockers / decisions needed before implementation

- None blocking. Non-blocking assumptions are documented above (read-computed progress, no reparenting, subtasks visible in list/board, DONE-category completion signal, subtask list sort `createdAt asc`).

## Safe implementation start (after explicit approval)

Start with the Prisma schema/migration and service/schema changes, then API tests, then web UI. Do not start Feature 20. Preserve unrelated working tree changes (none at spec time; `git status --short` was clean before this spec was written).
