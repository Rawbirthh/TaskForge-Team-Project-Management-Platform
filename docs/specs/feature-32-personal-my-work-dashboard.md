# Feature 32 — Personal "My Work" dashboard

## 1. Overview alignment

- **Feature number / title:** Feature 32 — Personal "My Work" dashboard (Phase 6 — Productivity and insights).
- **Product source:** `project-overview.md` Feature 32 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 14, 15, 16, 24. Feature 33 consulted only to avoid scope collision (saved/reusable views are out of scope).
- **Roadmap position:** Phase 6 feature after workspace-wide search (F31, committed `1355280`) and before saved views (F33) and analytics (F34).
- **Dependency status (evidence):**
  - **Feature 14 — Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` records F14 implemented+verified (`b6a4fc0`). Repo evidence: `apps/api/prisma/schema.prisma` `Task` model (`workspaceId`, `projectId`, `key`, `title`, `statusId`, `createdByUserId`, `assigneeId`, `archivedAt`, `updatedAt`, `dueDate`, workflow status relation), `apps/api/src/services/task.service.ts` (`listTasks`, `getTask`), task routes/controllers/schemas, task detail web page.
  - **Feature 15 — Task assignment, priority, labels, dates, and estimates:** SATISFIED. `memory.md` records F15 implemented+verified (`b327d9a`). Repo evidence: `TaskPriority`, `assigneeId`/assignee relation, `dueDate` DATE-only field, labels, `buildTaskMetadataWhere` due/assignee/priority/label filters, `todayInTimeZone` usage in task list/board/search services.
  - **Feature 16 — Task list view, filters, sorting, and pagination:** SATISFIED. `memory.md` records F16 implemented+verified (`99739cf`). Repo evidence: `GET /workspaces/:workspaceId/projects/:projectId/tasks` (`taskListQuerySchema`, bounded offset pagination max 50, allowlisted sort, URL-driven `task-list-page.tsx`), shared task list DTO (`TaskListItem`) omits description.
  - **Feature 24 — Task watchers and followers:** SATISFIED. `memory.md` records F24 implemented+committed (`7cff9df`). Repo evidence: `TaskWatcher` model/migration, `apps/api/src/services/task-watcher.service.ts` (`listEligibleTaskWatcherRecipientIds`, watch/unwatch/list), task detail DTO includes `watcherCount`/`isWatching`, watcher endpoints authz-scoped to project access.
- **Repo baseline evidence:** `docs/architecture/baseline.md` exists. Current relevant implementation evidence inspected: `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/task.service.ts`, `apps/api/src/schemas/task.schemas.ts`, `apps/api/src/services/task-watcher.service.ts`, `apps/api/src/services/project-access.ts`, `apps/api/src/lib/calendar-date.ts`, `apps/api/src/services/search.service.ts` (workspace-scoped pattern), `apps/web/src/app/routes.tsx`, `apps/web/src/components/layout/app-shell.tsx`, `apps/web/src/types/task.ts`, `apps/web/src/features/tasks/*`.
- **Dependency check result:** no blocker. All F32 dependencies are satisfied by memory + repository evidence.

### In scope (this feature, per overview)
- Show tasks assigned to the current user.
- Provide sections/filters for due soon, overdue, recently updated, and completed work where useful.
- Include tasks the user watches as a separate filter or tab.
- Show project context and concise task metadata.
- Support pagination and links to task detail.
- Display an actionable empty state for users with no assigned tasks.

### Out of scope (per overview)
- Full workload forecasting, timesheets, and personal productivity scoring.

### Deferred by roadmap / not added here
- Saved views/reusable filters (Feature 33).
- Project analytics/team workload (Feature 34).
- Bulk actions, inline editing, or board drag-and-drop from My Work.
- Cross-workspace/global "all my work" aggregation across workspaces.
- New Socket.IO events, Redis/BullMQ jobs, S3 behavior, or Prisma schema/migration.
- Custom "My Work" ordering rules beyond allowlisted sorts.
- Workload/capacity indicators, estimate totals, or performance scoring.

### Overview-rule refinements (documented before implementation)

1. **"Tasks they own, created, or follow" interpreted conservatively:** The objective mentions own/created/follow; in-scope bullets require assigned tasks and watched tasks as a separate filter/tab. F32 implements three explicit, allowlisted scopes: `ASSIGNED` (default), `WATCHING`, and `CREATED`. "Created" is included because it is in the objective and is a safe, cheap same-table filter (`createdByUserId = actor`), but the UI default remains Assigned. No "all accessible workspace tasks" scope is exposed.
2. **Workspace-scoped dashboard, not global cross-workspace:** The app's current navigation is selected-workspace contextual (`/app/*` pages operate on `selectedWorkspace`). F32 uses `GET /api/v1/workspaces/:workspaceId/me/tasks` and a selected-workspace web page (`/app/my-work`) so the tenant boundary is explicit in the URL and matches existing workspace switching. A future cross-workspace aggregate would require separate product/design approval.
3. **Access revocation rule:** Tasks are returned only when the current actor has current workspace membership and current project read access at query time. A task historically assigned to / created by / watched by the user is NOT returned if the user lost workspace/project access (satisfies "Do not show tasks from revoked/private projects because the user remains their historical assignee"). Watch scope also requires the watcher row to belong to the same workspace/project/task and the project to be currently readable.
4. **Date semantics:** `dueDate` remains a DATE-only field (`YYYY-MM-DD`). "Overdue" and "due soon" are computed in the actor's stored IANA time zone (`user.timeZone`, fallback UTC) using the existing `todayInTimeZone` helper. Overdue = active (non-archived) task, dueDate < today (actor TZ), and task status category is not `DONE`. Due soon = active task, dueDate >= today and dueDate <= today+7 days inclusive (actor TZ), and status category not `DONE`. "No due date" is not overdue/due soon. Completed-work filter = status category `DONE` (any archived state selectable only via explicit archived filter; default excludes archived unless completed section requests otherwise as defined below).
5. **Section/filter model:** F32 uses one paginated list endpoint with allowlisted query filters rather than multiple section endpoints. The UI presents summary counts/quick filters (Overdue, Due soon, Recently updated, Completed) backed by the same query contract. "Recently updated" is a sort/view preset (`sort=updatedAt&direction=desc`) over the selected scope, not a separate data model.
6. **No schema/index changes initially:** Existing indexes (`tasks_workspace_project_*`, `tasks_project_assignee_archived_status_idx`, `task_watchers_user_workspace_idx`, `task_watchers_task_user_key`) cover the expected access patterns for bounded personal lists. The spec requires EXPLAIN evidence during implementation; add a narrow index only if evidence shows a real gap.

## 2. Goal / non-goals

### Goal
Deliver a secure, workspace-scoped "My Work" dashboard where an authenticated workspace member can review assigned/watched/created tasks across projects they can currently access, with clear due-state filters, project/task context, pagination, and deep links.

### Non-goals
- No forecasting/scoring/time tracking.
- No saved views, custom columns, or bulk mutations.
- No new DB schema/migration.
- No cross-workspace aggregate.
- No notification/reminder behavior changes.
- No project/task mutation changes.

## 3. User flows

1. **Open My Work:** User selects a workspace, opens `/app/my-work` from app navigation. Page loads default scope `ASSIGNED`, default view `ACTIVE` (non-archived, any status category), sorted by `dueDate` ascending then `updatedAt` descending (see sort contract). Loading skeleton appears.
2. **Review assigned tasks:** User sees paginated task rows/cards with task key/title, project key/name link context, status, priority, due date, assignee, archived marker when applicable, and due-state badge (Overdue/Due soon) computed from actor TZ.
3. **Switch scope:** User switches tab/filter to `WATCHING` or `CREATED`. URL query updates; list refetches; pagination resets to page 1.
4. **Apply quick filters:** User selects Overdue, Due soon, Recently updated, or Completed. URL updates. Overdue/Due soon/Completed are mutually compatible with scope but have defined semantics; conflicting combinations are rejected by Zod (e.g. `due=OVERDUE` with `statusCategory=DONE`).
5. **Deep link to task:** User clicks row/project/task link and navigates to existing task detail route `/app/projects/:projectId/tasks/:taskId` (or project page) within same selected workspace context.
6. **No assigned tasks:** User with no matching assigned tasks sees actionable empty state explaining scope and offering links to Projects/Search.
7. **Access revoked:** User who lost project access does not see those tasks; direct stale URL to a task still follows existing task-detail authorization (404/forbidden behavior already enforced).
8. **Pagination:** User pages through results; page/limit preserved in URL.

## 4. Acceptance criteria

- AC-1: Authenticated workspace member can list their assigned tasks in the selected workspace via `GET /api/v1/workspaces/:workspaceId/me/tasks?scope=ASSIGNED`.
- AC-2: User can switch scope to `WATCHING` or `CREATED`; results reflect only that relationship.
- AC-3: Only tasks in projects the user can currently read are returned; revoked workspace/project access excludes tasks even if user remains historical assignee/creator/watcher.
- AC-4: Endpoint is workspace-scoped and derives actor from verified session/JWT; client-supplied user IDs are not accepted.
- AC-5: Due soon / overdue filters use actor's stored IANA time zone (fallback UTC) and DATE-only dueDate semantics.
- AC-6: Completed filter/view uses workflow status category `DONE`.
- AC-7: Recently updated view is supported by allowlisted sort (`updatedAt desc`).
- AC-8: Response includes project context (id/key/name) and concise task metadata; no description body.
- AC-9: Results are paginated/bounded (max limit 50) and reject invalid query params with 400.
- AC-10: Web `/app/my-work` page shows scope tabs/filters, loading/empty/error/permission-denied states, and deep links to task/project pages.
- AC-11: URL query state is preserved/restorable for scope/filters/sort/page/limit.
- AC-12: No schema migration, no new Socket.IO events, no background jobs, no S3 changes.
- AC-13: Cross-tenant/workspace ID tampering does not leak task existence or data.

## 5. Assumptions / unresolved questions

### Assumptions (safe defaults)
- A1: `scope` values are `ASSIGNED | WATCHING | CREATED`; default `ASSIGNED`.
- A2: Default list state is `scope=ASSIGNED`, `archived=ACTIVE`, `sort=dueDate`, `direction=asc`, `page=1`, `limit=20`.
- A3: "Due soon" window is today through today+7 calendar days inclusive in actor time zone. This is a product-visible assumption; easy to adjust before implementation.
- A4: Overdue excludes `DONE` and archived tasks. Due soon excludes `DONE` and archived tasks.
- A5: `statusCategory` filter accepts `TODO|IN_PROGRESS|DONE` (allowlisted enum). `due=OVERDUE|DUE_SOON|NONE` is mutually exclusive and cannot be combined with `statusCategory=DONE`.
- A6: Recently updated preset is `sort=updatedAt&direction=desc`; no separate "recently updated" boolean filter.
- A7: "Completed work" section uses `statusCategory=DONE` and defaults to `archived=ALL`? No - safer default `archived=ACTIVE` unless user explicitly selects archived; UI can expose archived toggle. This keeps hidden archived tasks out by default.
- A8: The page lives at `/app/my-work` in the authenticated app shell and uses the currently selected workspace. If no workspace is selected, show existing workspace-selection empty state pattern.
- A9: No new notification or watcher auto-create behavior.
- A10: Project context in DTO is limited to safe fields already exposed in project/task surfaces (`id`, `key`, `name`, `archivedAt`/status optional) - use minimum needed: `id`, `key`, `name`.

### Questions that block safe implementation (needs confirmation before `/develop`)
- Q1: Is the due-soon window **7 calendar days** (assumed) acceptable, or should it be a different fixed window?
- Q2: Should the "Created by me" scope be included in v1 (assumed yes because overview objective states "own, created, or follow"), or should v1 expose only Assigned + Watching tabs?
- Q3: For completed tasks, should the default include archived completed tasks (`archived=ALL`) or only active completed tasks (`archived=ACTIVE`, assumed)?
## 6. API contract

All endpoints require `requireAuth`, are workspace-scoped, and return `{ data: ... }` success envelopes / existing error envelope.

### `GET /api/v1/workspaces/:workspaceId/me/tasks`

Lists "my work" tasks for the authenticated actor in the selected workspace. Actor is derived from `req.auth.userId`; no user-id filter is accepted from client.

**Params (Zod):** `workspaceIdParamSchema` (`workspaceId`: string min 1 max 64).

**Query (Zod `myWorkTasksQuerySchema`):**
- `scope`: `enum(['ASSIGNED','WATCHING','CREATED'])`, default `ASSIGNED`
- `view`: `enum(['ACTIVE','OVERDUE','DUE_SOON','COMPLETED','RECENT'])`, default `ACTIVE` (UI convenience preset; maps to explicit filters below; explicit filter params win only where unambiguous - see validation)
- `statusCategory`: `enum(['TODO','IN_PROGRESS','DONE'])` optional
- `due`: `enum(['OVERDUE','DUE_SOON','NONE'])` optional
- `archived`: `enum(['ACTIVE','ARCHIVED','ALL'])`, default `ACTIVE`
- `projectId`: string min 1 max 64 optional (narrow within workspace; inaccessible/unknown project returns empty result set, not project existence leak)
- `page`: coerced int min 1 max 1000 default 1
- `limit`: coerced int min 1 max 50 default 20
- `sort`: `enum(['dueDate','updatedAt','priority','createdAt','key','project'])`, default `dueDate`
- `direction`: `enum(['asc','desc'])`, default `asc`

**Query validation/refinement rules:**
- reject unknown keys (Zod object default strip is acceptable only if consistent with existing schemas; prefer strict/explicit shape used elsewhere). Repeated params rejected by existing parsing conventions.
- `due=OVERDUE|DUE_SOON` cannot be combined with `statusCategory=DONE`.
- `view=COMPLETED` implies `statusCategory=DONE` unless statusCategory omitted; if statusCategory supplied and not DONE => 400.
- `view=OVERDUE` implies `due=OVERDUE`; `view=DUE_SOON` implies `due=DUE_SOON`; `view=RECENT` implies sort `updatedAt desc` defaults.
- `projectId`, when supplied, is scoped to workspace and current accessible projects; no existence leak.

**Response 200:**
```json
{
  "data": {
    "items": [
      {
        "id": "...",
        "workspaceId": "...",
        "projectId": "...",
        "project": { "id": "...", "key": "WEB", "name": "Website" },
        "key": "WEB-12",
        "title": "Fix login",
        "statusId": "...",
        "status": { "id":"...","key":"in_progress","name":"In Progress","category":"IN_PROGRESS","color":"#..." },
        "assignee": { "id":"...", "displayName":"Ada" },
        "assigneeId": "...",
        "priority": "HIGH",
        "dueDate": "2026-12-10",
        "startDate": "2026-12-01",
        "estimate": 3,
        "labels": [{ "id":"...","name":"Bug","color":"#..." }],
        "parentTaskId": null,
        "archivedAt": null,
        "createdAt": "2026-12-01T10:00:00.000Z",
        "updatedAt": "2026-12-09T10:00:00.000Z",
        "isWatching": true,
        "isAssignedToMe": true,
        "isCreatedByMe": false,
        "dueState": "OVERDUE"
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 42,
    "hasMore": true,
    "summary": {
      "scope": "ASSIGNED",
      "overdueCount": 3,
      "dueSoonCount": 5
    }
  }
}
```

**Notes:**
- `dueState` is server-computed (`NONE|OVERDUE|DUE_SOON`) using actor TZ/date rules; UI may also render but server is authoritative for filter semantics.
- `summary` counts are bounded to current scope + project access + `archived=ACTIVE` baseline for the header badges (or explicitly documented). They must use the same authz and date rules; compute via bounded aggregate queries (`count`) not loading rows.
- `project` is included for context/deep links. No project description.
- No task `description` field.

**Errors:** 400 validation, 401 unauthenticated, 403 workspace access denied (not active member), 500 unexpected.

### No new mutation endpoints
F32 is read-only. Task mutations continue using existing endpoints.

## 7. Zod schemas

New file: `apps/api/src/schemas/my-work.schemas.ts`.
- Reuse `workspaceIdParamSchema` from workspace schemas.
- `myWorkScopeSchema = z.enum(['ASSIGNED','WATCHING','CREATED'])`
- `myWorkViewSchema = z.enum(['ACTIVE','OVERDUE','DUE_SOON','COMPLETED','RECENT'])`
- `myWorkDueSchema = z.enum(['OVERDUE','DUE_SOON','NONE'])`
- `myWorkSortSchema = z.enum(['dueDate','updatedAt','priority','createdAt','key','project'])`
- `myWorkDirectionSchema = z.enum(['asc','desc'])`
- `statusCategorySchema = z.enum(['TODO','IN_PROGRESS','DONE'])` (import/reuse existing Prisma-aligned enum shape if already present)
- `myWorkTasksQuerySchema` with defaults/refinements described above.
- Export inferred input type.

No env var changes. No external payload/webhook schema.

## 8. Authentication / authorization / trusted fields

- Route mounted under `workspacesRouter` or dedicated `me-work` router with `requireAuth`.
- Service requires active workspace membership (`getActiveMembership(workspaceId, actorUserId)`) before any task query; 403 for missing/inactive membership.
- Actor identity comes only from `req.auth.userId`.
- No client `userId`, `assigneeId`, `watcherId`, `workspaceRole`, or project IDs are trusted for authorization. `projectId` query filter is only a narrowing filter after access resolution.
- Project access is enforced by constraining task query to accessible projects only (same strategy as search): resolve accessible project IDs via `buildAccessibleProjectsWhere` + workspace scope, optionally intersect with requested `projectId`; if requested project is inaccessible/unknown, return empty page/zero summary (no existence leak).
- For WATCHING scope, join/exists against `TaskWatcher` rows but still require task.projectId in accessible project set; do not return watcher rows for inaccessible projects.
- No new resource-level policy beyond existing workspace membership + project read access. No write path.
- Response DTO includes only safe fields; no secrets/tokens/emails.

## 9. Prisma / MySQL / migration impact

- **No Prisma schema change. No migration.**
- Existing models used: `Task`, `Project`, `ProjectWorkflowStatus`, `TaskWatcher`, `TaskLabel/labels`, `User` (timeZone), workspace membership tables via service.
- Existing indexes expected to help:
  - `tasks_project_assignee_archived_status_idx` for assigned/project scans.
  - `tasks_workspace_project_*` for workspace/project scope.
  - `task_watchers_user_workspace_idx` / `task_watchers_task_user_key` for watching scope.
  - project access/membership indexes already used by search/project access.
- Implementation must capture EXPLAIN for representative queries (assigned scope, watching scope with join/exists, due-soon/overdue + scope) on local MariaDB. If EXPLAIN shows unacceptable full scan for realistic data shape, propose a narrow additive index in a follow-up migration/spec amendment (candidate only if proven): e.g. `tasks(workspaceId, assigneeId, archivedAt, dueDate, id)` or watcher-driven path - but do not add speculatively.

## 10. Query shape / pagination / performance

- Use bounded offset pagination (`page`/`limit`, max 50) consistent with F16/F31.
- Select only needed fields via Prisma `select`; no `include` of whole records.
- Build `where` as `AND` of: workspace constraint through accessible project IDs (`projectId in accessibleIds` and/or `workspaceId`), scope constraint, archived constraint, optional project filter, statusCategory filter, due filter.
- Scope constraints:
  - `ASSIGNED`: `assigneeId = actorUserId`.
  - `CREATED`: `createdByUserId = actorUserId`.
  - `WATCHING`: `watchers: { some: { userId: actorUserId, workspaceId } }` or equivalent EXISTS; ensure project access still enforced.
- Due filters use actor `timeZone` via `todayInTimeZone`; compute `today` and `todayPlus7` as DATE-only strings.
  - `OVERDUE`: `archivedAt null`, `status.category != DONE` (or `not DONE`), `dueDate < todayDate`.
  - `DUE_SOON`: `archivedAt null`, `status.category != DONE`, `dueDate >= todayDate AND dueDate <= todayPlus7Date`.
  - `NONE`: `dueDate is null`.
- `COMPLETED` / `statusCategory=DONE`: `status.category = DONE`.
- Sort allowlist:
  - `dueDate`: `[{ dueDate: direction }, { updatedAt: 'desc' }, { id: 'asc' }]` (nulls behavior documented; MariaDB/Prisma default accepted but keep deterministic tiebreakers)
  - `updatedAt`: `[{ updatedAt: direction }, { id: direction }]`
  - `createdAt`: `[{ createdAt: direction }, { id: direction }]`
  - `priority`: `[{ priority: direction }, { updatedAt: 'desc' }, { id: 'asc' }]`
  - `key`: `[{ key: direction }, { id: direction }]`
  - `project`: `[{ project: { key: direction } }, { key: direction }, { id: direction }]` (uses relation sort; bounded by accessible IDs)
- Summary counts: separate `count` queries (or one grouped query) for overdue/dueSoon within same scope+access+active baseline; do not load full rows.
- Avoid N+1: one task page query with selected relations (`project`, `status`, `assignee`, `labels.label`), plus one accessible-project resolution query and one user timezone query (can be parallelized). Watch-state booleans can be derived: `isAssignedToMe` from row, `isCreatedByMe` from row, `isWatching` via `watchers` relation filtered to actor in select (`watchers: { where: { userId: actorUserId }, select: { id: true }, take: 1 }`) or a set lookup for returned IDs only.
- Do not load all workspace tasks.

## 11. Service / repository / controller decision

- **Route/controller/schema:** new `my-work.routes.ts`/controller/schema or extend existing users/workspaces area. Preferred: `apps/api/src/routes/my-work.routes.ts` mounted at `/workspaces/:workspaceId/me` (or `/workspaces/:workspaceId/me/tasks` under workspace routes) to keep workspace scope explicit and consistent with F32 contract.
- **Service:** add `apps/api/src/services/my-work.service.ts` (or `task-my-work.service.ts`) because query composition (scope/access/due-state/summary counts/DTO mapping) is non-trivial and would bloat `task.service.ts`. Keep function small and focused.
- **Reuse:** `getActiveMembership`, `buildAccessibleProjectsWhere`, `todayInTimeZone`, date helpers, DTO mapping patterns from task/search services. Reuse `escapeLikePattern` not needed (no text search in F32).
- **No repository layer.** Prisma access stays in service; no generic repo abstraction.
- **No transaction needed** (read-only).

## 12. React routes/pages/components

### Route / navigation
- Add `/app/my-work` route in `apps/web/src/app/routes.tsx` -> `MyWorkPage`.
- Update `apps/web/src/components/layout/app-shell.tsx` nav item `My Work` to `to: '/app/my-work'` (remove `soon`).

### Files (expected)
- `apps/web/src/pages/my-work-page.tsx` (new)
- `apps/web/src/features/my-work/my-work-api.ts` (new)
- `apps/web/src/features/my-work/my-work-query.ts` (new; URL parse/serialize)
- `apps/web/src/features/my-work/my-work-filters.tsx` (new)
- `apps/web/src/features/my-work/my-work-filters.test.tsx` (new, Vitest+RTL)
- `apps/web/src/types/my-work.ts` (new) or extend task types minimally
- Update `app/routes.tsx`, `components/layout/app-shell.tsx`.

### UI behavior
- Use TanStack Query for server state; local state only for transient UI controls.
- URL-backed state: `scope`, `view`, `statusCategory?`, `due?`, `archived?`, `projectId?`, `sort`, `direction`, `page`, `limit`.
- Scope tabs: Assigned / Watching / Created.
- Quick view chips/buttons: Active, Overdue, Due soon, Completed, Recently updated (or equivalent accessible segmented controls).
- Summary badges show overdue/due-soon counts for current scope.
- Task list rows/cards show: key, title, project key/name link, status badge, priority, due date + due-state badge, assignee (or Unassigned), updated time, archived badge when applicable, small indicators for watching/assigned/created where useful.
- Deep links: task -> `/app/projects/:projectId/tasks/:taskId`; project -> `/app/projects/:projectId`.
- States: loading skeleton, empty (actionable: go to Projects/Search), error with retry, no-workspace-selected guard, permission-denied/403 handled by existing API error pattern.
- Responsive layout using existing Tailwind tokens/primitives.
- Accessibility: tabs/filters keyboard-operable, visible focus, labels, table/list semantics, `aria-current`/pressed states as appropriate.

## 13. Socket.IO / realtime / S3 / queues

- No new Socket.IO events/rooms. Existing task realtime events may update task detail/board pages; My Work can rely on query refetch/invalidation on window focus or manual refresh for v1. Optional low-risk enhancement: invalidate My Work query on existing `task:changed` if project room is already joined - but do not join extra project rooms implicitly. Default: no realtime subscription changes.
- No S3.
- No BullMQ/Redis/outbox.

## 14. Test matrix

### API integration (Vitest + Supertest + real MySQL test DB)
- Success: ASSIGNED scope returns only current user's assigned tasks in accessible projects.
- Success: WATCHING scope returns watched tasks; CREATED scope returns created tasks.
- Authz: non-member workspace request denied (403).
- Authz/isolation: task in project user cannot access is excluded; inaccessible `projectId` filter returns empty page (no leak).
- Revocation: removed project membership / suspended workspace access excludes historical assignee/watcher/creator tasks.
- Validation: invalid scope/view/sort/due/statusCategory/page/limit/due+DONE conflict rejected with 400.
- Date semantics: overdue/due soon computed from actor time zone; boundary dates (today, today+7) correct; DONE tasks excluded from overdue/due soon.
- Pagination: page/limit/total/hasMore bounded and stable ordering.
- Summary counts match same rules as list.
- No description field in response.

### Web (Vitest + RTL)
- Renders loading/empty/error/data states.
- Default query uses ASSIGNED scope and expected defaults.
- Scope tab/filter changes update URL/query params and trigger fetch params.
- Overdue/Due soon/Completed/Recently updated controls map to expected query params.
- Task/project links point to correct routes.
- No-workspace-selected state shows actionable message.

### E2E (Playwright, if practical)
- Sign in, open My Work, see assigned task, switch to Watching/Overdue, open task deep link.

### Regression/smoke
- Existing task list/search/project access tests remain green.

## 15. Security / performance / risks

- **Risk: tenant leak through watcher/creator/assignee historical rows.** Mitigation: always constrain by accessible project IDs/workspace membership at query time; never query by actor relation alone.
- **Risk: projectId filter oracle.** Mitigation: inaccessible/unknown project filter returns empty result, same as search.
- **Risk: unbounded query.** Mitigation: max limit 50, pagination, allowlisted sort/filter enums, no text search.
- **Risk: N+1.** Mitigation: explicit select with bounded relations; no per-row auth checks.
- **Risk: timezone confusion.** Mitigation: reuse `todayInTimeZone`, DATE-only comparisons, document due-soon window.
- **Risk: confusing "completed" semantics.** Mitigation: define as status category DONE; archived default ACTIVE.
- **Risk: stale summary counts.** Mitigation: compute via same filters/count queries in same request.

## 16. Rollout / compatibility notes

- Additive read endpoint and additive web page/nav link.
- No migration/backfill.
- No API contract changes to existing endpoints.
- Safe to deploy before/without F33.
- If later adding indexes, use additive migration with review.

## 17. Implementation sequence (after approval)

1. Confirm Q1-Q3 assumptions with user (or record defaults as approved).
2. Add API schema (`my-work.schemas.ts`) and service (`my-work.service.ts`) with access-scoped query + summary counts.
3. Add controller/route and mount under workspace routes; keep existing route style.
4. Add API integration tests (`apps/api/tests/my-work.test.ts`) covering authz/isolation/date/pagination/validation.
5. Run focused API tests + typecheck.
6. Add web types/API/query helpers/page/filter components/nav+route wiring.
7. Add web RTL test for URL-backed filters/links/states.
8. Run web tests/typecheck/lint/build as feasible.
9. Capture EXPLAIN evidence for representative My Work SQL.
10. Run `/review` (HIGH-risk authz surface) and fix findings.
11. Manual browser verification in selected workspace.
12. Update memory/handoff after verification.

## 18. Verification commands (actual repo)

- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/api test -- tests/my-work.test.ts`
- `pnpm --filter @taskforge/api test -- tests/task-list.test.ts tests/search.test.ts` (regression confidence)
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/web test -- src/features/my-work/my-work-filters.test.tsx` (or actual test path)
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- `pnpm test` (broader, when feasible)
- Playwright (if configured/env ready): `pnpm test:e2e`
- EXPLAIN evidence (manual/local MariaDB): run representative SQL/Prisma query plans via repo DB tooling or MariaDB client against dev DB; record command/output in report (no secrets).

## 19. Approval gate

This is a spec-only deliverable. **No application code, migration, package install, or destructive command was run.** Implementation requires explicit user approval in a later `/develop` request for Feature 32.
