# Feature 34 - Project analytics and team workload dashboard

## 1. Overview alignment

- **Feature number / title:** Feature 34 - Project analytics and team workload dashboard (Phase 6 - Productivity and insights).
- **Product source:** `project-overview.md` Feature 34 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 11, 14, 15, 22, and 23.
- **Roadmap position:** Phase 6, after F33 saved views (committed `c28ccd8`, spec+code present) and before Feature 35 milestones.
- **Dependency status (evidence):**
  - **Feature 11 - Project membership and visibility controls:** SATISFIED. `memory.md` records F11 implemented+verified (`c1f14c3`). Repo evidence: `apps/api/src/services/project-access.ts` (`resolveProjectAccess`, `buildAccessibleProjectsWhere`) enforces active workspace membership + project read/manage access; `project.service.ts`/routes use it for project reads and overview.
  - **Feature 14 - Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` F14 `b6a4fc0`. Repo evidence: `Task` model (`apps/api/prisma/schema.prisma`) with workspace/project/status/creator/assignee/archive fields and task services/controllers/routes.
  - **Feature 15 - Task assignment, priority, labels, dates, and estimates:** SATISFIED. `memory.md` F15 `b327d9a`. Repo evidence: `Task.priority`, `assigneeId`, `dueDate`, `startDate`, `estimate`, labels relations in schema and task DTO/list filters in `task.service.ts`/`task.schemas.ts`.
  - **Feature 22 - Task activity history and change tracking:** SATISFIED. `memory.md` F22 `a329281`. Repo evidence: `TaskActivity` model + `task-activity.service.ts` records task events (including `TASK_STATUS_CHANGED`, `TASK_CREATED`) with safe metadata; task service records activities in mutations.
  - **Feature 23 - Project activity feed:** SATISFIED. `memory.md` F23 `bff26b9`. Repo evidence: project activity endpoint/service/UI (`project-activity.controller.ts`, `task-activity.service.ts` `listProjectActivity`, `project-activity-api.ts`, `ProjectActivityFeed`).
- **Dependency check result:** no blocker.

### In scope (this feature, per overview)
- Project status distribution and task totals.
- Completed vs created tasks over a selected date range.
- Overdue task count and due-date trend.
- Workload by assignee using active task counts and estimates if estimates are enabled.
- Cycle-time/lead-time summary only if the history events required for a reliable definition exist.
- Date filters and a clear definition for each metric.
- Workspace-level summary only for users with the required permission and only across projects they are allowed to see.

### Out of scope (per overview)
- Predictive analytics, employee productivity scoring, AI ranking, financial time tracking, and claims about individual performance based on task counts.

### Deferred / not added here
- Materialized/pre-aggregated analytics tables, cron rollups, Redis cache, BullMQ jobs.
- Export/download of analytics (beyond existing future lifecycle features).
- Custom dashboards/widgets/saved analytics views.
- Cross-workspace analytics.
- Real-time analytics Socket.IO events.
- New task history event types or schema changes for analytics.

### Overview-rule refinements (documented before implementation)

1. **Read-only, DB-derived metrics:** F34 adds read-only API endpoints and UI only. No Prisma schema/migration is required. All metrics are computed from existing committed MySQL data (`tasks`, `project_workflow_statuses`, `task_activities`, project membership/user display names) using bounded aggregate queries.
2. **Authorization model:**
   - Project analytics uses the existing project read path (`resolveProjectAccess` / same rules as project overview). Workspace OWNER/ADMIN follow existing override/read rules; private projects remain inaccessible to non-members. No separate analytics permission table.
   - Workspace-level summary is available to active workspace members with role `OWNER`, `ADMIN`, or `MEMBER` (assumption A2). `GUEST` is denied (403 `WORKSPACE_ANALYTICS_FORBIDDEN`) because guest access is project-scoped by product rules. Results include only projects the actor can currently access via `buildAccessibleProjectsWhere` (same predicate as project list/search), so private projects are excluded unless accessible.
3. **Date-range semantics:** `from`/`to` are required-less optional ISO date-only strings (`YYYY-MM-DD`) interpreted as calendar dates in the actor's profile time zone (`users.timeZone`, fallback UTC) for "today" and range boundaries; defaults to last 30 calendar days ending today (inclusive). Maximum range is 90 days (400 validation) to bound query cost. For DB grouping, created/completed trend uses UTC date buckets derived from timestamps (`DATE(created_at)` / activity `DATE(created_at)`) with the selected range converted to UTC instants at actor-local day boundaries; the UI labels buckets by date. This is documented as an assumption (A3) because MySQL timezone tables may be unavailable.
4. **Metric formulas (explicit):**
   - **Task totals / status distribution:** count non-archived tasks in project grouped by current workflow status (`tasks.archivedAt IS NULL`), returned with status id/key/name/category/color/position/count and overall total. Archived tasks are excluded from distribution/totals except where explicitly named.
   - **Completed vs created over range:** `created` = tasks whose `createdAt` falls within selected UTC-bounded range (includes tasks later archived; counted by creation fact). `completed` = tasks whose first DONE transition in range exists from `TASK_STATUS_CHANGED` activity where `metadata.toStatusId` resolves to a status in category `DONE` for that project; if a task crosses DONE multiple times, first DONE event in range is counted once per task per bucket (deduped). If no matching history exists, completed series is zeros and response includes `completedMetricBasis: 'status_history'` and `historyAvailable: boolean`.
   - **Overdue count:** non-archived tasks where `dueDate < today` (actor-local calendar date, same rule as F16/F32/project overview) and current status category != `DONE`. `dueDate == today` is not overdue.
   - **Due-date trend:** for each day in selected range, count non-archived tasks with `dueDate == day` (date-only) and split into `open` (status category != DONE) / `done` (status category == DONE) by current status. This is a due-date distribution trend, not a completion forecast.
   - **Workload by assignee:** active tasks are non-archived tasks whose current status category != DONE. For each assignee with active tasks in scope, return `assignee {id, displayName}`, `activeTaskCount`, `estimatedTaskCount`, `estimateTotal` (sum of non-null estimates), `estimateUnit: 'POINTS'` (label only; estimates remain the existing integer unit). Also return `unassignedActiveTaskCount` and `unassignedEstimateTotal`. No ranking/scoring fields.
   - **Cycle/lead time:** only when sufficient history exists. `leadTimeDays` = avg/day difference between `task.createdAt` and first DONE activity timestamp (`TASK_STATUS_CHANGED` to DONE category) for tasks completed in range. `cycleTimeDays` = avg/day difference between first IN_PROGRESS activity timestamp and first DONE activity timestamp for tasks completed in range that have an IN_PROGRESS event at/before DONE. Samples missing required events are excluded from that metric; response returns sample counts and null averages when sample is empty.
5. **No N+1 / bounded queries:** endpoints use aggregate/group-by/raw parameterized SQL scoped by workspace/project IDs and date bounds. No per-task loops for history beyond set-based SQL. Workspace summary uses one accessible-project scope query and aggregate queries grouped by project.
6. **No new Socket.IO/S3/BullMQ/Redis behavior.** No new env vars.

## 2. Goal / non-goals

### Goal
- Give project members a clear, read-only analytics view for one project.
- Give eligible workspace members a scoped workspace summary across projects they can access.
- Document metric formulas and keep calculations permission-safe and bounded.

### Non-goals
- No predictive/scoring/AI features.
- No write operations, exports, or saved analytics views.
- No new background jobs or precomputation pipeline.
- No per-user performance ranking.

## 3. User flows

1. **Project manager/contributor views project analytics:** opens project detail and navigates to Analytics section/tab/page; selects date range; sees status distribution, created vs completed, overdue/due trend, workload, and cycle/lead summaries with empty states when no data.
2. **Workspace admin views workspace summary:** opens workspace analytics page; sees totals only for accessible projects (private projects excluded when not accessible). Date range filter applies.
3. **Unauthorized/private access:** user without project read access gets normal project-not-found/no-access behavior. Guest calling workspace summary gets 403.
4. **Missing history:** cycle/lead cards show "Not enough history" when no qualifying status-history samples exist.

## 4. Acceptance criteria

- AC-1: Authorized project reader can fetch project analytics for a project in an authorized workspace; response includes documented metric fields and date range metadata.
- AC-2: Status distribution and totals match persisted non-archived tasks and current workflow statuses.
- AC-3: Created-vs-completed series returns one bucket per day in range with deterministic zero-filled missing days.
- AC-4: Overdue count and due-date trend follow documented date-only/actor-timezone rules and exclude DONE tasks from overdue.
- AC-5: Workload report returns active non-archived non-DONE counts and estimate totals per assignee plus unassigned bucket; no performance scoring fields.
- AC-6: Cycle/lead summary returns null averages with sample counts when history is insufficient; no fabricated values.
- AC-7: Workspace summary returns only projects accessible to actor; private project metrics are excluded for unauthorized users; guest denied.
- AC-8: Invalid date range/format/range > 90 days is rejected with 400 validation.
- AC-9: UI shows loading/empty/error states, labels metric definitions/date range, and is responsive/accessible (table/text summaries, not color-only charts).
- AC-10: No N+1/unbounded list loading; queries are scoped and bounded.

## 5. Assumptions / unresolved questions

### Assumptions (safe defaults)
- **A1:** Project analytics is exposed as a new read endpoint and a project detail analytics panel/page section; no new DB tables.
- **A2:** Workspace-level summary permission is active workspace membership with role OWNER/ADMIN/MEMBER; GUEST denied. (Overview says "required permission" but does not name it.)
- **A3:** Date-range buckets are computed in UTC day boundaries derived from actor-local start/end dates; MySQL timezone-name tables may be unavailable so SQL `CONVERT_TZ` is not required.
- **A4:** "Completed" trend uses first `TASK_STATUS_CHANGED` event to a DONE-category status within range (deduped per task/day) because task has no `completedAt` field. If history is missing, completed counts may be zero and UI must disclose basis.
- **A5:** Estimate unit remains existing integer estimate value; UI labels it "estimate units" (no hours/currency conversion).
- **A6:** Workspace summary includes per-project cards/rows (bounded page/limit) with totals and overdue/active counts; no assignee-level cross-project ranking.
- **A7:** Cycle/lead times are shown in days with one decimal; null when no samples.

### Questions that would block safe implementation (needs confirmation before `/develop`)
- **Q1 (blocking for permission):** Confirm workspace-level summary is allowed for OWNER/ADMIN/MEMBER and denied for GUEST (recommended), or restrict to OWNER/ADMIN only.
- **Q2 (blocking for metric semantics):** Confirm "completed vs created" completed-series basis is task status-history DONE transitions (recommended given current schema), not "tasks currently in DONE created in range".
- **Q3 (blocking for UI placement):** Confirm project analytics lives on project detail page as a dedicated section/tab (recommended minimal route change) versus a new routed subpage.

If answers are not provided, implementation should proceed only with A1-A7/Q1-Q3 defaults after explicit user approval.
## 6. API contract

All endpoints require `requireAuth`, return `{ data: ... }` / existing error envelope. Actor from `req.auth.userId` only. All IDs validated by Zod. No unbounded queries.

### 6.1 Project analytics
- **Method/path:** `GET /api/v1/workspaces/:workspaceId/projects/:projectId/analytics`
- **AuthZ:** `resolveProjectAccess(workspaceId, projectId, actorUserId)` must allow read (same as project overview). 404 for missing/inaccessible project.
- **Query (Zod):** `from?` YYYY-MM-DD, `to?` YYYY-MM-DD, default last 30 days ending today in actor timezone. Reject invalid dates, `from > to`, range > 90 days.
- **Response 200:**
  ```json
  {
    "data": {
      "workspaceId": "...",
      "projectId": "...",
      "range": { "from": "2026-05-10", "to": "2026-06-08", "timezone": "Asia/Colombo", "days": 30 },
      "definitions": {
        "statusDistribution": "Non-archived tasks grouped by current workflow status.",
        "createdVsCompleted": "Created uses task.createdAt; completed uses first task status-history transition to a DONE-category status in range.",
        "overdue": "Non-archived task with dueDate before today in actor timezone and current status category not DONE.",
        "workload": "Active non-archived tasks not in DONE category; estimates summed from existing integer estimate field."
      },
      "statusDistribution": {
        "totalTasks": 0,
        "statuses": [{ "statusId": "...", "key": "todo", "name": "To Do", "category": "TODO", "color": "#...", "position": 0, "count": 0 }]
      },
      "createdVsCompleted": {
        "basis": "status_history",
        "historyAvailable": true,
        "series": [{ "date": "2026-06-08", "createdCount": 0, "completedCount": 0 }]
      },
      "overdue": { "count": 0, "asOfDate": "2026-06-08" },
      "dueDateTrend": {
        "series": [{ "date": "2026-06-08", "dueCount": 0, "openCount": 0, "doneCount": 0 }]
      },
      "workload": {
        "assignees": [{
          "assignee": { "id": "...", "displayName": "..." },
          "activeTaskCount": 0,
          "estimatedTaskCount": 0,
          "estimateTotal": 0
        }],
        "unassigned": { "activeTaskCount": 0, "estimateTotal": 0 }
      },
      "cycleTime": { "leadTimeDaysAvg": null, "cycleTimeDaysAvg": null, "completedSampleCount": 0, "cycleSampleCount": 0 }
    }
  }
  ```
- **Errors:** 400 validation, 401 unauthenticated, 404 workspace/project not found or inaccessible.

### 6.2 Workspace analytics summary
- **Method/path:** `GET /api/v1/workspaces/:workspaceId/analytics/summary`
- **AuthZ:** active workspace membership required. `GUEST` => 403 `WORKSPACE_ANALYTICS_FORBIDDEN`. OWNER/ADMIN/MEMBER allowed. Data scoped by `buildAccessibleProjectsWhere`.
- **Query (Zod):** `from?`, `to?` same as above; `page` default 1, `limit` default 20 max 50; `sort` allowlist (`name`,`overdue`,`activeTasks`,`completedInRange`) default `overdue`; `direction` asc/desc default desc for numeric sorts.
- **Response 200:**
  ```json
  {
    "data": {
      "workspaceId": "...",
      "range": { "from": "...", "to": "...", "timezone": "...", "days": 30 },
      "totals": { "accessibleProjectCount": 0, "activeTaskCount": 0, "overdueTaskCount": 0, "completedInRangeCount": 0, "createdInRangeCount": 0 },
      "items": [{
        "project": { "id": "...", "key": "...", "name": "...", "status": "ACTIVE" },
        "activeTaskCount": 0,
        "overdueTaskCount": 0,
        "completedInRangeCount": 0,
        "createdInRangeCount": 0
      }],
      "page": 1,
      "limit": 20,
      "total": 0
    }
  }
  ```
- **Errors:** 400 validation, 401, 403 guest forbidden, 404 workspace not found/membership inaccessible.

## 7. Zod schemas / validation

- `apps/api/src/schemas/analytics.schemas.ts` (new)
  - `projectAnalyticsParamSchema = workspaceIdParamSchema.extend({ projectId: z.string().min(1).max(64) })`
  - `workspaceAnalyticsParamSchema = workspaceIdParamSchema`
  - `analyticsRangeQuerySchema` with `from`/`to` optional date-only regex + calendar validity refine; superRefine enforces `from <= to` and max 90 days.
  - `workspaceAnalyticsSummaryQuerySchema` extends range with bounded pagination/sort enums.
- No body schemas. No env changes.
- Reuse existing date-only validation style from task schemas.

## 8. Authentication / authorization / trusted fields

- Auth: `requireAuth` middleware + `req.auth.userId` only.
- Project endpoint: `resolveProjectAccess` (DB membership + project access) before any metric query. Uses same opaque 404 behavior.
- Workspace endpoint: `getActiveMembership` first; deny GUEST (`AppError` 403). Build access filter with `buildAccessibleProjectsWhere`; all metric queries include `workspaceId` and `projectId in accessibleIds` / scoped joins.
- Trusted server-derived fields: actor user id, workspace membership role, timezone (from DB user), today/range boundaries, accessible project IDs. Client cannot supply actor/project scope overrides.
- No private project names/counts leak: inaccessible projects never queried/returned.

## 9. Prisma / MySQL / migration impact

- **No Prisma schema change. No migration.**
- Existing models/indexes used:
  - `tasks`: `@@index([projectId, statusId])`, `@@index([projectId, archivedAt, updatedAt, id])`, `@@unique([workspaceId, id])`; due-date comparisons use existing columns.
  - `task_activities`: `@@index([projectId, createdAt, id])`, `@@index([taskId, createdAt, id])` for history lookups.
  - `project_workflow_statuses`: project-scoped status metadata.
  - `projects`, memberships for access scoping.
- Potential perf note: completed/cycle queries filter `task_activities` by project + eventType + createdAt range and join tasks/statuses; acceptable for portfolio scale. If slow, add follow-up index proposal only after EXPLAIN evidence (`task_activities(project_id, event_type, created_at)`), not in this feature.

## 10. Query shape / pagination / transactions / scale risks

- All list-like outputs bounded: status distribution is bounded by project statuses; workload by distinct assignees in project; trend by max 91 buckets; workspace summary paginated (max 50).
- Use `groupBy`/`count`/`findMany` with `select` and bounded `Promise.all` for independent aggregates. For trend zero-fill and history-first-DONE/cycle samples, prefer a small number of parameterized `$queryRaw` statements (scoped, no string interpolation of user values) or Prisma queries plus in-memory aggregation over already-bounded result sets.
- No `$transaction` needed (read-only). No side effects.
- Scale risks: date-range aggregate over large task/activity tables; mitigated by 90-day max, project/workspace scoping, indexes, and avoiding per-row loops. Workspace summary should not load all tasks into memory; use grouped counts.
- Concurrency: read-only snapshot consistency is acceptable.

## 11. Service / repository / controller decision

- **Service:** add `apps/api/src/services/analytics.service.ts` (new). Reason: metric formulas are non-trivial, reused by controller tests, and must centralize auth-safe scoping/formulas. Not a controller-only change.
- **No repository layer:** Prisma already used directly in services; queries are specific and not reused across many features. Add small pure helpers in service file for date-range building/bucketing.
- **Controller:** `apps/api/src/controllers/analytics.controller.ts` (new) for validation/error mapping consistency.
- **Routes:** `apps/api/src/routes/analytics.routes.ts` (new) mounted under workspaces router (`/workspaces/:workspaceId/analytics/summary` and project analytics under existing project route or analytics route) following existing mergeParams pattern.
- **No change** to `task-activity.service.ts` except maybe exporting event type constants is unnecessary.

## 12. React routes/pages/components / client state

- **Routes:** keep project analytics inside existing project detail page (`/app/projects/:projectId`) as an "Analytics" card/section with range controls (recommended, minimal). Optional follow-up subroute not required. Workspace summary add route `/app/workspaces/:workspaceId/analytics` or a nav entry from workspace settings/dashboard only if simple; prefer project-level first and add workspace summary page linked from app shell/workspace area.
- **API client:** `apps/web/src/features/analytics/analytics-api.ts` using `apiRequest` with query params.
- **Types:** `apps/web/src/types/analytics.ts`.
- **Query keys:** `['project-analytics', workspaceId, projectId, from, to]`, `['workspace-analytics-summary', workspaceId, from, to, page, sort, direction]`.
- **Components:** `ProjectAnalyticsPanel` (new) rendered in `project-detail-page.tsx`; small presentational stat/table components under `components/analytics/` only if they reduce clutter.
- **UI states:** loading skeleton/spinner, empty data ("No tasks in range"), error with retry, access denied handled by existing API error UI. Charts can be simple accessible tables/bars using existing Tailwind primitives (no chart library install).
- **Accessibility:** labeled inputs for date range, table headers, text summaries for values, no color-only meaning.

## 13. Socket.IO / S3 / BullMQ / Redis

- None. Read-only analytics endpoints; no uploads, no realtime events, no background jobs.

## 14. Test matrix

- **API integration (Vitest + Supertest + real MySQL):** `apps/api/tests/project-analytics.test.ts`
  - success: project member gets analytics with correct totals/status distribution/date series.
  - validation: invalid date, from>to, range>90 days.
  - authZ: non-member/other workspace denied (404/403 as existing pattern), guest/member matrix for project access.
  - data correctness: archived excluded from active/overdue/workload; DONE excluded from overdue; created-vs-completed uses history; duplicate DONE transitions deduped.
  - edge: no tasks => zeros/empty series; no history => null cycle/lead and disclosed basis.
  - workspace summary: accessible projects only, private project excluded, guest denied 403, pagination bounds.
- **Web unit:** small date-range param/helper test if extracted; component smoke test optional if existing pattern supports.
- **Manual/E2E (not agent-run unless requested):** project detail analytics renders, range change refetches, workspace summary scoped.

## 15. Security / performance risks

- **Tenant leakage (high):** every query must include workspace/project scope and reuse access predicates; no global task/activity queries.
- **Metric confusion:** formulas documented in response and UI.
- **Expensive history queries:** bounded range + indexed project/date filters; no per-task loops.
- **Time zone mismatch:** document UTC-bucket assumption; use actor "today" for overdue consistently with existing task code.
- **No sensitive fields:** responses contain IDs, display names already visible to authorized project/workspace members, aggregate numbers only.

## 16. Rollout / compatibility / implementation sequence

1. Confirm Q1-Q3 (or approve defaults) before `/develop`.
2. Add Zod schemas + types.
3. Add analytics service with pure date-range helpers and scoped aggregate queries.
4. Add controller/routes and mount.
5. Add web API/types/query/panel and route/nav wiring.
6. Add API tests; run typecheck/lint/tests/build.
7. Update `memory.md` after implementation (separate `/remember save` flow if requested).

No data migration, no backfill, no feature flag needed.

## 17. Verification commands (actual repo)

- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/project-analytics.test.ts --reporter=verbose`
- `pnpm --filter @taskforge/web exec vitest run <targeted-web-test> --reporter=verbose` (if added)
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm test` (broader confidence when environment is ready)
