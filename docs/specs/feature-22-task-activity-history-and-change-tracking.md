# Feature 22 - Task activity history and change tracking

## Overview alignment

- **Feature number / title:** Feature 22 — Task activity history and change tracking.
- **Roadmap phase:** Phase 4 — Collaboration and work history.
- **Product source:** `project-overview.md` `## Feature 22 — Task activity history and change tracking` (lines 958-985), plus shared rules (account/workspace model, task/workflow model, multi-tenant security, comments/files/notifications, activity/audit history, data lifecycle/privacy) and shared engineering rules.
- **Dependencies (all met, evidence):**
  - **F14 Task creation, editing, viewing, and archiving** — met. `tasks` model + task CRUD/archive/restore/move services/controllers/routes/UI exist (`apps/api/src/services/task.service.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/prisma/schema.prisma` model `Task`). Memory: F14 committed `b6a4fc0`.
  - **F15 Task assignment, priority, labels, dates, and estimates** — met. Task metadata fields/validation/labels/assignment rules exist in task schema/service/UI (`taskPrioritySchema`, assignee eligibility, label replacement, start/due/estimate). Memory: F15 committed `b327d9a`.
  - **F18 Drag-and-drop task movement and ordering** — met. `POST /tasks/:taskId/move` with `expectedUpdatedAt` optimistic concurrency, board position, status move exists (`moveTask` service/controller/schema, board UI). Memory: F18 committed `72c595d`.
  - **Related available-event dependencies (already implemented, used by F22 scope):** F20 comments committed `b196bac` (`TaskComment`/mentions/reactions, comment service); F21 attachments committed `8ffc61a` (`TaskAttachment`, local storage, confirm/delete flows). F22 scope requires comment creation and attachment events "as those features become available" — both are available.
- **Dependency check result:** no blocker. Architect Feature 22 only.

### In scope (honored)

- Record task creation, title/description changes, status changes, assignee changes, priority changes, due-date changes, label changes, archive/restore, comment creation, and attachment events as those features become available.
- Store actor, task, workspace, project, event type, timestamp, and safe structured metadata describing the change.
- Render a chronological task activity timeline.
- Paginate older events.
- Use a shared activity-writing approach so feature modules do not invent incompatible event formats.

### Out of scope (honored)

- Security/admin audit log (Feature 39), external analytics events, unrestricted raw request logging.
- Project activity feed (F23), task watchers/followers (F24), realtime delivery/presence (F25-F27), notifications/jobs (F28-F30).
- Editing/deleting/hiding activity records by ordinary users.
- Activity for comment edits/deletes/reactions, attachment init/failed upload, subtask creation as a separate event type beyond normal task creation (a subtask is a task; creating it records `TASK_CREATED`), board position-only reorder metadata noise, or unrelated project/workspace events.

### Overview acceptance criteria mapped

| Overview acceptance criterion | Spec / test coverage |
|---|---|
| Important task changes produce accurate activity entries. | Event matrix below; service integration tests assert one correct activity row per committed supported change (create, field changes, status move, archive/restore, comment create, attachment confirm/delete). |
| Entries identify the actor and event time. | `actorUserId` derived from verified auth (`req.auth.userId`); `createdAt` server/default DB timestamp; DTO returns actor summary + ISO timestamp. Tests assert actor/timestamp present and actor is not client-controlled. |
| History is paginated and authorized. | `GET .../tasks/:taskId/activity` uses task/project read access (`resolveProjectAccess`); workspace/project/task scoped query; bounded pagination (`page`, `limit` max 50). Tests cover cross-workspace/project/member denial and pagination bounds. |
| Activity metadata contains only approved fields and is safe to render. | Explicit allowlisted metadata per event type; no secrets/tokens/cookies/URLs/request payloads/file contents. Title stores bounded old/new; description stores presence markers only (no full text copy). React renders text from typed DTO, no HTML injection. Tests assert no forbidden fields and safe payload shape. |
| Failed business transactions do not leave misleading activity events. | Activity written inside same Prisma transaction as the business change for transaction-backed flows; setArchived refactored to transaction. Tests force failure/constraint conflict and assert no activity row committed. |

### Documented rule refinements (must be written before implementation)

1. **Start-date and estimate change events included:** overview lists "due-date changes" explicitly; F15 also added `startDate` and `estimate`. The spec adds `TASK_START_DATE_CHANGED` and `TASK_ESTIMATE_CHANGED` so F15 metadata changes are not silently untracked. This stays within F22 scope ("important task changes") and does not add new product surface.
2. **Description metadata is redacted-by-shape:** title is bounded (max 200) so metadata may store `fromTitle`/`toTitle`; description may be 5000 chars and may contain sensitive user content unnecessarily duplicated in history. Description-change metadata stores `{ fromHasValue: boolean, toHasValue: boolean }` only (no text). This satisfies "changed fields / safe metadata" while avoiding oversized/sensitive duplication.
3. **Comment/attachment event granularity:** "comment creation" records one `TASK_COMMENT_CREATED` event with `commentId` only (no body). "Attachment events" record `TASK_ATTACHMENT_ADDED` when upload is confirmed ACTIVE (`confirm` endpoint) and `TASK_ATTACHMENT_REMOVED` when an attachment is deleted. PENDING init, failed upload-content, and download do not create activity (not committed user-visible attachment state changes). Comment edits/deletes/reactions are not in F22 scope.
4. **Timeline ordering:** chronological timeline is rendered newest-first (`createdAt desc, id desc`) with pagination. This is a presentation choice; API accepts no sort override. (Oldest-first would also be chronological; newest-first is more useful for task detail.)
5. **Attachment delete ordering:** existing F21 deletes storage object before DB row delete. F22 keeps external-storage behavior but makes DB row deletion + activity insert atomic in one transaction after storage delete succeeds. If the DB transaction fails after storage delete, the system may have an orphaned storage object without a DB row/activity (existing risk class); this is documented, not widened. No storage/object-key data is written to activity.

## Goal

Provide a trustworthy, append-only, tenant-scoped task history that records who changed important task state and when, using a single shared write path and a paginated task-detail timeline.

## Non-goals

- No audit/compliance log, no project/global feed, no realtime fanout, no notification fanout.
- No per-field diff UI beyond readable event summaries.
- No backfill of historical changes that happened before F22 migration (history starts when F22 is deployed).
- No new background jobs, Redis, Socket.IO, or S3 changes.

## User flows

1. **Authorized project member views task history:** opens task detail, sees Activity section with newest events first, loads more pages.
2. **Task author/manager creates task:** task is created; timeline shows "created this task".
3. **Authorized task editor changes fields:** title/description/status/assignee/priority/dates/estimate/labels change via existing task update/move flows; each committed change records an activity entry with safe metadata.
4. **Authorized task editor archives/restores task:** archive/restore records an explicit event.
5. **Authorized commenter adds comment:** comment create succeeds and records `TASK_COMMENT_CREATED` (comment body not copied into activity).
6. **Authorized member confirms/removes attachment:** confirmed upload records `TASK_ATTACHMENT_ADDED`; delete records `TASK_ATTACHMENT_REMOVED`.
7. **Unauthorized/cross-tenant user:** cannot read task activity or trigger writes outside existing task/comment/attachment authz.

## Acceptance criteria

- [ ] `TaskActivity` Prisma model/migration exists with tenant/task/actor/event/timestamp/safe JSON metadata and append-only usage (no update/delete API).
- [ ] Shared activity writer is used by task create/update/move/archive/restore, comment create, and attachment confirm/delete; feature code does not hand-roll ad hoc event shapes.
- [ ] Supported event types are recorded with correct actor and server timestamp.
- [ ] Metadata includes only allowlisted safe fields; no passwords/tokens/secrets/presigned URLs/object keys/raw request payloads/file contents/full description copies.
- [ ] Activity rows for transaction-backed business changes commit/rollback with the business change.
- [ ] `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/activity` returns paginated, tenant-scoped activity DTOs for authorized project readers.
- [ ] Task detail renders an Activity timeline with loading/empty/error states and safe text rendering.
- [ ] Cross-workspace/project access is denied (404/403 per existing conventions; no data leak).
- [ ] Existing task/comment/attachment behavior remains unchanged except added history side effects.

## Assumptions

- Existing read access for task detail (`resolveProjectAccess` / project read access) is the correct authorization for viewing task activity. This matches "Activity visibility follows current task/project authorization" and existing task/comment read behavior.
- No backfill is required for pre-F22 mutations.
- A single PATCH that changes multiple fields emits one activity row per changed field (same transaction, same actor, same timestamp window) to keep metadata simple and filterable later; UI renders them naturally. (Alternative: one aggregated event; rejected because it complicates metadata and the overview names field classes.)
- Status change via PATCH and via board move both emit `TASK_STATUS_CHANGED` (move also changes board position, but position is not in F22 scope; no extra event).
- Label change records added/removed label IDs and names snapshot at mutation time.
- Actor display name is read via relation for DTO; metadata may include denormalized names for referenced entities (status/assignee/label/file name) as safe snapshots.

## API endpoints (all under `/api/v1`)

### `GET /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/activity`

- **Auth:** `requireAuth` + existing project read access check (same as task get). Non-member/unauthorized project access follows existing task route behavior (404/403 via `AppError` mapping).
- **Params (Zod):** reuse `taskParamSchema` (`workspaceId`, `projectId`, `taskId` string ids).
- **Query (Zod):** `taskActivityListQuerySchema`:
  - `page` coerced int min 1 max 1000 default 1
  - `limit` coerced int min 1 max 50 default 20
- **Success 200:**
  ```json
  {
    "data": {
      "items": [
        {
          "id": "string",
          "taskId": "string",
          "eventType": "TASK_STATUS_CHANGED",
          "actor": { "id": "string", "displayName": "string" },
          "metadata": { "fromStatusId": "...", "fromStatusName": "To Do", "toStatusId": "...", "toStatusName": "In Progress" },
          "createdAt": "ISO-8601"
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
  ```
- **Errors:** 400 validation, 401 unauthenticated, 403 forbidden (where existing access layer uses it), 404 project/task not found or inaccessible per existing scoping.

No new mutation endpoints. Existing mutation endpoints gain activity side effects:

- `POST /tasks` -> `TASK_CREATED` (+ optional initial field events are not emitted; creation metadata captures initial state summary).
- `PATCH /tasks/:taskId` -> emits events for changed fields only.
- `POST /tasks/:taskId/move` -> `TASK_STATUS_CHANGED` when status changes (always true for move API) with status metadata.
- `POST /tasks/:taskId/archive` -> `TASK_ARCHIVED` (idempotent no-op emits nothing).
- `POST /tasks/:taskId/restore` -> `TASK_RESTORED` (idempotent no-op emits nothing).
- `POST /tasks/:taskId/comments` -> `TASK_COMMENT_CREATED`.
- `POST /tasks/:taskId/attachments/:attachmentId/confirm` -> `TASK_ATTACHMENT_ADDED` (only on successful ACTIVE confirmation).
- `DELETE /tasks/:taskId/attachments/:attachmentId` -> `TASK_ATTACHMENT_REMOVED`.

## Zod schemas

- **New `apps/api/src/schemas/task-activity.schemas.ts`:**
  - `taskActivityListQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) })`
  - export inferred type.
- **Reuse:** `taskParamSchema` for params.
- **No request body schema** (GET only).
- **No env changes**.
- **Metadata validation:** metadata is server-constructed (not request input). Writer function accepts typed metadata per event type; do not accept client-supplied metadata.

## Authentication, authorization, and trusted fields

- **Authn:** existing `requireAuth` middleware + `req.auth.userId`.
- **Authz:** reuse `resolveProjectAccess` (read) for activity list; existing task/comment/attachment write authz remains authoritative for mutations that emit activity.
- **Tenant scoping:** every activity query/write is scoped by `workspaceId`, `projectId`, `taskId` and task belongs to project/workspace (existing task scoping). `TaskActivity` stores `workspaceId`/`projectId`/`taskId` for explicit tenant scope and indexes; FK/relations enforce consistency.
- **Trusted server-derived fields:** `actorUserId` from auth context only; `workspaceId/projectId/taskId` from validated path params after access/task scoping; `eventType` and `metadata` constructed server-side; `createdAt` DB/default. Client cannot supply actor, timestamps, event type, or metadata.
- **No mass assignment:** activity rows created via explicit Prisma `data` object.

## Prisma / MySQL data model

### New enum

```prisma
enum TaskActivityEventType {
  TASK_CREATED
  TASK_TITLE_CHANGED
  TASK_DESCRIPTION_CHANGED
  TASK_STATUS_CHANGED
  TASK_ASSIGNEE_CHANGED
  TASK_PRIORITY_CHANGED
  TASK_START_DATE_CHANGED
  TASK_DUE_DATE_CHANGED
  TASK_ESTIMATE_CHANGED
  TASK_LABELS_CHANGED
  TASK_ARCHIVED
  TASK_RESTORED
  TASK_COMMENT_CREATED
  TASK_ATTACHMENT_ADDED
  TASK_ATTACHMENT_REMOVED
}
```

### New model

```prisma
model TaskActivity {
  id          String                @id @default(cuid())
  workspaceId String                @map("workspace_id")
  projectId   String                @map("project_id")
  taskId      String                @map("task_id")
  actorUserId String                @map("actor_user_id")
  eventType   TaskActivityEventType @map("event_type")
  metadata    Json?
  createdAt   DateTime              @default(now()) @map("created_at")

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project   Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  task      Task      @relation(fields: [taskId], references: [id], onDelete: Cascade)
  actor     User      @relation("TaskActivityActor", fields: [actorUserId], references: [id], onDelete: Restrict)

  @@index([taskId, createdAt, id])
  @@index([projectId, createdAt, id])
  @@index([workspaceId, createdAt])
  @@map("task_activities")
}
```

### Relation additions

- `Task` gets `activities TaskActivity[]`.
- `Project` gets `taskActivities TaskActivity[]` (or similarly named).
- `Workspace` gets `taskActivities TaskActivity[]`.
- `User` gets `taskActivities TaskActivity[] @relation("TaskActivityActor")`.

### Constraints/indexes/notes

- Append-only by application contract: no update/delete service methods, no PATCH/DELETE endpoints.
- `onDelete: Cascade` from task/project/workspace matches existing tenant-owned child cleanup when a parent is hard-deleted by an already-approved lifecycle flow (none currently expose task hard delete). This does not create a new deletion feature.
- `actorUserId` `onDelete: Restrict` preserves history integrity (consistent with task creator/comment author).
- Index `(taskId, createdAt, id)` supports task timeline pagination and stable ordering.
- No uniqueness constraint (multiple events may share timestamp second; id is tiebreaker).

### Migration / rollout risk

- Additive migration only (new enum/table/indexes/FKs). No existing column rewrites.
- Migration name suggestion: `20261207010000_task_activity_history`.
- MySQL JSON column supported by current Prisma/MySQL setup (already used elsewhere? none currently; Prisma supports MySQL Json). Verify generated SQL uses `Json`/`JSON` type.
- Ensure shadow DB/test DB migration path works (`pnpm --filter @taskforge/api db:migrate:test`).

## Safe metadata shape (server-constructed allowlist)

| Event type | Metadata |
|---|---|
| `TASK_CREATED` | `{ title: string, statusId: string, statusName: string, priority: string }` (small snapshot; no description body) |
| `TASK_TITLE_CHANGED` | `{ fromTitle: string, toTitle: string }` |
| `TASK_DESCRIPTION_CHANGED` | `{ fromHasValue: boolean, toHasValue: boolean }` |
| `TASK_STATUS_CHANGED` | `{ fromStatusId: string, fromStatusName: string, toStatusId: string, toStatusName: string }` |
| `TASK_ASSIGNEE_CHANGED` | `{ fromAssigneeId: string|null, fromAssigneeName: string|null, toAssigneeId: string|null, toAssigneeName: string|null }` |
| `TASK_PRIORITY_CHANGED` | `{ fromPriority: string, toPriority: string }` |
| `TASK_START_DATE_CHANGED` | `{ fromStartDate: string|null, toStartDate: string|null }` (`YYYY-MM-DD`) |
| `TASK_DUE_DATE_CHANGED` | `{ fromDueDate: string|null, toDueDate: string|null }` (`YYYY-MM-DD`) |
| `TASK_ESTIMATE_CHANGED` | `{ fromEstimate: number|null, toEstimate: number|null }` |
| `TASK_LABELS_CHANGED` | `{ added: Array<{id:string,name:string}>, removed: Array<{id:string,name:string}> }` |
| `TASK_ARCHIVED` | `{}` or `null` |
| `TASK_RESTORED` | `{}` or `null` |
| `TASK_COMMENT_CREATED` | `{ commentId: string }` |
| `TASK_ATTACHMENT_ADDED` | `{ attachmentId: string, fileName: string, contentType: string, sizeBytes: number }` |
| `TASK_ATTACHMENT_REMOVED` | `{ attachmentId: string, fileName: string, contentType: string, sizeBytes: number }` |

Never include: description/body text, object keys, presigned URLs, tokens, cookies, auth headers, request payloads, IP/user agent, secrets.

## Query shape, pagination, transaction, concurrency

- **List query:** `findMany` scoped by `workspaceId + projectId + taskId` with `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`, `skip/take` pagination, `select` only DTO fields plus actor `id/displayName`. Count query in parallel (`$transaction([count, findMany])`) as used elsewhere.
- **No unbounded list:** max limit 50.
- **N+1:** actor resolved by relation `select`/`include` in the same query (no per-row actor lookup).
- **Write transactions:**
  - `createTask`: append `TASK_CREATED` (and no field-by-field events) inside existing tx before return.
  - `updateTask`: compute before/after inside tx; after successful `updateMany` (count > 0) and label replacement, create activity rows in same tx. Need before-values for assignee name/status name/label names: fetch minimal reference rows inside tx when those fields change.
  - `moveTask`: after successful guarded update, insert `TASK_STATUS_CHANGED` in same tx. Requires previous/new status names (can select from already-known status rows; ensure we have names).
  - `setArchived`: refactor to transaction: conditional update + activity insert in same tx; idempotent no-op does not write activity.
  - `createTaskComment`: insert activity in existing comment-create tx after comment row exists (has commentId).
  - `confirmTaskAttachmentUpload`: after verifying object metadata, perform status update to ACTIVE and activity insert in a transaction (or single tx) so "confirmed active" and "added" event are atomic.
  - `deleteTaskAttachment`: keep storage delete first (existing external-effect pattern), then DB transaction deletes attachment row and inserts removal activity. Documented small inconsistency window if tx fails after storage delete.
- **Concurrency:** no new optimistic concurrency field. Activity is append-only; duplicate business operations are prevented by existing guards (idempotent archive/restore, confirm only PENDING, move expectedUpdatedAt). Tests cover stale move conflict producing no misleading event.

## Service / repository decision

- **New `task-activity.service.ts` (service/helper):** yes. Small shared module exporting:
  - `recordTaskActivity(tx, input)` / `recordTaskActivities(tx, inputs[])` (Prisma tx client type) — single write path used by task/comment/attachment services.
  - `listTaskActivity(workspaceId, projectId, taskId, actorUserId, query)` — authz + scoped paginated read.
  - internal DTO mapper.
  This is justified: multiple services must emit consistent events (F22 rule), and list/read needs its own scoped query.
- **No repository layer:** Prisma access remains direct in services (existing pattern). No generic repository.
- **No controller-level business logic:** controllers only validate/auth/parse/delegate.
- **Existing services changed minimally:** task/comment/attachment services call the shared helper; they do not own event-formatting rules beyond constructing typed metadata inputs.

## React routes/pages/components

- **Route:** no new route. Activity renders inside existing task detail route/page (`/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` via project detail/task detail UI).
- **New components:**
  - `apps/web/src/components/tasks/task-activity-section.tsx` — paginated timeline section (loading skeleton, empty, error, load more / page controls consistent with comments style).
- **New API/types:**
  - `apps/web/src/types/task-activity.ts` — DTO + event type union + metadata shapes.
  - `apps/web/src/features/projects/task-activity-api.ts` — typed fetch.
- **Server state:** TanStack Query key e.g. `['workspaces', workspaceId, 'projects', projectId, 'tasks', taskId, 'activity', page, limit]`. Invalidate activity query on successful task mutations (update/move/archive/restore), comment create, attachment confirm/delete where those mutations are handled. Because mutations happen in same task detail page, invalidate on success of relevant mutations or include activity query key in existing invalidation sets.
- **UI states:** loading, empty ("No activity yet"), error with retry, permission/error surfaced via existing API error handling. Pagination controls (Next/Prev or Load more) bounded.
- **Accessibility/rendering:** semantic list (`<ul>`/`<li>` or `<ol>`), time element, readable labels, no dangerous HTML. Render metadata as plain text strings.
- **No new dependencies.**

## Socket.IO / S3 / queues

- **Socket.IO:** none. No realtime events/rooms.
- **S3:** none. Existing local storage provider unchanged.
- **BullMQ/Redis:** none. No background jobs.
- **Outbox:** not required (no async side effects).

## Test matrix

### API integration (Vitest + Supertest + real MySQL test DB)

- **Authz/tenant:** unauthenticated 401; non-member cannot read activity; cross-workspace/project/task ID mismatch returns 404/not found (no leak); revoked/non-project member denied per existing access rules.
- **Pagination/validation:** default page/limit; max limit enforced; invalid page/limit rejected (400); stable ordering newest-first; empty list shape.
- **Task creation:** creating task produces `TASK_CREATED` with actor, task/workspace/project scope, safe metadata.
- **Task update field changes:** one test/parametrized cases for title, description, status (PATCH), assignee set/change/clear, priority, startDate, dueDate, estimate, labels add/remove produce correct event types/metadata; unchanged fields produce no events.
- **Move:** board move produces `TASK_STATUS_CHANGED`; stale `expectedUpdatedAt` conflict produces no activity row.
- **Archive/restore:** archive produces `TASK_ARCHIVED`; restore produces `TASK_RESTORED`; idempotent repeat produces no duplicate event.
- **Comment creation:** creating comment produces `TASK_COMMENT_CREATED` with commentId only; comment body not in metadata.
- **Attachment confirm/delete:** confirming upload produces `TASK_ATTACHMENT_ADDED` with safe file metadata (no object key/URL); deleting attachment produces `TASK_ATTACHMENT_REMOVED`; unauthorized/invalid confirm/delete produce no activity.
- **Transaction integrity:** simulate failing business operation after would-be event point is not possible directly; instead assert no activity row exists when move conflict occurs / invalid transition rejected / forbidden mutation rejected. For DB-level integrity, assert activity count unchanged on failed requests.
- **DTO safety:** response contains only allowed fields; metadata has no `objectKey`, `url`, `token`, `authorization`, `password`.

### Web tests (Vitest + RTL where repo patterns support)

- Activity section renders loading/empty/error/list states.
- Event summaries render human-readable text for representative event types.
- Pagination/load-more triggers fetch with next page.
- No HTML injection from metadata strings (rendered as text).

### E2E (Playwright) — not required for this feature

- Optional/manual confidence only: create/update/move/archive task and see activity timeline. Not blocking unless repo has an existing cheap pattern.

### Regression

- Existing task/comment/attachment tests remain green.
- Task detail still shows comments/attachments/subtasks.

## Security / performance / reliability risks

- **Tenant leak risk:** mitigated by path validation + `resolveProjectAccess` + workspace/project/task-scoped where clauses and FKs.
- **Metadata leakage:** highest risk. Mitigated by server-constructed allowlist, no request metadata input, explicit DTO selection, tests for forbidden keys.
- **History tampering:** append-only API surface; no update/delete endpoints; DB permissions unchanged but app never mutates rows.
- **Write amplification:** multi-field PATCH can insert several rows; bounded by small fixed field set and single request.
- **Large description duplication:** avoided by presence-only metadata.
- **Attachment delete inconsistency:** storage delete before DB tx (existing). Documented; DB row/activity remain consistent with each other.
- **Migration risk:** additive only; verify MySQL JSON support in generated migration.
- **N+1/perf:** single paginated query with actor select; indexed by taskId/createdAt/id.

## Rollout / compatibility notes

- Additive schema migration; deploy migration before/with API code.
- No backfill; existing tasks start with empty history until new events occur.
- No env/config change.
- No public API contract break for existing clients; task detail gets an additional section.
- F23 can later reuse `TaskActivity` read model/write conventions; do not build F23 endpoints now.

## Implementation sequence (after approval)

1. **Schema/migration:** add `TaskActivityEventType`, `TaskActivity` model, relations, migration; `db:generate`.
2. **Shared service:** add `task-activity.service.ts` (typed metadata inputs, record/list/DTO). Add Zod query schema.
3. **Read endpoint:** route/controller/service for task activity list (read authz, pagination).
4. **Task service instrumentation:** emit events in `createTask`, `updateTask` (per changed field), `moveTask`, `setArchived` (transaction refactor) with minimal reference lookups for names.
5. **Comment/attachment instrumentation:** add `TASK_COMMENT_CREATED` in comment create tx; add `TASK_ATTACHMENT_ADDED` in confirm flow; add `TASK_ATTACHMENT_REMOVED` in delete flow (DB tx).
6. **Web UI:** types/API/query/component; mount in task detail; invalidate on relevant mutations.
7. **Tests:** API integration tests for authz/pagination/events/metadata/transaction safety; update/extend web tests.
8. **Verification:** run actual repo checks, inspect diff, report results/blockers.

## Verification commands (actual repo)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api test` (or targeted: `pnpm --filter @taskforge/api exec vitest run tests/task-activity.test.ts tests/tasks.test.ts tests/task-comments.test.ts tests/task-attachments.test.ts`)
- `pnpm --filter @taskforge/web test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

## Open questions / blocking decisions

- **None blocking.** Conservative assumptions above are safe for v1. If product wants aggregated "task updated" events instead of per-field events, or oldest-first ordering, confirm before implementation.
