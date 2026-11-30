# Feature 13 — Project workflow statuses and board configuration

Spec status: Draft for review. No application code, migration, or package change is produced by this spec.

## Overview alignment

- Feature number/title: Feature 13 — Project workflow statuses and board configuration.
- Dependencies: Feature 10, Feature 11.
  - Dependency status: **met**.
  - Evidence: Feature 10 committed as `39d12bf feat(project): add project CRUD and lifecycle management`; Feature 11 committed as `c1f14c3 feat(project): add project membership and visibility controls`; Feature 12 committed as `644ee3e feat(project): add project overview dashboard`. `memory.md` records F10 and F11 as specced, implemented, and verified. Transitive dependencies are met: F10 depends on F7 (`74c0285`) and F9 (`d44dc62`); F11 depends on F8 (`7e14d86`) and F10. Repository evidence: `apps/api/prisma/schema.prisma` (`Project`, `ProjectMembership`, `ProjectVisibility`, `ProjectStatus`); `apps/api/src/services/project.service.ts` (`getProjectRow`, `createProject`, access helpers); `apps/api/src/policies/workspace.policy.ts` (`canManageProjectAccess`, `canReadProjectAccess`); `apps/api/src/services/project-membership.service.ts`; `apps/api/src/routes/projects.routes.ts`; `apps/api/src/routes/project-members.routes.ts`.
- In scope honored: seed a default workflow for a new project (Backlog, To Do, In Progress, Review, Done); create, rename, reorder, recolor, and deactivate workflow statuses within defined limits; stable key, display name, category (`TODO`/`IN_PROGRESS`/`DONE`), display order, active state per status; configuration UI with a preview of board columns; documented task migration semantics for renamed/deactivated/removed statuses.
- Out of scope honored: multiple independent boards per project, complex workflow automation, a status transition rules engine, custom per-role transition matrices, task creation/editing (Feature 14), Kanban board (Features 17–18), comments/attachments/activity (Features 20–23), analytics (Features 12/34), realtime delivery (Features 25–27), Socket.IO, S3, BullMQ/Redis.
- Overview acceptance criteria → test matrix:
  - "New projects receive the documented default status set" → T1, T2.
  - "Authorized managers can reorder and maintain statuses" → T3, T4, T5, T6, T7, T8.
  - "Status order and category persist and render consistently" → T3, T9, T10.
  - "A status with active tasks cannot be deleted without a safe migration" → T11, T12, T13.
  - "Unauthorized users cannot alter a project's workflow" → T14, T15, T16.
  - Overview test list (default workflow creation, CRUD/reorder, duplicate keys/names, minimum status protection, task migration, project scoping, role denial) → T1–T16.
- Documented refinements of overview rules (must be implemented as written if approved):
  1. **Status model (new):** a workflow status belongs to exactly one project and is stored in a new `ProjectWorkflowStatus` table (not an enum). Each row has a stable `key`, a display `name`, a `category` (`TODO`/`IN_PROGRESS`/`DONE`), an integer `position`, an optional `color`, and an `isActive` flag. This refines the overview's "workflow statuses are configurable per project" into a persisted, ordered, project-scoped entity that later task features reference by foreign key.
  2. **Default workflow (seeded on project creation):** every new project receives, in one transaction with project + creator membership, five statuses in this order:
     | position | key | name | category | color |
     |---|---|---|---|---|
     | 0 | `BACKLOG` | Backlog | `TODO` | `#94a3b8` |
     | 1 | `TODO` | To Do | `TODO` | `#64748b` |
     | 2 | `IN_PROGRESS` | In Progress | `IN_PROGRESS` | `#3b82f6` |
     | 3 | `REVIEW` | Review | `IN_PROGRESS` | `#8b5cf6` |
     | 4 | `DONE` | Done | `DONE` | `#22c55e` |
     The seed is created only at project creation; the colors are defaults and may be changed. If a future feature needs a different default set, it must be a documented migration, not a silent change.
  3. **Key immutability:** `key` is set at creation and never changed (it is the stable machine value referenced by integrations/exports). `name`, `category`, `color`, `isActive`, and `position` are mutable. Renaming a status updates only `name`; task references remain intact (tasks store `statusId`, not the key).
  4. **Uniqueness:** `key` is unique within a project (`@@unique([projectId, key])`) and `name` is unique within a project (`@@unique([projectId, name])`). Duplicate-key or duplicate-name creation/update is rejected with `409 WORKFLOW_STATUS_KEY_TAKEN` / `409 WORKFLOW_STATUS_NAME_TAKEN`.
  5. **Minimum usable statuses:** a project must always retain at least one `ACTIVE` status in category `TODO` and at least one `ACTIVE` status in category `DONE`. Deactivating or deleting the last active status of either category, or changing its category away from that category, is rejected with `409 WORKFLOW_STATUS_MINIMUM_REQUIRED`. This applies to managers and admins alike. (Admins may still delete a status with tasks only via the migration path below; the minimum protection is not bypassable.)
  6. **Deactivation vs. deletion:** `isActive = false` hides a status from board columns and from new-task status pickers but preserves historical task references and activity. Deletion is permitted only when (a) no task references the status, or (b) a valid `migrateToStatusId` is supplied in the same request, in which case all tasks currently referencing the status are reassigned to `migrateToStatusId` in the same transaction before the status is removed. When tasks exist and no migration target is supplied, deletion is rejected with `409 WORKFLOW_STATUS_IN_USE`. Task reassignment is implemented in Feature 14 alongside the `Task` model; this feature ships the endpoint with the zero-task deletion path and the validated migration parameter, and documents the reassignment contract. (The overview's "require migration to another valid status or prevent deletion" is satisfied by supporting both.)
  7. **Migration target validation:** when `migrateToStatusId` is supplied it must (i) belong to the same project, (ii) be `ACTIVE`, (iii) differ from the status being deleted, and (iv) not leave the project without a usable `TODO`/`DONE` after the operation. Invalid targets are rejected with `400`/`404`/`409` as appropriate.
  8. **Reorder contract:** reordering is a full-list operation. The client submits the complete ordered list of status IDs for the project (`{ statusIds: string[] }`); the server validates that the list contains exactly the project's statuses (no duplicates, no omissions, no foreign IDs) and rewrites `position` to `0..n-1` in a single transaction. Partial reorders are rejected with `400 INVALID_REORDER_LIST`. This avoids fractional-rank complexity and matches the "stale drag must not silently overwrite" principle (Feature 18 will reuse this list-based approach or extend it with optimistic concurrency).
  9. **Legacy backfill:** projects created before this feature (none in production yet, but possible in dev/test databases) may have zero workflow statuses. The list endpoint lazily seeds the default set when a project has no statuses, inside a transaction, so the board/config UI never observes an empty workflow. This is idempotent (guarded by a `count` check) and is the only place seeding occurs outside project creation.
  10. **Authorization reuse:** read access to statuses requires project read access (`canReadProjectAccess`); create/update/reorder/delete require `canManageProjectAccess` (workspace `OWNER`/`ADMIN` or project `MANAGER` with a non-guest workspace role). This reuses Feature 11's policy exactly; no new role or permission matrix is introduced.
  11. **No status transition rules:** F13 does not restrict which status a task may move to (any active status in the same project is allowed). Transition matrices, required fields per transition, and automation are explicitly out of scope and require a separate approved proposal (overview "Later capabilities").
  12. **Archived projects:** workflow statuses of an `ARCHIVED` project are read-only (list allowed; create/update/reorder/delete rejected with `409 PROJECT_ARCHIVED`), consistent with Feature 10's archived-project rule. Restoring the project re-enables configuration.
  13. **No new environment variables, Socket.IO events, S3 objects, or queue jobs.** Workflow configuration is synchronous REST state. Future board/realtime features must read statuses through the endpoint defined here.

## Goal

Let authorized project managers configure the workflow columns used by the Kanban board, with a sensible default seeded for every new project, stable keys and categories, safe reordering, and documented migration semantics for statuses that still have tasks. Replace the implicit "statuses are fixed" assumption with a persisted, project-scoped, access-controlled workflow model that Feature 14 (tasks) and Feature 17 (board) build on.

## Non-goals

- Task creation/editing, assignment, priority, labels, dates, estimates (Feature 14/15).
- Task list view, Kanban board view, drag-and-drop (Features 16–18).
- Comments, attachments, activity, watchers (Features 20–24).
- Project overview dashboard/analytics (Features 12/34).
- Realtime delivery (Features 25–27).
- Multiple boards per project, workflow automation, transition rules engine, per-role transition matrices (overview "Later capabilities").
- Permanent deletion/export (Feature 40).
- S3, BullMQ/Redis, Socket.IO.

## User flows

1. **New project default workflow:** a manager creates a project; opening its workflow settings shows five columns (Backlog, To Do, In Progress, Review, Done) in order, each with a color and category.
2. **Rename/recolor:** a manager renames "Review" to "QA" and changes its color; the board preview updates; task references remain intact.
3. **Add a status:** a manager adds "Blocked" (category `TODO` or `IN_PROGRESS`); it appears at the end; they reorder it between In Progress and Review.
4. **Deactivate:** a manager deactivates "Backlog"; it disappears from the board and from new-task status pickers but existing tasks keep it; it can be reactivated.
5. **Delete unused status:** a manager deletes an unused status; it is removed; minimum protection prevents deleting the last active `TODO` or `DONE`.
6. **Delete status with tasks (contract):** when tasks exist, deletion requires `migrateToStatusId`; tasks are reassigned in the same transaction; if omitted, the request is rejected with `409 WORKFLOW_STATUS_IN_USE`. (Task reassignment activates in Feature 14.)
7. **Read-only for others:** a contributor/viewer opens the workflow settings and sees the columns but no edit controls; attempts to mutate return `403`.
8. **Archived project:** workflow settings are read-only while the project is archived; restoring re-enables editing.

## Acceptance criteria

1. `ProjectWorkflowStatus` rows are the source of truth for a project's workflow; every project has at least the five default statuses after creation or first read (refinement 2, 9).
2. Creating a project seeds the default workflow in the same transaction as project + creator membership; a seed failure rolls back the whole creation (refinement 2).
3. Authorized managers (workspace `OWNER`/`ADMIN` or project `MANAGER` with a non-guest workspace role) can create, update, reorder, deactivate, and delete statuses subject to the rules above (refinement 10).
4. Read access to statuses follows project read access; non-readers receive `404 PROJECT_NOT_FOUND` for the project (uniform, no enumeration).
5. `key` and `name` are unique within a project; duplicates are rejected with `409` (refinement 4).
6. `key` is immutable after creation; attempts to change it are ignored/stripped by Zod (refinement 3).
7. At least one active `TODO` and one active `DONE` must remain after any create/update/delete/reorder; otherwise `409 WORKFLOW_STATUS_MINIMUM_REQUIRED` (refinement 5).
8. Deletion of a status referenced by tasks requires `migrateToStatusId`; otherwise `409 WORKFLOW_STATUS_IN_USE`; the migration target is validated (refinement 6, 7).
9. Reorder requires the complete ordered list of the project's statuses; partial/invalid lists are rejected with `400 INVALID_REORDER_LIST` (refinement 8).
10. Archived projects reject create/update/reorder/delete with `409 PROJECT_ARCHIVED`; list remains available (refinement 12).
11. No mass assignment: `projectId`, `position` (except via reorder), `createdAt`/`updatedAt`, `id` are server-derived; unknown keys stripped by Zod (trusted fields list).
12. All list endpoints are bounded (max 50 statuses per project is a natural cap; the list query still uses an explicit `take`); no unbounded `findMany` for user-facing data.

## Assumptions

- **Status count cap:** a project may have at most 50 workflow statuses. This is enforced at creation (`409 WORKFLOW_STATUS_LIMIT_REACHED`) and is a portfolio-scale guard; the overview does not specify a limit, so this is an assumption. Revisit if a project legitimately needs more.
- **Color format:** `color` is an optional trimmed string of max 32 characters. No hex regex is enforced; the frontend renders it as a CSS color with a fallback. If strict validation is desired later, add a regex in Zod. Non-blocking.
- **Default status for new tasks (contract for F14):** when a task is created without an explicit status, F14 will use the first `ACTIVE` status in category `TODO` ordered by `position`. F13 documents this contract; F14 implements it. If no active `TODO` exists (should be impossible due to minimum protection), task creation fails with `409 WORKFLOW_STATUS_MINIMUM_REQUIRED`.
- **Position numbering:** 0-based, contiguous after reorder. Gaps are tolerated on read (sorted by `position` then `id`) but reorder normalizes them.
- **Legacy backfill (refinement 9)** seeds defaults lazily; this is an assumption about dev/test databases and is idempotent.
- **Reorder UI:** accessible move up/down buttons (no drag-and-drop library). Drag-and-drop for board movement is Feature 18's scope and requires a separate accessibility review before adding a DnD library.
- **No soft delete:** `ProjectWorkflowStatus` has no `deletedAt`; deletion is physical when allowed, and `isActive` models deactivation, consistent with the overview (status lifecycle is modeled by `isActive`, not soft delete). Membership/relationship rows keep status; `REMOVED`/status lifecycle is the pattern.
- **`category` mutability:** changing a status's category is allowed but subject to minimum protection (refinement 5). F14 must re-evaluate task categorization (e.g., "done" counts) based on the new category; this is a documented contract.
- **No version/optimistic concurrency field** on statuses; last-write-wins with transactional checks, matching F11's decision. Revisit if concurrent admin edits become a measured problem.
- **Frontend route:** workflow configuration is a tab/section on the existing project detail page (`/app/projects/:projectId`) gated by `access.canManageProject`, not a new top-level route. A dedicated `/app/projects/:projectId/settings` route may be introduced later when project settings grow (F9-style). Non-blocking.

## Unresolved questions (non-blocking; do not implement without a decision)

- Whether status `key` should be editable by owners in exceptional cases (current plan: immutable; refinement 3). Revisit if rebranding requires key changes (would also need migration of external references).
- Whether the default workflow should include "Backlog" or start at "To Do" (current plan: five statuses including Backlog; refinement 2). Revisit based on user feedback.
- Whether deactivating a status should be allowed when tasks reference it (current plan: yes; tasks keep the inactive status but it is hidden from pickers/board columns). Revisit if a stricter policy is desired.
- Whether to expose a `GET .../workflow-statuses/preview` or compute preview client-side (current plan: client-side preview from the cached list; no extra endpoint).
- No blocking questions: the overview supplies enough product direction to design a safe slice with the documented refinements above.

## API endpoints (`/api/v1`)

All routes are nested under `/api/v1/workspaces/:workspaceId/projects/:projectId/workflow-statuses` and require `requireAuth`. Every route re-resolves the actor's active workspace membership via `getActiveMembership(workspaceId, userId)` (404 if absent), then verifies `projectId` belongs to that workspace (404 otherwise), then enforces project read/manage access. Success envelope `{ data: ... }`; errors `{ error: { code, message, requestId, details? } }`.

| Method | Path | Status | Response `data` | Notes |
|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/projects/:projectId/workflow-statuses` | 200 | `{ items: WorkflowStatusDto[] }` | Requires project read access. Returns all statuses (active + inactive) ordered by `position` then `id`. Lazily seeds defaults if none exist (refinement 9). |
| POST | `/workspaces/:workspaceId/projects/:projectId/workflow-statuses` | 201 | `{ status: WorkflowStatusDto }` | Requires `canManageProject`. Creates a status (appended at end unless `position` provided? position is server-managed via reorder; creation always appends). Enforces key/name uniqueness, minimum protection, status cap, archived guard. |
| PATCH | `/workspaces/:workspaceId/projects/:projectId/workflow-statuses/:statusId` | 200 | `{ status: WorkflowStatusDto }` | Requires `canManageProject`. Updates `name`, `category`, `color`, `isActive`. `key` is stripped. Minimum protection enforced. Archived guard. |
| POST | `/workspaces/:workspaceId/projects/:projectId/workflow-statuses/reorder` | 200 | `{ items: WorkflowStatusDto[] }` | Requires `canManageProject`. Body `{ statusIds: string[] }`. Rewrites positions. Archived guard. |
| DELETE | `/workspaces/:workspaceId/projects/:projectId/workflow-statuses/:statusId` | 204 | (no body) | Requires `canManageProject`. Optional body `{ migrateToStatusId?: string }`. Minimum protection; `WORKFLOW_STATUS_IN_USE` if tasks reference and no migration target. Archived guard. |

Error codes (sanitized): `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `VALIDATION_ERROR` 400, `WORKSPACE_NOT_FOUND` 404, `PROJECT_NOT_FOUND` 404, `WORKFLOW_STATUS_NOT_FOUND` 404, `WORKFLOW_STATUS_KEY_TAKEN` 409, `WORKFLOW_STATUS_NAME_TAKEN` 409, `WORKFLOW_STATUS_MINIMUM_REQUIRED` 409, `WORKFLOW_STATUS_IN_USE` 409, `WORKFLOW_STATUS_LIMIT_REACHED` 409, `INVALID_REORDER_LIST` 400, `INVALID_MIGRATION_TARGET` 400/404, `PROJECT_ARCHIVED` 409. Reuse global `/api/v1` rate limiter (no dedicated limiter; workflow config is not in the overview's abuse-prone set).

DTO:

```ts
// apps/api/src/services/workflow-status.service.ts (new)
export interface WorkflowStatusDto {
  id: string;
  projectId: string;
  key: string;
  name: string;
  category: 'TODO' | 'IN_PROGRESS' | 'DONE';
  color: string | null;
  position: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
```

Notes: `projectId` is included for client convenience but the resource is always scoped via the URL. No task counts are included in this feature (Feature 14/17 may extend the DTO; avoid breaking changes by adding optional fields later).

## Zod schemas

New file `apps/api/src/schemas/workflow-status.schemas.ts` (preferred over extending `project.schemas.ts`, to keep F10/F13 schemas stable). Used through the existing `validate({ params, query, body })` middleware.

```ts
export const workflowStatusParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  statusId: z.string().min(1).max(64),
});

export const workflowStatusListQuerySchema = z.object({}); // reserved; no filters in F13

export const createWorkflowStatusSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/, 'Invalid status key')),
  name: z.string().trim().min(1).max(60),
  category: z.enum(['TODO', 'IN_PROGRESS', 'DONE']),
  color: z.string().trim().min(1).max(32).optional().nullable(),
});

export const updateWorkflowStatusSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    category: z.enum(['TODO', 'IN_PROGRESS', 'DONE']).optional(),
    color: z.string().trim().min(1).max(32).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((f) => f !== undefined), {
    message: 'At least one workflow status field is required',
  });

export const reorderWorkflowStatusesSchema = z.object({
  statusIds: z.array(z.string().min(1).max(64)).min(1).max(50),
});

export const deleteWorkflowStatusSchema = z.object({
  migrateToStatusId: z.string().min(1).max(64).optional(),
});
```

- `projectIdParamSchema` (existing) is reused for routes without `statusId` (GET/POST list, reorder).
- `workflowStatusParamSchema` is used for PATCH/DELETE.
- `key` is normalized (trim + uppercase) at the schema boundary; immutability is enforced in the service (key is not in `updateWorkflowStatusSchema` at all).
- No new environment variables or external-payload schemas.

## Authentication and authorization

### Auth middleware

Unchanged from F10/F11: `requireAuth` verifies the bearer JWT + session and sets `req.auth = { userId, sessionId }`. Roles, memberships, and permissions are read from MySQL on every request; never from JWT claims.

### Resource-level authorization

1. `getActiveMembership(workspaceId, req.auth.userId)` (existing) — 404 `WORKSPACE_NOT_FOUND` when no active workspace membership. Enforces tenant isolation and immediate revocation.
2. `getProjectRow(workspaceId, projectId)` (existing) — 404 `PROJECT_NOT_FOUND` when the project is not in the workspace.
3. Project read access via `canReadProjectAccess(workspaceRole, visibility, hasActiveMembership, isCreatorWithoutRow)` (existing, Feature 11) — non-readers get `404 PROJECT_NOT_FOUND` (uniform, no enumeration).
4. Manage access via `canManageProjectAccess(workspaceRole, projectRole, isCreatorWithoutRow)` (existing) — `403 FORBIDDEN` when false.
5. Archived guard: if `project.status === 'ARCHIVED'`, create/update/reorder/delete return `409 PROJECT_ARCHIVED`; list remains allowed.
6. Minimum protection (refinement 5) is evaluated in the service within the transaction; not bypassable by admins.
7. Task-migration validation (refinement 6/7) is evaluated in the service; `migrateToStatusId` must belong to the same project and be `ACTIVE`.

### Trusted server-derived fields

`workspaceId` from validated URL param (authorization checked); `projectId` from validated URL param (existence checked against workspace); `statusId` from validated URL param; `actorUserId` from `req.auth.userId`; `position` server-assigned (creation appends at end; reorder rewrites); `createdAt`/`updatedAt` server-generated; `id` server-generated. `key` is client-supplied but normalized and uniqueness-checked; it is not a trusted identifier (it is a label-like value). `projectId`, `position`, `id`, timestamps are never accepted from a body. Unknown/extra keys are stripped by Zod and never spread into Prisma.

### Permission matrix

Reuses Feature 11's matrix unchanged. For this feature:

| Capability | Workspace OWNER/ADMIN | Project MANAGER (non-guest) | Project CONTRIBUTOR | Project VIEWER | Implicit workspace MEMBER | Workspace GUEST |
|---|---|---|---|---|
| Read workflow statuses | ✓ (override) | ✓ | ✓ | ✓ | ✓ only if `WORKSPACE` visibility | only if member |
| Create/update/reorder/delete statuses | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |

### Mass-assignment protection

Controllers map only parsed fields into explicit service inputs; services build explicit Prisma `data` objects. `workspaceId`, `projectId`, `statusId`, `position`, `createdAt`, `updatedAt`, `id` are never accepted from a body. Archived-state guards apply to all mutations.

## Prisma models, relations, constraints, indexes

Add to `apps/api/prisma/schema.prisma` (alongside existing `Project`/`ProjectMembership`):

```prisma
enum WorkflowStatusCategory {
  TODO
  IN_PROGRESS
  DONE

  @@map("workflow_status_category")
}

model ProjectWorkflowStatus {
  id        String                 @id @default(cuid())
  projectId String                 @map("project_id")
  key       String                 @db.VarChar(32)
  name      String                 @db.VarChar(60)
  category  WorkflowStatusCategory
  color     String?                @db.VarChar(32)
  position  Int                    @default(0)
  isActive  Boolean                @default(true) @map("is_active")
  createdAt DateTime               @default(now()) @map("created_at")
  updatedAt DateTime               @updatedAt @map("updated_at")

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@unique([projectId, key])
  @@unique([projectId, name])
  @@index([projectId, position])
  @@index([projectId, isActive])
  @@map("project_workflow_statuses")
}
```

Back-relation to add:
- `Project.workflowStatuses ProjectWorkflowStatus[]`

No changes to `Project` columns, `ProjectMembership`, `Workspace`, or `User`. A future `Task` model (Feature 14) will add `statusId String @map("status_id")` with `status ProjectWorkflowStatus @relation(fields: [statusId], references: [id], onDelete: Restrict)` and an index `(projectId, statusId)`; `onDelete: Restrict` prevents deleting a status that still has tasks at the DB level as a backstop to the service-level migration logic.

- **Relations/deletion:** project cascade matches F10/F11 (workspace → project → workflow status). User deletion is unaffected (no user FK on this table). Workflow status deletion is blocked at the DB level by `Restrict` once tasks exist (F14 adds the FK).
- **Indexes:** `(projectId, position)` serves ordered list and board columns; `(projectId, isActive)` serves active-status pickers; unique `(projectId, key)` and `(projectId, name)` enforce uniqueness. No speculative indexes.
- **Migration:** additive-only. New enum + one table + three indexes + one back-relation. No destructive change, no data rewrite. Generate SQL via `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, review, then apply with `db:deploy` + `db:migrate:test`, regenerate client with `db:generate`, verify `db:status` / `db:status:test`. Never edit applied migrations.
- **Retention:** no `deletedAt`; `isActive` models deactivation, and physical deletion is allowed only when unreferenced (or migrated). Consistent with AGENTS.md §6 (no soft delete for technical/ephemeral or status-lifecycle rows where the overview models lifecycle via `isActive`).

## Query shape, selected fields, pagination, transaction/concurrency concerns, scale risks

- List statuses: one `findMany({ where: { projectId }, select: { id, projectId, key, name, category, color, position, isActive, createdAt, updatedAt }, orderBy: [{ position: 'asc' }, { id: 'asc' }] })`. No per-row queries. Natural cap 50; if more exist, `take: 50` with documented truncation (assumption: cap enforced at creation).
- Lazy backfill (refinement 9): inside the list transaction, `count({ where: { projectId } })`; if 0, create the five defaults in one `createMany`. Guarded by count to be idempotent under concurrency (two concurrent first-reads: one creates, the other's count is >0 after the first commits; if both run simultaneously, the unique constraint on `(projectId, key)` causes the second to fail — handle `P2002` by re-reading rather than throwing).
- Create: single transaction — (a) verify project not archived; (b) count statuses (< 50); (c) minimum-protection check for the new status's category is not required on create (adding never reduces the active count of an existing category, but if `isActive` defaults true and category is TODO/DONE it increases; no removal); (d) `create`. `P2002` translated to `WORKFLOW_STATUS_KEY_TAKEN`/`WORKFLOW_STATUS_NAME_TAKEN`.
- Update: transaction — (a) fetch status by `(id, projectId)` (404 if missing/wrong project); (b) if `category` changes or `isActive` flips to false, recompute active counts by category excluding this row and enforce minimum protection; (c) `update`. Name-collision `P2002` translated.
- Reorder: transaction — (a) fetch all project statuses; (b) validate `statusIds` is a permutation of them (same length, no duplicates, all belong); else `400 INVALID_REORDER_LIST`; (c) rewrite `position` for each in a loop (or `updateMany` per id) inside the transaction. No status is added/removed, so minimum protection is unaffected.
- Delete: transaction — (a) fetch status; (b) minimum protection: if active and it is the last active TODO/DONE, reject; (c) if tasks reference it (F14 contract): when `migrateToStatusId` is provided, validate it and `updateMany` tasks set `statusId = migrateToStatusId where statusId = id`, then delete; when not provided, count tasks; if >0 reject `WORKFLOW_STATUS_IN_USE`; if 0, delete. (In F13, no Task model exists, so the task-count/migration branch is a documented contract activated in F14; F13 ships validation of `migrateToStatusId` and the zero-task deletion path.) (d) delete. Concurrency: rely on the transaction + FK `Restrict` (F14) as the backstop.
- Archived guard runs before any of the above for mutations.
- Scale risks: statuses per project are tiny (≤ 50); no pagination needed beyond an explicit `take`. The main risk is the lazy-backfill race (handled). No N+1 (single queries). Indexes cover the access paths.

## Service/repository decision

- **Service — needed, new file:** `apps/api/src/services/workflow-status.service.ts` owns CRUD, reorder, deletion-with-migration contract, minimum protection, lazy backfill, and the archived guard. Justified by reused logic across five endpoints and several nontrivial invariants (minimum protection, reorder validation, migration target validation), consistent with `project.service.ts` and `project-membership.service.ts`.
- **Policy — extend existing:** add pure helpers to `apps/api/src/policies/workspace.policy.ts` (or a new `workflow-status.policy.ts` if it grows beyond ~5 functions; start in `workspace.policy.ts` to match F10/F11 and split only if unwieldy):
  - `canManageWorkflowStatuses(workspaceRole, projectRole, isCreatorWithoutRow)` → alias of `canManageProjectAccess` (no new capability; documented for clarity).
  - `isMinimumWorkflowStatusProtected(activeTodoCount, activeDoneCount, targetCategory, becomingInactive)` → boolean. Pure, DB-free, testable.
  Keep the matrix testable without a database.
- **Repository — not needed:** queries are short, localized, and have no complex joins/aggregations beyond `count`; a repository interface/implementation would add ceremony without a demonstrated benefit (AGENTS.md §3). Revisit only if analytics (F34) introduces heavy aggregation over statuses.
- **Controller — thin:** new `apps/api/src/controllers/workflow-status.controller.ts` for the five endpoints; registered via new `apps/api/src/routes/workflow-statuses.routes.ts` mounted at `/workspaces/:workspaceId/projects/:projectId/workflow-statuses` in `apps/api/src/routes/index.ts`, following the `project-members.routes.ts` pattern.
- **Seed integration:** `createProject` in `apps/api/src/services/project.service.ts` is extended to seed the five default statuses in the same transaction (project + creator membership + statuses). Documented as a refinement.

## React routes/pages/components, API client, server-state/cache behavior, forms, shared types, loading/empty/error/accessibility states

- Routes: no new top-level route. Workflow configuration is a tab/section on the existing project detail page (`/app/projects/:projectId`) gated by `access.canManageProject`. A dedicated `/app/projects/:projectId/settings` route may be added later when project settings grow. Board preview uses the same status list.
- New components under `apps/web/src/components/projects/`:
  - `workflow-statuses-panel.tsx` — list of statuses (color swatch, name, category badge, active toggle), move up/down buttons, edit, delete with confirmation, add button, board preview strip.
  - `workflow-status-form.tsx` — create/edit dialog (name, key (create only), category select, color input).
  - Reuse existing primitives (`Dialog`, `Select`, `Table`/list, `Badge`, `Skeleton`, `Toast`, `Button`). No new component system.
- API client `apps/web/src/features/projects/workflow-status-api.ts` with `listWorkflowStatuses`, `createWorkflowStatus`, `updateWorkflowStatus`, `reorderWorkflowStatuses`, `deleteWorkflowStatus` (with optional `migrateToStatusId`), mirroring `project-membership-api.ts`.
- Shared types in `apps/web/src/types/project.ts`: add `WorkflowStatusCategory`, `WorkflowStatus`, `CreateWorkflowStatusInput`, `UpdateWorkflowStatusInput`, `ReorderWorkflowStatusesInput`.
- Server state via TanStack Query:
  - Status list: `['workflow-statuses', workspaceId, projectId]`.
  - Mutations invalidate the status list key on success; create/update also invalidate the project overview key if it ever embeds status counts (it does not today).
  - Workspace switch clears query cache (existing convention).
- Forms: create/edit dialog with field-level errors from API `details`; pending/disabled submit with double-submit guard; success/error toasts; key field disabled on edit (immutable).
- States: loading skeleton rows, empty state ("No workflow statuses yet" — should not occur due to backfill, but handled), error banner with retry, 403 permission-denied panel (hide manage controls for non-managers; server remains authoritative), 404 not-found panel with back link, archived read-only banner.
- Board preview: a horizontal strip of active statuses in `position` order, colored, shown in the panel so managers see the resulting columns.
- Accessibility/responsive: semantic headings, list with item labels, keyboard-operable move buttons and dialogs, visible focus, status swatches accompanied by text (not color alone), card stacking on narrow widths.

## Socket.IO events/auth/rooms/after-commit behavior

No new events are introduced in F13. This feature defines the status source of truth that future board/realtime features must read:

- Board (Feature 17) and drag-and-drop (Feature 18) must validate `statusId` belongs to the task's project and is `ACTIVE` before persisting a move.
- Realtime features (Feature 26) should invalidate/refetch the status list when a status is created/renamed/reordered/deactivated so connected boards stay consistent.
- Implementation of publishing is Feature 26 scope; F13 ships the REST contract and documents the invalidation expectation.

## S3 / BullMQ / Redis

Not needed. No file storage, background jobs, or queue infrastructure is introduced. Workflow configuration is synchronous REST state.

## Test matrix

Backend integration tests (Supertest + real `taskforge_test` MariaDB, following `apps/api/tests/projects.test.ts` and `project-membership.test.ts`): file `apps/api/tests/workflow-statuses.test.ts` (new) plus updates to `apps/api/tests/projects.test.ts` for default seeding.

| ID | Case | Expected |
|---|---|---|
| T1 | Create a project → list its workflow statuses | 200; exactly the five default statuses in order with keys/names/categories/colors as in refinement 2. |
| T2 | Lazy backfill: a project row with no statuses → GET statuses | 200; defaults seeded; second call returns the same rows (idempotent). |
| T3 | Authorized manager creates a status (valid key/name/category/color) | 201; row persisted; DTO exact; appended at end (highest position). |
| T4 | Create with duplicate key / duplicate name (same project) | 409 `WORKFLOW_STATUS_KEY_TAKEN` / `WORKFLOW_STATUS_NAME_TAKEN`; no extra row. |
| T5 | Create with invalid key (lowercase, starts with digit, too long) / empty name / invalid category | 400 `VALIDATION_ERROR`. |
| T6 | Authorized manager updates name, category, color, isActive | 200; persisted; key unchanged. |
| T7 | Update that would remove the last active `TODO` or `DONE` (deactivate or recategorize) | 409 `WORKFLOW_STATUS_MINIMUM_REQUIRED`. |
| T8 | Reorder with the complete ordered list | 200; positions rewritten `0..n-1`; subsequent GET reflects new order. |
| T9 | Reorder with a partial/duplicate/foreign/empty list | 400 `INVALID_REORDER_LIST`. |
| T10 | Delete an unused status | 204; row removed; subsequent GET excludes it. |
| T11 | Delete the last active `TODO` or `DONE` | 409 `WORKFLOW_STATUS_MINIMUM_REQUIRED`. |
| T12 | Delete a status that has tasks without `migrateToStatusId` (contract; activated in F14) | 409 `WORKFLOW_STATUS_IN_USE`. |
| T13 | Delete with an invalid `migrateToStatusId` (wrong project / inactive / same id) | 400/404/409 as appropriate (`INVALID_MIGRATION_TARGET`). |
| T14 | Non-manager (contributor/viewer/implicit member/guest) attempts create/update/reorder/delete | 403 `FORBIDDEN`. |
| T15 | Non-reader (guest without membership, member on private project) lists statuses for that project | 404 `PROJECT_NOT_FOUND`. |
| T16 | Archived project: create/update/reorder/delete | 409 `PROJECT_ARCHIVED`; list still 200. |
| T17 | Unauthenticated on all new endpoints | 401 `UNAUTHENTICATED`. |
| T18 | Cross-project/cross-workspace guessed IDs (list/create/update/reorder/delete) | 404 `PROJECT_NOT_FOUND`/`WORKSPACE_NOT_FOUND`; no data leak. |
| T19 | Status count cap (51st status) | 409 `WORKFLOW_STATUS_LIMIT_REACHED`. |
| T20 | Response DTO inspection | No password hashes, tokens, session fields, or internal flags. |

Frontend tests (Vitest + Testing Library, jsdom; new/updated files):
- `apps/web/tests/workflow-statuses-panel.test.tsx` (new): list renders items/empty/loading/error; create/edit dialog validation and errors; move up/down reorders; delete with confirmation and migration error; permission-aware hiding of manage controls; archived read-only banner.
- Update `apps/web/tests/project-detail-page.test.tsx`: workflow tab renders for managers; non-managers see read-only list.
- Update `apps/web/tests/project-api.test.ts`: new workflow-status endpoints + DTO parsing.

E2E: a critical Playwright journey (`manager configures workflow → preview reflects columns → non-manager sees read-only`) may be added under `apps/web/e2e/`; not mandatory and currently blocked by missing browser binaries.

## Security/performance risks

- Tenant isolation: every status route resolves workspace membership + project-by-`(id, workspaceId)` + status-by-`(id, projectId)`; list predicates include project scope. Tests T15/T18.
- Private-project enumeration: uniform 404 for wrong workspace, unknown project, and non-reader; no counts leak existence. Tests T15/T18.
- Archived-project guard: mutations rejected on archived projects; list remains available. Test T16.
- Minimum usable statuses: not bypassable by admins; enforced in transaction. Tests T7/T11.
- Mass assignment / trusted fields: explicit DTO mapping; no `req.body` spread; `projectId`/`statusId` only from validated URL; `position` server-managed. Test T20.
- Key immutability: `key` not in update schema; ignored even if submitted. Test T6.
- Reorder integrity: full-list validation prevents partial/corrupt reorder. Test T9.
- Deletion safety: migration target validated; DB-level `Restrict` (F14) as backstop; tasks never orphaned. Tests T10/T12/T13.
- Query bounds: explicit `take: 50`; statuses per project capped at 50. Test T19.
- Response leakage: explicit DTOs exclude sensitive fields. Test T20.
- Concurrency: lazy-backfill race handled via unique constraint + re-read; reorder/create use transactions. Documented.
- Sensitive data in logs: existing Pino redaction remains; no token/password values logged.
- Rollout: additive-only migration; no existing data rewrite (lazy backfill handles legacy projects). Clients built before the new endpoints simply do not show the Workflow tab. Regenerate Prisma client before typecheck/build.

## Implementation sequence

1. Prisma schema: enum `WorkflowStatusCategory`, `ProjectWorkflowStatus` model, back-relation on `Project`, unique keys/indexes; generate and review migration SQL.
2. Apply migration to dev/test DBs (`db:deploy`, `db:migrate:test`); regenerate client (`db:generate`); verify `db:status`, `db:status:test`.
3. Zod schemas in new `apps/api/src/schemas/workflow-status.schemas.ts`.
4. Policy helpers in `apps/api/src/policies/workspace.policy.ts` (`isMinimumWorkflowStatusProtected`; `canManageWorkflowStatuses` alias).
5. Service `apps/api/src/services/workflow-status.service.ts` (list with lazy backfill, create, update, reorder, delete with migration contract, archived guard, minimum protection, status cap).
6. Extend `createProject` in `apps/api/src/services/project.service.ts` to seed the five default statuses in the same transaction.
7. Controller `apps/api/src/controllers/workflow-status.controller.ts` + route `apps/api/src/routes/workflow-statuses.routes.ts`; mount in `apps/api/src/routes/index.ts`.
8. Frontend types, API client, workflow tab on project detail page, status form, move buttons, board preview, query invalidation.
9. Backend + frontend tests.
10. Run checks, inspect final diff, report; no commit/push without user approval.

## Actual verification commands (repository)

- `pnpm test` (API + web)
- `pnpm --filter @taskforge/api exec vitest run tests/workflow-statuses.test.ts tests/projects.test.ts`
- `pnpm --filter @taskforge/web exec vitest run tests/workflow-statuses-panel.test.tsx tests/project-detail-page.test.tsx tests/project-api.test.ts`
- `pnpm typecheck` (or `pnpm --filter @taskforge/api typecheck` / `pnpm --filter @taskforge/web typecheck`)
- `pnpm lint`, `pnpm format:check`, `pnpm build`
- `pnpm db:status`, `pnpm db:status:test`
- Migration: `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, then `pnpm db:deploy`, `pnpm db:migrate:test`, `pnpm db:generate`
- Optional E2E: `pnpm test:e2e` (currently blocked locally by missing Playwright browser binaries)

## Known blockers/unverified items carried into implementation

- Playwright browser binaries are unavailable locally, so E2E cannot be run until installed.
- No test or code in this spec has been executed; all checks above are commands available in the repository, not results.
- Task-migration reassignment (`migrateToStatusId`) is a contract in this feature and is fully activated in Feature 14 alongside the `Task` model; F13 ships validation + the zero-task deletion path.
- Spec headers for Features 8–12 still say "Draft for review" despite approval; this spec follows the same convention.
- The lazy backfill assumes dev/test databases may contain projects without statuses; production databases created after this feature will always have statuses from creation.

---

Spec written; implementation requires explicit user approval via a later `/develop` request. STOP.