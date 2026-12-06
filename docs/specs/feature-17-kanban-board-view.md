# Feature 17 — Kanban board view

Spec status: Draft for review. No application code, migration, or package change is produced by this spec. Implementation requires explicit approval in a later `/develop` request.

## Overview alignment

- Feature number/title: Feature 17 — Kanban board view.
- Dependencies: Feature 13, Feature 14, Feature 15.
  - Dependency status: **met**.
  - Evidence: Feature 13 is committed as `6a69aa3 feat(project): add workflow statuses and board configuration (Feature 13)`; Feature 14 as `b6a4fc0 feat(tasks): add task creation, editing, viewing and archiving (Feature 14)`; Feature 15 as `b327d9a feat(tasks): add task assignment, priority, labels, dates, and estimates (Feature 15)`. `memory.md` records all three as approved, implemented, and verified. `git log -1` at architecture time is `26bfb41`, and `git status --short` is clean.
  - Repository evidence: `apps/api/prisma/schema.prisma` (`ProjectWorkflowStatus`, `Task`, `TaskLabel`, `ProjectLabel`; lines 282–368), `apps/api/src/services/task.service.ts` (`taskListItemSelect`, `toBaseDto`, `TaskListItemDto`, `buildTaskMetadataWhere`, `escapeLikePattern`, `listTasks`), `apps/api/src/services/workflow-status.service.ts` (`DEFAULT_STATUSES`, `ensureDefaults`, ordered status listing), `apps/api/src/services/project-access.ts` (`resolveProjectAccess`), `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`, `canWriteTaskAccess`), `apps/api/src/schemas/task.schemas.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/routes/index.ts`, `apps/web/src/pages/task-list-page.tsx`, `apps/web/src/components/tasks/task-list-table.tsx`, `apps/web/src/components/tasks/task-status-control.tsx`, `apps/web/src/features/projects/task-api.ts`, `apps/web/src/types/task.ts`, `apps/web/src/app/routes.tsx`, `apps/web/src/pages/project-detail-page.tsx`, and `docs/ui-registry.md`.
  - Dependency contracts being reused: Feature 13 refinement 6 says `isActive = false` hides a status from board columns while preserving historical task references; Feature 14 provides `(projectId, statusId)` for board/status filtering and the `PATCH` status-change path; Feature 15 exports `buildTaskMetadataWhere` explicitly for F16/F17 filters.
  - Feature 16 is not a declared dependency, but it is implemented (`99739cf`) and already provides the bounded task-list endpoint and DTO used by the board's **View all** escape hatch.
- In scope honored: active workflow statuses rendered as columns in configured order; bounded per-column task loading; card key/title/priority/assignee/labels/due date; status counts; empty-column states; task-detail navigation; assignee/priority/label/due filters; loading/error/empty states; responsive horizontal board scrolling; accessible non-drag status change.
- Out of scope honored: drag-and-drop (Feature 18), real-time updates (Feature 26), advanced analytics (Feature 34), multiple boards per project, global search (Feature 31), saved views (Feature 33), comments/attachments/activity (Features 20–23), Socket.IO, S3, BullMQ/Redis, and new packages.

### Overview acceptance criteria → test matrix

| Overview acceptance criterion | Covered by |
|---|---|
| Authorized users see the project's columns and only permitted task cards. | T1, T2, T5, T6, T14, F1, F6 |
| Each card shows accurate summary data without N+1 requests. | T3, T8, T9, F1 |
| Board filters and counts agree with server-side results. | T4, T7, T10, F2 |
| Users can change status through an accessible action menu if they cannot drag. | T11, T12, F4 |
| Large columns have a documented load-more or bounded loading strategy. | T3, T13, F3 |

### Documented refinements of overview rules

These decisions must be written down before implementation because they refine product behavior.

- **R1 — Active statuses only, in configured order.** The board renders `ProjectWorkflowStatus` rows with `isActive = true`, ordered by `position asc, id asc`. This follows Feature 13 refinement 6: deactivated statuses are hidden from board columns. Tasks remaining in a deactivated status are **not** displayed on the board and are excluded from board counts; they remain readable through the Feature 16 task list and task detail until moved to an active status.
- **R2 — Column card order is deterministic but not manually ordered.** Within a column, cards are ordered by `updatedAt desc, id desc`. Feature 17 deliberately does **not** introduce manual card ranking, fractional ranks, or drag ordering; Feature 18 owns explicit board ordering. A status change therefore moves a card and refreshes the board rather than preserving a user-defined position.
- **R3 — Bounded column preview, not board load-more.** The board returns at most `limit` cards per column (default 20, maximum 50) plus the true filtered count. Columns with more cards show “Showing 20 of N” and a **View all** link to the Feature 16 task list with the same filters and `statusId`. This is the documented bounded loading strategy allowed by the overview; it prevents the board from downloading every task and avoids a second board-specific pagination contract. The task list remains the complete, paginated view.
- **R4 — Active tasks only.** The board excludes archived tasks (`archivedAt IS NULL`) and offers no archived-state filter. Archived tasks remain available through the task list and direct detail URL.
- **R5 — Status changes reuse the canonical task update endpoint.** The accessible non-drag action calls `PATCH /tasks/:taskId` with `{ statusId }`; the server revalidates current project write access, archived project/task state, and same-project active status ownership. Feature 17 does not add a board-specific move endpoint, optimistic ordering, or a version field. Simultaneous status changes are last-write-wins with server validation and a board refetch; optimistic concurrency/versioned movement belongs to Feature 18.
- **R6 — Board filters are the approved metadata filters.** Feature 17 supports assignee (including `UNASSIGNED`), priority, label, and due-date state. Free-text key/title search remains a Feature 16 task-list capability and is not duplicated on the board; workspace-wide search is Feature 31. Multi-value filters remain deferred to Features 31/33.
- **R7 — Board total is the sum of active-column counts.** The board-level `total` and each column `total` are computed from the same filtered predicate. Tasks in deactivated statuses are excluded, so the board total can be smaller than the project overview/list total; this is intentional and documented rather than silently reconciled.

## Goal

Give authorized project readers a clear, bounded Kanban view of current work: active workflow statuses become ordered columns, each column previews a small set of task cards with accurate counts, filters narrow every column consistently, task detail is one click away, and writers can change status through an accessible native control. The REST API and MySQL remain authoritative; the board is a read projection plus the existing task PATCH action.

## Non-goals

- No drag-and-drop, manual card ordering, rank keys, or cross-column drag (Feature 18).
- No Socket.IO or real-time board synchronization (Feature 26).
- No advanced analytics, workload charts, cycle time, or saved board views (Features 33/34).
- No multiple independent boards per project, swimlanes, WIP limits, or workflow automation.
- No new board-specific task mutation endpoint; status changes use the existing task PATCH.
- No comments, attachments, activity feed, watchers, or notifications on cards (later features).
- No new environment variables, packages, Redis/BullMQ, S3, or background jobs.

## User flows

1. An authorized reader opens a project and chooses **Board**. The page loads the project's active statuses in configured order, each with its filtered count and the first bounded page of cards. Empty columns are still rendered with a clear empty state.
2. The user filters by assignee (including **Unassigned**), priority, label, or due state. Every column and its count update from the same server-side predicate; the URL reflects the filters and can be refreshed or shared with another already-authorized project member.
3. A column with more cards than the preview limit shows “Showing 20 of N” and **View all**. The link opens the task list with the same filters and the column's `statusId`, where the full paginated list is available.
4. The user opens a card's task detail from its title/key. The detail route preserves the workspace context.
5. A manager/contributor with write access changes a card's status from a labeled native select. The server validates access, archived state, and status ownership; on success the board, counts, task list, task detail, and project overview are invalidated and refetched. A viewer, guest-with-read-access, or archived project sees no status control.
6. A project with no tasks renders empty columns and a helpful next step. A filtered board with no matches shows a no-match message and **Reset filters**. A project with no active workflow columns shows a setup/empty state rather than a broken board.
7. A project manager who needs a different column order or deactivated status uses the existing Feature 13 configuration UI; the board reads that configuration on the next request.

## Acceptance criteria

- The board endpoint requires authentication and current project read access; a non-reader, guessed project ID, or cross-workspace project returns an opaque `404 PROJECT_NOT_FOUND`.
- Only active statuses of the authorized project are returned as columns, ordered by `position` then `id`; inactive statuses are excluded.
- Only active, non-archived tasks in active statuses of the authorized project are returned; a task cannot appear in another project's column.
- Each column includes a true filtered `total`, a bounded `items` array, and `hasMore`; the board includes the effective `limit` and a board-level `total`.
- Card DTOs contain key, title, priority, assignee, labels, due date, status, and safe attribution/timestamps; they omit `description`, emails, password hashes, tokens, internal flags, and raw Prisma records.
- `assigneeId` (including `UNASSIGNED`), `priority`, `labelId`, and `due` filters work alone and combined; items and counts use the same predicate; a label from another project matches no rows.
- `OVERDUE` means `dueDate < today`, `UPCOMING` means `dueDate >= today`, and `NONE` means `dueDate IS NULL`, where “today” is the actor's calendar date in `User.timeZone`.
- `limit` defaults to 20 and is bounded to 1–50; invalid query values return `400 VALIDATION_ERROR`; repeated/unknown values do not broaden the query.
- Columns with more than the preview limit expose an accurate hidden count and a **View all** path to the task list with preserved filters and status.
- An authorized writer can change status through the board control; the server revalidates and returns the updated task; viewers/guests, archived projects, archived tasks, foreign/inactive statuses, and missing write access are rejected by the server.
- The UI has labeled filters, loading/error/retry states, distinct empty/no-match/no-column states, an archived-project read-only banner, visible focus, text (not color-only) status cues, and a keyboard-operable native status select.
- The board region scrolls horizontally on narrow viewports without hiding controls; column headings and counts are exposed semantically.
- The project detail page's disabled **Board (coming soon)** action becomes a working board link, and the task list/board pages link to each other while preserving `workspaceId`.
- No new dependency, environment variable, Socket.IO event/room, S3 object, or queue job is introduced.

## Assumptions (non-blocking)

- **A1 — Active statuses are the board universe.** The board does not invent an “Inactive” column. A deactivated status's tasks are accessible via list/detail until reassigned.
- **A2 — Column order is configuration order.** `position` is server-managed by Feature 13; Feature 17 never reorders statuses.
- **A3 — Card order is recent-first.** `updatedAt desc, id desc` is a stable, explainable order until Feature 18 introduces explicit rank/order.
- **A4 — Bounded preview is sufficient.** Twenty cards per column is the default UI size; the API permits up to 50 for callers that need a larger preview. **View all** covers the complete column.
- **A5 — Filters are single-value.** One assignee, one priority, one label, and one due state. Multi-select is deferred.
- **A6 — No board free-text search.** The task list already has key/title search; a board-wide search would duplicate F16 semantics and is deferred to F31.
- **A7 — Archived projects remain readable.** The board renders and shows a read-only banner; status changes are blocked by the existing project service guard.
- **A8 — Historical assignees may appear.** Filtering by a user ID returns tasks already assigned to that ID in the authorized project; assignment eligibility was enforced at write time (Feature 15). The board does not revalidate the assignee's current membership just to render a card.
- **A9 — No new index speculatively.** Feature 14 already documented `(projectId, statusId)` for board/status filtering. Measure representative per-column queries and add an additive index only if the measured plan is unacceptable.
- **A10 — The board's card labels come from the existing task DTO.** No per-card label/assignee/status fetch is allowed.

## Unresolved questions (non-blocking; recommended defaults)

1. Should the board expose free-text key/title search now? Recommendation: no; use the task list for search and defer board-wide search to Feature 31.
2. Should the board implement per-column load-more instead of a bounded preview + **View all**? Recommendation: no for F17; the overview explicitly permits a bounded strategy, and a board-specific cursor contract is better designed with F18 ordering.
3. Should tasks in deactivated statuses appear in an “Inactive” column? Recommendation: no; Feature 13 already specifies they are hidden from board columns.
4. Should board status changes use optimistic concurrency now? Recommendation: no; F18 owns versioned/optimistic movement. F17 relies on server validation and refetch.
5. Should cards display estimate when present? Recommendation: yes, as optional compact metadata; it is already in the task DTO and adds no request.

## API endpoints

Base path: `/api/v1/workspaces/:workspaceId/projects/:projectId`.

### `GET /board`

Read-only board projection for one authorized project. Available to any current project reader, including a workspace `MEMBER` on a `WORKSPACE` project, an active project `VIEWER`, a `GUEST` with explicit project access, and workspace `OWNER`/`ADMIN` overrides. Archived projects are readable.

Query parameters (all optional):

| Param | Type | Rules | Default |
|---|---|---|---|
| `limit` | integer | per-column card limit, `1..50` | `20` |
| `assigneeId` | string | user ID, or the literal `UNASSIGNED`; `1..64` chars | none |
| `priority` | enum | `LOW`/`MEDIUM`/`HIGH`/`URGENT` | none |
| `labelId` | string | `1..64`; must be matched with the project ID to return rows | none |
| `due` | enum | `OVERDUE`/`UPCOMING`/`NONE` | none |

No `statusId`, `archived`, `sort`, `direction`, or `page` parameter is accepted by the board projection. Status is represented by the columns; the board is always active-only and recent-first. Unknown keys are stripped by Zod, and repeated values fail validation because the schema expects scalars.

Success `200`:

```json
{
  "data": {
    "projectId": "cuid",
    "limit": 20,
    "total": 37,
    "columns": [
      {
        "status": {
          "id": "cuid",
          "key": "IN_PROGRESS",
          "name": "In Progress",
          "category": "IN_PROGRESS",
          "color": "#3b82f6",
          "position": 2
        },
        "total": 24,
        "items": [
          {
            "id": "cuid",
            "workspaceId": "cuid",
            "projectId": "cuid",
            "key": "ALPHA-12",
            "title": "Ship the board view",
            "statusId": "cuid",
            "status": {
              "id": "cuid",
              "key": "IN_PROGRESS",
              "name": "In Progress",
              "category": "IN_PROGRESS",
              "color": "#3b82f6"
            },
            "createdBy": { "id": "cuid", "displayName": "Ada" },
            "assigneeId": "cuid|null",
            "assignee": { "id": "cuid", "displayName": "Grace" },
            "priority": "HIGH",
            "startDate": "2026-06-01",
            "dueDate": "2026-06-10",
            "estimate": 5,
            "labels": [{ "id": "cuid", "name": "backend", "color": "#16a34a" }],
            "archivedAt": null,
            "createdAt": "2026-06-01T10:00:00.000Z",
            "updatedAt": "2026-06-02T08:30:00.000Z"
          }
        ],
        "hasMore": true
      },
      {
        "status": {
          "id": "cuid",
          "key": "DONE",
          "name": "Done",
          "category": "DONE",
          "color": "#22c55e",
          "position": 4
        },
        "total": 0,
        "items": [],
        "hasMore": false
      }
    ]
  }
}
```

- `columns` contains every active status, including empty ones.
- `items` excludes `description` and is the existing `TaskListItemDto`.
- `total` per column is the true filtered count after all board filters; `hasMore` is `total > items.length`.
- Board-level `total` is the sum of column totals.
- Items within each column are ordered by `updatedAt desc, id desc` and capped by `limit`.

Errors: `401 UNAUTHENTICATED`; `404 PROJECT_NOT_FOUND` for unknown project, non-reader, guest without explicit access, or cross-workspace ID; `400 VALIDATION_ERROR` with sanitized field details for invalid query values. There is no read `403`; non-readers get the opaque `404` used by Features 11/14/16.

### Existing endpoint used for full-column access

`GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks?statusId=…&page=…&limit=20&archived=ACTIVE&sort=updatedAt&direction=desc&assigneeId=…&priority=…&labelId=…&due=…`

The board's **View all** link opens this existing Feature 16 endpoint/page with the same filters and the column's status. No new pagination endpoint is added for F17. The task list independently reauthorizes and returns the full paginated result.

### Existing endpoint used for status change

`PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`

Body: `{ "statusId": "cuid" }`. Requires `canWriteTaskAccess` through the existing task service. The status must belong to the same project and be active. Errors are the existing contract: `400 VALIDATION_ERROR`, `400 INVALID_STATUS` for an inactive status, `404 WORKFLOW_STATUS_NOT_FOUND` for an unknown/foreign status, `403 FORBIDDEN` for a reader without write access, `409 PROJECT_ARCHIVED`, `409 TASK_ARCHIVED`, `404 TASK_NOT_FOUND`, and `401 UNAUTHENTICATED`. The board does not add a new mutation endpoint.

## Zod schemas

Add `apps/api/src/schemas/board.schemas.ts`:

```ts
import { z } from 'zod';
import { taskDueFilterSchema, taskPrioritySchema } from './task.schemas.js';

export const boardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: taskPrioritySchema.optional(),
  labelId: z.string().min(1).max(64).optional(),
  due: taskDueFilterSchema.optional(),
});

export type BoardQueryInput = z.infer<typeof boardQuerySchema>;
```

- Reuse `projectIdParamSchema` from `apps/api/src/schemas/project.schemas.ts` for `workspaceId`/`projectId`.
- No request body for `GET /board`.
- No change to `taskListQuerySchema`; F16 remains backward compatible.
- No environment/configuration changes.
- Zod strips unknown keys; repeated scalar values become arrays and fail validation with a sanitized `400`.

## Authentication and authorization

- Route: new `apps/api/src/routes/board.routes.ts` with `const boardRouter = Router({ mergeParams: true })` (matching `tasks.routes.ts`, because `workspaceId`/`projectId` come from the mount path) and `boardRouter.get('/', requireAuth, ...boardController.get)`, mounted in `apps/api/src/routes/index.ts` at `/workspaces/:workspaceId/projects/:projectId/board`. Mounting is additive and does not affect the existing projects/tasks mounts.
- Controller: `apps/api/src/controllers/board.controller.ts` follows the existing pattern: `requireRequestAuth`, `getValidated` for params/query, call the service, return `res.status(200).json({ data })`, and pass errors to `next`.
- Service: `getProjectBoard(workspaceId, projectId, actorUserId, query)` calls `resolveProjectAccess(workspaceId, projectId, actorUserId)` first. That resolves the active workspace membership, verifies the project belongs to that workspace, checks project visibility/membership, and throws `404 PROJECT_NOT_FOUND` for non-readers (`apps/api/src/services/project-access.ts`).
- Board reads are allowed for archived projects: do **not** call `assertProjectNotArchived` and do **not** apply `canWriteTaskAccess`.
- Status changes use the existing `updateTask` service, which calls `resolveProjectAccess`, `assertProjectNotArchived`, and `assertWriteAccess` (`canWriteTaskAccess`). The board page only hides the control for UX; the server is authoritative.
- Trusted server-derived values: actor from `req.auth.userId`; `workspaceId`/`projectId` from validated params; status rows from the authorized project's active `ProjectWorkflowStatus` set; task rows scoped by `where.projectId`; counts and DTO fields from the database. No client-supplied workspace, project, creator, assignee eligibility, role, permission, or archived flag is trusted.
- No CSRF concern for the GET. The status PATCH is a bearer-token request, consistent with the rest of the task API.

## Prisma changes and persistence

No Prisma schema change or migration is required.

- `ProjectWorkflowStatus` already has `projectId`, `key`, `name`, `category`, `color`, `position`, `isActive`, and indexes `(projectId, position)` and `(projectId, isActive)` (`apps/api/prisma/schema.prisma:282-302`).
- `Task` already has `projectId`, `statusId`, `assigneeId`, `priority`, `startDate`, `dueDate`, `estimate`, `archivedAt`, timestamps, the `(projectId, statusId)` index, and the `(projectId, archivedAt, updatedAt, id)` index (`:335-368`).
- `TaskLabel`/`ProjectLabel` already support the project-scoped label filter via `(projectId, labelId)` and the composite task/label FKs (`:304-333`).
- Deletion/retention semantics are unchanged: tasks use `archivedAt` (no `deletedAt`); workflow statuses use `isActive` and `Restrict` task references; the board is read-only and never deletes data.
- Legacy projects with zero workflow statuses get the existing lazily seeded defaults. The board service should reuse an exported helper from `workflow-status.service.ts` (for example, export the existing `ensureDefaults` as `ensureWorkflowStatusDefaults(projectId)`) rather than duplicating the seed list. The helper remains skipped for archived projects, matching the existing list behavior.
- Index risk: the existing `(projectId, statusId)` index was documented by F14 as the board/status access path. The board adds `archivedAt IS NULL` and `updatedAt desc` ordering, so a per-column filesort is possible. Do not add an index speculatively. During implementation, benchmark the representative per-column query with `EXPLAIN`/`EXPLAIN ANALYZE`; if it is unacceptable, add one additive index only after review, for example `(projectId, statusId, archivedAt, updatedAt, id)`, in a new migration. Any such migration must be `CREATE INDEX`-only, reviewed, and applied with the non-interactive `migrate diff` + `db:deploy`/`db:migrate:test` flow.
- No new environment variables, packages, Socket.IO events/rooms, S3 objects, or BullMQ/Redis jobs.

## Query shape, pagination, transactions, and scale

1. `resolveProjectAccess` (existing access resolution) verifies tenant/project access.
2. If the project is not archived, ensure the project's workflow defaults exist via the exported F13 helper (idempotent; one count plus a guarded transaction only when empty).
3. Load active statuses:
   ```ts
   prisma.projectWorkflowStatus.findMany({
     where: { projectId, isActive: true },
     orderBy: [{ position: 'asc' }, { id: 'asc' }],
     take: 50,
     select: { id, key, name, category, color, position },
   })
   ```
   If none exist, return `columns: []`, `total: 0`.
4. Build one shared filtered predicate:
   - base: `{ projectId, archivedAt: null, statusId: { in: activeStatusIds } }`;
   - metadata: pass only present `assigneeId`, `priority`, `labelId`, `due` values to the existing pure `buildTaskMetadataWhere`, mapping `UNASSIGNED` to `null` and supplying `{ referenceDate: todayInTimeZone(actor.timeZone), projectId }` for `due` and label scoping;
   - combine with `AND` so the tenant base cannot be overwritten.
5. Counts: one `prisma.task.groupBy({ by: ['statusId'], where: sharedWhere, _count: { _all: true } })`. Initialize every active column to `0` and fill from the groups.
6. Cards: for each active status, one bounded `prisma.task.findMany` with the shared predicate plus `statusId: status.id`, `orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]`, `take: query.limit`, and `select: taskListItemSelect`. Run these column queries in parallel. This is N queries where N is the number of active columns, not the number of tasks; N is capped at 50 by Feature 13. Labels, assignee, creator, and status are nested selects within each column query, so there are no per-card queries.
7. Map rows through the existing `toBaseDto` to `TaskListItemDto`; map status rows to an explicit board status DTO (no raw Prisma record). Compute `hasMore = total > items.length`.
8. Return `{ projectId, limit, total: sum(column totals), columns }`.

Pagination/scale decisions:

- The board is a bounded preview, not an unbounded collection: `limit` ≤ 50 and active columns ≤ 50. The default UI uses 20 cards per column.
- The full column is reachable through the existing F16 task list, whose `limit` is also capped at 50 and whose page is capped at 1000.
- No transaction is required for this read-only projection. A concurrent write can make a count and a card list differ slightly within one response; the next refetch/retry reconciles. The same predicate guarantees semantic agreement.
- No offset paging exists in the board projection; **View all** uses the list's documented offset pagination. A board-specific cursor/load-more contract is deliberately deferred to F18 if ordering work makes it necessary.
- Worst-case payload is bounded by 50 columns × `limit` cards. The default five-status workflow with 20 cards is ~100 cards. The API does not fetch every task in a large project.
- If per-column query cost is measured as unacceptable, the first optimization is an additive index; a window-function/UNION rewrite is not justified for a portfolio-scale board without evidence.

## Service and repository decisions

- **Service — yes, in the existing task service.** Add `getProjectBoard(...)` to `apps/api/src/services/task.service.ts`. It reuses the task list DTO/select, `toBaseDto`, `buildTaskMetadataWhere`, `escapeLikePattern` (if the implementation later adds card search), `todayInTimeZone`, and the existing access resolver. Authorization, filter composition, counts, per-column bounds, and DTO mapping are non-trivial and should not live in the controller. This mirrors F16's decision to extend the task service rather than create a parallel task-read stack.
- **Cross-feature helper — small export.** Export the existing workflow-default seeding helper from `workflow-status.service.ts` (rename `ensureDefaults` to an exported `ensureWorkflowStatusDefaults`, or add a thin exported wrapper) so the board can lazily seed legacy projects without duplicating the default status list. No behavior change to F13.
- **No new repository.** The board is one status query, one grouped count, and N bounded Prisma reads using existing indexes and nested selects. There is no long/complex reusable SQL join or raw query that justifies a repository abstraction. A repository interface + implementation would add ceremony without a concrete benefit.
- **No new board service file.** Keeping the projection in `task.service.ts` avoids exporting internal DTO mappers or duplicating the task list projection. If the file becomes unwieldy later, extract a pure `task-dto.ts` mapper in a separate refactor; that is not required for F17.
- **Controller/route — thin.** New `board.controller.ts` and `board.routes.ts`; mount once in `routes/index.ts`. Status changes stay on the existing task controller/service.

## React changes

### Routes and navigation

- Add to `apps/web/src/app/routes.tsx` under `/app`:
  `{ path: 'projects/:projectId/board', element: <TaskBoardPage /> }`.
- `apps/web/src/pages/project-detail-page.tsx`: replace the disabled **Board (coming soon)** button with a `Link` to `/app/projects/:projectId/board?workspaceId=…`; update the “Next steps” copy that says the board is a later update.
- `apps/web/src/pages/task-list-page.tsx`: add a **Board** link preserving `workspaceId`; the board page has reciprocal **Task list** and **Back to project** links.

### Types and API client

- `apps/web/src/types/task.ts`: add `TaskBoardFilters` (`assigneeId?`, `priority?`, `labelId?`, `due?`), `TaskBoardStatus` (`id`, `key`, `name`, `category`, `color`, `position`), `TaskBoardColumn` (`status`, `total`, `items: TaskListItem[]`, `hasMore`), and `TaskBoardResponse` (`projectId`, `limit`, `total`, `columns`).
- `apps/web/src/features/projects/task-api.ts`: add `getProjectBoard(workspaceId, projectId, filters = {}, limit = 20)`, building `URLSearchParams` only for present filter values and the bounded limit. Omit empty strings; never send `limit > 50`.
- The existing `listTasks` API remains the **View all** path; no new list endpoint.

### URL state and filter helpers

- New `apps/web/src/features/projects/board-params.ts`:
  - `BOARD_COLUMN_LIMIT = 20`;
  - allowlists for priority and due (reuse the F16 exported constants where practical);
  - `parseBoardParams(searchParams)` with fallbacks for invalid values;
  - `hasBoardFilters(state)`;
  - `buildBoardFilters(state)`;
  - `buildBoardTaskListHref(workspaceId, projectId, statusId, state)` for **View all**, preserving assignee/priority/label/due and setting `archived=ACTIVE`, `sort=updatedAt`, `direction=desc`, `page=1`.
- Filters live in the URL (`useSearchParams`) so refresh and same-project sharing reproduce the board. Column pages are not URL state because F17 does not load more; the board always requests page 1 of each column.

### Page and components

- New `apps/web/src/pages/task-board-page.tsx`:
  - Resolve `workspaceId` from `?workspaceId=` or `useSelectedWorkspace`, same as the task list; sync the selected workspace.
  - Queries: `getProject` (`['project', workspaceId, projectId]`) for access/archive state; `getProjectBoard` (`['board', workspaceId, projectId, filters]`); bounded option queries for labels (`['project-labels', …, 'board-options']`) and active project members (`['project-members', …, 'board-options']`). The board response already contains active statuses, so do not issue a separate status query for rendering/move options.
  - Use `canWriteTasks(project.access)` plus `project.status !== 'ARCHIVED'` for UX gating. The server remains authoritative.
  - Header: project key/name, **Board**, matching-task count, **Back to project**, **Task list**. Archived banner when read-only.
  - A page-level filter card with native, labeled controls; **Reset filters**; a no-match banner when filters are active and `total === 0`.
  - A horizontally scrollable board region with accessible label and keyboard reachability. Render every column, including empty ones.
  - A page-level status-change mutation using `updateTask(workspaceId, projectId, task.id, { statusId })`. Do **not** optimistically reorder/move cards in F17. On success invalidate board/task/list/overview keys and toast; on error keep the card in place, reset the pending state, and show a safe error. Disable the select for the pending card.
  - Loading: `LoadingState`; error: `ErrorState` with retry; no columns: `EmptyState` with a project-settings/back action; no filters/no tasks: columns with empty-column copy; filtered no matches: reset action.
- New `apps/web/src/components/tasks/task-board-filters.tsx`:
  - Assignee select (`Anyone`, `Unassigned`, active project members), priority select, label select, due select. Native controls, labels, visible focus, reset. No status/sort/archived controls.
- New `apps/web/src/components/tasks/task-board-column.tsx`:
  - `<section aria-labelledby>` with a heading containing status name, category, and count (“24 tasks”).
  - Color dot is decorative; text always conveys status/count. Empty state “No tasks in this status” or “No matching tasks.”
  - Card list `<ul>`/`<li>` with a **View all N** link when `hasMore`; the link uses `buildBoardTaskListHref` and preserves filters.
- New `apps/web/src/components/tasks/task-board-card.tsx`:
  - Key, title link to task detail, priority badge, assignee display name/Unassigned, label badges with text, due date (and optional estimate).
  - Status is represented by the column; the card includes a labeled native status `<select>` when `canWrite` and the project/task are not archived. `aria-label` includes the task key, e.g. “Move ALPHA-12 to status”; current active status selected; all active statuses from the board response are options. A pending status shows a disabled/aria-busy state. No drag affordance.
  - Do not put interactive controls inside the title link. Title link and select are separate focusable elements.
- Reuse `Card`, `Button`, `Input`, `Badge`, `EmptyState`, `ErrorState`, `LoadingState`, `TASK_PRIORITY_LABELS`/`TASK_PRIORITY_VARIANTS`, and semantic tokens from `docs/ui-registry.md`. No new UI system or package.
- `apps/web/src/components/tasks/task-utils.ts`: add `['board', workspaceId, projectId]` invalidation to `invalidateTaskData` so status changes, task edits, archive/restore, label changes, and workflow status changes refresh an open board.

### Server state/cache behavior

- Board data stays in TanStack Query; do not mirror columns/cards in a separate client store. The only local state is transient filter input/focus and the pending status mutation.
- Query keys include workspace, project, and the parsed filter object, preventing cross-workspace/cross-filter cache reuse. The existing workspace switch clears the query cache.
- After a status change, invalidate `['board', …]`, `['tasks', …]`, `['task', …]`, `['project-overview', …]`, and `['project', …]`; the API/DB remains authoritative.
- No optimistic card movement in F17; if a concurrent user changes the task, the refetched board wins and the toast/error reports the result. F18 adds optimistic ordering/rollback.

### Loading, empty, error, and accessibility states

- Loading: board `LoadingState`; project loading blocks the page with a labeled loading state.
- Error: `ErrorState` with retry for project/board failures; option-query failures must not crash the board (render filters with available options plus a small non-blocking warning).
- Empty: no active columns → setup empty state; no tasks → every column with an empty state; filters active with no matches → no-match banner + reset. A no-column state must not imply the project is broken if the viewer lacks configuration permission.
- Read-only: archived project banner; viewers/guests see no status controls. Status changes are still server-denied if attempted directly.
- Keyboard: native selects/buttons, visible focus, labeled controls, semantic headings, `role="region"`/`aria-label` or an equivalent accessible scroll region, and text counts. The board must remain usable without drag-and-drop; F18 adds drag as an enhancement, not the only path.
- Responsive: horizontal board scrolling with fixed/min column widths; controls remain reachable; no horizontal page overflow beyond the board region; mobile stacks filters above the board.
- Color is never the only status/priority cue; badges and names are present.

## Realtime, storage, and jobs

None. Feature 17 adds no Socket.IO connection/events/rooms, no Redis/BullMQ jobs, no S3 objects, and no background processing. Realtime board updates are Feature 26; board ordering/optimistic movement is Feature 18.

## Test matrix

Backend integration tests (`apps/api/tests/board.test.ts`, real isolated `taskforge_test` MySQL database, Supertest):

| ID | Case | Expected |
|---|---|---|
| T1 | Board for a project with default statuses and tasks in several statuses | `200`; active columns only, ordered by `position` then `id`; empty columns present; tasks grouped correctly |
| T2 | Tasks in an inactive status plus active tasks | inactive-status column absent and its tasks excluded; same tasks still readable through the task list/detail |
| T3 | More tasks than `limit`; default, max, and invalid `limit` | at most `limit` items per column; true `total`/`hasMore`; invalid `0`/`51` → `400 VALIDATION_ERROR` |
| T4 | Assignee (including `UNASSIGNED`), priority, label, and due filters alone | only matching cards in every column; per-column and board totals match the same predicate |
| T5 | No token/revoked session | `401 UNAUTHENTICATED`; no board data |
| T6 | Guessed/cross-workspace project ID; private-project non-member; guest without explicit access; viewer/guest with access | `404 PROJECT_NOT_FOUND` for non-readers; `200` for authorized readers with only that project's cards |
| T7 | Archived project | board `200` and readable; status PATCH returns `409 PROJECT_ARCHIVED` |
| T8 | Card DTO projection | no `description`, email, password hash, token, internal flag, or raw Prisma record; labels/assignee/status safe and labels sorted |
| T9 | Nested card data | assignee/creator/labels/status returned in the same column queries; no per-card follow-up queries (query-shape inspection) |
| T10 | Combined filters and foreign `labelId` | intersection correct; a label from another project matches no rows; counts/items agree |
| T11 | Authorized contributor changes a card's status via the existing task PATCH, then refetches the board | task moves to the target column; counts update; task DTO valid |
| T12 | Viewer/guest status change; archived task; foreign/inactive status; unknown task | `403 FORBIDDEN`, `409 TASK_ARCHIVED`, `404`/`400`, `404 TASK_NOT_FOUND`; no data leak |
| T13 | Large column beyond preview limit; **View all** list query with the same filters/status | board is bounded and reports hidden count; task list returns the full paginated column with the same rows |
| T14 | Legacy project with zero workflow statuses | board triggers the existing default seeding; active default columns appear once |
| T15 | Project overview/list vs board counts with inactive-status tasks | board total excludes inactive-status tasks; overview/list remain consistent with their documented scope |
| T16 | Due filters around actor time zones (`Pacific/Kiritimati`, `Pacific/Midway`, UTC) | `OVERDUE`/`UPCOMING` use the actor's calendar date, not the client/server UTC date |
| T17 | Untrusted `workspaceId`/`projectId`/`assigneeId` values and forged IDs | no cross-tenant rows; filters cannot widen the project scope |

Unit/helper tests (extend `apps/api/tests/task-filters.test.ts` or add `board-query.test.ts`):
- Board query schema defaults/limits and rejection of invalid enum/limit values.
- Any exported workflow-default helper remains idempotent and archived-project-safe.
- `buildTaskMetadataWhere` composition remains unchanged; board-specific status/tenant scoping is asserted.

Frontend tests (`apps/web/tests/board-page.test.tsx` plus updates):

| ID | Case | Expected |
|---|---|---|
| F1 | Default board render with mocked board/project responses | ordered columns, counts, cards with key/title/priority/assignee/labels/due, empty-column state |
| F2 | Change/reset each filter | URL updates, board query key/filters update, all columns refetch from the same state |
| F3 | Column with `hasMore` | “Showing 20 of N”, **View all** link includes `workspaceId`, `statusId`, and preserved filters |
| F4 | Status select success and failure | PATCH called with `statusId`; pending/disabled state; success invalidates board; failure leaves card in place and shows a safe error |
| F5 | Archived project | read-only banner; no status selects; board still renders |
| F6 | Viewer/guest with read access | cards visible; no status controls; no write-only actions |
| F7 | Loading, error/retry, no active columns, empty board, filtered no-match | distinct state copy and retry/reset actions; no crash on malformed URL values |
| F8 | Project detail/task list navigation | **Board** link enabled from project detail; board/task list links preserve `workspaceId` |
| F9 | Accessibility/keyboard | labeled filters, accessible column headings/counts, keyboard status select, focus styles, horizontal scroll region, text not color-only |
| F10 | Option-query failure | board still renders; filters degrade gracefully with a non-blocking warning |

Critical E2E (Playwright, when browser binaries are available): a manager opens a project board, sees columns/cards/counts, filters by priority, moves a task via the status select, and a viewer with access sees the same board read-only. This is **not run during architecture**.

## Security and performance risks

- **Tenant isolation:** `resolveProjectAccess` plus `where.projectId` and active status IDs scoped to the authorized project; guessed/cross-workspace IDs return opaque `404`; filters cannot widen scope.
- **Private data:** only authorized project readers receive cards/counts; the card DTO omits `description` and never includes emails, password hashes, tokens, session data, or raw Prisma records. Counts do not expose other projects.
- **Authorization:** reads require current project access; status changes reuse `canWriteTaskAccess` and revalidate same-project active status ownership. Hiding the select is not an authorization boundary.
- **Mass assignment/injection:** no body on GET; query values are Zod-validated primitives; status IDs and filter IDs are checked against the authorized project through the query predicate/service. No raw query string is interpolated into Prisma.
- **Bounded loading:** per-column `limit` ≤ 50, active columns ≤ 50, no unbounded board `findMany`, no every-task payload for large projects. **View all** uses the bounded F16 list.
- **N+1 / over-fetch:** one grouped count plus one bounded query per active column; nested `select` for labels/assignee/status/creator; no per-card queries. N is the number of columns (max 50), not the number of tasks.
- **Index/query cost:** existing `(projectId, statusId)` and `(projectId, archivedAt, updatedAt, id)` indexes; per-column `archivedAt` + sort may filesort. Measure with representative fixtures; add only a reviewed additive index if needed.
- **Concurrency:** board is read-only; counts/items may diverge slightly under concurrent writes and reconcile on refetch. Status changes are last-write-wins with server validation; F18 owns optimistic concurrency/versioning. No silent client-side reordering in F17.
- **Inactive-status visibility:** tasks in deactivated statuses disappear from the board by F13 design but remain available in list/detail; this is documented so users are not silently locked out of editing them.
- **XSS:** card titles, labels, and names are rendered as text by React; no HTML injection or Markdown rendering in F17.
- **Rate limiting:** global `/api/v1` limiter applies; no dedicated board limiter is needed unless F41 measurement shows abuse.
- **Payload size:** default UI is 20 cards/column; API maximum is bounded. No descriptions, attachments, comments, or activity payloads.
- No secrets, `.env` values, presigned URLs, or sensitive personal data are read, logged, or returned.

## Rollout and compatibility

- Purely additive board GET route and React page; existing task/status/project endpoints and DTOs remain unchanged.
- The existing task PATCH is reused for status changes; no new mutation contract.
- The existing `TaskListItemDto`/list select is reused; no breaking DTO change. `ProjectWorkflowStatus` and `Task` schemas are unchanged.
- Project detail's Board action changes from disabled to a link; task list gains a Board link. Update any tests/copy that asserted “coming soon.”
- No new environment variables, packages, CI workflow, Socket.IO, S3, or queue infrastructure.
- No migration is expected. If measurement justifies an additive index, it is a separate reviewed migration (`CREATE INDEX` only) with a drop-index rollback in a new migration; never edit an applied migration.
- Rollback: remove the new route/page/navigation and the exported helper wrapper; no user data is modified. If an index was added, drop it in a new migration.

## Implementation sequence (after approval)

1. Add `board.schemas.ts`; export the idempotent workflow-defaults helper from `workflow-status.service.ts` without changing F13 behavior.
2. Add `getProjectBoard` to `task.service.ts` using the existing DTO/select/filter helpers; add the thin controller, `board.routes.ts`, and mount it in `routes/index.ts`.
3. Backend integration tests T1–T17; focused API run. Inspect query shape for no per-card queries.
4. Frontend types/API client, `board-params.ts`, board page, filters/column/card components, route, and project-detail/task-list navigation.
5. Add `['board', …]` to `invalidateTaskData`; verify status-change invalidation and read-only gating.
6. Frontend tests F1–F10; update project-detail/task-list tests for the new links.
7. Run `EXPLAIN`/`EXPLAIN ANALYZE` on representative per-column queries; add only the single additive index if justified, then regenerate/apply migrations with the documented non-interactive flow.
8. Run the full checks below, inspect the final diff, and report exact outcomes. Do not start Feature 18.

## Verification commands available in this repository

```bash
pnpm --filter @taskforge/api exec vitest run tests/board.test.ts tests/task-filters.test.ts
pnpm --filter @taskforge/api test
pnpm --filter @taskforge/web exec vitest run tests/board-page.test.tsx tests/project-detail-page.test.tsx tests/task-list-page.test.tsx
pnpm --filter @taskforge/web test
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm db:generate
pnpm db:deploy
pnpm db:migrate:test
pnpm db:status
pnpm db:status:test
git diff --check
pnpm test:e2e
```

- `pnpm db:generate` is only needed if the schema/generated client changes; F17 expects no schema change.
- If the optional board index is adopted, generate SQL with `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, review it, then apply with `pnpm --filter @taskforge/api db:deploy` and `db:migrate:test` (non-interactive pattern recorded in `memory.md`).
- `pnpm test:e2e` requires Playwright browser binaries; record it as blocked if Chromium is unavailable.
- Never run destructive reset/drop commands against shared databases. No application code, migration, or package change is made by this architecture step.
