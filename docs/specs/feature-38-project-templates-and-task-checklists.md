# Feature 38 - Project templates and task checklists

## 1. Overview alignment

- **Feature:** 38 - Project templates and task checklists (Phase 7, Advanced project planning).
- **Product source:** `project-overview.md` `## Feature 38 — Project templates and task checklists` (lines 1408-1435 in current file), plus shared business/engineering rules.
- **Dependencies (all satisfied, evidence):**
  - **F10 Project CRUD and lifecycle management** - satisfied. `memory.md` records F10 implemented/verified (commit `39d12bf`); spec `docs/specs/feature-10-project-crud-and-lifecycle-management.md` (repo history convention); code evidence `apps/api/src/services/project.service.ts` (`createProject`, workspace/project scoping), `apps/api/src/schemas/project.schemas.ts`, `apps/api/src/routes/projects.routes.ts`, `apps/api/prisma/schema.prisma` `Project` model.
  - **F11 Project membership and visibility controls** - satisfied. `memory.md` F11 implemented/verified (`c1f14c3`); code evidence `ProjectMembership` model, project access checks in `project.service.ts` / `buildAccessibleProjectsWhere`, `canManageProject`.
  - **F13 Project workflow statuses and board configuration** - satisfied. `memory.md` F13 implemented/verified (`6a69aa3`); code evidence `ProjectWorkflowStatus` model, `apps/api/src/services/workflow-status.service.ts` (`defaultWorkflowStatuses`, seeding), workflow routes/schemas.
  - **F14 Task creation, editing, viewing, and archiving** - satisfied. `memory.md` F14 implemented/verified (`b6a4fc0`); code evidence `apps/api/src/services/task.service.ts` (`createTask`), `apps/api/src/routes/tasks.routes.ts`, `Task` model.
  - **F15 Task assignment, priority, labels, dates, and estimates** - satisfied. `memory.md` F15 implemented/verified (`b327d9a`); code evidence task priority/labels/estimate handling in task service/schemas, `ProjectLabel`/`TaskLabel` models.
- **Dependency blocker check:** none found. No implementation may start before explicit user approval of this spec.

### In scope (honored)
- Create a project template from an authorized project or from a blank template form.
- Store template name/description, default workflow statuses, and task/checklist definitions.
- Create a project from a template with a new project key and new task IDs.
- Support reusable task checklists with ordered items and completed state.
- Allow authorized users to edit/archive workspace templates.

### Out of scope (honored)
- Marketplace templates, public template sharing, cross-workspace template marketplace.
- Complex automation rules.
- Copying/cloning historical comments, private attachments, activity, user sessions, or sensitive personal data.
- Billing/paid template features, AI generation, cross-workspace copy.
- Checklist assignees/due dates/reminders (not requested), rich-text checklist items, checklist item mentions/files.
- Converting existing project into template in-place destructively (snapshot only).

### Overview acceptance criteria mapped
| Overview acceptance criterion | Spec coverage / test mapping |
|---|---|
| Authorized users can create and manage workspace templates. | Workspace-scoped template CRUD/archive endpoints with authz matrix; tests for OWNER/ADMIN allow, MEMBER/GUEST/outsider deny, cross-workspace denial. |
| Creating a project from a template produces new records with correct ownership and relationships. | Transactional create-project-from-template flow creates Project + manager membership + workflow statuses + labels (if defined) + tasks + task checklist items with new IDs/keys; tests assert new IDs/keys, workspace/project ownership, status/label/task relations. |
| Private history and file objects are not copied accidentally. | Template snapshot/create copies only allowlisted fields; explicit exclusion list; tests assert no comments/attachments/activity/watchers/dependencies/notifications/sessions copied. |
| Checklist item updates persist and respect task access. | Task checklist item CRUD/toggle/reorder endpoints scoped by workspace/project/task authz; tests for task read/write access, cross-project denial, archived-task behavior, persistence after refresh. |
| Failed template creation does not leave a confusing partially-created project. | Single DB transaction for project-from-template materialization; tests simulate invalid status/label reference and assert no project/tasks/checklists created. |

### Documented rule refinements (must be written before implementation)
1. **Template scope = workspace (refinement).** Templates are workspace-owned records (`workspaceId`). No cross-workspace template access/use. This matches "workspace templates" and tenant rules.
2. **Template management permission (refinement, conservative).** Template create/edit/archive/restore/create-from-project is limited to workspace roles `OWNER` and `ADMIN` (same boundary as project creation/management in F10). Template list/read is also limited to `OWNER`/`ADMIN` in v1 because templates are management assets and expose project structure metadata; members/guests do not receive template endpoints. If product wants MEMBER visibility later, it needs an approved follow-up. This is stricter than "authorized workspace users" but safe.
3. **Create template from project (refinement).** Source project must belong to same workspace and be readable by the actor (`canReadProject` via normal project access). Snapshot copies only allowlisted project structure: project name/description as template defaults (optional), workflow statuses (key/name/category/color/position/isActive), project labels (name/color), and selected task definitions (title, description, priority, estimate, status key reference, ordered checklist item definitions, optional label names, optional position/order). It NEVER copies task IDs/keys, assignees, dates, creator IDs, comments, attachments, activity, watchers, dependencies, recurrence links, milestone links, reminders, notifications, board positions, or archived/deleted state as live history. Archived source tasks are excluded by default.
4. **Reusable task checklists (assumption/refinement).** "Reusable" is satisfied by (a) task checklists on tasks and (b) checklist item definitions stored inside template task definitions and copied into newly created tasks when a project is instantiated from a template. No separate workspace "checklist library" entity is added in v1; that would expand schema/scope without explicit overview requirement.
5. **Task checklist v1 shape (refinement).** Checklist items are task-scoped rows: `text` (plain text), `position` (int), `isCompleted` (bool), timestamps, optional `completedByUserId` nullable for safe display metadata only when completed by a currently authorized user; no assignee, no due date, no nested items. Max 50 items per task (conservative cap) and max 500 chars per item text.
6. **Template task definitions (refinement).** Template stores task definitions as normalized rows (not opaque JSON blob) for validation/FK-like integrity at app level. Each definition may include: title, description, priority, estimate, workflowStatusKey (must match a status definition in same template), labelNames (must match labels in same template), position, and checklist item definitions. No assignee, start/due dates, parent/subtask, milestone, dependency, recurrence, or attachment references.
7. **Project-from-template creation (refinement).** Uses existing project-create inputs (key/name/visibility/status/start/target/description) plus `templateId`. Server creates project in one Prisma transaction: project row, creator MANAGER membership, workflow statuses from template snapshot (or defaults if template has none - but template with statuses is required), project labels, tasks, task labels, task checklist items. Task keys use existing per-project key allocation (`project.taskCounter` / `FOR UPDATE` pattern) inside same transaction. No background job/outbox needed.
8. **Template edit behavior (refinement).** Editing a template affects only the template and future project creations. Existing projects/tasks previously created from a template are not mutated. Template stores a `sourceProjectId` nullable reference for provenance only; it is not a live sync link.

## 2. Goal / non-goals

### Goal
Provide a safe, tenant-scoped way for workspace admins/owners to capture reusable project structure (workflow + task/checklist definitions) and instantiate new projects consistently, plus lightweight task checklists for execution tracking.

### Non-goals
- Public/cross-workspace template marketplace or sharing links.
- Copying project members, task assignees, dates, comments, attachments, activity, watchers, notifications, recurrences, milestones, dependencies, or board ordering.
- Project-template version history/diff UI beyond normal updatedAt.
- Checklist automation, recurring checklists, or checklist item assignment.
- Full "apply template to existing project" merge operation (v1 is create-new-project only).

## 3. User flows

1. **Create blank template:** OWNER/ADMIN opens workspace templates area, creates template with name/description, defines workflow statuses and task definitions/checklist items, saves.
2. **Create template from project:** OWNER/ADMIN on an eligible project chooses "Save as template"; server snapshots allowlisted structure into a new workspace template; user can edit template name/definitions afterward.
3. **Create project from template:** OWNER/ADMIN on New Project selects a template; form pre-fills name/description defaults (editable) and requires normal project key/visibility/status inputs; submit creates new project with new IDs/keys/tasks/checklists.
4. **Manage templates:** OWNER/ADMIN lists/searches templates, opens details, edits definitions, archives/restores template. Archived templates cannot be used to create new projects.
5. **Task checklist use:** authorized task writer opens task detail, adds/reorders/checks/unchecks checklist items; checklist progress shown in task detail (and optionally task card/list summary only if cheap/selected - v1 task detail only).

## 4. Assumptions / unresolved questions

### Non-blocking assumptions (conservative)
- **A1:** Template management is OWNER/ADMIN only (workspace role). Rationale: aligns with project creation/management and prevents lower-privilege structure exfiltration.
- **A2:** "Task definitions" in templates are optional but supported; a template may contain only workflow statuses + metadata.
- **A3:** Template workflow statuses must satisfy same invariants as project workflow statuses (at least one active TODO and one active DONE category status; unique key/name within template; valid category).
- **A4:** Creating a project from a template copies template workflow statuses instead of the hardcoded default workflow. This is required to make template status/task references meaningful.
- **A5:** Template task status reference uses template workflow status key. During project creation, status key is resolved to the newly created project workflow status ID.
- **A6:** Template task definitions do not carry assignee/dates/parent/milestone/dependency/recurrence/boardPosition. They carry title, description, priority, estimate, statusKey, labelNames, position, checklist items.
- **A7:** Labels referenced by template task definitions are created in the destination project if missing (by name/color from template label definition) when creating from template; this keeps creation atomic and avoids orphan refs. Duplicate names collapse case-insensitively to one project label.
- **A8:** Checklist items are available on any task in projects (not only template-created tasks). "Reusable" refers to template-carried checklist definitions.
- **A9:** Checklist item completion is a task write action (same as task update) and is blocked when task is archived or project archived/read-only.
- **A10:** Source-project snapshot includes only active, non-archived tasks by default; archived tasks are excluded. Max tasks/checklist items copied are bounded (e.g., 200 tasks/template, 50 checklist items/task) with explicit validation error.
- **A11:** No Socket.IO event is required in v1 for checklist/template changes; task detail uses normal query invalidation/refetch. (If added later, must follow F25-F27 rules.)
- **A12:** Template "archive" is soft archive (`archivedAt`) consistent with project/archive conventions; no hard delete in normal UI.

### Blocking questions
- None for a safe v1 if A1-A12 are accepted. Product confirmation would be needed only if "authorized workspace users" intentionally includes MEMBER/GUEST for template management, or if "reusable task checklists" means a separate checklist library independent of templates.

## 5. API design

All endpoints under `/api/v1`, workspace-scoped and auth-required (`requireAuth`). Responses use existing `{ data: ... }` success envelope and standard error envelope.

### 5.1 Template endpoints

#### `POST /api/v1/workspaces/:workspaceId/project-templates`
- **Purpose:** create blank template.
- **AuthZ:** active workspace member; role OWNER/ADMIN only.
- **Body (Zod):**
  - `name`: string trim 1..120
  - `description`: optional string trim 0..2000 -> null/omitted
  - `workflowStatuses`: array min 2 max 20 items `{ key, name, category, color?, isActive?, position }`
  - `labels`: optional array max 50 `{ name, color? }`
  - `taskDefinitions`: optional array max 200 items `{ title, description?, priority?, estimate?, statusKey, labelNames?, position?, checklistItems? }`
  - `checklistItems` per task: max 50 `{ text, position? }`
- **Validation rules:** unique status key/name within payload (case-insensitive name/key normalization consistent with existing workflow rules), at least one active TODO and one active DONE, label names unique case-insensitively, task statusKey references payload status key, labelNames reference payload labels, positions normalized server-side.
- **Status:** `201` created.
- **Errors:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 WORKSPACE_NOT_FOUND` (for inaccessible/non-member workspace), `409 TEMPLATE_NAME_CONFLICT`.

#### `POST /api/v1/workspaces/:workspaceId/project-templates/from-project`
- **Purpose:** snapshot template from existing project.
- **AuthZ:** OWNER/ADMIN in workspace; actor must also have project read access (`canReadProject`) for source project; source project must belong to workspace.
- **Body:** `sourceProjectId` (required), `name` (required), optional `description`.
- **Behavior:** loads project, workflow statuses, labels, eligible non-archived tasks, checklist items in read snapshot; creates template rows in write transaction. Enforces caps (max 200 tasks, 50 checklist items/task).
- **Status:** `201`.
- **Errors:** `400`, `401`, `403`, `404 PROJECT_NOT_FOUND`/`WORKSPACE_NOT_FOUND`, `409 TEMPLATE_NAME_CONFLICT`, `400 TEMPLATE_SOURCE_LIMIT_EXCEEDED`.

#### `GET /api/v1/workspaces/:workspaceId/project-templates`
- **Purpose:** list templates.
- **AuthZ:** OWNER/ADMIN.
- **Query:** `page` default 1, `limit` default 20 max 50, `q` optional name search, `archived` = `active|archived|all` default `active`, `sort` = `updatedAt|name|createdAt` default `updatedAt`, `direction` asc/desc.
- **Status:** `200` `{ data: { items, page, limit, total } }`.

#### `GET /api/v1/workspaces/:workspaceId/project-templates/:templateId`
- **Purpose:** template detail including statuses/labels/task definitions/checklist definitions.
- **AuthZ:** OWNER/ADMIN.
- **Status:** `200`.

#### `PATCH /api/v1/workspaces/:workspaceId/project-templates/:templateId`
- **Purpose:** edit template metadata/definitions.
- **AuthZ:** OWNER/ADMIN.
- **Body:** partial; when `workflowStatuses`/`labels`/`taskDefinitions` supplied, full replacement for that collection (explicit, avoids ambiguous diff merges). Server validates full resulting template invariants.
- **Status:** `200`.
- **Errors:** `400`, `403`, `404 TEMPLATE_NOT_FOUND`, `409 TEMPLATE_NAME_CONFLICT`.

#### `POST /api/v1/workspaces/:workspaceId/project-templates/:templateId/archive`
#### `POST /api/v1/workspaces/:workspaceId/project-templates/:templateId/restore`
- **AuthZ:** OWNER/ADMIN.
- **Status:** `200` idempotent.

### 5.2 Create project from template

#### `POST /api/v1/workspaces/:workspaceId/projects/from-template`
- **Purpose:** create a real project from template.
- **AuthZ:** OWNER/ADMIN (same as project create).
- **Body:**
  - `templateId`: required
  - `key`: required project key schema
  - `name`: required
  - `description`: optional
  - `visibility`: enum
  - `status`: project status enum (default ACTIVE)
  - `startDate?`, `targetDate?`
- **Behavior:** validates template exists in workspace and not archived; validates project key/name uniqueness; in one transaction creates project, creator manager membership, workflow statuses copied from template, labels copied, tasks/checklist items copied with new IDs and allocated task keys; sets `taskCounter` to number of created tasks.
- **Status:** `201` `{ data: { project, access } }` same shape as project create.
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403`, `404 TEMPLATE_NOT_FOUND/WORKSPACE_NOT_FOUND`, `409 TEMPLATE_ARCHIVED`, `409 PROJECT_KEY_CONFLICT`/`PROJECT_NAME_CONFLICT`.

Alternative considered: extend existing `POST /projects` with optional `templateId`. Rejected for clarity because template-driven creation has different source/validation semantics and clearer auditability; either is acceptable if team prefers one endpoint, but spec chooses explicit endpoint.

### 5.3 Task checklist endpoints

#### `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/checklist`
- **AuthZ:** project read access.
- **Query:** none (bounded by max 50 per task). Returns ordered items + progress summary.
- **Status:** `200` `{ data: { items, summary: { total, completed, remaining } } }`.

#### `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/checklist-items`
- **AuthZ:** task write access; task/project not archived.
- **Body:** single item `{ text }` (v1).
- **Status:** `201`.

#### `PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/checklist-items/:itemId`
- **AuthZ:** task write access; task/project not archived.
- **Body:** partial `{ text?, isCompleted?, position? }` at least one field.
- **Status:** `200`.

#### `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/checklist-items/reorder`
- **AuthZ:** task write access; task/project not archived.
- **Body:** `{ orderedItemIds: string[] }` full order (same IDs as task checklist).
- **Status:** `200`.

#### `DELETE /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/checklist-items/:itemId`
- **AuthZ:** task write access; task/project not archived.
- **Status:** follow existing delete convention used by comparable task sub-resource endpoints (`200` or `204`); implementation must be consistent.

## 6. Zod schemas

New schema files:
- `apps/api/src/schemas/project-template.schemas.ts`
- `apps/api/src/schemas/task-checklist.schemas.ts`

Key schemas:
- `workspaceTemplateParamSchema` = workspaceId + templateId.
- `createProjectTemplateSchema` with normalized keys/names/colors, bounded arrays, checklist text max 500.
- `createTemplateFromProjectSchema` (`sourceProjectId`, `name`, `description?`).
- `listProjectTemplatesQuerySchema` (page/limit/q/archived/sort/direction).
- `updateProjectTemplateSchema` (partial; collection replacement fields validated).
- `createProjectFromTemplateSchema` (templateId + existing create-project fields).
- `taskChecklistItemParamSchema` (workspaceId/projectId/taskId/itemId).
- `createTaskChecklistItemSchema` (`text`).
- `updateTaskChecklistItemSchema` (`text?`, `isCompleted?`, `position?`) refine at least one.
- `reorderTaskChecklistItemsSchema` (`orderedItemIds` min 1 max 50, unique).

No env/config changes required.

## 7. AuthZ and trusted fields

- Actor identity from auth middleware/session only.
- Workspace membership required for every endpoint; suspended/removed users denied by existing membership check.
- Template management/read: OWNER/ADMIN only (explicit workspace role guard). No client role/owner flags trusted.
- Source project snapshot: require workspace OWNER/ADMIN AND `canReadProject` for source project (prevents reading private project structure by ID without access; OWNER/ADMIN override remains consistent with F11).
- Checklist read: `canReadProject` for task's project + task belongs to project/workspace.
- Checklist mutations: task write access (same as task update/create) and project not archived and task not archived.
- Trusted server-derived fields: `workspaceId` from route after access check; `createdByUserId`/`completedByUserId` from actor; task/project IDs resolved via scoped DB lookup; task keys allocated server-side; template timestamps/status server-managed.
- Never accept client-supplied `workspaceId`, `projectId`, `createdByUserId`, `taskCounter`, `taskKey`, `isOwner`, or `role` in bodies.

## 8. Prisma models / migration

### New models (proposed)
- `ProjectTemplate`
  - `id` cuid
  - `workspaceId` FK -> Workspace cascade
  - `name` VarChar(120)
  - `description` VarChar(2000)?
  - `sourceProjectId` String? (nullable FK to Project `SetNull` for provenance)
  - `createdByUserId` FK -> User restrict
  - `archivedAt` DateTime?
  - timestamps
  - indexes/unique: `@@unique([workspaceId, name])`, `@@index([workspaceId, archivedAt, updatedAt])`, `@@index([sourceProjectId])`

- `ProjectTemplateWorkflowStatus`
  - `id` cuid, `templateId` FK cascade
  - `key` VarChar(32), `name` VarChar(60), `category` WorkflowStatusCategory, `color` VarChar(32)?, `position` Int, `isActive` Boolean default true, timestamps
  - `@@unique([templateId, key])`, `@@unique([templateId, name])`, `@@index([templateId, position])`

- `ProjectTemplateLabel`
  - `id` cuid, `templateId` FK cascade, `name` VarChar(40), `color` VarChar(32)?, timestamps
  - `@@unique([templateId, name])`

- `ProjectTemplateTaskDefinition`
  - `id` cuid, `templateId` FK cascade
  - `title` VarChar(200), `description` VarChar(5000)?, `priority` TaskPriority default MEDIUM, `estimate` Int?
  - `workflowStatusKey` VarChar(32), `position` Int default 0, timestamps
  - `@@index([templateId, position])`

- `ProjectTemplateTaskDefinitionLabel` (join)
  - `taskDefinitionId`, `labelId`, composite PK
  - FKs cascade; index by labelId

- `ProjectTemplateTaskChecklistItem`
  - `id` cuid, `taskDefinitionId` FK cascade, `text` VarChar(500), `position` Int, timestamps
  - `@@index([taskDefinitionId, position])`

- `TaskChecklistItem`
  - `id` cuid
  - `workspaceId` FK cascade, `projectId`, `taskId`
  - `text` VarChar(500), `isCompleted` Boolean default false, `position` Int default 0
  - `completedAt` DateTime?, `completedByUserId` FK User `SetNull`?, `createdByUserId` FK User `Restrict`
  - timestamps
  - composite FK `(taskId, projectId)` -> `tasks(id, projectId)` and `(projectId, workspaceId)` -> `projects(id, workspaceId)` mirroring existing tenant-safe pattern
  - `@@index([taskId, position, id])`, `@@index([projectId, taskId])`, `@@index([workspaceId, taskId])`

### Migration / constraints
- One additive Prisma migration.
- No destructive changes.
- No backfill.
- Reorder should not rely on unique `(taskId, position)` unless positions are rewritten atomically; deterministic order by `position,id`.

### Deletion/retention
- Template archive is soft (`archivedAt`); archived templates hidden from default list and cannot instantiate projects.
- Hard delete not exposed in v1.
- Task checklist items cascade when task is deleted.

## 9. Query shape / transactions / concurrency

- Template list: paginated `findMany` + `count`, bounded limit <=50, select only list DTO fields.
- Template detail: single query with ordered nested selects (`workflowStatuses`, `labels`, `taskDefinitions` + checklist items + label refs) bounded by caps.
- Create project from template: one `$transaction` with DB-only operations. Create project row, manager membership, workflow statuses, labels, then tasks in order using existing key-allocation pattern (`project.taskCounter`/FOR UPDATE row lock) so keys remain unique under concurrency; create task labels/checklist rows; update `taskCounter` to final value.
- Template snapshot from project: read source data with bounded selects, then write transaction for template + nested rows. Do not load comments/attachments/activity.
- Checklist mutations: scoped `updateMany/deleteMany`/create with task/project guard checks. Reorder uses transaction updating positions for known IDs.
- No unbounded `findMany` for user endpoints.
- Concurrency: project key unique constraint handles collision; template name unique per workspace handles collision; task checklist reorder validates full ID set belongs to task.

## 10. Service / repository decision

- **Services:** add `project-template.service.ts` (template CRUD/snapshot/instantiate orchestration) and `task-checklist.service.ts` (checklist CRUD/progress). Rationale: non-trivial business logic, transactions, authorization composition, and reuse from controllers.
- **Repository/query helper:** no new repository layer. Reuse existing Prisma/service patterns and existing project access/task access helpers (`buildAccessibleProjectsWhere`, `getActiveMembership`, `canManageProject`, task/project resolution helpers). Extract small local helpers only if needed.
- **Controller/route:** thin controllers for HTTP parsing/response mapping.

## 11. React routes/pages/components

### Routes/pages
- Add workspace templates page (route consistent with existing app router; conservative: under settings/projects navigation, e.g. `/app/workspaces/:workspaceId/templates` or query-backed existing area). Final path must follow existing router conventions.
- Add template detail/edit page or drawer.
- Update New Project page to optionally select a template and submit to create-from-template endpoint.
- Update Task Detail to include Checklist section.

### Components
- `components/project-templates/template-list.tsx`
- `components/project-templates/template-form.tsx`
- `components/project-templates/template-task-definition-editor.tsx` (simple form/list)
- `components/tasks/task-checklist.tsx`

### Server state
- TanStack Query keys: `['project-templates', workspaceId, query]`, `['project-template', workspaceId, templateId]`.
- Mutations invalidate template list/detail and project list after create-from-template.
- Checklist keys: `['task-checklist', workspaceId, projectId, taskId]`; invalidate on checklist mutations and optionally on task detail open.
- Do not mirror server data into global store.

### UI states
- Loading/empty/error/permission-denied for template list/detail.
- Form field errors + toast/save pending states.
- Checklist: empty state, add-item pending, toggle/reorder loading; optimistic only if rollback is safe.
- Accessible labels, keyboard controls, visible focus, responsive layout.

## 12. Socket.IO / S3 / queues

- **Socket.IO:** none required. No new realtime event types in v1. Task checklist updates appear on refetch/navigation; can be a follow-up if live collaboration requested.
- **S3:** none. No file copy/upload.
- **Queues/Redis/BullMQ:** none. All operations synchronous within request/DB transaction.

## 13. Security / performance / risks

- **Tenant isolation:** every query scoped by `workspaceId` and, for task checklist/project snapshot, project/task relationship. No global ID fetch without workspace/project scope.
- **Authorization:** template endpoints OWNER/ADMIN only; source project snapshot requires project read access; checklist endpoints require project/task access. UI checks are not sufficient.
- **Data leakage prevention:** template snapshot excludes comments, attachments, activity, watchers, reminders, notifications, sessions, assignees, dates, IDs/keys. DTOs expose only safe fields.
- **Mass assignment:** Zod parse then explicit field mapping for Prisma creates/updates.
- **Transactions:** create-from-template must be atomic; partial failure rolls back.
- **Bounds:** cap template counts/sizes (statuses/labels/tasks/checklist items/text lengths/page limits).
- **N+1:** use nested selects with bounded collections; avoid per-task queries in loops by creating rows with `createMany` where safe.
- **Indexes:** workspace/template and task/checklist lookup indexes.
- **Risks:** large template instantiation transaction size (mitigate with caps); checklist reorder race (mitigate with full ordered ID set + transaction); name conflict UX; archived source project snapshot policy.

## 14. Test matrix

### Backend integration (real MySQL)
- Template create/list/detail/update/archive/restore happy path (OWNER/ADMIN).
- AuthZ: MEMBER/GUEST denied for template CRUD/list; unauthenticated 401; cross-workspace 404/not found.
- Template create validation: missing TODO/DONE active status, duplicate status key/name, invalid status reference, too many tasks/items, invalid label ref.
- Create template from project: copies only allowlisted data; excludes archived tasks by default; excludes comments/attachments/activity/assignees/dates/watchers; source project inaccessible denied.
- Create project from template: creates new project/workflow statuses/labels/tasks/checklist items with new IDs/keys; correct taskCounter; task status/label relations valid.
- Create project from template failure rolls back fully (invalid template reference / forced conflict).
- Archived template cannot be used for project creation.
- Checklist CRUD/toggle/reorder happy path.
- Checklist authZ: no project access denied; cross-project/task mismatch denied; archived task/project mutation denied.
- Checklist validation: empty/oversized text, max items, reorder ID mismatch/duplicates.
- Tenant isolation: guessed template/task IDs across workspaces/projects denied.

### Frontend tests
- New Project template selector submits to create-from-template flow and renders server errors.
- Template management page renders list/empty/error/permission denied.
- Checklist add/toggle/reorder UI states and error handling.

### E2E (Playwright, if environment ready)
- OWNER/ADMIN creates template from project, creates project from template, verifies tasks/checklists present and no copied history.

## 15. Implementation sequence

1. Prisma schema + migration for templates/checklist items.
2. Zod schemas for templates and checklist endpoints.
3. Services: template snapshot/create/instantiate + checklist service using existing access helpers.
4. Controllers/routes + route registration under workspace/projects/tasks.
5. Frontend API/types/hooks/pages/components (templates page + new project template selector + task checklist).
6. Tests (API integration first, then web tests), typecheck/lint/build.
7. Manual verification in browser.

## 16. Verification commands (repo actual)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api db:deploy`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/<feature-38-tests>.test.ts --reporter=verbose`
- `pnpm --filter @taskforge/api test` (full API suite, feasible)
- `pnpm --filter @taskforge/web test`
- `pnpm test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

## 17. Safe rollout / docs

- Additive migration only; no existing data rewrite.
- No env/secrets changes.
- No background worker/Redis/S3 changes.
- Update `memory.md` only via `/remember save` after implementation/verification.
- If template caps or permission refinement (A1) are rejected, revise spec before coding.
