# Feature 35 - Project milestones and release targets

## 1. Overview alignment

- **Feature number / title:** Feature 35 - Project milestones and release targets (Phase 7 - Advanced project planning).
- **Product source:** `project-overview.md` Feature 35 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 10, 11, 14, and 15.
- **Roadmap position:** Phase 7, after F34 project analytics (latest recorded commit `9de9f7d` on `main`; `memory.md` F34 handoff is stale/uncommitted-marked but git is clean). Feature 36 follows separately and is not designed here.
- **Dependency status (evidence):**
  - **Feature 10 - Project CRUD and lifecycle management:** SATISFIED. `memory.md` records F10 `39d12bf`. Repo evidence: `apps/api/src/routes/projects.routes.ts` (workspace-scoped project CRUD/archive/restore), `apps/api/src/services/project.service.ts`, `apps/api/src/schemas/project.schemas.ts`, `Project` model in `apps/api/prisma/schema.prisma`.
  - **Feature 11 - Project membership and visibility controls:** SATISFIED. `memory.md` records F11 `c1f14c3`. Repo evidence: `apps/api/src/services/project-access.ts` (`resolveProjectAccess`, `assertProjectNotArchived`, `buildAccessibleProjectsWhere`), `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`, `canManageProjectAccess`, `canWriteTaskAccess`), `ProjectMembership` model.
  - **Feature 14 - Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` records F14 `b6a4fc0`. Repo evidence: `apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/task.service.ts` (`createTask`/`updateTask`/`listTasks`), `apps/api/src/schemas/task.schemas.ts`, `Task` model.
  - **Feature 15 - Task assignment, priority, labels, dates, and estimates:** SATISFIED. `memory.md` records F15 `b327d9a`. Repo evidence: task metadata fields (`priority`, `assigneeId`, `startDate`, `dueDate`, `estimate`, labels) in schema/service/DTOs and shared task filters in `task.service.ts`/`task.schemas.ts`/`board.schemas.ts`.
- **Dependency check result:** no blocker.

### In scope (this feature, per overview)
- Create, edit, complete, and archive project milestones with name, description, target date, and status.
- Associate tasks with a milestone within the same project.
- Show milestone progress using a documented task-completion formula.
- Display milestones on project overview and appropriate task details/filters.
- Support milestone date changes and overdue state.

### Out of scope (per overview)
- Sprint planning, release automation, version control integration, and cross-project portfolio roadmaps.

### Deferred / not added here
- Milestone templates, burndown charts, velocity, sprint/iteration concepts.
- Cross-project milestones or workspace-global release plans.
- Automatic task-status transitions when a milestone completes/archives.
- Bulk task milestone reassignment endpoint (task edit remains the single-task mutation path).
- Real-time Socket.IO milestone events (not required by F35; existing task/project realtime remains unchanged).
- S3 files, BullMQ/Redis jobs, notification fan-out, audit-log expansion (unless an existing audited action already covers the touched code path; no new audit feature work).

### Overview-rule refinements (documented before implementation)

1. **Milestone status model (explicit):** overview requires complete and archive. F35 stores `status` as `OPEN | COMPLETED | ARCHIVED` plus `completedAt` and `archivedAt` timestamps. `COMPLETED` means the target checkpoint is done but the milestone remains readable and selectable only through explicit existing-association history (not assignable to new/edited tasks). `ARCHIVED` is the read-only lifecycle terminal state for normal management; it also remains non-assignable. Reopen restores to `OPEN` and clears `completedAt`/`archivedAt`.
2. **Archive behavior with associated tasks (explicit, required by overview):** archiving/completing a milestone does **not** detach, archive, or change tasks. Existing `task.milestoneId` associations remain intact for history, filters by explicit ID, and progress display. Archived/completed milestones cannot be newly assigned by task create/update; service returns 409 `MILESTONE_NOT_ASSIGNABLE`.
3. **Progress formula (explicit):** milestone progress is computed from tasks currently associated with the milestone in the same project: `totalTasks = count(tasks where milestoneId = milestone.id)`; `completedTasks = count(tasks where milestoneId = milestone.id and status.category = DONE)`; `completionPercent = totalTasks == 0 ? 0 : round((completedTasks / totalTasks) * 100)`. Both active and archived tasks are included in both counts so progress does not inflate when tasks are archived; UI labels this as "including archived tasks". (Assumption; if product prefers active-only, change before implementation.)
4. **Authorization (explicit):** milestone read requires project read access (`resolveProjectAccess` -> `canReadProjectAccess`), same visibility rules as project overview/task list. Milestone create/update/complete/archive/restore requires project-manage access (`canManageProjectAccess`) and non-archived project (`assertProjectNotArchived`), matching existing project-management capability boundary. Workspace OWNER/ADMIN retain existing override behavior through `canManageProjectAccess`; GUEST is read-only and cannot manage even with project membership.
5. **Overdue state (explicit):** a milestone is overdue when `status == OPEN` and `targetDate` is not null and `targetDate < today` in the actor's timezone (`todayInTimeZone`, fallback UTC) using date-only comparison (`YYYY-MM-DD`). `COMPLETED`/`ARCHIVED` milestones are never "overdue" (they may display "target passed").
6. **No automatic task status change (overview rule):** milestone completion/archive/reopen never mutates task status, board position, or archived state.

## 2. Goal / non-goals

- **Goal:** deliver a small, tenant-safe milestone slice: project-scoped milestone CRUD/lifecycle, task-to-milestone association, milestone-aware task filtering/details, and visible progress/overdue indicators on project overview and task UI.
- **Non-goals:** portfolio/cross-project planning, sprint tooling, automation, Gantt/critical-path, new notification/realtime/job infrastructure.

## 3. User flows

1. **Manager creates milestone:** authorized manager opens project overview -> Milestones panel -> creates milestone (name, optional description, optional target date). API validates, stores project/workspace-scoped row, returns DTO; panel refetches.
2. **Manager edits/completes/archives/reopens milestone:** manager uses row actions. Complete sets COMPLETED/completedAt; Archive sets ARCHIVED/archivedAt (read-only, non-assignable); Reopen sets OPEN and clears completion/archive timestamps. Project archived => 409 `PROJECT_ARCHIVED`.
3. **Assign task to milestone:** task create/edit form shows active OPEN milestones for the project (plus current associated milestone even if completed/archived for display). User selects milestone or "No milestone". API verifies milestone belongs to same project/workspace and is assignable when changing association.
4. **View progress and overdue:** project overview lists milestones with target date, status, overdue badge (OPEN + past target), and progress (`completed/total`, percent). Task detail shows linked milestone summary; task list has milestone filter.
5. **Filter tasks by milestone:** task list filter includes `milestoneId` (and optional `NO_MILESTONE` reserved only if added consistently; default design uses concrete milestone IDs only). Filter is applied server-side with existing allowlisted query parsing.

## 4. Acceptance criteria

- Authorized project managers (and workspace owner/admin override) can create/edit/complete/archive/reopen milestones in an authorized, non-archived project.
- Milestone list/detail is visible only to users with project read access; private-project non-members receive opaque not-found / no access per existing project-access rules.
- Name/description/targetDate/status validation is enforced by Zod and service rules; invalid dates/empty names/unknown status transitions are rejected with 400/409 as appropriate.
- A task can be associated only with a milestone from the same project and workspace. Cross-project/cross-workspace milestone IDs are rejected (404/400 as specified below) and never leak existence across tenants.
- Milestone progress matches documented formula and updates after task status/association/archive changes without manual refresh beyond normal query invalidation.
- Completing/archiving a milestone does not change associated tasks.
- Archived project blocks milestone mutations; archived/completed milestones cannot be newly assigned.
- Task list/detail/overview render milestone info without N+1 per task; list filter is server-side and paginated.

## 5. Assumptions / unresolved questions (blocking vs non-blocking)

- **Non-blocking assumption:** milestone progress includes archived tasks (formula above) to avoid progress inflation. Alternative is active-tasks-only; confirm before implementation if product wants that.
- **Non-blocking assumption:** milestone name uniqueness is case-insensitive within a project for active/non-archived management clarity? Prefer **unique per project for non-archived milestones only is not easily expressible portably**; use simple exact unique `(projectId, name)` by normalized trimmed name at service level plus DB unique `(projectId, name)` on stored normalized name. If product wants case-insensitive uniqueness, add normalized key column; default keeps exact trimmed-name uniqueness.
- **Non-blocking assumption:** only OPEN milestones are assignable in task create/update selectors/mutations; COMPLETED/ARCHIVED remain visible on already-associated tasks.
- **Non-blocking assumption:** milestone reorder is out of scope; list orders by `targetDate asc NULLS LAST, createdAt asc, id asc` (implemented in service/query; MySQL null ordering handled explicitly).
- **Non-blocking assumption:** no new project-overview "task summary by milestone" aggregate beyond milestone panel to keep overview payload bounded.
- **Blocking question to confirm before implementation:** should progress denominator include archived tasks (recommended by spec) or only non-archived tasks? This affects user-visible numbers and tests.

## 6. API design

All endpoints are under `/api/v1`, workspace-scoped, auth-required, Zod-validated, and return existing `{ data: ... }` success envelope / centralized error envelope.

### 6.1 Milestone endpoints

| Method | Path | AuthZ | Purpose | Status |
|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/projects/:projectId/milestones` | `resolveProjectAccess` read | List project milestones (paginated/bounded) + progress | 200 |
| POST | `/workspaces/:workspaceId/projects/:projectId/milestones` | manage project + project not archived | Create milestone | 201 |
| PATCH | `/workspaces/:workspaceId/projects/:projectId/milestones/:milestoneId` | manage project + project not archived | Edit name/description/targetDate | 200 |
| POST | `/workspaces/:workspaceId/projects/:projectId/milestones/:milestoneId/complete` | manage project + project not archived | Mark completed | 200 |
| POST | `/workspaces/:workspaceId/projects/:projectId/milestones/:milestoneId/archive` | manage project + project not archived | Archive (read-only) | 200 |
| POST | `/workspaces/:workspaceId/projects/:projectId/milestones/:milestoneId/reopen` | manage project + project not archived | Reopen to OPEN | 200 |

No delete endpoint in v1 (overview requires archive; deletion would need lifecycle/retention review).

### 6.2 Request/response shapes

**CreateMilestoneBody**
```json
{ "name": "Beta launch", "description": "optional", "targetDate": "2026-12-31" }
```
- `description` omitted/null => null; `targetDate` omitted/null => null.

**UpdateMilestoneBody** (at least one field)
```json
{ "name": "...", "description": null, "targetDate": "2027-01-15" }
```

**MilestoneDto** (explicit response mapping; never raw Prisma)
```json
{
  "id": "...",
  "workspaceId": "...",
  "projectId": "...",
  "name": "Beta launch",
  "description": "...|null",
  "targetDate": "YYYY-MM-DD|null",
  "status": "OPEN|COMPLETED|ARCHIVED",
  "completedAt": "ISO|null",
  "archivedAt": "ISO|null",
  "progress": { "totalTasks": 10, "completedTasks": 4, "completionPercent": 40 },
  "overdue": false,
  "createdBy": { "id": "...", "displayName": "..." },
  "createdAt": "ISO",
  "updatedAt": "ISO"
}
```

**List response**
```json
{ "data": { "items": [MilestoneDto], "page": 1, "limit": 20, "total": 3 } }
```

**List query** (bounded)
- `page` int min 1 max 1000 default 1
- `limit` int min 1 max 50 default 20
- `status` optional enum `OPEN|COMPLETED|ARCHIVED|ALL` default `ALL` (or `OPEN` for picker endpoint variant; decision: one endpoint with `status` filter)
- `includeProgress` not exposed (always include; bounded by page size)

### 6.3 Task API changes (existing endpoints)

- **POST `/workspaces/:workspaceId/projects/:projectId/tasks`** body adds optional `milestoneId?: string | null` (omit/null = none).
- **PATCH `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`** body adds optional `milestoneId?: string | null` (omit = unchanged, null = clear).
- **GET task list / board / detail DTOs** add:
  - `milestoneId: string | null`
  - `milestone: { id, name, status, targetDate } | null` (small summary; detail may include overdue/progress? keep small and consistent)
- **GET task list query** adds optional `milestoneId: string` (exact milestone ID, same project). No `NO_MILESTONE` in v1 unless added symmetrically to Zod/service/UI.
- Existing status codes preserved; invalid milestone association adds 400/404/409 cases below.

### 6.4 Errors / status codes

- 400 `VALIDATION_ERROR` - invalid body/query/params (Zod), including bad date format, empty name, invalid enum, unknown fields stripped/rejected per existing middleware behavior.
- 401 `UNAUTHENTICATED` - missing/invalid auth.
- 403 `FORBIDDEN` - authenticated but lacks manage permission (project/member actions) where existing policy returns forbidden.
- 404 `PROJECT_NOT_FOUND` - no project access or missing project (opaque).
- 404 `MILESTONE_NOT_FOUND` - milestone missing in project/workspace scope or caller lacks project read access.
- 404 `TASK_NOT_FOUND` - existing task behavior.
- 409 `PROJECT_ARCHIVED` - mutation against archived project.
- 409 `MILESTONE_ARCHIVED` / `MILESTONE_NOT_ASSIGNABLE` - assign/update uses completed/archived milestone.
- 409 `MILESTONE_NAME_TAKEN` - duplicate name in same project (if DB/service uniqueness used).
- 409 `INVALID_MILESTONE_TRANSITION` - completing completed/archiving archived/reopen invalid state as applicable.

## 7. Zod schemas

New `apps/api/src/schemas/milestone.schemas.ts`:
- `milestoneIdParamSchema = z.object({ workspaceId: z.string().min(1).max(64), projectId: z.string().min(1).max(64), milestoneId: z.string().min(1).max(64) })`
- `projectMilestoneParamSchema` (workspaceId/projectId) reuse pattern.
- `milestoneListQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20), status: z.enum(['OPEN','COMPLETED','ARCHIVED','ALL']).default('ALL') })`
- `createMilestoneSchema = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(2000).optional().nullable(), targetDate: dateOnlySchema.optional().nullable() })`
- `updateMilestoneSchema = createMilestoneSchema.partial().refine(atLeastOneField)`
- `dateOnlySchema` reuse existing local pattern (project schemas already have calendar-date validation) or extract shared helper only if already established; prefer local schema consistent with existing modules to avoid cross-module churn.

Task schema changes (`apps/api/src/schemas/task.schemas.ts`):
- add `milestoneId: z.string().min(1).max(64).nullable().optional()` to create/update schemas.
- add `milestoneId: z.string().min(1).max(64).optional()` to `taskListQuerySchema`.
- board query (`board.schemas.ts`) optionally add same `milestoneId` for parity (recommended; small and consistent).

External payloads: none.

## 8. Authentication / authorization / trusted fields

- **AuthN:** existing `requireAuth` middleware + JWT/session checks; no change.
- **AuthZ:** every endpoint resolves actor from `req.auth.userId`; resolves workspace/project access via `resolveProjectAccess(workspaceId, projectId, actorUserId)`. Read endpoints require read access only. Mutations require `canManageProjectAccess(...)` (workspace admin/owner override, project MANAGER, creator-without-row fallback; guests excluded) and `assertProjectNotArchived`.
- **Resource checks:** milestone lookup always scoped by `id + projectId + workspaceId` (and projectId from route). Never fetch milestone by ID alone. Task association validates milestone belongs to resolved project/workspace.
- **Trusted server-derived fields:** `workspaceId`, `projectId`, `createdByUserId`, `completedAt`, `archivedAt`, `status` transitions, progress/overdue calculations, timestamps. Client cannot set actor IDs, workspace/project IDs, completion timestamps, or progress.
- **Mass assignment protection:** controller passes only Zod-parsed fields; service maps explicit Prisma data objects.

## 9. Prisma models / migration / constraints / indexes

### 9.1 New enum/model

```prisma
enum MilestoneStatus {
  OPEN
  COMPLETED
  ARCHIVED
}

model ProjectMilestone {
  id          String          @id @default(cuid())
  workspaceId String          @map("workspace_id")
  workspace   Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  projectId   String          @map("project_id")
  project     Project         @relation(fields: [projectId], references: [id], onDelete: Cascade)
  name        String          @db.VarChar(120)
  description String?         @db.Text
  targetDate  DateTime?       @map("target_date") @db.Date
  status      MilestoneStatus @default(OPEN)
  completedAt DateTime?       @map("completed_at")
  archivedAt  DateTime?       @map("archived_at")
  createdByUserId String      @map("created_by_user_id")
  createdBy   User            @relation(fields: [createdByUserId], references: [id], onDelete: Restrict)
  createdAt   DateTime        @default(now()) @map("created_at")
  updatedAt   DateTime        @updatedAt @map("updated_at")
  tasks       Task[]

  @@unique([projectId, name], map: "project_milestones_project_name_key")
  @@unique([id, projectId], map: "project_milestones_id_project_id_key")
  @@index([workspaceId, projectId, status, targetDate, createdAt], map: "project_milestones_workspace_project_status_target_created_idx")
  @@index([projectId, targetDate], map: "project_milestones_project_target_idx")
  @@map("project_milestones")
}
```

### 9.2 Task association

Add to `Task`:
```prisma
milestoneId String?           @map("milestone_id")
milestone   ProjectMilestone? @relation(fields: [milestoneId, projectId], references: [id, projectId], onDelete: SetNull)
@@index([projectId, milestoneId, archivedAt], map: "tasks_project_milestone_archived_idx")
```

**Why composite FK `[milestoneId, projectId] -> [id, projectId]`:** prevents cross-project milestone association at the DB level even if service code regresses. Requires `@@unique([id, projectId])` on `ProjectMilestone`.

### 9.3 Migration

- One migration: create `MilestoneStatus` enum/table, add nullable `tasks.milestone_id`, add indexes/FKs.
- Backfill not needed (nullable).
- Migration risk: low/additive. No table rewrites of existing rows beyond metadata; adding nullable column + index on large `tasks` table should be reviewed for lock time but is acceptable at portfolio scale.
- Rollback: forward-fix migration if needed; do not edit applied migration.

## 10. Query shape / pagination / transactions / scale

- **List milestones:** paginated `findMany` with `where { projectId, workspaceId }` + optional status filter, bounded `take/skip`, stable order (`targetDate asc`, `createdAt asc`, `id asc` with explicit null handling). Select only DTO fields.
- **Progress:** avoid per-milestone N+1. Use one grouped aggregate query for tasks by `milestoneId` where `milestoneId in pageIds` (and same projectId) returning total and completed counts (`status.category = DONE` via join/group strategy). Implementation option A: `groupBy` on tasks for totals plus grouped raw/conditional count for DONE using Prisma `$queryRaw` scoped to milestone IDs/project; option B: two bounded `groupBy` queries (total, completed where status category DONE through relation filter supported by Prisma). Prefer Prisma-native bounded queries; if raw SQL used, parameterize fully and scope by project/milestone IDs.
- **Task list/board:** add optional `milestoneId` to existing metadata where builder (`buildTaskMetadataWhere`) so no unbounded scans; include `milestone` summary via `select` (id/name/status/targetDate only). Index supports `projectId + milestoneId + archivedAt` filter path.
- **Overview:** include `milestones` summary in overview payload? Prefer separate `GET milestones` endpoint called by UI panel to avoid coupling/overgrowing overview DTO; project overview may show only a small count teaser (optional). Simpler: milestones panel fetches milestones endpoint.
- **Transactions:** create/edit/complete/archive/reopen are single-row mutations (no multi-table transaction required). Task create/update already runs in transaction; milestone validation/read occurs inside same tx before task write to prevent race with milestone archive.
- **Concurrency:** milestone-task association uses DB FK + same-project check. Completing/archiving milestone and task update race: task update must reject non-assignable milestone at commit time (re-check inside tx / FK exists + status check). No optimistic version field required for milestone v1.

## 11. Service / repository decision

- **Routes/controllers:** thin HTTP mapping and Zod validation only.
- **`apps/api/src/services/milestone.service.ts` (new):** YES. Milestone lifecycle transitions, project-access checks, DTO mapping, progress computation, and assignability rules are reusable across milestone endpoints and task service. Keeps controllers thin and avoids duplicating transition rules.
- **Repository layer:** NO. Prisma queries are simple and localized; no generic repo abstraction. Add small query helpers inside milestone service only if progress query becomes noisy.
- **Task service change:** extend existing `createTask`/`updateTask`/`listTasks`/`buildTaskMetadataWhere`/DTO mapping for `milestoneId`; extract `assertAssignableMilestone(tx, workspaceId, projectId, milestoneId)` helper in milestone service or task service (single clear owner; prefer milestone service export used by task service).

## 12. React routes/pages/components / API client / server-state

- **Routes:** no new top-level route required. Milestones render on existing `/app/projects/:projectId` page (overview) and task detail/list pages under existing project routes. Optional deep-link anchor only.
- **Project detail page (`apps/web/src/pages/project-detail-page.tsx`):** add `ProjectMilestonesPanel` below analytics or near overview cards. Visible to readers; management actions gated by `access.canManageProject` and `!isArchived`.
- **New components:**
  - `apps/web/src/components/projects/project-milestones-panel.tsx` - list/create/edit/complete/archive/reopen UI, progress bars/counts, overdue badge, loading/empty/error states.
  - small `MilestoneStatusBadge`/format helpers in same component or `projects` component area.
- **Task detail (`apps/web/src/pages/task-detail-page.tsx`):** show milestone name/status/target/overdue summary; allow selecting milestone in edit form when can write and task not archived.
- **Task list (`apps/web/src/pages/task-list-page.tsx`, `task-list-filters.tsx`, `task-list-params.ts`):** add milestone filter dropdown (project milestones), URL param `milestoneId`.
- **Task create/edit forms (`task-form.tsx` / task create UI):** add optional milestone select; load assignable milestones (OPEN) for picker.
- **API client/types:**
  - `apps/web/src/types/milestone.ts` (MilestoneDto/list/progress/status).
  - `apps/web/src/features/projects/milestone-api.ts` (list/create/update/complete/archive/reopen).
  - extend `apps/web/src/types/task.ts` and task API params for `milestoneId`.
  - extend project overview type only if overview payload changes (prefer not).
- **Server state:** TanStack Query keys like `['project-milestones', workspaceId, projectId, query]`, `['project-milestones', workspaceId, projectId, 'assignable']`. Mutations invalidate milestones list, task detail/list/board queries for project, and project overview where relevant. No client-side duplication of server truth.
- **UI states:** loading skeleton/spinner, empty "No milestones yet", inline field errors, permission-aware action hiding + server enforcement, 403/404 error state, disabled submit while pending, confirm dialog optional for archive (simple button acceptable).

## 13. Socket.IO / S3 / queue

- **Socket.IO:** none new. F35 has no realtime requirement; existing task `TASK_UPDATED` events may naturally reflect milestone changes because task payload/update path changes, but no new event contract required. If task realtime snapshot includes milestone later, keep it minimal and additive.
- **S3:** none.
- **BullMQ/Redis:** none.

## 14. Test matrix

### API integration (real MySQL, Vitest + Supertest)
- **Success:** manager creates milestone (201, DTO shape), lists paginated milestones, edits name/target date, completes, archives, reopens; task create/update sets/clears milestone; task list filters by milestoneId; progress counts match fixture (DONE vs non-DONE, archived task inclusion rule).
- **Validation:** missing/blank name, too-long name/description, invalid targetDate format/impossible date, invalid status filter, unknown fields handled per existing validation, empty PATCH body rejected.
- **AuthN/AuthZ:** unauthenticated 401; non-member/unauthorized project access cannot read milestones (opaque 404 via project access path); workspace guest/member without manage access cannot mutate (403/404 consistent with existing policy); workspace admin/owner override can manage.
- **Tenant isolation:** milestone from project B/workspace B cannot be read/mutated/assigned via project A route IDs; task association rejects foreign milestone; list never returns other project milestones.
- **Lifecycle/conflicts:** project archived blocks milestone mutations; completed/archived milestone cannot be assigned on task create/update (409); reopen/complete/archive invalid transitions return 409; duplicate name returns 409.
- **Persistence:** milestone rows scoped correctly; task.milestoneId FK composite prevents cross-project row; clearing milestone sets null; archiving milestone keeps task.milestoneId.
- **Regression:** existing task create/update/list/board/detail behavior unchanged when milestoneId omitted; project overview still works.

### UI/component tests (only where repo patterns support)
- Milestone panel renders loading/empty/error/list states.
- Manage actions hidden/disabled for read-only users.
- Task form submits milestoneId and clears it.
- Task list filter includes milestoneId in query key/request params.

### E2E (defer unless already easy)
- Playwright happy path: create milestone, assign task, mark task done, see progress update.

## 15. Security / performance risks

- **Tenant leakage risk:** highest risk. Mitigate by `resolveProjectAccess` on every endpoint, project/workspace-scoped milestone queries, composite FK `[milestoneId, projectId]`, and task-service milestone validation inside tx.
- **Mass assignment:** strict Zod schemas + explicit Prisma data maps.
- **Over-posting project/workspace IDs:** ignored; route/auth context authoritative.
- **Unbounded queries:** paginated milestone list; progress aggregate bounded to page milestone IDs; task list still paginated.
- **N+1:** no per-milestone progress query; no per-task milestone extra fetch (select relation).
- **Date handling:** DATE-only targetDate, actor-timezone overdue comparison, no UTC-shifted datetime storage for target.
- **Stale mutation:** low; single-row state transitions acceptable. If needed, can use `updateMany` with status predicate for transition safety.
- **Migration risk:** additive nullable column/index only.

## 16. Rollout / compatibility notes

- Additive DB migration before API/UI deploy.
- Existing tasks have `milestoneId = null`; clients tolerant of missing milestone fields until updated.
- No backfill job.
- No env var changes, no Redis/S3 dependency.

## 17. Implementation order

1. Spec approval (this document).
2. Prisma schema: `MilestoneStatus`, `ProjectMilestone`, `Task.milestoneId` + composite FK/index; generate migration SQL/review; apply to dev/test DB.
3. Zod schemas (`milestone.schemas.ts`, task/board schema updates).
4. Milestone service (DTO, access checks, transitions, progress query, assignability helper).
5. Task service/controller/schema updates for milestone association/filter/DTO selection.
6. Milestone controller/routes; mount under project routes and API index as needed.
7. Web types/API clients/query keys.
8. Project milestones panel + project detail integration.
9. Task detail/list/board/filter/form milestone UI.
10. Tests (API integration first, then UI/type/lint/build).
11. Verification, diff review, report; independent review recommended (HIGH-risk tenant/authz/aggregate path).

## 18. Verification commands (from repository)

- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api test` (or targeted Vitest file first, e.g. `pnpm --filter @taskforge/api exec vitest run tests/project-milestones.test.ts --reporter=verbose`)
- `pnpm --filter @taskforge/web test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

Feature-specific targeted command during development:
- `pnpm --filter @taskforge/api exec vitest run tests/project-milestones.test.ts --reporter=verbose`

## 19. Key decisions (for approval)

- **Milestone lifecycle:** `OPEN | COMPLETED | ARCHIVED`; complete/archive are reversible via reopen; no delete endpoint.
- **Archived/completed milestone behavior:** associations remain; milestone becomes non-assignable for new/changed task associations.
- **Progress formula:** includes archived tasks; counts DONE by workflow status category. (Needs confirmation.)
- **AuthZ:** read = project read access; manage = `canManageProjectAccess` + non-archived project.
- **DB integrity:** composite FK `(milestoneId, projectId)` on tasks prevents cross-project linkage.
- **No new realtime/S3/queue/env dependencies.**
