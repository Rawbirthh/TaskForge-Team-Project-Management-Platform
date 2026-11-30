# Feature 15 — Task assignment, priority, labels, dates, and estimates

Spec status: Draft for review. No application code, migration, or package change is produced by this spec.

## Overview alignment

- Feature number/title: Feature 15 — Task assignment, priority, labels, dates, and estimates.
- Dependencies: Feature 14, Feature 8, Feature 11.
  - Dependency status: **met**.
  - Evidence: Feature 14 committed as `b6a4fc0 feat(tasks): add task creation, editing, viewing and archiving (Feature 14)`; Feature 8 committed as `7e14d86`; Feature 11 committed as `c1f14c3`. `memory.md` records F8/F11/F14 as approved, implemented, and verified. Verified with `git log --oneline -8`; `git status --short` is empty (clean working tree), HEAD `dae302a`.
  - Repository evidence: `apps/api/prisma/schema.prisma` (`User`, `WorkspaceMembership`, `Project`, `ProjectMembership`, `ProjectWorkflowStatus`, `Task`); `apps/api/src/services/task.service.ts` (`resolveProjectAccess`, `assertWriteAccess`, `resolveStatusId`, F14 `taskSelect`/`TaskDto`/`toDto`, update transaction); `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`, `canManageProjectAccess`, `canWriteTaskAccess`, `isWorkspaceGuest`); `apps/api/src/services/project-membership.service.ts` (`resolveAccess`, `markProjectMembershipsRemovedForUser`); `apps/api/src/schemas/task.schemas.ts`; `apps/api/src/routes/tasks.routes.ts`; `apps/web/src/types/task.ts`, `task-api.ts`, `components/tasks/*`, `pages/task-detail-page.tsx`, `pages/project-detail-page.tsx` (`WorkflowStatusesPanel`).
- In scope honored: assign/unassign a task to an eligible workspace/project member; priority `LOW`/`MEDIUM`/`HIGH`/`URGENT`; project-scoped labels with stable IDs, names, optional colors; start date and due date with explicit date-only semantics; one agreed estimate unit; display metadata on task detail and (via shared DTO/component) list/board cards; shared query logic for later assignment/priority/label/due-date filtering.
- Out of scope honored: time tracking, workload capacity planning, billing of work hours, complex custom fields; task list/filters/sorting/pagination (F16); Kanban board (F17) and drag-and-drop (F18); subtasks (F19); comments (F20); attachments/S3 (F21); activity history (F22); watchers (F24); Socket.IO/realtime (F25–F27); notifications/reminders/email (F28–F30); analytics (F34); no new env vars, packages, Redis/BullMQ, or S3 objects.
- Overview acceptance criteria → test matrix:
  - "Authorized users can set and update permitted task metadata" → T3–T11, T26.
  - "Invalid or unrelated assignee/label IDs are rejected" → T12–T16, T27.
  - "Start/due-date rules are validated consistently" → T17–T20.
  - "Priority and label values are stable and filterable" → T21–T23, T28.
  - "Task cards and details show metadata without unnecessary API requests" → T24, T25, T29.
  - Overview test list (assignment access, inactive/revoked member handling, priority validation, label scoping, date boundaries, estimate validation, metadata serialization) → T1–T30.
- Documented refinements of overview rules (must be implemented as written if approved):
  1. **Eligible assignee definition.** "Eligible workspace/project member" is refined to: a user with an **ACTIVE** `WorkspaceMembership` in the task's workspace, whose workspace role is **not** `GUEST`, and who currently has read access to the task's project under the Feature 11 policy (`canReadProjectAccess`: workspace `OWNER`/`ADMIN` override, active `ProjectMembership`, or the project-creator-without-row fallback). Rejected assignments return `400 INVALID_ASSIGNEE` uniformly (no distinction between unknown user, non-member, suspended/removed member, guest, and non-reader) to avoid member enumeration. Self-assignment is allowed when the actor is themselves eligible.
  2. **Historical assignees are retained.** An assignee whose membership is later suspended/removed or whose project access is revoked keeps their `assigneeId` on the task, and the DTO still resolves their `displayName`. Rationale: Feature 9's "preserving safe historical attribution" convention. Eligibility is re-checked only when **setting** an assignee; existing assignments are never auto-cleared, and the former assignee can no longer read the project. This documents the overview's open question "Define whether archived members remain visible as historical assignees."
  3. **Priority storage.** `TaskPriority` is a MySQL enum with stable machine values `LOW`, `MEDIUM`, `HIGH`, `URGENT`; default `MEDIUM`. Display labels (for example "Urgent") are a frontend mapping only and are never sent to or stored by the API.
  4. **Labels are project-scoped configuration.** A `ProjectLabel` has a server-generated cuid `id`, a `name` unique per project, and an optional `color` string of 1–32 characters (same convention as `ProjectWorkflowStatus.color`; no strict hex validation). At most 50 labels per project, matching F13's 50-status cap. Clients must never supply the ID.
  5. **Label deletion is a hard delete with atomic detach.** `DELETE /labels/:labelId` removes the `ProjectLabel` and all its `TaskLabel` rows in one `$transaction`. Concrete reason for not adding `deletedAt`/`isActive`: labels are lightweight configuration whose only downstream use is a presentational tag, there is no standalone label lifecycle or historical reporting that depends on a deleted label row, and Feature 22 will record label-change events from metadata rather than from retained label rows. Detach + delete is atomic and cannot leave orphaned associations.
  6. **Task↔label links are DB-constrained to one project.** `TaskLabel` carries a `projectId` and uses two composite foreign keys — `(taskId, projectId) → Task(id, projectId)` and `(labelId, projectId) → ProjectLabel(id, projectId)` — backed by `@@unique([id, projectId])` on both `Task` and `ProjectLabel`. This makes "a task cannot reference a label from another project/workspace" a database invariant, not only a service check. The generated migration SQL must be reviewed for these constraints.
  7. **Date-only semantics.** `startDate`/`dueDate` are MySQL `@db.Date` columns transported as strict `YYYY-MM-DD` strings, stored without UTC conversion, and serialized back as `YYYY-MM-DD | null` (not ISO timestamps, unlike F14's `createdAt`/`updatedAt`). Zod rejects non-calendar dates such as `2026-02-30`. Both fields may be explicitly cleared with `null` on `PATCH`.
  8. **Single estimate unit.** `estimate` is a non-negative **integer story-point** value from 0 to 100 stored as `Int?`. Fractional points, hours, and time tracking are deferred; no actual-hours comparison exists, so none is performed. See assumption A3 / unresolved Q2.
  9. **Patch semantics for new fields.** `assigneeId`, `startDate`, `dueDate`, and `estimate` accept explicit `null` to clear; `labelIds: []` clears all labels; omission leaves the field unchanged. `priority` is never nullable. `updateTaskSchema`'s existing "at least one field" refinement continues to apply to the extended object.
  10. **Shared filter logic without a list endpoint.** F15 exports a pure, allowlisted `buildTaskMetadataWhere(filters)` query helper (assignment, priority, label, due-date state) for Feature 16/17 to reuse, plus unit tests. No new list/search endpoint is added in F15, so no unbounded `findMany` is introduced.
  11. **Label management authorization.** Creating/updating/deleting project labels requires `canManageProjectAccess` (workspace `OWNER`/`ADMIN`, active project `MANAGER`, or creator fallback), the same boundary F13 uses for workflow-status configuration. Setting labels **on a task** requires only F14's `canWriteTaskAccess`, mirroring how any other task field is edited. Listing labels requires project read access.
  12. **Card display sequencing.** The overview says metadata must show on "task detail and list/board cards." F15 delivers the extended `TaskDto` and a reusable presentational `TaskMetaSummary` component; mounting that component in the F16 list and F17 board is those features' scope. This is a sequencing decision, not a dropped requirement.
  13. **No new infrastructure.** No Socket.IO events, S3 objects, BullMQ/Redis jobs, environment variables, or dependencies. REST + committed MariaDB state remain authoritative; F22/F26 will add activity and realtime from the same service boundary later.

## Goal

Extend Feature 14's task vertical slice with the metadata teams need to organize ownership and urgency: a validated assignee, a stable priority, project-scoped labels, date-only start/due dates, and a single-unit estimate. Deliver the schema, API, DTO, shared filter helper, and task-detail UI without adding task discovery (F16) or a board (F17).

## Non-goals

- Time tracking, timesheets, capacity planning, billing of hours, or comparing estimates against actual hours.
- Complex custom fields, multiple estimate units, or per-task reminder rules.
- Task list/search/sort/pagination (F16), Kanban board (F17), drag-and-drop/ordering (F18), subtasks (F19).
- Comments (F20), attachments (F21), activity history (F22), notification center (F28), reminders/email (F30), analytics (F34).
- New infrastructure (Redis, BullMQ, S3, Socket.IO) or dependency/package changes.

## User flows

1. **Set metadata at creation:** an authorized manager/contributor opens "New task," optionally picks an assignee from eligible project members, a priority (default `MEDIUM`), start/due dates, an estimate, and existing project labels; submit creates the task with the server-derived workspace/key/status and the chosen metadata.
2. **Edit metadata:** the user opens "Edit task," changes any subset of the metadata; `null`/empty selections clear assignee/dates/estimate/labels; invalid or foreign IDs are shown as field-level errors.
3. **Manage labels:** a project manager opens the project detail page's label panel, creates a label with name and optional color, renames/recolor it, or deletes it. Deleting detaches it from every task atomically.
4. **Read-only:** a viewer sees all metadata on task detail but no editable controls; API writes return `403`/`404` as in F14.
5. **Former assignee:** a member is removed from the project; their name remains on previously assigned tasks as historical attribution, but they can no longer open the task and cannot be selected for new assignments.
6. **Later views:** F16 list and F17 board render `TaskMetaSummary` from the same DTO fields, and F16 filters use `buildTaskMetadataWhere` — no extra per-card API requests.

## Acceptance criteria

1. `POST`/`PATCH` accept assignee, priority, dates, estimate, and label IDs; all are Zod-validated and explicitly mapped into Prisma inputs (no `req.body` spread).
2. Assignee changes require an ACTIVE workspace membership, a non-guest role, and current Feature 11 project read access; violations return `400 INVALID_ASSIGNEE` without revealing which check failed.
3. Former assignees remain visible by display name; revocation stops their access immediately but never clears their historical assignment.
4. `priority` is one of the four stable enum values, defaults to `MEDIUM` on create, and is never client-label-driven.
5. Labels are project-scoped, capped at 50 per project, have a server-generated ID and a project-unique name, and cannot be applied across projects (service check + composite-FK backstop).
6. `startDate`/`dueDate` are valid calendar dates in `YYYY-MM-DD` form; when both are set, `startDate <= dueDate`; invalid ordering returns `400 VALIDATION_ERROR`.
7. `estimate` is an integer 0–100 or null; invalid/float/negative/out-of-range values are rejected.
8. Task DTO exposes the new fields with `assignee: { id, displayName } | null`, `labels: [{ id, name, color }]`, and date-only strings; no raw Prisma records, emails, tokens, or session data leak.
9. Label list is paginated (default 20, max 50); no endpoint returns an unbounded collection.
10. All new endpoints require `requireAuth`, re-resolve workspace/project access on every request, and reuse F14's archive and write guards; archived tasks and projects reject metadata writes with `409`.
11. Label management requires `canManageProjectAccess`; label assignment on a task requires `canWriteTaskAccess`; both are server-enforced.
12. `buildTaskMetadataWhere` is exported, allowlisted, and unit-tested; F15 adds no list endpoint.
13. No new env vars, packages, migrations touching unrelated tables, Socket.IO events, S3 objects, or queue jobs.

## Assumptions

- **A1 — Assignee picker source:** the frontend lists eligible assignees from `GET /workspaces/:workspaceId/projects/:projectId/members?status=ACTIVE` (F11's existing paginated endpoint, max 50) and filters out `GUEST` workspace roles client-side; the server remains authoritative and re-validates on write. For a WORKSPACE project this yields all active non-guest members; for a PRIVATE project it yields only active project members (admins/owners who are not project members would need to be added first). Non-blocking.
- **A2 — Label name uniqueness collation:** MySQL's default `utf8mb4` collation is case-insensitive, so `@@unique([projectId, name])` will treat `Bug` and `bug` as duplicates. This matches the existing `Project.key`/`Project.name` behavior and is accepted; no binary collation is introduced. Non-blocking.
- **A3 — Estimate unit:** integer story points 0–100. If the product later wants hours or fractional points, that is a new approved spec with a migration. Non-blocking (see Q2).
- **A4 — Label limit:** 50 labels/project and 20 labels/task are portfolio-scale guards the overview does not specify. Non-blocking.
- **A5 — Color format:** color is a free-form trimmed string of 1–32 characters, matching `ProjectWorkflowStatus.color`; the UI offers a small preset palette plus a text input. Non-blocking (see Q3).
- **A6 — Dates and time zones:** date-only values are stored as calendar dates and never converted through UTC; display uses the stored `YYYY-MM-DD` directly, independent of the user's IANA time zone (Feature 6 time zone applies to timestamps, not date-only deadlines). Non-blocking.
- **A7 — No optimistic concurrency field in F15:** F18 introduces ordering/version handling for board moves; metadata `PATCH` uses F14's conditional `updateMany(archivedAt: null)` guard, which is sufficient here. Non-blocking.
- **A8 — No `deletedAt` on `Task`/`ProjectLabel`:** tasks keep F14's `archivedAt`; labels use hard delete with atomic detach (refinement 5). Non-blocking.

## Unresolved questions (non-blocking; do not implement without a decision)

- **Q1 — Guest assignees:** should a workspace `GUEST` with explicit project access ever be assignable? Current plan: no (refinement 1). Changing it touches the F11 permission model and needs approval.
- **Q2 — Estimate unit/precision:** confirm integer story points (A3). Hours or fractional points require a schema/serialization change.
- **Q3 — Color validation:** confirm free-form 1–32 char color (A5) versus strict `#RRGGBB`. Current plan matches F13's status color convention.
- **Q4 — Historical assignee display after account deletion:** F40 owns account/workspace deletion; until then `assignee` uses `onDelete: Restrict` so a user cannot be physically deleted while assigned. F40 must define reassignment/clear behavior.

## API endpoints

Base path: `/api/v1/workspaces/:workspaceId/projects/:projectId`. All responses use the repository envelope `{ data: … }` / `{ error: { code, message, requestId, details? } }` with `X-Request-Id`. Every route uses `requireAuth` followed by `validate({ params, query?, body? })`.

### Task metadata (extend F14 routes)

| Method | Path | Body | Success | Error codes |
|---|---|---|---|---|
| `POST` | `/tasks` | extended create body (below) | `201 { data: { task } }` | `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 PROJECT_NOT_FOUND`, `409 PROJECT_ARCHIVED`, `409 TASK_KEY_CONFLICT`, `400 INVALID_ASSIGNEE`, `400 INVALID_LABEL`, `404 WORKFLOW_STATUS_NOT_FOUND`, `400 INVALID_STATUS` |
| `GET` | `/tasks/:taskId` | — | `200 { data: { task } }` | `404 TASK_NOT_FOUND`, `404 PROJECT_NOT_FOUND` |
| `PATCH` | `/tasks/:taskId` | extended update body (below) | `200 { data: { task } }` | `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 TASK_NOT_FOUND`, `409 TASK_ARCHIVED`, `409 PROJECT_ARCHIVED`, `400 INVALID_ASSIGNEE`, `400 INVALID_LABEL` |

**Extended create body** (F14 fields plus new ones):

```ts
{
  title: string;                       // 1..200, trimmed (F14)
  description?: string;                // <=5000, trimmed (F14)
  statusId?: string;
  assigneeId?: string | null;          // eligible member; null = unassigned
  priority?: 'LOW'|'MEDIUM'|'HIGH'|'URGENT'; // default MEDIUM
  startDate?: 'YYYY-MM-DD' | null;
  dueDate?: 'YYYY-MM-DD' | null;
  estimate?: number | null;            // integer 0..100
  labelIds?: string[];                 // <=20, unique, same-project label IDs
}
```

**Extended update body:** every field above is optional; `assigneeId`/`startDate`/`dueDate`/`estimate` accept `null` to clear; `labelIds: []` clears all labels; omission leaves the value unchanged; at least one field is required.

### Project labels (new routes, mounted alongside `tasksRouter`)

| Method | Path | Query / Body | Success | Error codes |
|---|---|---|---|---|
| `GET` | `/labels` | `?page=1&limit=20&q=` (`limit` max 50) | `200 { data: { items, page, limit, total } }` | `400 VALIDATION_ERROR`, `404 PROJECT_NOT_FOUND` |
| `POST` | `/labels` | `{ name: string (1..40), color?: string (1..32) \| null }` | `201 { data: { label } }` | `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 PROJECT_NOT_FOUND`, `409 LABEL_NAME_TAKEN` |
| `PATCH` | `/labels/:labelId` | `{ name?, color? }` (at least one) | `200 { data: { label } }` | `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 LABEL_NOT_FOUND`, `409 LABEL_NAME_TAKEN` |
| `DELETE` | `/labels/:labelId` | — | `204` (empty body, matching `DELETE /members/:membershipId`) | `403 FORBIDDEN`, `404 LABEL_NOT_FOUND` |

`ProjectLabelDto = { id, projectId, name, color: string | null, createdAt: string, updatedAt: string }`. `GET /labels` requires project read access; the three mutations require `canManageProjectAccess`. `q` trims and filters `name` with `contains` (bounded by pagination). `DELETE` detaches all `TaskLabel` rows for that label in the same transaction and invalidates the affected task caches on the client via the existing `invalidateTaskData` helper.

### Extended `TaskDto`

```ts
{
  id, workspaceId, projectId, key, title, description,
  statusId, status: { id, key, name, category, color },
  createdBy: { id, displayName },
  assigneeId: string | null,
  assignee: { id, displayName } | null,
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT',
  startDate: string | null,           // YYYY-MM-DD
  dueDate: string | null,             // YYYY-MM-DD
  estimate: number | null,            // integer story points
  labels: Array<{ id, name, color: string | null }>, // sorted by label name then id
  archivedAt: string | null,
  createdAt: string, updatedAt: string // ISO (F14)
}
```

## Zod schemas

Extend `apps/api/src/schemas/task.schemas.ts`; add `apps/api/src/schemas/project-label.schemas.ts`.

```ts
// shared, exported primitives in task.schemas.ts (or a shared schema module)
const dateOnlySchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date');

const estimateSchema = z.number().int().min(0).max(100);
const prioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const labelIdSchema = z.string().min(1).max(64);
const labelIdsSchema = z.array(labelIdSchema).max(20)
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate label IDs');
```

`createTaskSchema` adds optional `assigneeId: z.string().min(1).max(64).nullable()`, `priority: prioritySchema.default('MEDIUM')`, `startDate`/`dueDate: dateOnlySchema.nullable().optional()`, `estimate: estimateSchema.nullable().optional()`, `labelIds: labelIdsSchema.optional()`. `updateTaskSchema` adds the same as optional (no default) and keeps its `refine` requiring at least one defined field; `dateOnlySchema` wrapping `nullable` uses `z.union([dateOnlySchema, z.null()])` so `null` clears.

`project-label.schemas.ts`:

```ts
export const projectLabelParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  labelId: z.string().min(1).max(64),
});
export const projectLabelListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().min(1).max(100).optional(),
});
export const createProjectLabelSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.string().trim().min(1).max(32).nullable().optional(),
});
export const updateProjectLabelSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  color: z.string().trim().min(1).max(32).nullable().optional(),
}).refine((v) => Object.values(v).some((f) => f !== undefined), {
  message: 'At least one label field is required',
});
```

External-payload schemas: none — no webhooks, socket events, queue jobs, or third-party callbacks are introduced in F15.

Environment changes: none.

## Authentication and authorization

- Routes: `requireAuth` (existing JWT `sid` session check) on every endpoint; F14's `validate` middleware parses params/query/body from validated data only.
- Reuse `resolveProjectAccess(workspaceId, projectId, actorUserId)` from `task.service.ts` on every task and label route; it throws a uniform `404 PROJECT_NOT_FOUND` for non-readers (no enumeration). For labels, factor the shared access resolution into a small helper used by both task and label services rather than duplicating it.
- Assignment: `assertEligibleAssignee(db, workspaceId, projectId, assigneeId)` performs an ACTIVE `WorkspaceMembership` lookup, a non-guest role check, and a Feature 11 read-access check for the target user; any failure → `400 INVALID_ASSIGNEE`. Never trust `assigneeId` as proof of access.
- Labels on a task: validate every `labelIds` entry with `db.projectLabel.findFirst({ where: { id, projectId } })` and reject foreign/unknown IDs with `400 INVALID_LABEL`; the composite FK is the backstop.
- Label management: `canManageProjectAccess(workspaceRole, projectRole, isCreatorWithoutRow)`; guests and viewers are denied with `403 FORBIDDEN`. Project scoping comes from the route params, never from a body field.
- Trusted server-derived fields: `workspaceId`, `projectId`, `key`, `statusId` (when defaulted), `createdByUserId`, `archivedAt`, timestamps. The client can never submit a workspace, project, creator, label `id` for creation, or role/permission flag.
- Archived guards: reuse F14's `assertProjectNotArchived` (project `ARCHIVED` → `409 PROJECT_ARCHIVED`) and the task `archivedAt: null` conditional update (`409 TASK_ARCHIVED`). Archived tasks remain readable with metadata.

## Prisma changes

Additive migration, proposed folder: `apps/api/prisma/migrations/20261204000000_task_metadata_and_labels/`. Final timestamp/name follows repository convention after review; never edit an applied migration.

```prisma
enum TaskPriority {
  LOW
  MEDIUM
  HIGH
  URGENT

  @@map("task_priority")
}

model ProjectLabel {
  id        String    @id @default(cuid())
  projectId String    @map("project_id")
  name      String    @db.VarChar(40)
  color     String?   @db.VarChar(32)
  createdAt DateTime  @default(now()) @map("created_at")
  updatedAt DateTime  @updatedAt @map("updated_at")

  project   Project      @relation(fields: [projectId], references: [id], onDelete: Cascade)
  taskLinks TaskLabel[]

  @@unique([id, projectId])      // composite FK target for TaskLabel
  @@unique([projectId, name])
  @@index([projectId])
  @@map("project_labels")
}

model TaskLabel {
  taskId    String   @map("task_id")
  labelId   String   @map("label_id")
  projectId String   @map("project_id")
  createdAt DateTime @default(now()) @map("created_at")

  task  Task         @relation(fields: [taskId, projectId], references: [id, projectId], onDelete: Cascade)
  label ProjectLabel @relation(fields: [labelId, projectId], references: [id, projectId], onDelete: Cascade)

  @@id([taskId, labelId])
  @@index([projectId, labelId])
  @@map("task_labels")
}
```

`Task` additions:

```prisma
  assigneeId String?      @map("assignee_id")
  priority   TaskPriority @default(MEDIUM)
  startDate  DateTime?    @map("start_date") @db.Date
  dueDate    DateTime?    @map("due_date") @db.Date
  estimate   Int?

  assignee User        @relation("TaskAssignee", fields: [assigneeId], references: [id], onDelete: Restrict)
  labels   TaskLabel[]

  @@unique([id, projectId])        // composite FK target for TaskLabel
  @@index([projectId, assigneeId])
  @@index([projectId, priority])
  @@index([projectId, dueDate])
```

`User` addition: `assignedTasks Task[] @relation("TaskAssignee")`. `Project` addition: `labels ProjectLabel[]`.

Constraints/deletion semantics:
- `ProjectLabel.projectId → Project.id` `ON DELETE CASCADE`; `TaskLabel` → both parents `ON DELETE CASCADE` (a task is never physically deleted in F15; cascade is for future admin cleanup).
- `assigneeId → User.id` `ON DELETE Restrict`: a user cannot be physically deleted while assigned (F40 must handle this).
- `Task.createdBy` keeps F14's `Restrict`; `Task.status` keeps `Restrict`.
- No `deletedAt` on `Task` or `ProjectLabel` (refinements 5/A8); archive remains `Task.archivedAt`.
- Verify generated SQL contains all four new indexes, both composite unique keys, all FKs with the intended `ON DELETE` actions, and that `TaskPriority` maps to a checked MySQL enum. Add no speculative indexes.

Migration risk: MariaDB 10.4 may need a backfill default for `priority` on existing rows — `@default(MEDIUM)` handles this, but verify the generated `ALTER TABLE` does not rewrite/lock unexpectedly for large `tasks` tables. The portfolio-scale table is small; note the lock in the rollout section.

## Query shape, pagination, transactions, scale

- `taskSelect` is extended with nested `assignee: { select: { id, displayName } }` and `labels: { select: { label: { select: { id, name, color } } }, orderBy: [{ label: { name: 'asc' } }, { label: { id: 'asc' } }] }`. No email/password/session fields are selected. `TaskDto` is built explicitly in `toDto`.
- Create/update remain inside the existing `prisma.$transaction`. Assignee and label validation happen **inside** that transaction; label replacement is `deleteMany({ where: { taskId, projectId } })` followed by `createMany` of the validated links. The F14 `updateMany({ where: { id, projectId, archivedAt: null } })` guard is retained so a concurrent archive cannot be overwritten.
- `buildTaskMetadataWhere(filters)` (pure, exported) builds a `Prisma.TaskWhereInput` fragment only from allowlisted keys: `assigneeId: string | null` (null → unassigned), `priority: TaskPriority[]`, `labelId: string` (translated to `labels: { some: { labelId, projectId } }`), `due: 'OVERDUE' | 'UPCOMING' | 'NONE'` (compared against a server-supplied reference date string, never `NOW()` embedded in a client value). Unknown keys are ignored. F16/F17 compose this with their own status/search/pagination clauses.
- `GET /labels` uses `findMany` + `count` with `skip`/`take`, max 50, stable `orderBy: [{ name: 'asc' }, { id: 'asc' }]`; the `(projectId, name)` unique and `(projectId)` index keep this bounded.
- `GET /tasks/:taskId` is a single bounded record read; no new unbounded endpoint in F15.
- Scale risks: per-task label eager loading is bounded by the 20-label cap; board/list pages in F16/F17 must still use per-column/page limits and must not call the label list per card. The three new task indexes support the future filters but add write cost; they are justified by F16/F17's documented filter paths.

## Service and repository decisions

- **Service:** extend `apps/api/src/services/task.service.ts` rather than creating per-field services. The metadata workflow (eligibility checks, label validation, transactional replacement, DTO mapping) is business logic reused by both create and update, so it belongs beside F14's existing logic. Add `apps/api/src/services/project-label.service.ts` for the label CRUD/attach-detach workflow — it is a separate resource with its own authorization and transaction boundary, matching the repository's one-service-per-resource convention.
- **Policy:** add small pure helpers to `apps/api/src/policies/workspace.policy.ts` only if they are reusable; assignee eligibility depends on DB state and therefore lives in the task service, while role checks (`canManageProjectAccess`, `canWriteTaskAccess`, `isWorkspaceGuest`) continue to come from the policy module. No new policy class hierarchy.
- **Repository/query helper:** no Repository layer — Prisma calls are already localized in the two services. The only new query helper is the pure `buildTaskMetadataWhere` (unit-testable, shared by F16/F17), which meets the overview's "shared query logic" requirement without a repository abstraction.
- **Controller:** extend `task.controller.ts` and add `project-label.controller.ts`; controllers stay thin (parse validated input, call service, shape response). Routes are declared in `tasks.routes.ts` and a new `project-labels.routes.ts`, mounted in `apps/api/src/routes/index.ts` under the existing workspaces/projects router.

## React changes

- **Types:** extend `apps/web/src/types/task.ts` with `assigneeId`, `assignee`, `priority`, `startDate`, `dueDate`, `estimate`, `labels`; add `TaskPriority` and `ProjectLabel` interfaces. Keep `CreateTaskInput`/`UpdateTaskInput` aligned with the Zod bodies using `exactOptionalPropertyTypes`-friendly `?: T | undefined` and explicit `null` for clears. Add `ProjectLabelDto` in a `types/project-label.ts` or the existing project types module.
- **API client:** extend `apps/web/src/features/projects/task-api.ts` (bodies only; no new endpoints for metadata) and add `apps/web/src/features/projects/project-label-api.ts` (`listProjectLabels`, `createProjectLabel`, `updateProjectLabel`, `deleteProjectLabel`) using the existing `apiRequest`.
- **Forms:** extend `TaskForm` in `apps/web/src/components/tasks/task-form.tsx` with an assignee `<select>` populated from `listProjectMembers` (`status=ACTIVE`, guest entries filtered for UX only), a priority `<select>`, native date inputs (`type="date"`), a numeric estimate input (min 0, max 100, step 1), and a label multi-select checkbox group from `listProjectLabels`. Keep accessible labels, field-level errors from `getProjectFieldErrors`, the `submittingRef` double-submit guard, disabled pending states, and synchronous draft reset on dialog open. Client validation mirrors the server limits but is never the security boundary.
- **Detail:** extend `TaskDetail`'s "Details" card with Assignee, Priority, Start date, Due date, Estimate, and Labels (using the existing `badgeVariants`/`Card` primitives and stable display labels). Add `TaskMetaSummary` as a small shared presentational component for F16/F17 cards so metadata renders without extra requests. Archived/read-only states stay unchanged.
- **Label management:** add `ProjectLabelsPanel` next to `WorkflowStatusesPanel` on `apps/web/src/pages/project-detail-page.tsx`, rendered only when `access.canManageProject`; reuse the existing dialog/table/badge primitives. Show loading, empty ("No labels yet"), error-with-retry, and permission-denied states.
- **Server state:** use TanStack Query keys `['project-labels', workspaceId, projectId]` and `['project-members', workspaceId, projectId, …]`. After any label mutation or task metadata write, call the existing `invalidateTaskData(queryClient, workspaceId, projectId)` and invalidate the label list; no second client data store. Optimistic UI is not required in F15 (no board drag); failed mutations show a toast and refetch.
- **Routes:** no new route; metadata lives in the existing `/app/projects/:projectId/tasks/:taskId` detail page and the existing project detail page.

## Realtime / storage / jobs

- Socket.IO: none. F15 does not publish events; F26 will emit task-updated signals after commit from the same service boundary.
- S3: none.
- BullMQ/Redis: none.
- No new environment variables or dependencies.

## Test matrix

Backend integration tests (`apps/api/tests/`, real isolated `taskforge_test` MariaDB, Supertest):

| ID | Case | Expected |
|---|---|---|
| T1 | Create with all metadata as OWNER/MANAGER/CONTRIBUTOR | `201`, DTO reflects all values |
| T2 | Create with omitted optional metadata | priority `MEDIUM`, assignee/labels null/[], dates/estimate null |
| T3 | `PATCH` each field individually | only that field changes |
| T4 | `PATCH assigneeId: null`, dates/estimate `null`, `labelIds: []` | fields cleared, `200` |
| T5 | Unassign/reassign by an eligible actor | `200`, persisted |
| T6 | `estimate: 0` and `100` | accepted (boundary) |
| T7 | `priority` all four enum values | accepted and serialized as machine values |
| T8 | Label create/list/patch/delete by manager | `201/200/200/204`, list paginated |
| T9 | Metadata write on archived task / archived project | `409 TASK_ARCHIVED` / `409 PROJECT_ARCHIVED` |
| T10 | Metadata write by VIEWER and by GUEST with project role | `403 FORBIDDEN` |
| T11 | Label management by CONTRIBUTOR/VIEWER | `403 FORBIDDEN` |
| T12 | Assignee from another workspace, non-member, REMOVED/SUSPENDED member, GUEST | `400 INVALID_ASSIGNEE` (uniform) |
| T13 | Assignee ID that does not exist | `400 INVALID_ASSIGNEE` |
| T14 | Label ID from another project/workspace | `400 INVALID_LABEL` |
| T15 | Unknown label ID and duplicate IDs in `labelIds` | `400 VALIDATION_ERROR` / `400 INVALID_LABEL` |
| T16 | >20 labels on a task, >50 labels in project | `400 VALIDATION_ERROR` / `409 LABEL_LIMIT_REACHED` |
| T17 | Valid date-only `2026-02-28`, leap day `2028-02-29` | accepted, stored/returned as `YYYY-MM-DD` |
| T18 | Invalid calendar date `2026-02-30`, wrong format, timestamp string | `400 VALIDATION_ERROR` |
| T19 | `dueDate < startDate` | `400 VALIDATION_ERROR`; updating only one side to violate order also rejected |
| T20 | Clearing one side of a date pair | accepted; remaining date retained |
| T21 | Estimate `-1`, `101`, `1.5`, string `"3"` | `400 VALIDATION_ERROR` |
| T22 | Invalid priority value / client display label | `400 VALIDATION_ERROR` |
| T23 | `buildTaskMetadataWhere` allowlist: unknown keys ignored, each supported filter produces correct `Prisma.TaskWhereInput` | unit test passes |
| T24 | DTO projection: no `passwordHash`, emails, tokens, session fields; labels sorted | passes |
| T25 | Cross-workspace/cross-project task ID tampering on `GET`/`PATCH` | `404`, no data |
| T26 | Former assignee after project-access removal: name still returned; removed user cannot read task; cannot be re-assigned | passes |
| T27 | Label delete detaches from all tasks atomically | no orphan `TaskLabel`; concurrent read sees either before or after state |
| T28 | Force a label/link with a mismatched `projectId` directly via Prisma | DB FK violation (constraint proven) |
| T29 | `GET /labels` with `page`/`limit` bounds and `q` filter | bounded, stable, correct `total` |
| T30 | Create/update with no auth and with a revoked session | `401`, no writes |

Frontend tests (`apps/web/tests/`, Vitest + Testing Library):

| ID | Case | Expected |
|---|---|---|
| F1 | Task form renders all metadata controls with accessible labels | passes |
| F2 | Submitting metadata calls API with correct body; create navigates to detail | passes |
| F3 | Field-level server errors displayed; double submit guarded | passes |
| F4 | Read-only/viewer hides edit controls; archived task shows banner | passes |
| F5 | Task detail shows assignee/priority/dates/estimate/labels without extra requests | passes |
| F6 | Label panel manager-only; create/rename/delete success/empty/error states | passes |

Critical E2E (Playwright, when configured): one manager creates a task with metadata, a second authorized member sees it in task detail, a viewer is read-only, and a manager deletes a label and sees it detached — **not run in this architecture step**.

## Security and performance risks

- Mass assignment: extend Zod explicitly and map allowed fields into Prisma data; never spread `req.body`.
- Tenant isolation: every read/write re-resolves project access; assignee and label IDs are validated for the same workspace/project; cross-tenant IDs return `400`/`404` without leaking existence.
- Member enumeration: uniform `400 INVALID_ASSIGNEE`/`404 PROJECT_NOT_FOUND` rather than distinguishing failure reasons.
- Response DTO: nested `select` only; no `email`, `passwordHash`, tokens, or internal flags.
- Query bounds: label list capped at 50, task reads bounded, label array capped at 20; no per-card API calls.
- Index/write tradeoff: three new task indexes plus label indexes increase write cost slightly; justified by F16/F17 filter paths, to be measured there.
- Validation edge: date-only parsing must round-trip through `toISOString().slice(0, 10)` to reject impossible dates; otherwise MariaDB may coerce them.
- Transaction scope: validation and label replacement stay inside the DB transaction; no external side effects (no socket/email) are opened inside it.
- Concurrent archive vs. metadata write: retained `updateMany(archivedAt: null)` guard prevents silent overwrite.
- No secrets or environment values are logged or stored.

## Rollout and compatibility

- Additive-only migration on `tasks`, new `project_labels`/`task_labels` tables, new enum; existing F14 rows default to `MEDIUM` priority and null assignee/dates/estimate.
- Existing `TaskDto` gains fields — additive for the frontend, but any consumer doing strict object equality on the DTO must be checked (only the in-repo task tests/types are known).
- Rollback plan: deploy code that tolerates the new DTO fields before applying the migration, or restore the previous commit and roll back the migration; no destructive data rewrite is involved.
- No environment variable, secret, or infrastructure change; no CI workflow change.

## Implementation sequence (after approval)

1. Prisma schema additions + reviewed migration; `pnpm db:generate`; apply to dev and test DBs.
2. Zod schemas (`task.schemas.ts` extension, `project-label.schemas.ts`) and shared date-only primitive.
3. Policy/service helpers: `resolveProjectAccess` reuse, `assertEligibleAssignee`, `buildTaskMetadataWhere`; extend `task.service.ts`; add `project-label.service.ts`.
4. Controllers/routes: extend `task.controller.ts`/`tasks.routes.ts`; add `project-label.controller.ts`/`project-labels.routes.ts`; mount in `routes/index.ts`.
5. Backend tests (T1–T30) and focused vitest run.
6. Frontend types/API client/forms/detail/label panel + frontend tests (F1–F6).
7. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, full `pnpm test`, `git diff --check`; final diff inspection.
8. Optional Playwright critical journey if browser binaries are available; otherwise report as unverified.

## Verification commands available in this repository

```bash
pnpm test                                  # root: all workspace vitest suites
pnpm --filter @taskforge/api test           # API suite only
pnpm --filter @taskforge/web test            # web suite only
pnpm --filter @taskforge/api exec vitest run tests/tasks.test.ts tests/project-labels.test.ts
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

Non-interactive migration SQL generation pattern documented in `memory.md`: `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, then apply with `pnpm --filter @taskforge/api db:deploy` and `pnpm --filter @taskforge/api db:migrate:test`. `pnpm test:e2e` requires Playwright browser binaries; record as blocked if unavailable. Never run destructive reset/drop commands against shared databases.
