# Feature 16 — Task list view, filters, sorting, and pagination

Spec status: Draft for review. No application code, migration, or package change is produced by this spec. Implementation requires explicit approval in a later `/develop` request.

## Overview alignment

- Feature number/title: Feature 16 — Task list view, filters, sorting, and pagination.
- Dependencies: Feature 14, Feature 15.
  - Dependency status: **met**.
  - Evidence: Feature 14 committed as `b6a4fc0 feat(tasks): add task creation, editing, viewing and archiving (Feature 14)`; Feature 15 committed as `b327d9a feat(tasks): add task assignment, priority, labels, dates, and estimates (Feature 15)`. `memory.md` records both as approved, implemented, and verified. Read authorization (Feature 11, `c1f14c3`) and configured statuses (Feature 13, `6a69aa3`) are implemented prerequisites this feature reuses.
  - Repository evidence: `apps/api/src/services/task.service.ts` (`taskSelect`, `TaskDto`, `buildTaskMetadataWhere`), `apps/api/src/schemas/task.schemas.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/project-access.ts`, `apps/api/src/policies/workspace.policy.ts`, `apps/api/prisma/schema.prisma` (`Task`, `TaskLabel`, `ProjectLabel`, `ProjectWorkflowStatus`), `apps/api/tests/task-filters.test.ts`, `apps/web/src/pages/projects-page.tsx` (URL-driven list pattern), `apps/web/src/pages/project-detail-page.tsx`, `apps/web/src/features/projects/task-api.ts`, `apps/web/src/types/task.ts`.
- In scope honored: paginated project task list; search by key/title; filters for status, assignee, priority, label, due-date state, archived state; sorting by created, updated, due date, priority, and key; URL-preserved filter/sort/page state; clear loading/empty/no-match states. No bulk selection or bulk mutation (the overview allows selection UI only if bulk actions are separately scoped; they are not).
- Out of scope honored: global/workspace-wide search (Feature 31), saved views (Feature 33), large-scale export, board view (Feature 17), drag-and-drop ordering (Feature 18), subtasks (Feature 19), comments/attachments/activity (Features 20–23), realtime (Features 25–27), notifications (Feature 28), analytics (Feature 34). No new env vars, packages, Redis/BullMQ, Socket.IO, or S3 objects.

### Overview acceptance criteria → test matrix

| Overview acceptance criterion | Covered by |
|---|---|
| Users see only tasks from the authorized project. | T1, T5, T6, T7 |
| Search, filters, and sorting can be combined and reset. | T8, T9, T10, T11, T12, F2, F3 |
| Pagination is stable and does not expose unbounded data. | T2, T3, T17, F4 |
| URL state can be refreshed/shared within the same authorized project. | F1, F2, F3, F4, F6 |
| Empty and no-match results are clear. | F5 |

### Documented refinements of overview rules

These decisions must be written down before implementation (shared product rule: a feature may refine a rule only by documenting it).

- **R1 — Real overview task summary (fulfils Feature 12's approved deferral).** Feature 12's approved spec states the `taskSummary` placeholder must be extended to real bounded counts "at that point" Feature 14 introduces tasks (`docs/specs/feature-12-project-overview-dashboard.md:61,146`). That follow-up was skipped by F14/F15. Feature 16 completes it for the project landing page: `available: true`, `total`, `byStatus`, `overdue`, `dueSoon` from bounded aggregations, scoped by `projectId` and access. `dueSoon` is defined as active tasks with `today <= dueDate <= today + 7 days` (calendar dates). If strict F16 scope is preferred at approval, R1 may be dropped and remain a documented F12 gap.
- **R2 — Due-state reference date comes from the actor's stored time zone.** Similar to Feature 32's date-grouping rule, `OVERDUE`/`UPCOMING` are calendar-date comparisons against "today" computed in `User.timeZone` (Feature 6, `apps/api/prisma/schema.prisma:25`), never from a client-supplied date and never from the server's UTC date. Date-only `@db.Date` semantics from Feature 15 are preserved.
- **R3 — Default listing excludes archived tasks.** Archived tasks remain readable; `archived=ACTIVE|ARCHIVED|ALL` (default `ACTIVE`) selects scope. Matching an archived task still yields a read-only detail page.
- **R4 — Literal search semantics.** `q` is treated as a literal substring: LIKE metacharacters `\`, `%`, `_` are escaped before the `contains` predicate so a search for `%` does not match every task.
- **R5 — Sort semantics are explicitly defined.** `priority` sorts by the Prisma/MySQL enum ordinal (`LOW < MEDIUM < HIGH < URGENT`), `key` sorts lexicographically (not numerically; `TF-10` sorts before `TF-2`), and `dueDate` ascending places `NULL` first (MySQL default NULL ordering). These are documented so no hidden natural/due-date expectation is invented.

## Goal

Give every authorized reader of a project a fast, bounded, URL-addressable table of that project's tasks with trustworthy search, filters, sorting, and pagination. The API and MariaDB remain authoritative; the page never downloads the whole project into the browser.

## Non-goals

- No board/Kanban rendering or drag-and-drop (Features 17–18).
- No global search, saved views, or export (Features 31, 33).
- No bulk selection or bulk mutation.
- No task mutation from this page; creation/editing remain on the existing project/task screens.
- No full-text search, description search, faceting, or multi-value filters in this feature.
- No realtime refresh; a manual refresh re-runs the query (Feature 26 later).

## User flows

1. A member opens a project and chooses **Task list**. The page loads the first page (default `updatedAt desc`, active tasks only) with filters from the URL if present.
2. The user types a key/title search and/or chooses status, assignee (including **Unassigned**), priority, label, due state, and archived scope. Each change resets to page 1 and updates the URL.
3. The user sorts by key, priority, due date, updated, or created, and toggles direction. The URL reflects the sort and direction.
4. The user pages forward/back; the URL page updates and the query refetches. Filters/sort/page survive a browser refresh and can be shared with another already-authorized project member.
5. A project with no tasks shows **No tasks yet**; a filtered search with no results shows **No tasks match these filters** with a reset action. A viewer or guest-with-access sees the same read-only table with no write controls.
6. (R1) The project landing page shows real task totals, per-status counts, overdue, and due-soon counts with a link to the list.

## Acceptance criteria

- The list endpoint requires authentication and current project read access; a non-reader or a guessed/cross-workspace project ID returns an opaque `404`.
- Only tasks whose `projectId` is the authorized project are returned; a `statusId` or `labelId` from another project cannot leak rows.
- Default response excludes archived tasks, orders by `updatedAt desc` with `id` as a stable tie-breaker, and returns at most `limit` (max 50) items plus `page`, `limit`, and `total`.
- Search matches task key or title substrings; literal `%`/`_` do not broaden results.
- Status, assignee (including unassigned), priority, label, due-state, and archived filters each work alone and combined; filters can be cleared/reset.
- Sort and direction are allowlisted; invalid values return `400 VALIDATION_ERROR`, never a raw SQL/Prisma error.
- `OVERDUE`/`UPCOMING` use the actor's time-zone calendar date (R2).
- Archived projects still allow listing; archived task rows are visibly marked.
- The list DTO omits `description` and never exposes emails, password hashes, tokens, or internal flags.
- The UI shows loading, error (with retry), empty, no-match, and permission-denied behavior; all controls are labeled and keyboard reachable; sortable headers expose `aria-sort`.
- (R1) The project overview returns real bounded task counts and remains correctly scoped; the existing F12 overview test is updated accordingly.

## Assumptions (non-blocking)

- **A1** — “Assignee eligible” for filtering needs no eligibility re-validation: filtering by a user ID returns only tasks in the authorized project already assigned to that ID (or none). Eligibility was enforced at assignment time (F15).
- **A2** — `UPCOMING` means `dueDate >= today` (includes today); `OVERDUE` means `dueDate < today`; `NONE` means `dueDate IS NULL`.
- **A3** — Single-value filters (one status, one assignee, one priority, one label, one due state) are sufficient for F16; multi-select is deferred to F31/F33.
- **A4** — Offset pagination with numbered pages is the right fit for a table with arbitrary sort; cursor pagination is deferred unless later measurement shows offset is inadequate.
- **A5** — Search is case-insensitive because all tables use `utf8mb4_unicode_ci` (verified in the initial migration SQL). Prisma's MySQL connector does not support `mode: 'insensitive'`, so collation governs.
- **A6** — Description search is excluded (in-scope makes it conditional on acceptable performance); list rows omit `description` entirely.
- **A7** — `page` is capped at 1000 and `limit` at 50 to bound `skip` and payload size.
- **A8** — No dedicated rate limiter is added; the global `/api/v1` limiter applies. A dedicated search limiter can be added in Feature 41 if abuse is observed.
- **A9** — Existing `TaskMetaSummary` (built for F16/F17) can accept a list item because the list item is a structural subset of `Task` (all fields except `description`).

## Unresolved questions (non-blocking; recommend the stated default)

1. Keep R1 (real overview counts) inside this feature, or defer it again? Recommendation: include it — it is small, bounded, and already promised by the approved F12 spec.
2. Is the 7-day `dueSoon` window acceptable for the overview? Recommendation: yes; document it and revisit under Feature 34 analytics.
3. Should multi-value priority/label filters ship now? Recommendation: no; single-value now, multi-select with F31/F33.

## API endpoints

Base mount already exists: `/api/v1/workspaces/:workspaceId/projects/:projectId/tasks` (`apps/api/src/routes/index.ts:37`).

### `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks`

List tasks for one authorized project. Read-only; available to any current project reader, including workspace `VIEWER` and a `GUEST` with explicit project access. Works for archived projects (read allowed).

Query parameters (all optional unless noted):

| Param | Type | Rules | Default |
|---|---|---|---|
| `page` | integer | `1..1000` | `1` |
| `limit` | integer | `1..50` | `20` |
| `q` | string | trimmed, `1..100`; literal substring of `key` or `title` | none |
| `statusId` | string | `1..64`; must belong to the project to match (otherwise empty) | none |
| `assigneeId` | string | `1..64` user ID, or the literal `UNASSIGNED` | none |
| `priority` | enum | `LOW`/`MEDIUM`/`HIGH`/`URGENT` | none |
| `labelId` | string | `1..64`; matched with `projectId` (otherwise empty) | none |
| `due` | enum | `OVERDUE`/`UPCOMING`/`NONE` | none |
| `archived` | enum | `ACTIVE`/`ARCHIVED`/`ALL` | `ACTIVE` |
| `sort` | enum | `createdAt`/`updatedAt`/`dueDate`/`priority`/`key` | `updatedAt` |
| `direction` | enum | `asc`/`desc` | `desc` |

Success `200`:

```json
{
  "data": {
    "items": [
      {
        "id": "cuid",
        "workspaceId": "cuid",
        "projectId": "cuid",
        "key": "ALPHA-12",
        "title": "Ship the list view",
        "statusId": "cuid",
        "status": { "id": "cuid", "key": "IN_PROGRESS", "name": "In Progress", "category": "IN_PROGRESS", "color": "#..." },
        "createdBy": { "id": "cuid", "displayName": "Ada" },
        "assigneeId": "cuid|null",
        "assignee": { "id": "cuid", "displayName": "Grace" },
        "priority": "HIGH",
        "startDate": "2026-06-01",
        "dueDate": "2026-06-10",
        "estimate": 5,
        "labels": [{ "id": "cuid", "name": "backend", "color": "#..." }],
        "archivedAt": null,
        "createdAt": "2026-06-01T10:00:00.000Z",
        "updatedAt": "2026-06-02T08:30:00.000Z"
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 137
  }
}
```

Errors: `401 UNAUTHENTICATED`; `404 PROJECT_NOT_FOUND` (unknown project, non-reader, cross-workspace); `400 VALIDATION_ERROR` with sanitized field details for bad query values. No `403` is returned for reads (consistent with F11/F14 opaque-404 behavior).

## Zod schemas

Add to `apps/api/src/schemas/task.schemas.ts`:

```ts
export const taskListSortSchema = z.enum(['createdAt', 'updatedAt', 'dueDate', 'priority', 'key']);
export const taskListDirectionSchema = z.enum(['asc', 'desc']);
export const taskArchivedFilterSchema = z.enum(['ACTIVE', 'ARCHIVED', 'ALL']);
export const taskDueFilterSchema = z.enum(['OVERDUE', 'UPCOMING', 'NONE']);

export const taskListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().min(1).max(100).optional(),
  statusId: z.string().min(1).max(64).optional(),
  assigneeId: z
    .union([z.literal('UNASSIGNED'), z.string().min(1).max(64)])
    .optional(),
  priority: taskPrioritySchema.optional(),
  labelId: z.string().min(1).max(64).optional(),
  due: taskDueFilterSchema.optional(),
  archived: taskArchivedFilterSchema.default('ACTIVE'),
  sort: taskListSortSchema.default('updatedAt'),
  direction: taskListDirectionSchema.default('desc'),
});

export type TaskListQueryInput = z.infer<typeof taskListQuerySchema>;
```

- Reuse `projectIdParamSchema` for params.
- Zod's default object behavior strips unknown query keys; repeated `priority=A&priority=B` yields an array and fails the enum → `400`, which is acceptable for single-value filters.
- Empty strings fail `min(1)`; the client omits empty params.
- No environment or configuration changes.

## Authentication and authorization

- Route: `tasksRouter.get('/', requireAuth, ...taskController.list)` declared before `/:taskId` for clarity (`apps/api/src/routes/tasks.routes.ts`).
- Controller follows the existing pattern: `requireRequestAuth`, `getValidated`, `next(error)`, `res.status(200).json({ data })`.
- `listTasks` first calls `resolveProjectAccess(workspaceId, projectId, actorUserId)` (`apps/api/src/services/project-access.ts:24`). This verifies active workspace membership, project workspace consistency, project visibility/membership, and returns `workspaceRole`/`projectRole`. Non-readers get `404 PROJECT_NOT_FOUND`.
- Read-only: do **not** call `assertProjectNotArchived` and do **not** apply `canWriteTaskAccess`; any reader may list. Archived projects remain listable.
- Trusted server-derived values: actor ID from `req.auth.userId`; `workspaceId`/`projectId` from validated params; tenant scoping via `where.projectId` (and `resolveProjectAccess` verifying the workspace). Nothing tenant/role-related is read from the body or query.
- No CSRF concern: GET with bearer access token.

## Prisma changes

No schema change is required: `Task` already has `archivedAt`, `statusId`, `assigneeId`, `priority`, `dueDate`, `createdAt`, `updatedAt`, `key`, and label links (`apps/api/prisma/schema.prisma:335-368`; `TaskLabel`/`ProjectLabel` at `:304-333`).

Existing indexes relevant to F16:
- `@@unique([projectId, key])` — key equality/sort prefix.
- `@@index([projectId, statusId])` — status filter.
- `@@index([projectId, archivedAt, createdAt, id])` — active scope + created sort.
- `@@index([projectId, assigneeId])` — assignee filter.
- `@@index([projectId, priority])` — priority filter/sort.
- `@@index([projectId, dueDate])` — due filter/sort.
- `TaskLabel @@index([projectId, labelId])` — label filter.

Only candidate addition: `@@index([projectId, archivedAt, updatedAt, id])` for the default `updatedAt` sort under the `archivedAt IS NULL` scope. Do **not** add it speculatively: during implementation, run `EXPLAIN` against a representative fixture; add a single additive migration only if a filesort/row count is clearly unacceptable. No deletion/retention changes; archived tasks remain soft-archived, no hard delete.

## Query shape, pagination, transactions, scale

- Build `where: Prisma.TaskWhereInput = { projectId }`, then:
  - `archived === 'ACTIVE'` → `archivedAt: null`; `'ARCHIVED'` → `archivedAt: { not: null }`; `'ALL'` → omit.
  - `q` → escape LIKE metacharacters via a pure helper, then `OR: [{ key: { contains } }, { title: { contains } }]`.
  - `statusId` → `statusId`.
  - metadata filters → pass only present keys to the existing pure `buildTaskMetadataWhere` (`apps/api/src/services/task.service.ts:559`), mapping `assigneeId: 'UNASSIGNED'` → `null` and supplying `{ referenceDate: todayInTimeZone(actor.timeZone), projectId }` for `due` and label scoping.
- `orderBy` is an explicit allowlist map: `[{ [field]: direction }, { id: direction }]`. Never interpolate a raw field name.
- Offset pagination: `skip: (page - 1) * limit`, `take: limit`. Run `Prisma.task.findMany` and `Prisma.task.count` with the same `where` in `Promise.all`.
- Response `total` supports page counts; a page beyond the last result returns an empty `items` with the true `total`.
- Tradeoff (documented per the overview rule): offset is simple, supports page numbers and arbitrary sort, and is bounded by `page <= 1000`/`limit <= 50`. Concurrent inserts/updates can shift rows between pages (known limitation, not corruption). Cursor pagination is deferred to Feature 31 or if measurement shows offset is inadequate.
- Query count: access resolution (3 queries) + actor `timeZone` lookup (1) + list and count (2) ⇒ constant, no per-row queries. Labels come from a nested `select` on `TaskLabel`/`ProjectLabel`, so no N+1.
- Search uses `LIKE '%q%'` and cannot use a B-tree prefix; it is bounded by `projectId` and `q <= 100`, acceptable at portfolio/project scale. Full-text/global search is Feature 31.
- No transaction: read-only, single consistent snapshot per statement is sufficient. No side effects.

## Service and repository decisions

- **Service:** extend the existing `apps/api/src/services/task.service.ts` with `listTasks(...)`, `taskListItemSelect`, `toListItemDto`, and exported pure helpers `todayInTimeZone(timeZone, now?)` and `escapeLikePattern(value)`. Rationale: authorization, filter composition, sorting, and DTO mapping are non-trivial and reused later (F17/F31); the task service already owns task reads/writes.
- **No new service file** and **no repository layer:** this is one query pair plus `count`, with no complex joins beyond a nested label select and no reuse that would justify an abstraction. Adding a repository interface/implementation would violate the project's "no ceremony" rule.
- `buildTaskMetadataWhere` stays pure and unchanged; list-specific concerns (search/status/archived/sort/pagination) are composed in `listTasks`.

## React changes

### Routes

Add to `apps/web/src/app/routes.tsx` under `/app`:
`{ path: 'projects/:projectId/tasks', element: <TaskListPage /> }`
Keep the existing `projects/:projectId/tasks/:taskId` detail route.

### Types and API client

- `apps/web/src/types/task.ts`: add `TaskListItem = Omit<Task, 'description'>`, `TaskListFilters` (page, limit, q, statusId, assigneeId, priority, labelId, due, archived, sort, direction), and `TaskListResponse { items: TaskListItem[]; page: number; limit: number; total: number }`.
- `apps/web/src/features/projects/task-api.ts`: add `listTasks(workspaceId, projectId, filters)` building a bounded `URLSearchParams` (omit empty values; never send `limit > 50`).
- Widen `TaskMetaSummary` (`apps/web/src/components/tasks/task-meta-summary.tsx`) to accept `TaskListItem`; `Task` remains assignable.
- `apps/web/src/components/tasks/task-utils.ts`: add `['tasks', workspaceId, projectId]` to `invalidateTaskData` so task create/edit/archive invalidates any open list.

### Page and components

- New `apps/web/src/pages/task-list-page.tsx`:
  - Resolves `workspaceId` from `?workspaceId=` or the selected-workspace context (same pattern as `ProjectDetailPage`), and syncs the selection.
  - Parses URL state with allowlist helpers (`statusId` is an opaque ID; `priority`/`due`/`archived`/`sort`/`direction` validated; `page` clamped).
  - `useQuery({ queryKey: ['tasks', workspaceId, projectId, filters], queryFn, enabled })`.
  - Option queries (bounded, cached, reused from existing panels): `listWorkflowStatuses`, `listProjectLabels(page 1, limit 50)`, `listProjectMembers(page 1, limit 50, ACTIVE)`.
  - Header: project context, "Back to project" link, result count ("Showing X–Y of Z tasks"), optional active-filter count.
- New `apps/web/src/components/tasks/task-list-filters.tsx`: accessible search input and labeled selects for status/assignee (with **Unassigned**)/priority/label/due/archived, plus sort select + direction toggle and **Reset filters**. Every change resets `page`.
- New `apps/web/src/components/tasks/task-list-table.tsx`: responsive, horizontally scrollable table with `<caption class="sr-only">`, `scope="col"` headers, and sort buttons for Key/Priority/Due/Updated with `aria-sort`. Columns: Key, Title (link to detail), Status, Assignee, Priority, Labels, Due, Updated. Archived rows show an **Archived** badge.
- New `apps/web/src/components/tasks/task-priority-badge.tsx` (or reuse existing priority mapping) for consistent priority cues.
- Reuse `Card`, `Button`, `Input`, `Badge`, `EmptyState`, `ErrorState`, `LoadingState`; no new UI system or dependency.
- Project detail (`apps/web/src/pages/project-detail-page.tsx`): replace the disabled **Task list (coming soon)** button with a link to `tasks?workspaceId=…`; update the "Next steps" copy. With R1, render real `taskSummary` counts (total, per-status, overdue, due-soon) and a "View all tasks" link; remove "Tasks are not available yet."

### URL/server-state behavior

- All filter/sort/page state lives in the URL (`useSearchParams`), so refresh and same-project sharing reproduce the view; TanStack Query keys include the parsed filter object.
- Invalid/unknown URL values fall back to defaults without crashing the page (the server still validates independently).
- No optimistic updates, no local mirror of server rows; only transient input focus state is local.

### Loading/empty/error/accessibility

- Loading: `LoadingState`; pending refetch keeps the previous table visible.
- Error: `ErrorState` with retry (covers `404` as "project unavailable or no access").
- Empty: no tasks in scope → "No tasks yet"; filters active → "No tasks match these filters" + Reset.
- Read-only for everyone on this page; no create/edit/archive controls. Creation remains on project detail.
- Keyboard: native controls, visible focus, labeled inputs, table headers, pagination buttons; `aria-sort` only on the active sort column; status/labels rendered with text, not color alone.

## Realtime / storage / jobs

None. Feature 16 adds no Socket.IO events, rooms, S3 objects, BullMQ/Redis jobs, or background processing. Realtime list refresh belongs to Feature 26.

## Test matrix

Backend integration tests (`apps/api/tests/task-list.test.ts`, real isolated `taskforge_test` MariaDB, Supertest):

| ID | Case | Expected |
|---|---|---|
| T1 | Default list for project with active + archived tasks | `200`, active only, `updatedAt desc` then `id`, bounded page |
| T2 | Page/limit paging over multiple rows | correct slice, stable order, `total` independent of page |
| T3 | Invalid `page` (0, 1001), `limit` (0, 51), `priority`, `due`, `archived`, `sort`, `direction`, `q > 100` | `400 VALIDATION_ERROR`, sanitized details |
| T4 | No token / revoked session | `401`, no data |
| T5 | Guessed/cross-workspace project ID; unknown ID | `404 PROJECT_NOT_FOUND` |
| T6 | `VIEWER`, `GUEST` with explicit access, workspace `MEMBER` on `WORKSPACE` project | `200`; guest without access `404` |
| T7 | Archived project | list still `200` |
| T8 | `archived=ACTIVE|ARCHIVED|ALL` | correct subsets; archived rows carry `archivedAt` |
| T9 | Search by key substring, title substring, mixed case; literal `%` and `_` | matches expected; literal metacharacters do not broaden results |
| T10 | Each metadata filter: `statusId`, `assigneeId`, `UNASSIGNED`, `priority`, `labelId`, `due` states | correct rows only |
| T11 | All filters combined | intersection; clearing all returns default |
| T12 | Sort by each allowlisted field asc/desc; invalid sort/direction | ordered as allowlisted; invalid `400` |
| T13 | Sort semantics: priority ordinal, key lexicographic, due NULL-first asc | documented behavior asserted |
| T14 | `OVERDUE`/`UPCOMING` with actor time zones near UTC midnight (e.g. `Pacific/Kiritimati`, `Pacific/Midway`) | different calendar-date reference per user, no client date |
| T15 | DTO projection | no `description`, email, password hash, token, or internal flag; labels sorted; dates `YYYY-MM-DD` |
| T16 | Another project's `statusId`/`labelId` in query | empty result, no data leak |
| T17 | More rows than `limit` | at most `limit` items; `total` true count |
| T18 | (R1) overview `taskSummary` | `available: true`; `total`, `byStatus`, `overdue`, `dueSoon` correct, active-only, project-scoped; existing F12 test updated |
| T19 | Query shape | constant query count (access + time zone + list + count); labels via nested select, no per-row queries |
| T20 | Unauthenticated/forged `workspaceId`/`projectId` mismatch | `404`/`400`, no writes (GET only) |

Unit tests (`apps/api/tests/task-filters.test.ts` extension or new `task-list-query.test.ts`):
- `escapeLikePattern` escapes `\`, `%`, `_`; plain text unchanged.
- `todayInTimeZone` returns `YYYY-MM-DD` for fixed instants across +14/−11/UTC and falls back safely on an invalid zone.
- Existing `buildTaskMetadataWhere` cases remain green.

Frontend tests (`apps/web/tests/task-list-page.test.tsx` and updates):

| ID | Case | Expected |
|---|---|---|
| F1 | Default render with mocked response | table rows, count text, loading state |
| F2 | Change each filter/search | URL updated, `page` reset, API called with parsed values |
| F3 | Sort header/select + direction toggle | URL/query update; active header has `aria-sort` |
| F4 | Pagination next/previous | page updates; disabled at bounds; out-of-range safe |
| F5 | Empty vs no-match | distinct copy; Reset clears filters |
| F6 | Error state + retry; malformed URL params | retry refetches; invalid values ignored safely |
| F7 | Archived rows | **Archived** badge; no write controls present |
| F8 | Project detail navigation + R1 summary | Task list link enabled; "coming soon" copy removed; real counts rendered |

Critical E2E (Playwright, when browser binaries are available): a manager creates several tasks, filters by priority, sorts by due date, pages, and a viewer sees the same list read-only — **not run during architecture**.

## Security and performance risks

- **Tenant isolation:** `resolveProjectAccess` plus `where.projectId`; cross-workspace/guessed IDs return opaque `404`; filters cannot widen scope.
- **Mass assignment / injection:** only validated query primitives are used; sort/direction come from explicit enum allowlists, never raw strings into Prisma.
- **LIKE wildcard abuse:** escape `\`, `%`, `_`; cap `q` at 100; no description search.
- **Unbounded loading:** limit ≤ 50, page ≤ 1000, `total` via indexed count, list DTO excludes the 5000-char description.
- **N+1 / over-fetch:** one nested label select; explicit scalar projection; no per-row user lookups.
- **Offset drift:** documented; no silent corruption because rows are read-only. Revisit under F31.
- **Enum/string sort expectations:** priority ordinal and lexicographic key sort documented in UI copy/spec; no misleading natural sort.
- **Time zone:** invalid stored zone falls back to UTC rather than 500; no client-supplied "today".
- **Response exposure:** no emails/password hashes/tokens/internal flags; archived rows expose only task fields.
- **Cost of `count` + `LIKE`:** acceptable for project-scoped data; measure with representative fixtures; global search is F31.
- No secrets, environment values, or presigned URLs are touched or logged.

## Rollout and compatibility

- Purely additive route/query; existing task endpoints and DTOs are unchanged.
- `TaskListItemDto` is new; `TaskDto` is untouched. Frontend `Task` type unchanged; `TaskListItem` is derived.
- R1 keeps the `ProjectOverview.taskSummary` shape identical (`available` flips to `true` and values become real), so it is backward compatible; only tests/copy that assumed the placeholder change.
- No environment variables, packages, CI workflow, or destructive migration. If the index candidate is adopted, it is a single additive `CREATE INDEX` migration with no data rewrite.
- Rollback: revert the new route/page and (if applied) drop the added index in a new migration; no user data is modified.

## Implementation sequence (after approval)

1. Zod query schema and pure helpers (`todayInTimeZone`, `escapeLikePattern`, sort allowlist map) with unit tests.
2. `task.service.ts`: `taskListItemSelect`/`toListItemDto`/`listTasks`; controller `list`; route `GET /`.
3. Backend integration tests T1–T20 (including timezone and DTO tests); focused Vitest run.
4. R1: extend `getProjectOverview` task summary with bounded aggregates + update F12 overview test.
5. Frontend types/API client, shared metadata type widening, `invalidateTaskData` key, new page/filters/table, route, project-detail link + summary/copy.
6. Frontend tests F1–F8; manual keyboard/aria review of the table.
7. Measure `EXPLAIN` on a representative fixture; add the single `updatedAt` composite index only if justified.
8. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, full `pnpm test`, `git diff --check`; final diff inspection. Optional Playwright journey if binaries exist, otherwise report as unverified.

## Verification commands available in this repository

```bash
pnpm test                                      # root: all workspace vitest suites
pnpm --filter @taskforge/api test              # API suite only
pnpm --filter @taskforge/web test              # web suite only
pnpm --filter @taskforge/api exec vitest run tests/task-list.test.ts tests/task-filters.test.ts tests/project-overview.test.ts
pnpm --filter @taskforge/web exec vitest run tests/task-list-page.test.tsx tests/project-detail-page.test.tsx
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
```

If the optional index migration is adopted, generate SQL with `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` and apply with `pnpm --filter @taskforge/api db:deploy` plus `db:migrate:test` (non-interactive pattern recorded in `memory.md`). `pnpm test:e2e` requires Playwright browser binaries; record it as blocked if unavailable. Never run destructive reset/drop commands against shared databases.
