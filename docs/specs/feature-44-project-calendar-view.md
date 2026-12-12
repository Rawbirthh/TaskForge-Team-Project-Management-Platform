# Feature 44 — Project calendar view (read-only)

## 1. Overview alignment

- **Feature:** 44 — Project calendar view (read-only) (Phase 6, Productivity and insights).
- **Product source:** `project-overview.md` `## Feature 44 - Project calendar view (read-only)` (lines ~1759-1826), plus shared rules: account/workspace model (tenant boundary), multi-tenant security/authorization, project visibility/lifecycle, task model (date-only semantics), dates/time zones/reminders, frontend rules (server-state, loading/empty/error/permission-denied states, URL state), backend/API rules (Zod, pagination/bounds, DTOs, no unbounded loads), and "Later capabilities and product boundaries" (no Gantt/drag-to-reschedule/calendar mutations/scheduling/portfolio roadmaps; read-only calendar only).
- **Dependencies (status + evidence):**
  - **F11 Project membership and visibility controls — satisfied.** `memory.md` records F1-F40 implemented/committed. Evidence: `apps/api/src/services/project-access.ts` (`resolveProjectAccess`, `buildAccessibleProjectsWhere`, active-membership + project visibility/creator fallback/opaque 404), `apps/api/src/policies/workspace.policy.ts`, `apps/api/src/services/project-membership.service.ts`, project membership routes/schemas.
  - **F15 Task assignment, priority, labels, dates, and estimates — satisfied.** `memory.md` (F15). Evidence: `Task.startDate`/`dueDate` DATE columns + `milestoneId` in `apps/api/prisma/schema.prisma` (Task model lines ~531-586), `apps/api/src/schemas/task.schemas.ts` (`dateOnlySchema`, priority/assignee/label/milestone filters), task service metadata filters.
  - **F16 Task list view, filters, sorting, and pagination — satisfied.** `memory.md` (F16). Evidence: `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks` (`apps/api/src/routes/tasks.routes.ts`), `taskListQuerySchema`/allowlisted filters in `apps/api/src/schemas/task.schemas.ts`, `listTasks` + `buildTaskMetadataWhere` in `apps/api/src/services/task.service.ts`, web task list params/API/page (`apps/web/src/features/projects/task-list-params.ts`, `task-api.ts`, `apps/web/src/pages/task-list-page.tsx`).
  - **F32 Personal “My Work” dashboard — satisfied.** `memory.md` (F32). Evidence: `apps/api/src/services/my-work.service.ts` (actor-timezone `todayInTimeZone`, date-only due semantics, accessible-project scoping, bounded pagination), `apps/api/src/schemas/my-work.schemas.ts`, `apps/web/src/features/my-work/*`, `apps/web/src/pages/my-work-page.tsx`.
  - **F35 Project milestones and release targets — satisfied.** `memory.md` (F35). Evidence: `ProjectMilestone` model (`targetDate`, status, indexes on `projectId,targetDate`) in Prisma schema; milestone routes/schemas/service (`apps/api/src/routes/milestones.routes.ts`, `apps/api/src/schemas/milestone.schemas.ts`, `apps/api/src/services/milestone.service.ts`); web `milestone-api.ts`.
- **Repository evidence inspected (targeted):** `memory.md`, `git status --short`, `project-overview.md` (shared rules + F11/F15/F16/F32/F35/F44 + later boundaries), `AGENTS.md`, this skill, `apps/api/prisma/schema.prisma` (Task/Milestone/date/indexes), `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/routes/milestones.routes.ts`, `apps/api/src/routes/index.ts`/workspace route mounting (task/milestone nesting pattern), `apps/api/src/schemas/task.schemas.ts`, `apps/api/src/schemas/milestone.schemas.ts`, `apps/api/src/schemas/my-work.schemas.ts`, `apps/api/src/services/task.service.ts` (`listTasks`, `buildTaskMetadataWhere`), `apps/api/src/services/my-work.service.ts`, `apps/api/src/services/milestone.service.ts`, `apps/api/src/services/project-access.ts`, `apps/api/src/lib/calendar-date.ts`, `apps/web/src/app/routes.tsx`, `apps/web/src/features/projects/task-api.ts`, `apps/web/src/features/projects/task-list-params.ts`, `apps/web/src/features/projects/milestone-api.ts`, `apps/web/src/features/my-work/my-work-query.ts`, `apps/web/src/pages/task-list-page.tsx`, `apps/web/src/pages/task-board-page.tsx`, `apps/web/src/pages/project-detail-page.tsx`.

### In scope (honored + user-approved refinement)
- **Project calendar (overview):** project-scoped, read-only calendar view showing tasks by calendar date for a bounded date range.
- **Workspace calendar (user-approved spec refinement):** workspace-scoped, read-only calendar view for the selected workspace that aggregates dated tasks/milestones only from projects the actor is currently authorized to access (same access model as My Work/Search). This is an explicit refinement beyond the overview's project-only wording; it must remain tenant-safe and read-only.
- Task placement: due date; if start date exists and no due date, start date. Tasks with neither date excluded from calendar (remain in list/board/My Work).
- Project milestones on target dates within the same range.
- Month/week navigation within bounded range and an agenda/list presentation usable on narrow screens.
- Useful filters consistent with task list (assignee, priority, status category, milestone) using allowlisted values; workspace calendar may also accept an optional allowlisted `projectId` filter constrained to accessible projects.
- Bounded server-side date-range reads: validated `from`/`to` (YYYY-MM-DD), maximum range length, maximum returned items, explicit truncation signal (no silent omission).
- Concise task summaries (key, title, status, priority, assignee, due/start date, milestone, and project summary on workspace calendar) and milestone summaries (name, target date, status, project summary on workspace calendar); link to existing authorized detail views.
- Preserve range/navigation/filter state in URL query params where practical (task-list/My Work conventions).
- Loading, empty (no dated work in range), error, permission-denied states, plus overdue/today indication using documented date-only semantics.

### Out of scope (honored)
- Gantt charts, drag-to-reschedule, editing dates from calendar, any calendar mutation endpoint.
- Dependency critical-path scheduling or automatic date changes on dependency changes (F36 remains relationships only).
- Cross-workspace calendar aggregation, personal calendar export/subscription (iCal), holidays/working-day calendars, sprint planning.
- Time tracking or capacity forecasting.
- New Socket.IO event type; calendar reflects changes through normal queries/query invalidation.
- Showing tasks/milestones from projects the user cannot access (including private-project existence/count leakage).

### Overview acceptance criteria mapped to test matrix

| Acceptance criterion | Verification |
|---|---|
| (Overview) Authorized project user can open project calendar and see dated tasks grouped on correct calendar dates for selected range, plus milestones on target dates. | API integration: authorized member gets 200 for project endpoint with task items placed by effective date and milestones by targetDate in range. UI: month/week/agenda render grouped items. |
| (Refinement) Authorized workspace member can open workspace calendar and see dated tasks/milestones only from accessible projects in that workspace. | API integration: workspace endpoint returns only accessible-project items; project summary included; inaccessible/private project items absent. UI: workspace calendar page renders items with project context. |
| Undated tasks do not appear and are not counted in calendar totals; start-date-only tasks appear on start date. | API integration: neither-date task absent; start-only appears on startDate; totals exclude undated. |
| Range navigation stays within server-enforced maximum range; oversized or reversed ranges rejected with safe validation errors. | API integration + schema unit: reversed/missing/malformed/over-max-range -> 400 `VALIDATION_ERROR`. UI: controls clamp/disable invalid navigation. |
| When item caps are reached, UI shows results truncated/incomplete instead of silently omitting work. | API integration: seeded > cap returns `truncated: true` and bounded items; UI renders truncation notice. |
| Non-members/users without private-project access/revoked members cannot read calendar data or infer counts for that project/workspace scope. | API integration: project endpoint non-member/private non-member/cross-workspace/revoked member -> 404/403 per existing access policy (opaque 404 for hidden project). Workspace endpoint requires active workspace membership; returns only accessible projects; inaccessible projectId filter yields empty/no leak. |
| Clicking task or milestone opens existing authorized detail view; revoked access at navigation time denied by normal checks. | UI test/manual: links target existing task detail/project context routes; no calendar-specific bypass. |
| Empty ranges, loading, and error states are clear; view remains keyboard-accessible with no drag-only interaction. | UI component/page tests + manual: empty/loading/error/permission-denied states; keyboard-focusable navigation/filter controls; no drag interaction. |

### Documented rule refinements (must be honored before implementation)
- **Scope refinement (user-approved, pre-implementation):** overview F44 states project-scoped calendar; user requested and approved adding a workspace-wide calendar. Spec adds workspace calendar as an additive read projection over the same authorized project data. No cross-workspace aggregation. This refinement is recorded here before any implementation.
- **Effective calendar date (refines overview):** server computes `effectiveDate = dueDate ?? startDate` for task placement/filtering. A task with both dates is placed on `dueDate` (deadline-first); `startDate` is still returned in DTO for display. No span/Gantt model.
- **Status filter name:** uses allowlisted `statusCategory=TODO|IN_PROGRESS|DONE` (matches My Work/status model) rather than raw `statusId`. `statusId` is not accepted by calendar v1.
- **Range bounds (assumption):** default range = current month in actor time zone; `from`/`to` required; max inclusive range = 62 days; max returned task items = 500 and max milestone items = 200 (separately counted; total rendered cap 700) with `truncated: true` when either cap is hit. Caps apply per request (workspace calendar is not allowed to bypass caps by aggregating more).
- **Truncation semantics:** when truncated, response includes first N items by deterministic ordering (`effectiveDate asc, dueDate asc, startDate asc, updatedAt desc, id asc` for tasks; `targetDate asc, name asc, id asc` for milestones) and `truncated: true`. Workspace calendar task ordering adds `project.key asc` before `key asc` as a stable tiebreaker. UI shows explicit "Results truncated — narrow the range or filters" notice.
- **Archived/completed handling:** default `archived=ACTIVE`. `archived` accepts `ACTIVE|ARCHIVED|ALL`; DONE tasks included unless excluded by `statusCategory`.
- **Milestone filter behavior:** `milestoneId` filters tasks by milestone; milestones list filtered to that milestone when provided. Invalid/non-accessible milestone/project ID yields empty match (no existence leak) after access is authorized.
- **Workspace project filter:** workspace calendar accepts optional `projectId`; server limits candidate projects to `buildAccessibleProjectsWhere(...)` result. A projectId outside accessible set results in empty result set (not a project existence leak) and no data returned.
- **No new Socket.IO/S3/queue/migration:** read-only query over existing Task/Milestone data and existing indexes.

## 2. Goal / non-goals

**Goal:** provide authorized, read-only calendar projections of existing dated tasks and milestones with bounded range queries, safe filters, and clear date semantics, at both project scope and workspace scope (accessible projects only).

**Non-goals:** date editing, drag/drop rescheduling, Gantt/dependency scheduling, cross-workspace calendar, exports/subscriptions, holidays, sprint planning, capacity forecasting, calendar-specific persistence, or new realtime events.

## 3. User flows

1. **Open project calendar:** authorized project member navigates from project detail/tasks/board to Calendar (`/app/projects/:projectId/calendar`). UI defaults to current month range, requests project calendar API with explicit `from`/`to`.
2. **Open workspace calendar:** authorized workspace member navigates to workspace Calendar (`/app/calendar` in selected workspace context). UI defaults to current month range, requests workspace calendar API. Results include only accessible projects.
3. **Navigate range:** user moves month/week forward/back or switches month/week/agenda view; URL updates (`from`,`to`,`view`); UI refetches bounded range.
4. **Filter:** user applies assignee/priority/status category/milestone/archived filters (and optional project filter on workspace calendar); URL updates; refetches.
5. **Inspect item:** user clicks task/milestone summary; app navigates to existing task detail route (`/app/projects/:projectId/tasks/:taskId`) or existing project/milestone context with normal auth checks.
6. **Empty/truncated/error:** empty range shows "No dated work in this range"; truncated shows warning; permission/API errors show safe error/permission-denied state.

## 4. Assumptions / unresolved questions

**Assumptions (non-blocking):**
- Max range 62 days and item caps (500 tasks, 200 milestones) are acceptable MVP bounds; constants exported from schema/service for easy adjustment.
- Workspace calendar default includes all accessible projects (bounded by caps) unless user selects a project filter.
- Calendar v1 uses `statusCategory` (not `statusId`) for status filter.
- Milestone click navigates to existing project detail/milestones context (no new milestone detail page).
- "Today"/overdue uses actor stored time zone (`User.timeZone`, fallback UTC) via `todayInTimeZone`.
- Agenda view is client-side presentation of the same range response.

**Unresolved questions (none blocking):** none. If product wants cross-workspace aggregation later, that requires a separate approved feature.

## 5. API endpoints

All endpoints require `requireAuth`, existing JSON envelope, existing request-id/error middleware. No mutation endpoints.

### GET `/api/v1/workspaces/:workspaceId/projects/:projectId/calendar` (project scope)

- **Purpose:** bounded read-only calendar projection for one authorized project.
- **Authorization:** `resolveProjectAccess(workspaceId, projectId, actorUserId)`. Opaque 404 for missing/inaccessible project.
- **Query:** `from`, `to`, `assigneeId?`, `priority?`, `statusCategory?`, `milestoneId?`, `archived?=ACTIVE`.
- **Response 200:** `data.calendar` with `scope: "project"`, `projectId`, `from`, `to`, `timeZone`, `today`, `rangeDays`, `truncated`, `limits`, `counts`, `items[]`, `milestones[]`.
- **Errors:** 400 validation, 401 unauth, 404 missing/inaccessible project.

### GET `/api/v1/workspaces/:workspaceId/calendar` (workspace scope, refinement)

- **Purpose:** bounded read-only calendar projection across projects in workspace that actor can access.
- **Authorization:** `getActiveMembership(workspaceId, actorUserId)` (active workspace member). Project data scoped by `buildAccessibleProjectsWhere(workspaceId, actorUserId, workspaceRole)`; if `projectId` filter provided, intersect with accessible projects only.
- **Query:** same as project endpoint plus optional `projectId` (allowlisted string id; must be within accessible projects or result is empty).
- **Response 200:** `data.calendar` with `scope: "workspace"`, `workspaceId`, optional `projectId` filter echo, same range/limits/counts/truncation fields, `items[]`, `milestones[]`. Each item includes `project: { id, key, name }`.
- **Errors:** 400 validation, 401 unauth, 403/404 per existing workspace membership semantics (no workspace access leak), never leaks inaccessible project existence.

### Shared response shapes (DTO)

Task item (project calendar): `{ kind:"task", id, key, title, effectiveDate, startDate, dueDate, isStartDateOnly, status:{id,key,name,category,color}, priority, assignee:{id,displayName}|null, milestone:{id,name,targetDate,status}|null, archivedAt, isOverdue }`

Workspace task item extends with `project:{id,key,name}` and `projectId`.

Milestone item (project): `{ kind:"milestone", id, name, targetDate, status, isOverdue }`. Workspace milestone extends with `project:{id,key,name}` and `projectId`.

No description/comment/body/secret fields.

## 6. Zod schemas

Create `apps/api/src/schemas/project-calendar.schemas.ts` (or `calendar.schemas.ts`) with:
- strict `dateOnlySchema` (same pattern as existing schemas; local to avoid risky cross-refactor).
- `projectCalendarParamSchema = { workspaceId, projectId }`.
- `workspaceCalendarParamSchema = { workspaceId }`.
- `calendarRangeQueryBase` fields: `from`, `to`, `assigneeId` (`UNASSIGNED`|id), `priority`, `statusCategory` (`TODO|IN_PROGRESS|DONE`), `milestoneId`, `archived` default `ACTIVE`.
- `projectCalendarQuerySchema = base.superRefine(max range 62 days, from<=to)`.
- `workspaceCalendarQuerySchema = base.extend({ projectId: z.string().min(1).max(64).optional() }).superRefine(max range 62 days, from<=to)`.
- Export constants: `MAX_CALENDAR_RANGE_DAYS=62`, `MAX_CALENDAR_TASK_ITEMS=500`, `MAX_CALENDAR_MILESTONE_ITEMS=200`.

No env/config schema change.

## 7. Auth / authorization / trusted fields

- Auth: `requireAuth` + existing session/JWT verification.
- Project calendar: `resolveProjectAccess` before any read; opaque 404 for missing/inaccessible project.
- Workspace calendar: `getActiveMembership` first; compute accessible projects via `buildAccessibleProjectsWhere`; only query those project IDs. If requested `projectId` not in accessible set, return empty calendar payload (no existence leak).
- Trusted server-derived fields: `actorUserId` from auth; workspace/project IDs only after DB access checks; actor time zone from DB (`users.timeZone`, fallback UTC) for `today`/overdue; `effectiveDate`/truncation/counts computed server-side.
- Never trust client-supplied actor/role/membership/access.

## 8. Prisma / MySQL / migration impact

- **No Prisma schema change. No migration.**
- Existing fields/indexes sufficient for MVP: `tasks(projectId,dueDate)`, `tasks(projectId,milestoneId,archivedAt)`, `project_milestones(projectId,targetDate)`, project/membership access indexes.
- Effective-date OR includes startDate without dedicated index; acceptable for bounded MVP ranges. Measure before adding indexes.

## 9. Query shape / pagination / transaction / concurrency

- **Read-only, no transaction required.**
- **Bounded range:** required `from`/`to`, max 62 inclusive days.
- **Bounded item counts:** `take = cap + 1` per entity to detect truncation; return at most cap.
- **Project calendar task where:** `projectId` + archived filter + effective-date-in-range (`(dueDate between from/to) OR (dueDate is null AND startDate between from/to)`) + allowlisted metadata filters (assignee/priority/statusCategory/milestoneId). Explicit select only needed fields/relations.
- **Workspace calendar task where:** `workspaceId` + `projectId in accessibleProjectIds` (+ optional requested projectId intersection) + same date/metadata filters. Exclude when accessibleProjectIds empty. Select includes project key/name.
- **Milestone where:** project scope / accessible project IDs + `targetDate != null` + targetDate in range + optional milestoneId filter. Select includes project key/name for workspace scope.
- **Ordering:** tasks `effectiveDate asc, dueDate asc, startDate asc, updatedAt desc, id asc` (workspace adds project.key/name stable tiebreaker before id); milestones `targetDate asc, name asc, id asc`.
- **No N+1, no unbounded findMany.**

## 10. Service / repository decision

- **Service: yes.** Add `apps/api/src/services/project-calendar.service.ts` exporting `getProjectCalendar(...)` and `getWorkspaceCalendar(...)` (or one internal builder). Reason: composes auth/access scope, timezone/today, bounded task+milestone queries, DTO mapping, truncation. Keeps controllers thin and avoids bloating `task.service.ts`.
- **Repository/query helper: no new repository.** Reuse `resolveProjectAccess`, `getActiveMembership`, `buildAccessibleProjectsWhere`, `todayInTimeZone`. Keep calendar-specific effective-date/range logic local and explicit.
- **Controllers/routes:** `project-calendar.controller.ts` + `project-calendar.routes.ts` mounted under project router (`/:projectId/calendar`); `workspace-calendar` handler/route mounted under workspace router (`/:workspaceId/calendar`) or a dedicated workspace-calendar route file consistent with repo conventions.

## 11. React routes/pages/components / client state

- **Routes:** add `/app/projects/:projectId/calendar` (`project-calendar-page.tsx`) and `/app/calendar` (`workspace-calendar-page.tsx`, uses selected workspace context like My Work/Analytics).
- **Navigation:** add Calendar link in app shell workspace nav (near My Work/Search/Analytics) and in project detail/task/board header area.
- **Feature module:** `apps/web/src/features/calendar/calendar-api.ts`, `calendar-params.ts`, `calendar-types.ts` (or under projects if preferred by existing convention; pick one consistent location).
- **Server state:** TanStack Query keys `['workspaces', wsId, 'projects', projectId, 'calendar', query]` and `['workspaces', wsId, 'calendar', query]`. No manual useEffect fetch.
- **UI states:** loading/empty/error/permission-denied/truncation warning. Month/week/agenda toggle. Keyboard-accessible controls, no drag/drop.
- **URL state:** `from,to,view,assigneeId,priority,statusCategory,milestoneId,archived` (+ `projectId` on workspace calendar).
- **Links:** task item -> existing task detail; milestone/project context -> existing project page/milestones area. Workspace items show project key/name.
- **Invalidation:** on task/milestone mutations, invalidate calendar queries for affected project/workspace where practical (minimal, consistent with existing invalidation patterns).

## 12. Socket.IO / S3 / BullMQ

- **Socket.IO:** none new. No new event type.
- **S3:** none.
- **BullMQ/Redis:** none.

## 13. Test matrix

**API integration (real MySQL, Vitest + Supertest):**
- Project calendar success + correct DTO/placement (due/start-only/both/undated excluded).
- Workspace calendar success returns only accessible projects; includes project summary; excludes private/inaccessible projects.
- Workspace `projectId` filter constrained to accessible projects; inaccessible projectId returns empty/no leak.
- Range bounds: missing/malformed/reversed/over-max -> 400.
- Filters: assigneeId/UNASSIGNED, priority, statusCategory, milestoneId, archived default ACTIVE.
- Truncation: cap exceeded returns `truncated:true` and deterministic bounded items.
- Authz: unauthenticated 401; non-member/hidden private project opaque 404 (project endpoint); revoked member denied; cross-workspace denial; workspace endpoint requires active membership.
- Date semantics: DATE-only values not shifted; overdue computed from actor time zone.

**Schema/unit tests:** calendar query schema accepts valid range/filters; rejects invalid range/filters.

**Frontend tests (Vitest/RTL):** URL param parsing/building defaults/fallbacks; project/workspace pages render loading/empty/error/truncated states; items render project context on workspace view; links target existing routes; keyboard-accessible controls.

**E2E:** optional smoke only.

**Regression:** existing task list/my-work/milestone tests remain green.

## 14. Security / performance / risks

- **Security:** project endpoint uses `resolveProjectAccess` (opaque 404). Workspace endpoint uses active membership + `buildAccessibleProjectsWhere`; never returns inaccessible project data/counts. Zod validates all query params. DTOs minimal (no descriptions/comments/secrets). Bounded caps prevent unbounded reads.
- **Performance:** two bounded `take cap+1` queries per request; no N+1; no full-project load. Workspace aggregation can touch multiple projects but is capped by accessible-project ID set + item caps + max 62-day range.
- **Risks:** effective-date OR includes startDate (index friendliness); truncation in dense workspaces (explicit warning); timezone fallback to UTC; workspace calendar invalidation may need small query-key touchpoints.

## 15. Rollout / compatibility notes

- No migration, no env change, no package install, no background worker.
- Additive endpoints and additive web routes/pages only.
- Safe to deploy API before UI.
- Backward compatible.

## 16. Implementation sequence (after approval)

1. Add Zod schemas/constants for project + workspace calendar queries.
2. Add calendar service (project + workspace) with access checks, bounded queries, DTO mapping, truncation.
3. Add controllers/routes and mount under project/workspace routers.
4. Add API integration tests (project + workspace authz/filters/range/truncation/date semantics).
5. Add web types/API client/URL params.
6. Add project + workspace calendar pages/routes/nav links; wire TanStack Query.
7. Add frontend tests.
8. Run targeted checks, then broader lint/typecheck/tests/build as available.
9. Update `memory.md` only if requested via `/remember save`.

## 17. Actual verification commands found in repo

- `pnpm --filter @taskforge/api exec prisma validate`
- `pnpm --filter @taskforge/api exec prisma generate`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api test -- --run`
- `pnpm --filter @taskforge/web test -- --run`
- `pnpm test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

Feature-specific targeted commands (after implementation, if approved):
- `pnpm --filter @taskforge/api test -- --run <calendar-test-file>`
- `pnpm --filter @taskforge/web test -- --run <calendar-test-file>`

## 18. Approval gate

This is a **spec-only** deliverable. No application code, migrations, packages, or destructive commands were run/changed. **STOP here.** Implementation requires explicit user approval in a later `/develop` request for Feature 44 (including this user-approved workspace-calendar refinement).
