# Feature 11 — Project membership and visibility controls

Spec status: Draft for review. No application code, migration, or package change is produced by this spec.

## Overview alignment

- Feature number/title: Feature 11 — Project membership and visibility controls.
- Dependencies: Feature 8, Feature 10.
  - Dependency status: **met**.
  - Evidence: Feature 8 committed as `7e14d86 feat(workspace): add workspace memberships, invitations, roles, and permissions`; Feature 10 committed as `39d12bf feat(project): add project CRUD and lifecycle management` (working tree clean at spec time; `git log --oneline -5`). Specs exist at `docs/specs/feature-08-workspace-memberships-invitations-roles-and-permissions.md` and `docs/specs/feature-10-project-crud-and-lifecycle-management.md`. `memory.md` records F8 and F10 as specced, implemented, and verified. Transitive dependencies are also met: F10 depends on F7 (`74c0285`) and F9 (`d44dc62`), both committed. Repository evidence: `apps/api/prisma/schema.prisma` (`Project`, `WorkspaceMembership`), `apps/api/src/services/project.service.ts`, `apps/api/src/policies/workspace.policy.ts`, `apps/api/src/services/membership.service.ts`.
- In scope honored: project membership records for private access and explicit project role overrides; project-level roles `MANAGER`/`CONTRIBUTOR`/`VIEWER` with a documented permission matrix; add/remove/update project members; list project members; current user access level; workspace owner/admin override policy; guest restriction; membership changes enforced across project reads/writes (task/comment/attachment/activity/analytics/socket enforcement is specified as a contract for those features, which must call the access helpers defined here).
- Out of scope honored: external/anonymous project sharing, public read links, cross-workspace collaboration, workspace invitations (Feature 8), project CRUD itself (Feature 10), board/workflow/tasks (Features 13–19), comments/attachments/activity (Features 20–23), analytics (Features 12/34), Socket.IO events (Features 25–27), permanent deletion/export (Feature 40).
- Overview acceptance criteria → test matrix:
  - "Authorized managers can add/remove project members and assign allowed roles" → T14, T15, T16, T17, T18.
  - "Private project information is visible only to allowed members and approved workspace admins/owners" → T9, T10, T11, T12.
  - "Workspace guests cannot access projects they were not explicitly granted" → T13, T22.
  - "Project roles are enforced on API writes, not just hidden in the UI" → T4, T5, T6, T7, T15, T16.
  - "Revoked members lose access to project pages, tasks, attachments, activity, and relevant socket rooms" → T20, T21, T23.
  - Overview test list (role matrix, private/workspace visibility, cross-project access denial, non-member guessed-ID denial, guest boundaries, membership revocation, admin override policy) → T1–T23.
- Documented refinements of overview rules (must be implemented as written if approved):
  1. **Project roles (new enum):** `MANAGER`, `CONTRIBUTOR`, `VIEWER`. These are the only project-level roles in this feature; the overview's "such as" wording is resolved to this fixed set. Future features (tasks, comments, etc.) must map their actions to these three roles rather than inventing new ones.
  2. **Permission matrix (project level):**
     | Capability | Workspace OWNER/ADMIN | Project MANAGER | Project CONTRIBUTOR | Project VIEWER | Implicit workspace MEMBER (no row) | Workspace GUEST (no row) |
     |---|---|---|---|---|---|---|
     | Read project metadata | ✓ (override) | ✓ | ✓ | ✓ | ✓ only if `WORKSPACE` visibility | ✗ |
     | Manage project settings/visibility/lifecycle/archive/restore | ✓ (override) | ✓ (if workspace role ≠ GUEST) | ✗ | ✗ | ✗ | ✗ |
     | Manage project members (add/remove/change roles) | ✓ (override) | ✓ (if workspace role ≠ GUEST) | ✗ | ✗ | ✗ | ✗ |
     | Read project member list | ✓ | ✓ | ✓ | ✓ | ✓ only if `WORKSPACE` visibility | ✗ |
     | Create/edit tasks (future F14+) | ✓ | ✓ | ✓ | ✗ | ✓ only if `WORKSPACE` visibility | ✗ unless granted CONTRIBUTOR+ |
     | Comment (future F20+) | ✓ | ✓ | ✓ | ✓ (read + comment) | ✓ only if `WORKSPACE` visibility | ✗ unless granted VIEWER+ |
     The matrix is the single source of truth; task/comment features must not broaden it.
  3. **Workspace owner/admin override:** active workspace `OWNER`/`ADMIN` always read and manage every project in the workspace, including `PRIVATE` ones, and may manage their members. This is the approved override referenced by shared rule 2 and Feature 9; it is an explicit, tested policy rather than a silent bypass. It does **not** create a `ProjectMembership` row — the override is derived from the verified workspace membership on every request, so revoking workspace membership removes it immediately.
  4. **Guest access:** a workspace `GUEST` has **no** implicit access to any project, including `WORKSPACE`-visibility ones. A guest reaches a project only through an explicit, `ACTIVE` `ProjectMembership`. A guest may hold `VIEWER` or `CONTRIBUTOR` (for narrow task actions in future features) but never `MANAGER`; only a workspace `OWNER`/`ADMIN` may grant a guest a project role, and even then not `MANAGER`. This refines F10's temporary "all active members read `WORKSPACE` projects" rule for the guest case.
  5. **Implicit workspace-member access:** an active workspace `MEMBER` (non-guest) with no `ProjectMembership` row may read (and, in future features, contribute to) a `WORKSPACE`-visibility project. They may not manage project settings or members unless a `MANAGER` membership is granted. This keeps F10's workspace-visible behavior for members while adding explicit roles.
  6. **Grant ceiling:** a project `MANAGER` who is not a workspace `OWNER`/`ADMIN` may grant only `CONTRIBUTOR` or `VIEWER` (not `MANAGER`). Only workspace `OWNER`/`ADMIN` may grant `MANAGER`. This mirrors F8's inviter-role ceiling and prevents uncontrolled manager proliferation. Workspace `OWNER`/`ADMIN` may grant any role subject to the guest restriction in refinement 4.
  7. **Last-manager protection:** a project must retain at least one `ACTIVE` `MANAGER` unless the actor is a workspace `OWNER`/`ADMIN`. A `MANAGER` (non-admin) cannot remove or demote the last active manager; the request fails with `409 LAST_PROJECT_MANAGER_PROTECTED`. Workspace `OWNER`/`ADMIN` are exempt because they retain override management. This prevents project-level lockout while keeping admin recovery.
  8. **Creator bootstrap and legacy fallback:** on project creation, the server creates an `ACTIVE` `ProjectMembership` with role `MANAGER` for `createdByUserId` in the same transaction. Projects created before this feature (no membership row) grant their `createdByUserId` implicit `MANAGER` access **only while no `ProjectMembership` row exists for that user/project pair**; the first add/remove action for that pair persists a row, after which the row is authoritative. If a row with status `REMOVED` exists, the creator fallback is disabled (revocation wins). This avoids a data backfill migration while preserving revocation semantics.
  9. **Membership status:** `ProjectMembership` uses `ACTIVE`/`REMOVED` (no `INVITED`/`SUSPENDED` — project access is granted only to already-active workspace members). Removing sets `REMOVED` (idempotent; a second remove is a no-op). Re-adding an existing `REMOVED` row reactivates it with the new role. Hard deletion is not used, so historical membership rows remain auditable.
  10. **Workspace-membership gate:** an `ACTIVE` `ProjectMembership` alone is never sufficient. Every access check also requires an `ACTIVE` `WorkspaceMembership` for the same `(workspaceId, userId)`. Suspension/removal of the workspace membership therefore revokes project access immediately, even if the project row stays `ACTIVE`. When a workspace member is suspended or removed, the service also sets all of that user's `ProjectMembership` rows in the workspace's projects to `REMOVED` in the same transaction (cleanliness; access is already denied by the gate, but this keeps lists accurate). This refines F9's "member removal must revoke project memberships or make them ineffective."
  11. **Uniform 404 for project reads:** a non-readable project (wrong workspace, unknown project, unauthorized private project, guest without membership) returns `404 PROJECT_NOT_FOUND` with no distinguishing message, and list/count predicates exclude it. No totals or counts leak existence.
  12. **`getProject` access payload:** `GET /projects/:projectId` returns `{ data: { project, access } }` where `access` describes the actor's effective capabilities. `access` is request-scoped and must not be cached as if it were project data; frontend query keys for the project detail include the actor (user) implicitly via the authenticated session, and invalidation occurs on membership changes. List responses do **not** include per-row access (keeps list cache stable and small); the frontend derives list affordances from the selected workspace role plus a follow-up detail fetch where needed.
  13. **No new environment variables, Socket.IO events, S3 objects, or queue jobs** are introduced. Project membership is synchronous REST state. Future socket features must call `canReadProject`/`getProjectAccess` before joining a project room; this spec defines those helpers as the contract.
  14. **Visibility changes do not mutate membership:** changing a project's visibility (`WORKSPACE` ↔ `PRIVATE`) via the existing PATCH endpoint neither adds nor removes `ProjectMembership` rows. Access simply re-evaluates under the new visibility using the same rules.

## Goal

Add explicit, enforceable project-level access on top of Feature 10 so private projects are shared deliberately, workspace guests are restricted to explicitly granted projects, and project managers can administer their own project's members and settings — while workspace owners/admins retain an explicit, tested override. Replace F10's temporary creator/owner-admin-only visibility with a documented membership model that future task, comment, attachment, activity, analytics, and realtime features reuse for authorization.

## Non-goals

- Project creation itself, project CRUD fields, lifecycle, archive/restore (Feature 10).
- Task creation/editing, workflow statuses, board, drag-and-drop (Features 13–18).
- Comments, attachments, activity, watchers (Features 20–24).
- Project overview dashboard/analytics (Features 12, 34).
- Realtime delivery (Features 25–27); this spec only defines the access contract those features must call.
- Workspace invitations and workspace membership (Feature 8); project membership requires an existing active workspace member.
- External/anonymous sharing, public links, cross-workspace collaboration.
- Permanent deletion/export (Feature 40).

## User flows

1. **Grant access to a private project:** a project manager (or workspace owner/admin) opens a project's members page, selects an active workspace member, assigns `VIEWER`/`CONTRIBUTOR`/`MANAGER`, and the member immediately sees the project in their project list and can open it.
2. **Guest access:** a workspace guest is added to a specific project as `VIEWER`; they see only that project (not other `WORKSPACE` projects) and only the actions their role allows.
3. **Revoke access:** a manager removes a member; the member's next request returns `404 PROJECT_NOT_FOUND` and the project disappears from lists/counts.
4. **Workspace member suspended/removed:** all of their project memberships become ineffective (and are marked `REMOVED`), so they lose access to every project immediately without a token refresh.
5. **Self-service access check:** any authorized user opening a project sees only the actions their `access` payload permits; the server remains authoritative.
6. **Workspace admin override:** a workspace owner/admin opens any project (including private) and manages its members without being listed as a project member.

## Acceptance criteria

1. `ProjectMembership` rows are the source of truth for explicit project access; access also requires an active workspace membership (refinement 10).
2. Workspace `OWNER`/`ADMIN` read and manage every project in their workspace, including `PRIVATE` ones, and manage project members (refinement 3).
3. Workspace `MEMBER` (non-guest) reads `WORKSPACE` projects by default and reads/manages `PRIVATE` projects only when an `ACTIVE` membership grants it (refinements 5, 11).
4. Workspace `GUEST` reads/manages a project only through an `ACTIVE` `ProjectMembership`; never implicitly (refinement 4).
5. Authorized managers (workspace `OWNER`/`ADMIN` or project `MANAGER` with a non-guest workspace role) can add, remove, and change roles of project members, subject to the grant ceiling and last-manager protection (refinements 6, 7).
6. Adding a member requires the target to be an active workspace member of the same workspace; cross-workspace or inactive targets are rejected with `404`/`409` (refinement 10).
7. Removing or demoting the last active `MANAGER` by a non-admin manager is rejected with `409 LAST_PROJECT_MANAGER_PROTECTED` (refinement 7).
8. Revoking a project membership (or the underlying workspace membership) makes the next project read/write return `404 PROJECT_NOT_FOUND` and excludes the project from list/count/search predicates (refinements 10, 11).
9. Private projects are absent from list `items` and `total` for non-readers, including guests and non-member members (refinement 11).
10. `getProject` returns the actor's effective `access` payload; `access.canManageProject`/`canManageMembers` accurately reflect workspace role + project role + guest restrictions (refinement 12).
11. Project creation bootstraps a `MANAGER` membership for the creator in the same transaction (refinement 8).
12. No mass assignment: `projectId`, `userId` (target) handling, role, and status are validated; `workspaceId`, membership `id`, timestamps are server-derived (trusted fields list below).
13. All list endpoints are bounded (max 50) and scoped; no unbounded `findMany` (shared rule).

## Assumptions

- Project roles are exactly `MANAGER`/`CONTRIBUTOR`/`VIEWER` (overview says "such as"; fixed here as refinement 1). The overview does not enumerate project permissions beyond "manager, contributor, and viewer", so the capability matrix in refinement 2 is a documented refinement, not an overview invention.
- `CONTRIBUTOR` may create/edit tasks and `VIEWER` may comment in future features; those capabilities are declared here as the contract but enforced only when those features ship. F11 itself does not implement tasks/comments.
- Default project role on add: `CONTRIBUTOR` (a safe middle default; managers can change it). The overview does not specify a default; this is an assumption.
- Default page size 20, max 50 — identical to F10 `projectListQuerySchema` and F8 member lists.
- Project member list includes `email` for identification by managers; this is consistent with the workspace member list. If a stricter privacy policy is desired later, restrict to managers only (currently any reader can list members). This is a non-blocking assumption.
- `CONTRIBUTOR`/`VIEWER` guests are allowed for narrow future actions; guests can never be `MANAGER` (refinement 4).
- No `INVITED`/`SUSPENDED` status for project membership; project access is granted only to active workspace members (refinement 9).
- Workspace `OWNER`/`ADMIN` override is read+manage+member-management; it does not require a project membership row (refinement 3).
- Task/comment/socket features will call the access helpers defined here; F11 cannot itself enforce them because those features do not exist yet. This spec defines the helpers as the contract and adds integration points.

## Unresolved questions (non-blocking; do not implement without a decision)

- Whether a project `MANAGER` who is a workspace `MEMBER` should be allowed to grant `MANAGER` to another member (current plan: no — only workspace `OWNER`/`ADMIN` grant `MANAGER`; refinement 6). Revisit if project-level delegation is desired.
- Whether project member lists should be restricted to managers/admins only (current plan: any reader may list; assumption above).
- Whether suspended workspace members' project rows should be marked `REMOVED` immediately or only on removal (current plan: both suspension and removal mark them `REMOVED`; refinement 10).
- Whether to add a dedicated `GET /projects/:projectId/access` endpoint in addition to the embedded `access` payload (current plan: embedded only; refinement 12).
- Whether `WORKSPACE`-visibility projects should auto-grant `CONTRIBUTOR` (not just read) to implicit members (current plan: read now; contributor-level task actions are a future-feature decision but the matrix declares contributor as the implicit tier for members).

No blocking questions: the overview supplies enough product direction to design a safe slice with the documented refinements above.

## API endpoints (`/api/v1`)

All routes are nested under `/api/v1/workspaces/:workspaceId/projects` (and `.../projects/:projectId/members`) and require `requireAuth`. Every route re-resolves the actor's active workspace membership via `getActiveMembership(workspaceId, userId)` (404 if absent), then verifies `projectId` belongs to that workspace (404 otherwise), then enforces project access. Success envelope `{ data: ... }`; errors `{ error: { code, message, requestId, details? } }`.

### Project endpoints (existing, behavior refined)

| Method | Path | Status | Response `data` | Notes |
|---|---|---|---|---|
| POST | `/workspaces/:workspaceId/projects` | 201 | `{ project: ProjectDto, access: ProjectAccessDto }` | OWNER/ADMIN only (unchanged). Now also bootstraps a `MANAGER` membership for the creator in the same transaction. |
| GET | `/workspaces/:workspaceId/projects` | 200 | `{ items: ProjectDto[], page, limit, total }` | Visibility rules refined by role/membership (refinements 4, 5, 11). |
| GET | `/workspaces/:workspaceId/projects/:projectId` | 200 | `{ project: ProjectDto, access: ProjectAccessDto }` | 404 for wrong workspace, unknown project, or non-reader. `access` added. |
| PATCH | `/workspaces/:workspaceId/projects/:projectId` | 200 | `{ project: ProjectDto, access: ProjectAccessDto }` | OWNER/ADMIN or project `MANAGER` (non-guest). Visibility changes do not mutate memberships (refinement 14). |
| POST | `/workspaces/:workspaceId/projects/:projectId/archive` | 200 | `{ project: ProjectDto, access: ProjectAccessDto }` | OWNER/ADMIN or project `MANAGER` (non-guest). |
| POST | `/workspaces/:workspaceId/projects/:projectId/restore` | 200 | `{ project: ProjectDto, access: ProjectAccessDto }` | OWNER/ADMIN or project `MANAGER` (non-guest). |

### Project member endpoints (new)

| Method | Path | Status | Response `data` | Notes |
|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/projects/:projectId/members` | 200 | `{ items: ProjectMemberDto[], page, limit, total }` | Requires read access to the project. Bounded (max 50). |
| POST | `/workspaces/:workspaceId/projects/:projectId/members` | 201 | `{ member: ProjectMemberDto }` | Requires manage-members. Adds an active workspace member; 404 if target is not an active workspace member; 409 `PROJECT_MEMBER_EXISTS` if already active; 403 on grant-ceiling violation; 409 `LAST_PROJECT_MANAGER_PROTECTED` where applicable. |
| PATCH | `/workspaces/:workspaceId/projects/:projectId/members/:membershipId` | 200 | `{ member: ProjectMemberDto }` | Requires manage-members. Role change only (status is derived). Grant ceiling + last-manager protection apply. |
| DELETE | `/workspaces/:workspaceId/projects/:projectId/members/:membershipId` | 204 | (no body) | Requires manage-members. Sets `REMOVED` (idempotent). Last-manager protection applies for non-admin actors. |

Error codes (sanitized): existing codes plus `PROJECT_MEMBER_NOT_FOUND` 404, `PROJECT_MEMBER_EXISTS` 409, `PROJECT_MEMBER_NOT_WORKSPACE_MEMBER` 404 (or 409; use 404 to avoid enumeration), `LAST_PROJECT_MANAGER_PROTECTED` 409, `INVALID_PROJECT_ROLE_GRANT` 403. Reuse `FORBIDDEN` 403, `VALIDATION_ERROR` 400, `WORKSPACE_NOT_FOUND` 404, `PROJECT_NOT_FOUND` 404. No dedicated rate limiter; the global `/api/v1` limiter applies (project membership is not in the overview's abuse-prone set).

DTOs:

```ts
// apps/api/src/services/project.service.ts (extended)
export interface ProjectDto { /* unchanged from F10 */ }

export interface ProjectAccessDto {
  workspaceRole: 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';
  projectRole: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER' | null; // active membership role, if any
  canRead: boolean;
  canManageProject: boolean;   // settings/visibility/lifecycle/archive/restore
  canManageMembers: boolean;   // add/remove/change project roles
}

export interface ProjectMemberDto {
  id: string;                  // project membership id
  projectId: string;
  userId: string;
  role: 'MANAGER' | 'CONTRIBUTOR' | 'VIEWER';
  status: 'ACTIVE' | 'REMOVED';
  user: { id: string; displayName: string; email: string };
  createdAt: string;
  updatedAt: string;
}
```

`ProjectAccessDto.projectRole` is `null` when access derives from workspace override or implicit workspace-member read (no explicit membership row).

## Zod schemas

New file `apps/api/src/schemas/project-membership.schemas.ts` (or extend `project.schemas.ts`; prefer a new file to keep F10's schema stable). Used through the existing `validate({ params, query, body })` middleware.

```ts
export const projectMembershipParamSchema = z.object({
  workspaceId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  membershipId: z.string().min(1).max(64),
});

export const projectMembersListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(['ACTIVE', 'REMOVED']).optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export const addProjectMemberSchema = z.object({
  userId: z.string().min(1).max(64),
  role: z.enum(['MANAGER', 'CONTRIBUTOR', 'VIEWER']).default('CONTRIBUTOR'),
});

export const updateProjectMemberSchema = z.object({
  role: z.enum(['MANAGER', 'CONTRIBUTOR', 'VIEWER']),
});
```

- `projectIdParamSchema` (existing) is reused for routes without `membershipId`.
- `workspaceId` is validated (length bounds) but authorization is always re-checked via `getActiveMembership`.
- No new environment variables or external-payload schemas.

## Authentication and authorization

### Auth middleware

Unchanged from F10: `requireAuth` verifies the bearer JWT + session and sets `req.auth = { userId, sessionId }`. Roles, memberships, and permissions are read from MySQL on every request; never from JWT claims.

### Resource-level authorization

1. `getActiveMembership(workspaceId, req.auth.userId)` (existing) — 404 `WORKSPACE_NOT_FOUND` when no active workspace membership. This enforces tenant isolation and immediately reflects suspension/removal.
2. `getProjectRow(workspaceId, projectId)` (existing) — 404 `PROJECT_NOT_FOUND` when the project is not in the workspace. Guessed IDs, swapped URL params, and replayed requests cannot cross tenant boundaries.
3. New service helpers in `apps/api/src/services/project-membership.service.ts` (or added to `project.service.ts`):
   - `getActiveProjectMembership(projectId, userId)` → returns the `ACTIVE` row or `null` (does not throw; access policy decides).
   - `getProjectAccess(workspaceRole, project, actorUserId, projectMembership, isActiveWorkspaceMember)` → returns `ProjectAccessDto` with booleans computed per the matrix.
   - `assertCanManageMembers(access)` / `assertCanManageProject(access)` → throw `403 FORBIDDEN` when false.
   - `assertGrantAllowed(actorWorkspaceRole, actorProjectRole, targetWorkspaceRole, requestedRole)` → throw `403 INVALID_PROJECT_ROLE_GRANT` when the grant ceiling (refinement 6) or guest restriction (refinement 4) is violated.
   - `countActiveManagers(projectId)` for last-manager protection.
4. Access evaluation order on every project read:
   a. active workspace membership (else 404 `WORKSPACE_NOT_FOUND`);
   b. project exists in workspace (else 404 `PROJECT_NOT_FOUND`);
   c. `canRead` per matrix (else 404 `PROJECT_NOT_FOUND`, uniform);
   d. for writes, `canManageProject`/`canManageMembers` (else 403 `FORBIDDEN`).
   For guest/non-reader, read returns 404 (not 403) to avoid enumeration; manage failures return 403 because the actor already proved read access by reaching that step (consistent with F10).
5. Last-manager protection: when a non-admin manager attempts to remove or demote the last `ACTIVE` `MANAGER`, throw `409 LAST_PROJECT_MANAGER_PROTECTED`. Workspace `OWNER`/`ADMIN` are exempt. Count is taken inside the transaction.
6. Workspace-member gate: a target is eligible for project membership only if `getActiveMembership(workspaceId, targetUserId)` succeeds. Otherwise the add returns `404 PROJECT_MEMBER_NOT_WORKSPACE_MEMBER` (no enumeration of whether the user exists).
7. Suspension/removal cascade: when `updateMember` sets a workspace membership to `SUSPENDED` or `removeMember` sets it to `REMOVED`, the service also sets all `ProjectMembership` rows for that user within the workspace's projects to `REMOVED` in the same transaction. Access is already denied by the gate, but this keeps member lists accurate.

### Trusted server-derived fields

`workspaceId` from the validated URL param (authorization checked); `projectId` from the validated URL param (existence checked against workspace); `membershipId` from the validated URL param; `userId` (actor) from `req.auth.userId`; target `userId` from the validated body (but eligibility is re-checked against active workspace membership); `role` from validated body and grant-checked; `status` derived (`ACTIVE` on add/reactivate, `REMOVED` on delete); `createdAt`/`updatedAt` server-generated; `createdByUserId`/`id` never client-supplied. Unknown/extra keys are stripped by Zod and never spread into Prisma.

### Permission matrix (workspace × project)

See refinement 2. Summary for F11's own endpoints:

| Capability | OWNER | ADMIN | MEMBER | GUEST |
|---|---|---|---|---|
| Read `WORKSPACE` project (no membership) | ✓ | ✓ | ✓ | ✗ |
| Read `PRIVATE` project (no membership) | ✓ (override) | ✓ (override) | ✗ | ✗ |
| Read any project with `ACTIVE` membership | ✓ | ✓ | ✓ | ✓ |
| Manage project (settings/lifecycle) | ✓ | ✓ | only if `MANAGER` + non-guest | ✗ |
| Manage project members | ✓ | ✓ | only if `MANAGER` + non-guest | ✗ |
| Grant `MANAGER` role | ✓ | ✓ | ✗ | ✗ |
| Grant `CONTRIBUTOR`/`VIEWER` | ✓ | ✓ | ✓ (if `MANAGER`) | ✗ |
| List project members | ✓ | ✓ | readers (see assumption) | only if member |

### Mass-assignment protection

Controllers map only parsed fields into explicit service inputs; services build explicit Prisma `data` objects. `workspaceId`, `projectId`, `membershipId`, `status`, `createdAt`, `updatedAt`, and `id` are never accepted from a body. Archived-state guards (from F10) continue to apply to project mutations.

## Prisma models, relations, constraints, indexes

Add to `apps/api/prisma/schema.prisma` (alongside existing `Project`/`Workspace`/`User` models):

```prisma
enum ProjectRole {
  MANAGER
  CONTRIBUTOR
  VIEWER

  @@map("project_role")
}

enum ProjectMembershipStatus {
  ACTIVE
  REMOVED

  @@map("project_membership_status")
}

model ProjectMembership {
  id        String                   @id @default(cuid())
  projectId String                   @map("project_id")
  userId    String                   @map("user_id")
  role      ProjectRole              @default(CONTRIBUTOR)
  status    ProjectMembershipStatus  @default(ACTIVE)
  createdAt DateTime                 @default(now()) @map("created_at")
  updatedAt DateTime                 @updatedAt @map("updated_at")

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([projectId, userId])
  @@index([projectId, status])
  @@index([userId, status])
  @@map("project_memberships")
}
```

Back-relations to add:
- `Project.projectMemberships ProjectMembership[]`
- `User.projectMemberships ProjectMembership[]`

No changes to `Project` columns. `Workspace`/`User`/`WorkspaceMembership` unchanged.

- **Relations/deletion:** project cascade matches F10's workspace-owned project cascade (workspace → project → membership). User cascade removes memberships on account deletion; F6/F40 account-deletion flows must still handle authored projects explicitly (unchanged from F10). Workspace membership removal is handled by the gate + cascade in refinement 10 rather than by a DB cascade (project memberships are cleaned by the service transaction).
- **Indexes:** `(projectId, status)` serves member lists and active-manager counts; `(userId, status)` serves "projects I can access" filtering and revocation. The unique `(projectId, userId)` enforces one membership per user/project and supports reactivation. No speculative indexes.
- **Migration:** additive-only. New enums + one table + three indexes. No destructive change, no data rewrite required (creator fallback handles legacy rows; refinement 8). Generate SQL via `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, review, then apply with `db:deploy` + `db:migrate:test`, regenerate client with `db:generate`, verify `db:status` / `db:status:test`. Never edit applied migrations.
- **Retention:** no `deletedAt`; `REMOVED` status models revocation, matching the workspace-membership pattern and AGENTS.md §6 (soft-delete for durable business entities; membership rows are relationship rows where status is the lifecycle).

## Query shape, selected fields, pagination, transaction/concurrency concerns, scale risks

- Member list uses one `findMany({ where: { projectId, status? , user?: { OR: name/email contains } }, include: { user: { select: { id, displayName, email } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit })` and one `count({ where })` in `Promise.all`; no per-row queries. `limit` ≤ 50.
- Project list (`listProjects`) visibility predicate is rebuilt:
  - workspace `OWNER`/`ADMIN`: unchanged `where.workspaceId` (+ filters).
  - workspace `MEMBER`: `where.workspaceId` AND (`visibility = WORKSPACE` OR `id IN (active project memberships for actor)` OR `createdByUserId = actor` with no removed membership row).
  - workspace `GUEST`: `where.workspaceId` AND `id IN (active project memberships for actor)`.
  - The subquery for active memberships is a single `findMany` of `projectId` for the actor (bounded by their memberships) executed once per request, then passed as `projectId: { in: [...] }` (or omitted). No N+1.
  - The same `where` drives `count()`.
- `getProject` selects the project with `projectSelect` (unchanged) plus a separate `projectMembership.findFirst` for the actor; no nested include needed. `access` is computed in service.
- Add member: single transaction — (a) verify target active workspace membership; (b) check existing project membership row; (c) grant-ceiling + guest + last-manager checks; (d) upsert row to `ACTIVE` with role; (e) if creating a new project and bootstrapping creator, same transaction. `P2002` on the unique key is translated to `409 PROJECT_MEMBER_EXISTS` only when the row is `ACTIVE`; a `REMOVED` row is reactivated instead.
- Remove member: transaction — fetch row, last-manager protection check (non-admin), set `REMOVED`. Idempotent: a second remove returns success without changes.
- Role change: transaction — fetch row, grant-ceiling + last-manager checks, `update` role. Returns canonical row.
- Workspace suspension/removal cascade: extends the existing `updateMember`/`removeMember` transactions to also `updateMany` project memberships for that user in the workspace's projects to `REMOVED`. One extra bounded query per workspace-member mutation.
- Optimistic concurrency: no version field added (F10 deferred this to F18). Role/status changes are last-write-wins with transactional checks; acceptable at portfolio scale. Revisit if concurrent member administration becomes a measured problem.
- Scale risks: membership subquery per list request (mitigated: indexed `(userId, status)`, bounded by user's memberships); private-project enumeration (mitigated by uniform 404 + shared predicate); N+1 on member list (mitigated by nested select); stale access after revocation (mitigated by DB check on every request + workspace gate).

## Service/repository decision

- **Service — needed, extend existing:** `apps/api/src/services/project.service.ts` gains access-aware `listProjects`/`getProject`/`updateProject`/`archiveProject`/`restoreProject` and a new `ProjectAccessDto` mapper. A new `apps/api/src/services/project-membership.service.ts` owns member CRUD, grant-ceiling, last-manager protection, reactivation, and the workspace-suspension cascade. Justified by reused logic across four member endpoints and several nontrivial invariants; consistent with `membership.service.ts`.
- **Policy — extend existing:** add pure functions to `apps/api/src/policies/workspace.policy.ts` (or a new `project.policy.ts` if it grows beyond ~10 functions; start in `workspace.policy.ts` to match F10's decision and split only if it becomes unwieldy):
  - `canReadProject(workspaceRole, visibility, hasActiveMembership, isCreatorWithoutRow)`
  - `canManageProject(workspaceRole, projectRole, isCreatorWithoutRow)`
  - `canManageProjectMembers(workspaceRole, projectRole, isCreatorWithoutRow)`
  - `canGrantProjectRole(actorWorkspaceRole, actorProjectRole, targetWorkspaceRole, requestedRole)`
  - `isLastProjectManagerProtected(activeManagerCount, actorIsWorkspaceAdmin)`
  Pure functions keep the matrix testable without a database.
- **Repository — not needed:** queries are short, localized, and have no complex joins/aggregations beyond `count`; a repository interface/implementation would add ceremony without a demonstrated benefit (AGENTS.md §3). Revisit only if F34 introduces heavy aggregations.
- **Controller — thin:** extend `project.controller.ts` for the refined access payload and add `project-membership.controller.ts` for the four member endpoints; register via new `apps/api/src/routes/project-members.routes.ts` mounted at `/workspaces/:workspaceId/projects/:projectId/members` in `apps/api/src/routes/index.ts`.

## React routes/pages/components, API client, server-state/cache behavior, forms, shared types, loading/empty/error/accessibility states

- Routes: no new top-level routes. Project detail page gains a "Members" tab/section. Existing `/app/projects`, `/app/projects/new`, `/app/projects/:projectId` remain.
- New components under `apps/web/src/components/projects/`: `project-members-panel.tsx` (list + add + role change + remove), `project-access-badge.tsx` (current user's role). Reuse existing primitives (`Dialog`, `Select`, `Table`, `Badge`, `Skeleton`, `Toast`). No new component system.
- API client `apps/web/src/features/projects/project-membership-api.ts` with `listProjectMembers`, `addProjectMember`, `updateProjectMember`, `removeProjectMember`, mirroring `membership-api.ts` patterns.
- Shared types in `apps/web/src/types/project.ts`: add `ProjectRole`, `ProjectMembershipStatus`, `ProjectMemberDto`, `ProjectMemberListResponse`, `ProjectAccessDto`, `AddProjectMemberInput`, `UpdateProjectMemberInput`. Update `Project` response types to include `access`.
- Server state via TanStack Query:
  - Project detail: `['project', workspaceId, projectId]` returns `{ project, access }`.
  - Member list: `['project-members', workspaceId, projectId, { page, limit, status, q }]`.
  - Mutations (add/update/remove) invalidate both `project-members` and `project` keys on success (access may change for the actor if they manage themselves, though self-management is limited).
  - Workspace switch clears query cache (existing F8 convention); project membership data is user/session scoped.
- Forms: add-member dialog with a searchable select of active workspace members (reuse workspace member list query) and a role select; field-level errors from API `details`; pending/disabled submit with double-submit guard; success/error toasts.
- States: loading skeleton rows, empty state ("No project members yet" / "No members match"), error banner with retry, 403 permission-denied panel (hide manage controls for non-managers; server remains authoritative), 404 not-found panel with back link.
- Accessibility/responsive: semantic headings, table with column headers, keyboard-operable dialogs and menus, visible focus, card stacking on narrow widths, role badges with text (not color alone).

## Socket.IO events/auth/rooms/after-commit behavior

No new events are introduced in F11. This spec defines the access contract that future realtime features must call:

- Before joining any project-scoped room, the socket handler must verify an `ACTIVE` workspace membership and `canReadProject(...)` (including the workspace-member gate). Room names derived from `projectId` are untrusted input.
- Membership changes (add/remove/role change, workspace suspension/removal) must trigger removal from project rooms or a forced re-check on the next event; a connection-level auth check alone is insufficient.
- Events must not be delivered to users who fail `canReadProject` at emit time, even if they were members when they connected.

Implementation of these behaviors is Feature 25/26/27 scope; F11 ships only the helpers and documents the contract.

## S3 / BullMQ / Redis

Not needed. No file storage, background jobs, or queue infrastructure is introduced. Project membership is synchronous REST state. Future features (attachments, notifications) must apply the access helpers defined here.

## Test matrix

Backend integration tests (Supertest + real `taskforge_test` MariaDB, following `apps/api/tests/projects.test.ts` and `workspace-settings.test.ts`): file `apps/api/tests/project-membership.test.ts` (new) plus updates to `apps/api/tests/projects.test.ts` for refined visibility/access.

| ID | Case | Expected |
|---|---|---|
| T1 | Workspace OWNER reads a `PRIVATE` project they are not a member of | 200; `access.canManageProject === true`. |
| T2 | Workspace ADMIN reads/manages a `PRIVATE` project | 200; manage allowed. |
| T3 | Project `MANAGER` (workspace MEMBER) reads/manages their project | 200; `access.projectRole === 'MANAGER'`. |
| T4 | Project `MANAGER` edits project settings / archives / restores | 200. |
| T5 | Project `CONTRIBUTOR` reads project; attempts edit/archive | 200 read; 403 on manage. |
| T6 | Project `VIEWER` reads project; attempts edit and member management | 200 read; 403 on manage and member management. |
| T7 | Workspace `MEMBER` without membership reads `WORKSPACE` project | 200; `projectRole === null`; `canManageProject === false`. |
| T8 | Workspace `MEMBER` without membership reads `PRIVATE` project (guessed ID) | 404 `PROJECT_NOT_FOUND`. |
| T9 | Workspace `GUEST` with no membership lists projects | `items` excludes all projects; `total === 0` for that workspace's projects (no implicit access). |
| T10 | Workspace `GUEST` with `VIEWER` membership lists/reads that project only | 200 for that project; others 404. |
| T11 | Workspace `GUEST` without membership reads `WORKSPACE` project (guessed ID) | 404 `PROJECT_NOT_FOUND`. |
| T12 | Workspace `MEMBER` lists projects with `PRIVATE` rows present | Private rows absent unless an active membership exists; `total` matches. |
| T13 | Cross-project/cross-workspace guessed IDs (member list, add, update, remove) | 404 `PROJECT_NOT_FOUND` / `WORKSPACE_NOT_FOUND`; no data leak. |
| T14 | Authorized manager adds an active workspace member with each role | 201; row persisted; DTO exact. |
| T15 | Add a user who is not an active workspace member (removed/suspended/nonexistent) | 404 `PROJECT_MEMBER_NOT_WORKSPACE_MEMBER`. |
| T16 | Add a duplicate active member | 409 `PROJECT_MEMBER_EXISTS`; no duplicate row. |
| T17 | Reactivate a `REMOVED` membership via add | 201/200; row status becomes `ACTIVE` with new role; one row. |
| T18 | Grant-ceiling violations: non-admin `MANAGER` grants `MANAGER`; any manager grants a guest `MANAGER`; guest target granted `MANAGER` | 403 `INVALID_PROJECT_ROLE_GRANT`. |
| T19 | Last-manager protection: non-admin manager removes/demotes the last active manager | 409 `LAST_PROJECT_MANAGER_PROTECTED`. |
| T20 | Remove a member; subsequent read by that member | 204 then 404 `PROJECT_NOT_FOUND`; list excludes them. |
| T21 | Workspace member suspended/removed → project access revoked immediately | Next project request 404; project memberships marked `REMOVED`. |
| T22 | Guest boundaries: guest with `CONTRIBUTOR` membership performs allowed read; guest attempts member management | 200 read; 403 on manage-members. |
| T23 | `access` payload correctness for OWNER/ADMIN/MANAGER/CONTRIBUTOR/VIEWER/implicit member/guest | `canRead`/`canManageProject`/`canManageMembers` match the matrix. |
| T24 | Pagination/filter for member list (page/limit bounds, search by name/email, status filter, stable order) | Bounded to 50; correct items/total; invalid query 400. |
| T25 | Response DTO inspection (member list + access) | No password hashes, tokens, session fields, creator email beyond intended, or internal flags. |
| T26 | Unauthenticated on all new endpoints | 401 `UNAUTHENTICATED`. |

Frontend tests (Vitest + Testing Library, jsdom; new/updated files):
- `apps/web/tests/project-members-panel.test.tsx` (new): list renders items/empty/loading/error; add dialog validation and grant errors; role change and remove with confirmation; permission-aware hiding of manage controls.
- Update `apps/web/tests/project-detail-page.test.tsx`: access badge renders; members tab gated by `access.canManageMembers`.
- Update `apps/web/tests/project-api.test.ts`: new member endpoints + `access` field parsing.

E2E: a critical Playwright journey (`grant private project access → member sees project → revoke → member loses access`) may be added under `apps/web/e2e/`; not mandatory and currently blocked by missing browser binaries.

## Security/performance risks

- Tenant isolation: every member route resolves workspace membership + project-by-`(id, workspaceId)` + membership-by-`(id, projectId)`; list/count predicates include workspace + access scope. Tests T12/T13/T20.
- Private-project enumeration: uniform 404 for wrong workspace, unknown project, and non-reader; no totals/counts leak existence. Tests T8/T9/T10/T12.
- Workspace-member gate: project membership alone never grants access; suspended/removed workspace members are denied immediately (refinement 10). Test T21.
- Guest restriction: guests have no implicit access; guest `MANAGER` grants are impossible (refinement 4). Tests T9/T10/T11/T18/T22.
- Grant ceiling: non-admin managers cannot grant `MANAGER` (refinement 6). Test T18.
- Last-manager protection: prevents project lockout by non-admins (refinement 7). Test T19.
- Mass assignment / trusted fields: explicit DTO mapping; no `req.body` spread; `workspaceId`/`projectId`/`membershipId` only from validated URL; `status` server-derived. Test T25.
- Revocation immediacy: DB check on every request; no reliance on token expiry. Tests T20/T21.
- Visibility-change safety: changing visibility does not mutate memberships, so no accidental access grant/removal (refinement 14).
- Query bounds/N+1: limit ≤ 50, indexed filters/order, single membership subquery per list request, nested user select. Test T24.
- Response leakage: explicit DTOs exclude password hashes, tokens, session data, and internal flags. Test T25.
- Sensitive data in logs: existing Pino redaction remains; no token/password values logged.
- Rollout: additive-only migration; no existing data rewrite (creator fallback handles legacy projects). Clients built before the new endpoints simply do not show the Members tab. Regenerate Prisma client before typecheck/build. Workspace cascade deletion must be reviewed when F40 introduces controlled deletion (unchanged from F10).

## Implementation sequence

1. Prisma schema: enums `ProjectRole`/`ProjectMembershipStatus`, `ProjectMembership` model, back-relations on `Project`/`User`, unique key/indexes; generate and review migration SQL.
2. Apply migration to dev/test DBs (`db:deploy`, `db:migrate:test`); regenerate client (`db:generate`); verify `db:status`, `db:status:test`.
3. Zod schemas in new `apps/api/src/schemas/project-membership.schemas.ts`.
4. Policy helpers in `apps/api/src/policies/workspace.policy.ts` (or `project.policy.ts` if split).
5. Service `apps/api/src/services/project-membership.service.ts` (member CRUD, grant ceiling, last-manager protection, reactivation, workspace-suspension cascade) and access-aware updates to `apps/api/src/services/project.service.ts` (`listProjects`, `getProject`, `updateProject`, `archiveProject`, `restoreProject`, `createProject` bootstrap, `ProjectAccessDto`).
6. Update `apps/api/src/services/membership.service.ts` `updateMember`/`removeMember` to cascade project-membership removal (refinement 10).
7. Controller `apps/api/src/controllers/project-membership.controller.ts` + route `apps/api/src/routes/project-members.routes.ts`; mount in `apps/api/src/routes/index.ts`. Update `project.controller.ts` to include `access` in responses.
8. Frontend types, API client, project detail members tab, access badge, query invalidation.
9. Backend + frontend tests.
10. Run checks, inspect final diff, report; no commit/push without user approval.

## Actual verification commands (repository)

- `pnpm test` (API + web)
- `pnpm --filter @taskforge/api exec vitest run tests/project-membership.test.ts tests/projects.test.ts`
- `pnpm --filter @taskforge/web exec vitest run tests/project-members-panel.test.tsx tests/project-detail-page.test.tsx tests/project-api.test.ts`
- `pnpm typecheck` (or `pnpm --filter @taskforge/api typecheck` / `pnpm --filter @taskforge/web typecheck`)
- `pnpm lint`, `pnpm format:check`, `pnpm build`
- `pnpm db:status`, `pnpm db:status:test`
- Migration: `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`, then `pnpm db:deploy`, `pnpm db:migrate:test`, `pnpm db:generate`
- Optional E2E: `pnpm test:e2e` (currently blocked locally by missing Playwright browser binaries)

## Known blockers/unverified items carried into implementation

- Playwright browser binaries are unavailable locally, so E2E cannot be run until installed.
- No test or code in this spec has been executed; all checks above are commands available in the repository, not results.
- Spec headers for Features 8, 9, and 10 still say "Draft for review" despite approval; this spec follows the same convention. Updating those headers is a documentation-only cleanup that can be done separately.
- The `access` payload addition to `getProject`/list? (list unchanged) changes the frontend `Project` response type; frontend tests must be updated in the same change.

---

Spec written; implementation requires explicit user approval via a later `/develop` request. STOP.