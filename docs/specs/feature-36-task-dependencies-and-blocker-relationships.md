# Feature 36 - Task dependencies and blocker relationships

## 1. Overview alignment

- **Feature number / title:** Feature 36 - Task dependencies and blocker relationships (Phase 7 - Advanced project planning).
- **Product source:** `project-overview.md` Feature 36 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 11, 14, and 22.
- **Roadmap position:** Phase 7, after F35 project milestones/release targets (latest recorded commit `87c19e9` on `main`; `memory.md` still has stale "uncommitted" F35 handoff text but git is clean and commit exists). F37 recurring tasks follows separately and is not designed here.
- **Dependency status (evidence):**
  - **Feature 11 - Project membership and visibility controls:** SATISFIED. `memory.md` records F11 committed `c1f14c3`. Repo evidence: `apps/api/src/services/project-access.ts` (`resolveProjectAccess`, `assertProjectNotArchived`, `buildAccessibleProjectsWhere`), `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`, `canWriteTaskAccess`, `canManageProjectAccess`), `ProjectMembership` model in `apps/api/prisma/schema.prisma`.
  - **Feature 14 - Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` records F14 committed `b6a4fc0`. Repo evidence: `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/task.service.ts` (`createTask`/`getTask`/`listTasks`/`updateTask`/archive/restore), `apps/api/src/schemas/task.schemas.ts`, `Task` model.
  - **Feature 22 - Task activity history and change tracking:** SATISFIED. `memory.md` records F22 committed `a329281` (agent-verified). Repo evidence: `apps/api/src/services/task-activity.service.ts` (shared `recordTaskActivity`/`recordTaskActivities`, allowlisted metadata, paginated task/project activity reads), `TaskActivity`/`TaskActivityEventType` in Prisma schema, task activity route/controller/tests.
- **Dependency check result:** no blocker.

### In scope (this feature, per overview)
- Add dependency relationship types such as `BLOCKS` / `IS_BLOCKED_BY` with a single canonical stored relationship direction.
- List blockers and dependencies on task detail.
- Show a blocked indicator when an incomplete prerequisite exists.
- Prevent duplicate and self-referential dependency relationships.
- Provide a simple dependency graph/list view.

### Out of scope (per overview)
- Automatic scheduling, critical path calculation, cross-project dependencies, automatic status transitions, and advanced Gantt chart.

### Deferred / not added here
- Cross-project/workspace dependencies, dependency import/export, bulk dependency editing.
- Automatic task status/assignee/date changes when blockers change.
- Critical path, Gantt, timeline, or graph-layout visualization library.
- New Socket.IO event type for dependency changes (existing task/project realtime remains unchanged; dependency UI refreshes via API/query invalidation).
- New notifications, BullMQ jobs, S3 files, Redis usage, or audit-log feature work.
- Dependency editing from board cards/list rows (task detail is the v1 surface).

### Overview-rule refinements (documented before implementation)

1. **Canonical stored direction (explicit):** store one row per relationship as `type = BLOCKS` with canonical fields `blockerTaskId` (prerequisite) and `blockedTaskId` (dependent). The same row means "blocker blocks blocked" and "blocked is blocked by blocker". No inverse row is stored. API accepts a task-relative relation (`BLOCKED_BY` or `BLOCKING`) and normalizes to this canonical row.
2. **Blocked indicator / incomplete prerequisite (explicit):** a task is blocked when it has at least one blocker relation whose blocker task status category is not `DONE`. A blocker whose status category is `DONE` is satisfied (not blocking), including an archived DONE task. A blocker that is archived but not DONE remains blocking (conservative: archive is not completion). Blocked state is computed server-side from current status/category; no stored denormalized blocked flag.
3. **Archived/completed prerequisite rule (explicit):** completed prerequisite = workflow status category `DONE` (satisfies dependency). Archived prerequisite remains a valid historical relationship; it satisfies the dependency only when its status category is DONE. Removing/creating dependencies for archived tasks is disallowed by the normal archived-task mutation rule (see AuthZ/mutations).
4. **Mutation surface (explicit):** dependency create/remove is a task-relationship mutation. It requires task write access (`canWriteTaskAccess`) on the project, an authenticated workspace member with project access, and a non-archived project. The target task being mutated (`:taskId`) must not be archived (consistent with "Archived tasks are read-only except..." rule; dependency changes are not restore actions). The related task must belong to the same project/workspace and must exist; related archived tasks may be linked only if product later allows, but v1 rejects linking an archived related task with 409 `TASK_ARCHIVED` to avoid hidden/inert relationships.
5. **Visibility (explicit):** dependency list/read follows project read access (`resolveProjectAccess` / `canReadProjectAccess`) - same as task detail. Returned related-task summaries contain only fields already visible on task list/detail (id, key, title, status summary, archivedAt, assignee display summary) and never cross-project data.
6. **Cycle prevention (explicit):** reject any create that would make `blockedTaskId` reachable from `blockerTaskId` by following existing BLOCKS edges (i.e., adding blocker -> blocked would create a path back). Check runs in the same DB transaction as insert. Self-link is rejected before cycle traversal.
7. **History (explicit):** dependency add/remove records task activity events on the task being mutated (`:taskId`) with safe metadata (dependencyId, relation as seen by that task, related task id/key/title snapshot, related task status category snapshot). No description/body/secret/token metadata.

## 2. Goal / non-goals

- **Goal:** deliver a small, tenant-safe task dependency slice: canonical blocker relationship storage, authorized create/list/delete APIs, task-detail blocked/blocking lists with blocked indicator, simple list-based dependency view, and task-history records for dependency changes.
- **Non-goals:** scheduling automation, cross-project planning, Gantt/critical-path, new realtime/notification/job infrastructure.

## 3. User flows

1. **View dependencies on task detail:** authorized project reader opens task detail. UI loads task detail plus dependency list (`GET /dependencies`). Task detail shows "Blocked" indicator when any blocker is incomplete (not DONE). Two lists render: "Blocked by" (blockers) and "Blocking" (tasks this task blocks), each item linking to task detail.
2. **Add blocker:** authorized task writer (on non-archived task, non-archived project) clicks "Add dependency" in task detail, chooses relation direction ("Blocked by" or "Blocking") and searches/selects a task in the same project by key/title. UI submits `POST /dependencies`. Server validates same-project/workspace, authz, non-archived state, self/cycle/duplicate/cross-project rules, creates canonical row, records activity, returns updated dependency DTO.
3. **Remove dependency:** authorized task writer clicks remove on a dependency row. UI confirms minimally (button confirm pattern consistent with app) and sends `DELETE /dependencies/:dependencyId`. Server validates scope/authz, deletes row, records activity.
4. **Blocked state visibility:** when blockers exist, task detail shows blocked badge/summary ("Blocked by N incomplete tasks"). Satisfied blockers (DONE) remain listed but marked satisfied; they do not count as blocking.
5. **Stale/missing related task:** if related task is archived, it remains visible in list with archived badge; blocked calculation still uses status category rule. If a task was hard-deleted only by impossible direct DB action, FK behavior prevents orphan rows (`Restrict`); normal product has no hard-delete task endpoint.

## 4. Acceptance criteria

- Authorized users with task write access can create/remove valid task dependencies for a non-archived task in a non-archived project.
- Users with project read access can list dependencies for tasks they can access; private-project/non-member access follows existing opaque project/task not-found behavior.
- Creating a dependency rejects self-links, duplicate links, cross-project/cross-workspace links, missing/unauthorized targets, archived-task mutation targets, and cycles.
- Canonical storage uses one row/direction (`BLOCKS`) regardless of which side initiated creation.
- Task detail lists blockers and blocking tasks and shows a blocked indicator when an incomplete prerequisite exists.
- Blocked indicator uses documented rule: blocker status category != DONE means incomplete; DONE means satisfied (including archived DONE).
- Dependency add/remove creates task activity entries with safe metadata; failed transactions do not leave misleading activity.
- All endpoints are workspace/project/task scoped, Zod-validated, paginated/bounded where lists are returned, and return explicit DTOs.

## 5. Assumptions / unresolved questions (blocking vs non-blocking)

- **Non-blocking assumption:** v1 allows creating/removing dependencies only from a non-archived task and only to a non-archived related task. This avoids mutating archived records and creating inert relationships. Archived tasks still display existing dependency rows read-only.
- **Non-blocking assumption:** dependency list endpoint returns both directions in one response (`{ blockers, blocking }`) with a bounded limit per side (default 50, max 100) and no cursor pagination in v1 because task dependency counts are expected small; response includes `total` per side for UI honesty.
- **Non-blocking assumption:** task-detail blocked indicator is computed in dependency list response (`blockedByIncompleteCount`) and also optionally exposed as lightweight summary on task detail DTO (`dependencySummary: { blockedByIncompleteCount, blockingCount }`) to avoid an extra request for the badge. List/board task DTOs do not add dependency summaries in v1 to keep F16/F17 payloads bounded unless needed later.
- **Non-blocking assumption:** relation create input uses task-relative direction enum `BLOCKED_BY | BLOCKING` from the current `:taskId` perspective; server maps to canonical blocker/blocked IDs.
- **Non-blocking assumption:** dependency activity event types are added to `TaskActivityEventType` as `TASK_DEPENDENCY_ADDED` and `TASK_DEPENDENCY_REMOVED`. Metadata includes only IDs/key/title snapshot/status-category snapshot/relation.
- **Blocking question (confirm before implementation):** should a dependency be allowed to point at an archived related task? Recommended default: **no** (reject with 409 `TASK_ARCHIVED`) because archived tasks are read-only and archived non-DONE would create confusing blocked state. If product wants historical linking, allow target archived tasks but keep the blocked rule unchanged.

## 6. API design

All endpoints under `/api/v1`, workspace-scoped, auth-required, Zod-validated, `{ data: ... }` success envelope, centralized error envelope.

| Method | Path | AuthZ | Purpose | Status |
|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/dependencies` | project read access | List blockers/blocking for task | 200 |
| POST | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/dependencies` | task write access + project not archived + task not archived | Create dependency relation | 201 |
| DELETE | `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/dependencies/:dependencyId` | task write access + project not archived + task not archived | Remove dependency relation | 200 |

No PATCH (relation has no editable fields). No cross-project endpoint.

### 6.1 List response

```json
{
  "data": {
    "taskId": "...",
    "blockedByIncompleteCount": 1,
    "blockers": {
      "items": [TaskDependencyDto],
      "total": 1
    },
    "blocking": {
      "items": [TaskDependencyDto],
      "total": 1
    }
  }
}
```

`TaskDependencyDto` (explicit mapping):
```json
{
  "id": "...",
  "relation": "BLOCKED_BY" | "BLOCKING",
  "relatedTask": {
    "id": "...",
    "key": "PROJ-12",
    "title": "...",
    "archivedAt": "ISO|null",
    "status": { "id": "...", "key": "...", "name": "...", "category": "TODO|IN_PROGRESS|DONE", "color": "..." },
    "assignee": { "id": "...", "displayName": "..." } | null
  },
  "isSatisfied": false,
  "createdBy": { "id": "...", "displayName": "..." },
  "createdAt": "ISO"
}
```

- `relation` is relative to `:taskId`.
- `isSatisfied` is true when related prerequisite side is DONE (for a BLOCKED_BY row, satisfied when blocker status category is DONE; for BLOCKING row, satisfied when current task is DONE? No - define from perspective): for `BLOCKED_BY`, `isSatisfied = relatedTask.status.category === 'DONE'`; for `BLOCKING`, `isSatisfied = current task status category === 'DONE'` is misleading. Better compute `isSatisfied` as "this dependency's prerequisite is DONE" = blocker status category DONE, regardless of perspective. Document this.

### 6.2 Create request

```json
{ "relatedTaskId": "task_cuid", "relation": "BLOCKED_BY" }
```

- `relation: "BLOCKED_BY"` means current task is blocked by `relatedTaskId` (related is blocker).
- `relation: "BLOCKING"` means current task blocks `relatedTaskId` (related is blocked).

Response `201`:
```json
{ "data": { "dependency": TaskDependencyDto } }
```

### 6.3 Delete response

```json
{ "data": { "deleted": true, "dependencyId": "..." } }
```

Idempotency: delete of a missing dependency in the same task scope returns 404 `TASK_DEPENDENCY_NOT_FOUND` (not silent success) to avoid hiding stale UI; client may treat 404 as refresh signal.

### 6.4 Errors / status codes

- 400 `VALIDATION_ERROR` - invalid params/body/unknown fields.
- 401 `UNAUTHENTICATED`.
- 403 `FORBIDDEN` - no task write access for mutation.
- 404 `PROJECT_NOT_FOUND` / `TASK_NOT_FOUND` - opaque when project/task not accessible or missing.
- 404 `TASK_DEPENDENCY_NOT_FOUND` - dependency not in task/project scope.
- 404 `RELATED_TASK_NOT_FOUND` - related task missing in same project scope (opaque; no cross-project existence leak).
- 409 `PROJECT_ARCHIVED` - mutation on archived project.
- 409 `TASK_ARCHIVED` - mutation target task archived, or related task archived (v1 default).
- 409 `TASK_DEPENDENCY_SELF` - self-link.
- 409 `TASK_DEPENDENCY_DUPLICATE` - same canonical relationship already exists.
- 409 `TASK_DEPENDENCY_CYCLE` - would create cycle.
- 409 `TASK_DEPENDENCY_CROSS_PROJECT` - defensive service check if IDs resolve outside scope (normally mapped to not found).

## 7. Zod schemas

New `apps/api/src/schemas/task-dependency.schemas.ts`:

```ts
import { z } from 'zod';

export const taskDependencyParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  taskId: z.string().min(1).max(64),
});

export const taskDependencyDeleteParamSchema = taskDependencyParamSchema.extend({
  dependencyId: z.string().min(1).max(64),
});

export const taskDependencyListQuerySchema = z.object({
  limitPerSide: z.coerce.number().int().min(1).max(100).default(50),
});

export const createTaskDependencySchema = z.object({
  relatedTaskId: z.string().min(1).max(64),
  relation: z.enum(['BLOCKED_BY', 'BLOCKING']),
});

export type TaskDependencyParamInput = z.infer<typeof taskDependencyParamSchema>;
export type TaskDependencyDeleteParamInput = z.infer<typeof taskDependencyDeleteParamSchema>;
export type TaskDependencyListQueryInput = z.infer<typeof taskDependencyListQuerySchema>;
export type CreateTaskDependencyInput = z.infer<typeof createTaskDependencySchema>;
```

No env/config changes. No external webhook/socket payload schema.

## 8. Authentication / authorization / trusted fields

- **AuthN:** existing `requireAuth` middleware; actor from `req.auth.userId`.
- **AuthZ read:** `resolveProjectAccess(workspaceId, projectId, actorUserId)` then verify task belongs to project/workspace. Project read access is sufficient.
- **AuthZ mutate:** `resolveProjectAccess` + `assertProjectNotArchived` + `assertWriteAccess` (same write rule as task mutations; GUEST cannot mutate). Also load task in project scope and reject archived task.
- **Resource scope:** all lookups scoped by `workspaceId + projectId + taskId` (and `dependencyId` for delete). Related task lookup scoped by same `workspaceId + projectId + relatedTaskId`. Never trust client workspace/project IDs for authority.
- **Trusted server-derived fields:** `workspaceId`, `projectId`, canonical `blockerTaskId`/`blockedTaskId`, `type`, `createdByUserId`, timestamps, blocked/satisfied calculations, activity actor/event/metadata.
- **Mass assignment protection:** only Zod-parsed `relatedTaskId` and `relation` accepted; service maps explicit Prisma fields.

## 9. Prisma models / relations / constraints / indexes / migration

### 9.1 Enum and model

```prisma
enum TaskDependencyType {
  BLOCKS

  @@map("task_dependency_type")
}

model TaskDependency {
  id             String             @id @default(cuid())
  workspaceId    String             @map("workspace_id")
  projectId      String             @map("project_id")
  blockerTaskId  String             @map("blocker_task_id")
  blockedTaskId  String             @map("blocked_task_id")
  type           TaskDependencyType @default(BLOCKS)
  createdByUserId String            @map("created_by_user_id")
  createdAt      DateTime           @default(now()) @map("created_at")

  workspace   Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project     Project   @relation("ProjectTaskDependencies", fields: [projectId], references: [id], onDelete: Cascade)
  blockerTask Task      @relation("TaskBlocking", fields: [blockerTaskId], references: [id], onDelete: Restrict)
  blockedTask Task      @relation("TaskBlockedBy", fields: [blockedTaskId], references: [id], onDelete: Restrict)
  createdBy   User      @relation("TaskDependencyCreatedBy", fields: [createdByUserId], references: [id], onDelete: Restrict)

  @@unique([blockerTaskId, blockedTaskId], map: "task_dependencies_blocker_blocked_unique")
  @@index([projectId, blockerTaskId], map: "task_dependencies_project_blocker_idx")
  @@index([projectId, blockedTaskId], map: "task_dependencies_project_blocked_idx")
  @@index([workspaceId, projectId], map: "task_dependencies_workspace_project_idx")
  @@map("task_dependencies")
}
```

Task relations:
```prisma
blockingRelations TaskDependency[] @relation("TaskBlocking")
blockedByRelations TaskDependency[] @relation("TaskBlockedBy")
```

Project/User/Workspace relations add back-references as required by Prisma.

### 9.2 Constraints / integrity notes

- `@@unique([blockerTaskId, blockedTaskId])` prevents duplicates.
- No self-link DB check in Prisma; service rejects before insert. (Optional raw SQL CHECK can be added in migration if desired: `CHECK (blocker_task_id <> blocked_task_id)`; include only if verified safe for MySQL/MariaDB in this repo.)
- Cross-project integrity: service validates both tasks belong to same project/workspace. DB FKs to Task IDs ensure task existence; project/workspace consistency is enforced by scoped lookups plus service assertions. A stronger composite FK would require extra unique keys; v1 uses service-enforced tenant consistency consistent with existing task relation patterns (and tests prove cross-project rejection).
- `onDelete: Restrict` on task relations prevents deleting a task row that still has dependencies; this matches "no hard-delete task endpoint" and avoids orphan edges. Project/workspace cascade cleans up by tenant lifecycle.
- `createdByUserId` uses `Restrict` consistent with historical attribution.

### 9.3 Migration

- Migration name: `20261210010000_feature36_task_dependencies` (or next available timestamp at implementation time).
- SQL: create `task_dependency_type` enum (Prisma/MySQL mapping), create `task_dependencies` table, FKs, unique/indexes.
- No data backfill needed.
- Risks: low (additive table only). Verify FK names/collation match existing schema.

## 10. Query shape / pagination / performance

- **List dependencies:** two bounded queries in parallel (or one transaction) by task side:
  - blockers: `where { projectId, workspaceId, blockedTaskId: taskId }` orderBy `createdAt desc, id desc`, take `limitPerSide`.
  - blocking: `where { projectId, workspaceId, blockerTaskId: taskId }` same ordering/take.
  - `select` only dependency id/type/createdAt/createdBy summary + related task summary (`id,key,title,archivedAt,status{...},assignee{id,displayName}`).
  - totals via `count` per side (bounded small table) or returned as `items.length` plus `hasMore` if preferred; spec uses `total` for parity with existing list responses.
- **Create:** transaction: lock/resolve target task row in scope (`SELECT id, archivedAt FROM tasks WHERE ... FOR UPDATE` or Prisma query in tx), resolve related task in same scope, validate states, duplicate precheck, cycle check, insert, record activity. Cycle check uses recursive traversal over `task_dependencies` for `projectId` starting at proposed blocked task following blocker edges:
  - SQL shape (bounded to project): `WITH RECURSIVE chain(task_id) AS (SELECT blockerTaskId FROM task_dependencies WHERE projectId=? AND blockedTaskId=? UNION SELECT d.blockerTaskId FROM task_dependencies d JOIN chain c ON d.blockedTaskId=c.task_id WHERE d.projectId=?) SELECT 1 FROM chain WHERE task_id=? LIMIT 1;`
  - Parameters are server-derived IDs. If match found => cycle.
  - For small projects this is cheap; index on `(projectId, blockedTaskId)` supports traversal.
- **Delete:** scoped `findFirst` then `delete` in transaction with activity record.
- **Blocked indicator:** `blockedByIncompleteCount` computed by count query on blockers join/filter where related blocker status category != DONE:
  - `count({ where: { projectId, workspaceId, blockedTaskId: taskId, blockerTask: { status: { category: { not: 'DONE' } } } } })`.
- **N+1:** no per-row relation fetch loops; use Prisma `select` with nested relation select.
- **Scale note:** no unbounded full-project graph load in request path. Cycle CTE touches only reachable dependency edges in project graph.

## 11. Service / repository / controller decision

- **Routes:** new `apps/api/src/routes/task-dependencies.routes.ts` mounted under tasks router (`tasksRouter.use('/:taskId/dependencies', taskDependenciesRouter)` or direct routes in tasks router). Prefer dedicated router for clarity.
- **Controller:** new `task-dependency.controller.ts` following existing thin-controller pattern (`requireRequestAuth`, `validate`, `getValidated`, call service).
- **Service:** new `task-dependency.service.ts`. This is justified (non-trivial rules: authz, same-project scoping, archived checks, self/duplicate/cycle prevention, canonical normalization, activity recording, DTO mapping). Do not put graph logic in controller.
- **Repository/query helper:** no separate repository layer. Prisma queries stay in service; cycle-check SQL helper can be a small private function in service.
- **Shared task service impact:** minimal. Add optional `dependencySummary` to `getTask` detail DTO only (one extra count query) and include in `toDto`/`TaskResult` shape. Do not add dependency summaries to list/board DTOs in v1.
- **Activity service:** extend `TaskActivityEventType` enum and `TaskActivityMetadata` union with safe dependency metadata shapes; reuse `recordTaskActivity`.

## 12. React routes/pages/components / API client / server-state

- **Route impact:** no new route. Task detail page/panel remains the surface (`/app/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` and existing task detail modal/page patterns).
- **API client (`apps/web/src/features/projects/task-api.ts`):** add `listTaskDependencies`, `createTaskDependency`, `deleteTaskDependency`.
- **Types:** new `apps/web/src/types/task-dependency.ts` with DTOs/input types matching API.
- **Server state:** TanStack Query keys under `['task-dependencies', workspaceId, projectId, taskId]`. Mutations invalidate dependency query and task detail query (`['task', ...]`) and task activity query (`['task-activity', ...]`) because history changes. Also invalidate board/list queries only if task detail badge is added to those surfaces later (not in v1).
- **Components:**
  - new `apps/web/src/components/tasks/task-dependencies-section.tsx` (list/add/remove UI).
  - small `TaskDependencyRow`/picker inside same file or local component; reuse existing select/input/button/badge patterns.
  - update `task-detail.tsx` to render dependencies section and blocked indicator badge/summary.
- **UI states:** loading skeleton/spinner, empty state ("No blockers" / "Not blocking other tasks"), error state with retry, permission-aware mutation controls hidden/disabled when user cannot write, pending mutation states, conflict/error inline messages.
- **Accessibility:** labeled relation selector and task selector, keyboard-operable add/remove controls, visible focus, `aria-live`/inline status for mutation errors/success, confirm remove via button (no hover-only control).
- **Simple dependency graph/list view:** render two grouped lists ("Blocked by", "Blocking") with direction arrows/badges and links to related tasks; this satisfies "simple dependency graph/list view" without a graph canvas.

## 13. Socket.IO / realtime / S3 / queue

- **Socket.IO:** no new events/rooms/payloads. Existing task realtime (`task:changed`) is not emitted for dependency-only mutations in v1 to avoid contract expansion; dependency UI uses query invalidation/refetch. (If later desired, can emit `task:changed` kind `TASK_UPDATED` with changed field `dependencies` after contract update.)
- **S3:** none.
- **BullMQ/Redis:** none.
- **Outbox/jobs:** none.

## 14. Test matrix

### Backend integration (Vitest + Supertest + real MySQL test DB)

- **Success:** create BLOCKED_BY dependency; create BLOCKING dependency; list returns both sides with correct relation mapping; delete removes relation; task detail includes dependency summary/blocked count.
- **Validation:** invalid relation enum, missing relatedTaskId, invalid IDs, unknown body fields rejected per existing validation behavior.
- **AuthN/AuthZ:** unauthenticated 401; non-member/guest-without-project-access cannot read/list; guest/read-only cannot create/delete; member with task write access can create/delete where allowed.
- **Tenant/project isolation:** related task from another project/workspace returns 404/opaque (no leak); dependency IDs from another task/project cannot be deleted; workspace mismatch denied.
- **Integrity rules:** self-link 409; duplicate 409; cycle 409 (A blocks B, B blocks C, adding C blocks A rejected); cross-project rejected.
- **Archived/lifecycle:** cannot add/remove when project archived; cannot mutate dependencies on archived task; cannot target archived related task (v1 default) => 409 TASK_ARCHIVED.
- **Blocked indicator:** blocker TODO/IN_PROGRESS => blockedByIncompleteCount > 0; blocker DONE => satisfied/not blocking; archived DONE blocker satisfied; archived non-DONE blocker still blocking.
- **History:** TASK_DEPENDENCY_ADDED/REMOVED rows created with safe metadata in same transaction; rolled-back failed create leaves no activity/dependency row.
- **Regression:** existing task detail/list/board/activity tests remain green (schema enum additive).

### Frontend tests (Vitest + RTL)

- Task detail renders blocked indicator and dependency lists from API data.
- Add dependency form submits correct relation payload and invalidates queries.
- Remove dependency calls delete endpoint and handles pending/error states.
- Empty/loading/error/forbidden states render accessibly.
- Task API client serializes dependency endpoints correctly.

### E2E (Playwright, if environment available)

- Critical happy path: open task detail, add blocker, see blocked indicator, remove blocker, indicator clears.
- Permission-negative path optional if fixtures exist.

## 15. Security / performance / risks

- **Security:** every read/write scoped by workspace/project/task membership; no global task lookup by dependency ID alone; DTO excludes secrets/internal fields; no cross-tenant existence leak via 404 mapping.
- **Mass assignment:** explicit Zod parsing + explicit Prisma data.
- **Cycle check correctness:** must run in transaction with canonical edge direction; use project-scoped traversal only.
- **Race conditions:** duplicate unique constraint is final guard; cycle check + insert in transaction reduces race window; handle unique constraint violation as 409 duplicate.
- **Performance:** bounded per-side limits, indexed lookups, no unbounded graph load; task detail adds one small count query only when dependency summary included.
- **Migration risk:** additive table/enum only; verify generated SQL for FK/index names and enum compatibility.

## 16. Rollout / compatibility notes

- Additive DB migration; no backfill.
- Existing task endpoints remain backward compatible; task detail gains optional additive `dependencySummary` field.
- Existing clients ignoring unknown fields remain compatible.
- No env var, Redis, S3, or worker requirement.

## 17. Implementation order

1. Spec approval (this document) - stop before code.
2. Prisma schema + migration for `TaskDependency`/enum + Task relation fields; generate client.
3. Zod schemas for dependency params/query/body.
4. Service: scoped list/create/delete, canonical normalization, cycle/duplicate/self/cross-project/archive guards, activity recording, DTO mapping.
5. Controller + routes; mount under tasks router.
6. Task detail DTO/service additive `dependencySummary` (blocked count) and tests.
7. Web types/API client/query hooks + task detail dependencies section/blocked indicator.
8. Backend integration tests, web tests, lint/typecheck/build/full relevant suites.

## 18. Verification commands (actual repo)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api db:deploy`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm --filter @taskforge/api test` (or targeted `pnpm --filter @taskforge/api exec vitest run tests/task-dependencies.test.ts --reporter=verbose`)
- `pnpm --filter @taskforge/web test`
- `pnpm build`

## 19. Implementation notes / safe defaults

- Keep v1 UI as list-based dependency management on task detail (no graph library).
- Prefer server-side blocked computation over client inference.
- Do not emit new realtime event types without updating the realtime contract/docs/tests.
- Do not start F37.

## 20. Open confirmation

The only blocking product confirmation before implementation is the archived-related-task rule (Assumption / blocking question above). Recommended safe default: disallow linking archived related tasks in v1; still display existing relations if a task becomes archived later and compute blocked state by status category. If you confirm a different rule, update this spec before `/develop`.
