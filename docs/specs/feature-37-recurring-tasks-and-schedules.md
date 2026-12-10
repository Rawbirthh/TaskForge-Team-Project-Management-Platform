# Feature 37 - Recurring tasks and schedules

## 1. Overview alignment

- **Feature:** 37 - Recurring tasks and schedules (Phase 7, Advanced project planning).
- **Product source:** project-overview.md ## Feature 37 - Recurring tasks and schedules (lines 1381-1413 in current file), plus shared product/business rules and shared engineering rules.
- **Dependencies (all satisfied, evidence):**
  - **F14 Task creation/editing/viewing/archiving** - satisfied. memory.md marks F14 implemented/verified (commit 6a4fc0); spec docs/specs/feature-14-task-creation-editing-viewing-and-archiving.md; code evidence pps/api/src/services/task.service.ts, pps/api/src/routes/tasks.routes.ts, pps/api/src/schemas/task.schemas.ts, Task model in pps/api/prisma/schema.prisma.
  - **F15 Task assignment/priority/labels/dates/estimates** - satisfied. memory.md marks F15 implemented/verified (327d9a); spec docs/specs/feature-15-task-assignment-priority-labels-dates-and-estimates.md; task metadata fields/validation in 	ask.service.ts/	ask.schemas.ts.
  - **F29 Background jobs and reliable event processing** - satisfied. memory.md marks F29 implemented/committed (c4b5b88); spec docs/specs/feature-29-background-jobs-and-reliable-event-processing.md; code evidence pps/api/src/worker.ts, pps/api/src/worker/queues.ts, pps/api/src/worker/outbox-dispatcher.ts, pps/api/src/services/outbox.service.ts, OutboxEvent model.
  - **F30 Due-date reminders and email notifications** - satisfied. memory.md marks F30 implemented/committed (db9c021); spec docs/specs/feature-30-due-date-reminders-and-email-notifications.md; code evidence pps/api/src/services/task-reminder.service.ts, reminder dispatch handler/worker wiring.
- **Dependency blocker check:** none. No F37 implementation/design proceeds around missing prerequisites.

### In scope (honored)
- Define recurring rules using a constrained schedule model (daily, weekly, monthly, with interval and end condition).
- Generate future task instances through a worker job.
- Allow a recurrence to be paused, edited, or ended.
- Define which task fields carry over and whether comments/attachments/watchers are copied (default: do not copy comments or attachments).
- Show which recurrence generated a task where appropriate.

### Out of scope (honored)
- Full natural-language scheduling.
- Complex calendar RRULE support unless approved (not used).
- Copying sensitive history between tasks.
- Cross-project/workspace recurrences, template marketplace, public sharing.
- Automatic task-status changes, sprint/capacity planning, AI scheduling.
- Rewriting already generated task history when a recurrence changes.

### Overview acceptance criteria mapped
| Overview acceptance criterion | Spec coverage / test mapping |
|---|---|
| Authorized users can define, pause, update, and end recurring schedules. | API authz + CRUD/pause/resume/end endpoints; tests for allowed/denied roles, invalid state transitions, project/workspace scoping. |
| Worker runs generate one task per due occurrence. | Durable recurrence + occurrence claim/idempotency key; worker dispatch handler; integration test for single generation and retry duplicate delivery. |
| Schedule changes do not duplicate or silently rewrite existing tasks. | Immutable generated-task history; edit affects future occurrences only; occurrence unique constraint; tests for edit-after-generation. |
| Generated tasks use valid project status/assignee/labels and handle deactivated values safely. | Generation validates current project/status/assignee/labels at create time; invalid optional refs cleared with recorded safe fallback reason; tests for deactivated status/label, revoked assignee, archived project/ended recurrence. |

### Documented rule refinements (must be approved before implementation)
1. **Recurrence owner entity (refinement):** recurrence is a project-scoped TaskRecurrence template record (not a hidden cron string on Task only). It stores template fields and schedule. Generated tasks link via nullable ecurrenceId + ecurrenceOccurrenceDate (date-only) for traceability/idempotency. This satisfies "show which recurrence generated a task" and keeps generation auditable.
2. **Constrained schedule model (refinement):** supported frequencies DAILY, WEEKLY, MONTHLY with interval >= 1 (max 365). Weekly requires at least one weekday (MO..SU, stored as normalized bitmask/JSON array). Monthly uses day-of-month of startDate (or configured day) with "last day of month" clamp when month is shorter; this is documented (no RRULE). End condition is one of NEVER, ON_DATE (inclusive date-only endDate), AFTER_OCCURRENCES (max count). This avoids complex RRULE while covering overview examples.
3. **Generation horizon (refinement):** worker generates only occurrences whose scheduled local date/time has arrived (
extOccurrenceAt <= now) and only one occurrence per dispatch claim cycle per recurrence (loop can catch up with cap, default max 5 per run) to avoid unbounded backlog. This is idempotent and prevents burst-creating many historical tasks after long pause.
4. **Carry-over fields (refinement/default):** carry over 	itle, description, priority, estimate, optional ssigneeId, optional label IDs, and due-date offset policy. Comments, attachments, watchers, subtasks, dependencies, milestone, board position manual choice, and activity history are NOT copied. Copied assignee must still be an active, non-GUEST workspace member with task write access to project at generation time; otherwise generation clears assignee (no failure). Copied labels must still exist in the same project; missing labels are dropped. Status is resolved to project's default/current active TODO status at generation time (not copied historical status) to satisfy "valid project status/workflow rules".
5. **Due date behavior (refinement):** recurrence stores dueOffsetDays (integer >=0, default 0). Generated task dueDate = occurrence date + dueOffsetDays; startDate is null by default (assumption) unless future extension. This keeps date-only semantics and integrates with F30 reminder scheduling.
6. **Actor/audit for generated tasks (refinement):** generated task createdByUserId is set to recurrence createdByUserId (the user who configured it) only if that user still has task-create/write access at generation time; otherwise use a system fallback? No system user exists. Conservative rule: generation requires recurrence creator to remain authorized OR an authorized manager is recorded as lastEditedBy? Simpler/safer: require the recurrence to have an active owner context; if creator lacks access at generation, pause recurrence with reason ACTOR_NO_LONGER_AUTHORIZED and emit no task. This avoids attributing writes to unauthorized users.
7. **Pause/end semantics (refinement):** ACTIVE, PAUSED, ENDED states. Paused/end stop future generation; already generated tasks remain unchanged. Archived project pauses/blocks generation (no task creation in archived/read-only project). End is terminal; pause can be resumed.

## 2. Goal / non-goals

### Goal
Provide a reliable, tenant-safe way to define constrained repeating task schedules per project and generate task instances via the existing F29 worker/outbox infrastructure, with idempotent catch-up and safe integration with task validation and F30 due-date reminders.

### Non-goals
- RRULE/natural-language scheduling, calendar UI, external calendar sync.
- Copying comments/attachments/watchers/subtasks/dependencies/history.
- Editing/deleting generated historical tasks in bulk.
- Multi-project recurrence templates or workspace-global recurrence library (future).

## 3. User flows

1. **Create recurrence (authorized project task writer/manager):** from project page or task detail "Make recurring" action, user opens form: title, description, priority, assignee (optional), labels, frequency/interval/weekdays/month-day rule, start date, due offset, end condition, timezone (default actor profile timezone). Client submits POST; server validates authz/project state/template refs and creates ACTIVE recurrence with computed 
extOccurrenceAt.
2. **List/manage recurrences:** authorized user opens Project Settings/Project detail "Recurring tasks" panel, sees paginated recurrences (name/title, schedule summary, next run, status, last generated). Can pause/resume/end/edit.
3. **Worker generation:** periodic dispatch enqueues TASK_RECURRENCE_DISPATCH; worker claims due recurrences, computes current occurrence, creates task in DB transaction if idempotency key unused, records occurrence row, schedules F30 reminders for generated due date, publishes normal task-created realtime/notification side effects after commit, advances recurrence 
extOccurrenceAt/status.
4. **Edit recurrence:** authorized user updates template/schedule; server recalculates next occurrence from now (or chosen anchor) without touching existing generated tasks.
5. **Pause/end:** authorized user pauses or ends recurrence; server sets status and clears/retains nextOccurrenceAt appropriately. Ended cannot resume.
6. **Generated task visibility:** task detail/list shows "Recurring" provenance badge/link to recurrence when ecurrenceId present; recurrence detail shows recent generated occurrences/tasks.

## 4. Assumptions / unresolved questions (blocking vs non-blocking)

### Non-blocking assumptions (conservative)
- **A1:** Only users with project task-write access (same as task create/update) can create/edit/pause/end recurrences; project managers/owners/admins qualify via existing access rules. Read/list requires project read access.
- **A2:** Timezone defaults to actor's profile timezone (users.timeZone) and must be a valid IANA zone; stored on recurrence for stable scheduling.
- **A3:** Weekly schedule stores selected weekdays as ISO-like ["MO","TU"...] (allowlisted). Monthly uses start anchor day-of-month clamped to month length (e.g., 31st -> 28/29/30/31 as applicable). No "nth weekday of month".
- **A4:** Due date is occurrenceDate + dueOffsetDays (0-365). No separate start-date carryover in v1.
- **A5:** Carry-over fields are exactly: title, description, priority, estimate, assigneeId (revalidated), labelIds (revalidated), dueOffsetDays-derived due date. No comments/attachments/watchers/subtasks/dependencies/milestone/board custom placement beyond normal top-of-column creation behavior.
- **A6:** If assignee or labels become invalid at generation time, generation proceeds with invalid optional fields dropped (assignee cleared, invalid labels omitted) and occurrence records generationWarnings JSON-safe metadata. This avoids blocking routine schedules.
- **A7:** If creator no longer has project write access / workspace membership, recurrence is auto-paused with pausedReason=ACTOR_NO_ACCESS and no task is created.
- **A8:** If project is archived, recurrence dispatch skips generation and marks recurrence PAUSED reason PROJECT_ARCHIVED (or leaves ACTIVE but defers; chosen: pause to make state visible and avoid hot-loop).
- **A9:** Max active recurrences per project is capped (e.g., 50) to bound abuse; configurable constant, not env in v1.
- **A10:** Catch-up cap 5 occurrences per recurrence per dispatch run; if more remain due, nextOccurrenceAt is advanced to next ungenerated occurrence and future dispatch continues.

### Blocking questions (need confirmation before implementation)
- None for a safe v1 if assumptions A1-A10 are accepted. If product expects different carry-over semantics (e.g., copy watchers/subtasks/checklists), assignee fallback (reassign to project manager), or monthly rule shape, that changes schema/behavior and should be confirmed.

## 5. Data model (Prisma / MySQL)

### New enums
- TaskRecurrenceFrequency: DAILY | WEEKLY | MONTHLY
- TaskRecurrenceEndType: NEVER | ON_DATE | AFTER_OCCURRENCES
- TaskRecurrenceStatus: ACTIVE | PAUSED | ENDED
- TaskRecurrenceInstanceStatus: GENERATED | SKIPPED (optional; minimal audit)

### New model TaskRecurrence
- id cuid PK
- tenant/scope: workspaceId, projectId (required, FK to project/workspace, cascade on project/workspace delete consistent with existing model)
- createdByUserId (FK user, restrict/set-null policy must be explicit; prefer Restrict like tasks or SetNull + pause on missing actor - decision: Restrict not possible if user deleted; use nullable + pause rule) -> use createdByUserId String? onDelete: SetNull and store createdByDisplayName snapshot? simpler: keep required createdByUserId with onDelete Restrict? but account deletion behavior exists; safer String? + auto-pause. (Final decision documented in migration review.)
- template: 	itle VarChar(200), description VarChar(5000)?, priority TaskPriority, estimate Int?, ssigneeId String?, dueOffsetDays Int default 0
- schedule: requency, interval Int, daysOfWeek Json? (array of allowed weekday codes) / dayOfMonth Int? derived from anchor, 	imeZone VarChar(64), startDate Date (date-only anchor), endType, endDate Date?, maxOccurrences Int?
- state: status, pausedReason VarChar(100)?, 
extOccurrenceAt DateTime? (UTC instant for next scheduled run), lastGeneratedAt DateTime?, occurrenceCount Int default 0
- timestamps: createdAt, updatedAt, endedAt?
- indexes: (projectId, status, nextOccurrenceAt), (workspaceId, projectId, createdAt, id), (createdByUserId)
- unique: none required besides id; optional dedupe by name not required.

### New model TaskRecurrenceInstance (idempotency ledger)
- id cuid
- ecurrenceId FK cascade
- workspaceId, projectId denormalized for tenant scoping/indexes
- occurrenceDate Date (date-only in recurrence timezone)
- scheduledFor DateTime (UTC instant computed)
- 	askId nullable FK to Task onDelete: SetNull (if task later hard-deleted in rare admin flow; keeps ledger)
- status (GENERATED/SKIPPED)
- skipReason VarChar(100)?
- timestamps
- **Unique:** (recurrenceId, occurrenceDate) - core duplicate-generation guard.
- indexes: (projectId, createdAt), (taskId)

### New model TaskRecurrenceLabel (template labels)
- composite uniqueness (recurrenceId, labelId)
- FKs to recurrence and project label with cascade; validate projectId consistency in service.

### Task model additive change
- nullable ecurrenceId FK to TaskRecurrence onDelete: SetNull
- nullable ecurrenceOccurrenceDate Date?
- index (recurrenceId, createdAt)
- no change to existing task unique key or status behavior.

### Outbox enum extension
- add TASK_RECURRENCE_DISPATCH to OutboxEventType (additive enum migration).
- payload: { v: 1, trigger: 'SCHEDULED'|'MANUAL'|'CATCHUP', limit?: number } (no secrets).

### Migration / risk notes
- Additive migration only (new tables, nullable Task columns, enum value). No destructive rewrite.
- MySQL enum alter is additive; verify Prisma migration SQL.
- Ensure TaskRecurrenceInstance unique key is the idempotency boundary before worker uses it.
- Backfill: none.
- Rollback: code can ignore new tables/columns; destructive rollback would require dropping new tables only in dev.

## 6. API design (under /api/v1, Zod-validated)

All endpoints require auth middleware and workspace membership; project access checked per request. Responses use existing { data } envelope.

### Recurrence CRUD/list
- POST /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences
  - body: title, description?, priority?, estimate?, assigneeId?, labelIds?, frequency, interval, daysOfWeek? (weekly), startDate, timeZone?, dueOffsetDays?, endType, endDate?, maxOccurrences?
  - 201: { data: { recurrence } }
  - errors: 400 validation, 401/403 authz, 404 project/workspace not found or inaccessible, 409 project archived / limit reached.
- GET /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences
  - query: page, limit (max 50), status?
  - 200 paginated list + stable sort (updatedAt desc, id desc).
- GET /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences/:recurrenceId
  - 200 detail including recent instances (bounded, e.g. last 10).
- PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences/:recurrenceId
  - body: editable template/schedule fields + expectedUpdatedAt (optimistic concurrency).
  - 200 updated recurrence; recalculates nextOccurrenceAt.
  - 409 stale update / ended recurrence edit restrictions.
- POST /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences/:recurrenceId/pause
- POST /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences/:recurrenceId/resume
- POST /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences/:recurrenceId/end
  - small action endpoints with empty body {}; idempotent where safe (pausing paused = 200 current state or 409; prefer idempotent 200 for pause/resume if already in state? choose explicit 409 for invalid transition except no-op safe cases documented). 

### Generated task provenance (read-only)
- Extend GET task DTO with ecurrence: { id, title, frequency, interval, status } | null and ecurrenceOccurrenceDate.
- Optional: GET /api/v1/workspaces/:workspaceId/projects/:projectId/task-recurrences/:recurrenceId/instances paginated (max 50) for management UI; can be deferred from first UI if list detail includes recent instances.

### Zod schemas
- params: workspaceId/projectId/recurrenceId cuid.
- query: bounded pagination/status enum.
- body: strict objects (z.strictObject/equivalent) with allowlisted fields only.
- schedule validation refinements:
  - interval int 1..365
  - DAILY: no daysOfWeek required
  - WEEKLY: daysOfWeek non-empty subset of allowed codes
  - MONTHLY: anchor/startDate required; day derived
  - endType NEVER => no endDate/maxOccurrences
  - ON_DATE => endDate required >= startDate
  - AFTER_OCCURRENCES => maxOccurrences 1..1000
  - dueOffsetDays 0..365
  - title/description lengths reuse task limits.

### Errors
- 400 VALIDATION_ERROR
- 403 FORBIDDEN / WORKSPACE_MEMBERSHIP_REQUIRED / project access denied
- 404 TASK_RECURRENCE_NOT_FOUND / PROJECT_NOT_FOUND
- 409 PROJECT_ARCHIVED, TASK_RECURRENCE_ENDED, TASK_RECURRENCE_INVALID_STATE, TASK_RECURRENCE_STALE, RECURRENCE_LIMIT_REACHED

## 7. Authorization / tenancy / trusted fields

- Actor from eq.user only; workspace/project IDs from validated route params; membership/project access resolved server-side via existing esolveProjectAccess.
- Mutations require task-write/manage capability (ssertProjectNotArchived + ssertWriteAccess equivalent). Read/list requires project read access.
- Every query filters by workspaceId + projectId and verifies recurrence belongs to that project.
- Never accept createdByUserId, workspaceId, projectId, 
extOccurrenceAt, occurrenceCount, lastGeneratedAt, or status-transition side effects from client.
- Template references validated in project scope: assignee eligibility uses existing assignee eligibility rule; labels must belong to project.
- Worker generation re-checks project/workspace/actor access before creating task; no cross-tenant record fetch by bare ID.

## 8. Generation / worker design

### Service / repository decision
- **Service: yes (required).** Add `task-recurrence.service.ts` for schedule computation, CRUD authz/scoping, generation/idempotency, and worker dispatch logic. Reason: multi-step business rules (timezone occurrence math, template validation, idempotent generation, transaction + post-commit side effects) are reused by controller and worker handler and are too risky/long for controllers.
- **Repository/query helper: no new repository layer.** Use Prisma directly in the service with focused helpers (similar to existing task/reminder services). Reason: queries are simple, tenant-scoped, and not reused widely enough to justify a new repository abstraction; existing codebase does not use per-model repositories.
- **Reuse:** reuse existing task-creation invariants/helpers where safe (status/assignee/label validation patterns, key allocation, reminder scheduling, activity recording, realtime publish/notification helpers) by extracting narrowly scoped internal helpers only if needed; avoid broad refactor.

### Socket.IO / S3 / queue impact
- **Socket.IO:** no new event type required. Generated tasks reuse existing task-created commit-after-publish flow (`publishCommittedTaskChange` / task realtime) so F26 project/task realtime stays authoritative. No room/auth changes.
- **S3:** no impact.
- **Queue/Redis/BullMQ:** required for generation dispatch (existing F29 worker/Redis). Add outbox type `TASK_RECURRENCE_DISPATCH` and maintenance queue job `task-recurrence-dispatch`; bounded retries/backoff via existing worker defaults. API enqueue path remains outbox-based/idempotent.

### Dispatch trigger
- Extend worker startup scheduled loop (like reminder dispatch) to enqueue TASK_RECURRENCE_DISPATCH outbox event every minute (or 5 min) when RECURRENCE_DISPATCH_ENABLED (default true). Dedupe key by minute bucket.
- Worker outbox dispatcher maps TASK_RECURRENCE_DISPATCH to maintenance queue job 	ask-recurrence-dispatch.

### Handler (	ask-recurrence-dispatch.handler.ts)
- Input: { v: 1, trigger, limit? } Zod-validated.
- Calls dispatchDueTaskRecurrences({ limit }).

### Service (	ask-recurrence.service.ts)
- dispatchDueTaskRecurrences:
  - find ACTIVE recurrences where 
extOccurrenceAt <= now ordered by 
extOccurrenceAt asc limit batch.
  - for each, process in a transaction with row lock (SELECT ... FOR UPDATE by recurrence id) to avoid double claim.
  - recompute occurrence date in recurrence timezone; if not due, skip.
  - if project archived => pause reason PROJECT_ARCHIVED.
  - if creator missing/no access => pause reason ACTOR_NO_ACCESS.
  - build idempotency key/unique row (recurrenceId, occurrenceDate).
  - if instance exists => advance nextOccurrenceAt past it (idempotent replay).
  - else create task using a server-side internal creation helper that reuses task invariants (project active check, status resolve to active TODO, key allocation via existing project counter row lock, label/assignee validation, board position top-of-column, task activity TASK_CREATED, reminder scheduling). Do NOT call HTTP/controller code.
  - after commit: publish task-created realtime event and notifications using existing helpers (same as createTask).
  - insert TaskRecurrenceInstance with taskId/status.
  - increment occurrenceCount; compute nextOccurrenceAt; if end reached mark ENDED.
  - cap catch-up per run (5) to limit transaction size.

### Idempotency
- Primary: unique (recurrenceId, occurrenceDate) in TaskRecurrenceInstance.
- Secondary: deterministic dedupe key for any outbox/notification side effects includes recurrenceId+occurrenceDate.
- BullMQ job retries safe because service checks instance unique row / existing task link before creating.

### Time zone / date rules
- Store schedule timezone (IANA). Compute occurrence local date/time in that zone; convert next run to UTC 
extOccurrenceAt.
- OccurrenceDate is local calendar date in recurrence timezone (date-only). Due date is date-only.
- DST: for a fixed local time (default 09:00 in recurrence timezone, assumption) use existing timezone-offset conversion pattern (	ask-reminder.service.ts) to compute UTC instant; if local time is invalid/ambiguous, use next valid offset pass (documented).

## 9. Frontend (React)

- **Routes/UI surfaces:**
  - Project detail page (pps/web/src/pages/project-detail-page.tsx) gains "Recurring tasks" section/panel.
  - Optional route not required; panel can use dialog/sheet for create/edit.
  - Task detail shows recurrence provenance badge/link when present.
- **Components:** ecurring-task-form.tsx, ecurring-task-list.tsx (or panel), small badge in task detail/list metadata area if space allows (list badge optional).
- **API client:** pps/web/src/features/projects/task-recurrence-api.ts typed functions.
- **Server state:** TanStack Query keys scoped by workspace/project/recurrence; invalidate on mutations and on task-created realtime refetch? existing task realtime invalidates tasks; recurrence list can poll/refetch on window focus.
- **Form states:** loading/submit disabled, field errors mapped from API validation details, success toast, empty state, permission denied, archived-project disabled state.
- **Accessibility:** labeled inputs, keyboard-operable dialogs, focus management, error summary/field messages, responsive layout.

## 10. Tests / verification

### API integration (real MySQL)
- create recurrence success (daily/weekly/monthly) and validation failures (bad interval/day/end config/timezone).
- authz: non-member/guest/read-only cannot create/update; cross-workspace/project ID tampering 404/403.
- pause/resume/end transitions; ended cannot resume.
- edit recalculates next run but does not modify existing generated tasks.
- generation creates one task per occurrence with carried-over fields.
- idempotency: duplicate dispatch/retry does not create duplicate task for same recurrence+occurrenceDate.
- invalid assignee/label at generation time is dropped safely; generation still succeeds.
- archived project / missing actor access pauses recurrence, no task created.
- due-date reminder scheduled for generated task due date (integration with scheduleTaskDueDateReminders).
- cross-tenant recurrence access denied.

### Worker/queue
- handler validates payload; unknown payload rejected.
- outbox dispatch enqueues maintenance job for TASK_RECURRENCE_DISPATCH.
- retry/idempotent duplicate job delivery.

### Web
- form validation/render, create/edit/pause/end flows, permission-aware actions, empty/error states.
- task detail shows recurrence provenance.

### Commands (repo actual)
- pnpm --filter @taskforge/api db:generate
- pnpm --filter @taskforge/api db:deploy
- pnpm --filter @taskforge/api db:migrate:test
- pnpm --filter @taskforge/api typecheck
- pnpm --filter @taskforge/web typecheck
- pnpm --filter @taskforge/api test (or targeted vitest files first)
- pnpm --filter @taskforge/web test
- pnpm lint
- pnpm format:check
- pnpm build

## 11. Risks / rollout

- **DST/timezone bugs:** mitigate with fixed local-hour scheduling and existing UTC conversion helper pattern; test DST boundaries.
- **Duplicate generation:** mitigate with DB unique (recurrenceId, occurrenceDate), row lock, idempotent side effects.
- **Unauthorized generation actor:** mitigate by access re-check and auto-pause.
- **Archived/inactive references:** mitigate by revalidation at generation time and safe fallback/drop.
- **Queue/worker unavailable:** dispatch/outbox rows remain pending; API still can manage recurrence definitions. Document Redis/worker requirement for generation.
- **Migration enum/additive columns:** review generated SQL; additive only.
- **Performance:** index due recurrences by (status,nextOccurrenceAt); bounded batch size.

## 12. Implementation sequence (after approval)

1. Prisma schema + migration for recurrence models/Task link/Outbox enum + regenerate client.
2. Zod schemas/types for recurrence CRUD and dispatch payload.
3. 	ask-recurrence.service.ts (schedule calc, CRUD, generation/dispatch, idempotency).
4. Controller/routes wired under workspace/project routes; task DTO extension for recurrence provenance.
5. Worker/outbox wiring (TASK_RECURRENCE_DISPATCH), handler, queue dispatch mapping, scheduled enqueue.
6. Web API/types/UI panel + task detail badge.
7. Tests (API integration, worker handler/dispatch idempotency, web unit), lint/typecheck/build.

## 13. Approval gate

This document is a specification only. No application code, migrations, package installs, or destructive commands were run for Feature 37 implementation. Implementation starts only after explicit user approval via /develop.
