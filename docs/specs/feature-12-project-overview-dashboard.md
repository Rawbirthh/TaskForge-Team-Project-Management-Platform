# Feature 12 — Project overview dashboard

Spec status: Draft for review. No application code, migration, or package change is produced by this spec.

## Overview alignment

- Feature number/title: Feature 12 — Project overview dashboard.
- Dependencies: Feature 10, Feature 11.
  - Dependency status: **met**.
  - Evidence: Feature 10 committed as `39d12bf feat(project): add project CRUD and lifecycle management`; Feature 11 committed as `c1f14c3 feat(project): add project membership and visibility controls (Feature 11)` (working tree clean at spec time; `git log --oneline -5`). Specs exist at `docs/specs/feature-10-project-crud-and-lifecycle-management.md` and `docs/specs/feature-11-project-membership-and-visibility-controls.md`. `memory.md` records F10 and F11 as specced, implemented, and verified. Repository evidence: `apps/api/src/services/project.service.ts` (`getProject`, `projectSelect`, `ProjectAccessDto`), `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`, `canManageProjectAccess`, `canManageProjectMembersAccess`), `apps/api/prisma/schema.prisma` (`Project`, `ProjectMembership` models and indexes), `apps/web/src/pages/project-detail-page.tsx`, `apps/web/src/features/projects/project-api.ts`.
  - Note: `memory.md` previously recorded F11 as "uncommitted"; verification shows it is committed as `c1f14c3` and the working tree is clean. Treat the earlier "uncommitted" claim as stale.
- In scope honored: project name, description, lifecycle, target dates, member summary, primary actions allowed to the current user; task summary placeholders (no fabrication before underlying data); navigation to board, task list, activity, and project settings as those features become available; recently updated project information; useful empty states for a new project.
- Out of scope honored: full analytics/workload charts (Feature 34), task board implementation (Feature 17), task creation (Feature 14), workflow statuses (Feature 13), real-time updates (Feature 26), notifications (Feature 28), S3 attachments (Feature 21), activity feed (Feature 23).
- Overview acceptance criteria → test matrix:
  - "Authorized users see the correct project overview and actions" → T1, T2, T6, T7.
  - "Private project access follows Feature 11" → T3, T4, T5.
  - "Dashboard metrics are derived from persisted data and have documented definitions" → T8, T9, T10.
  - "Empty projects show useful next steps without fake data" → T11.
  - "Query behavior avoids N+1 and unbounded collection loads" → T12, T13.
- Overview test list (project scoping, role-aware actions, empty state, metric correctness when tasks exist, query bounds) → T1–T13.

## Goal

Provide a single, authorized, bounded project landing page (overview) that summarizes a project's identity, lifecycle, dates, access, and active member counts, and gives role-aware primary actions plus honest placeholders for capabilities that do not yet exist (tasks, board, activity, settings). It replaces ad-hoc multi-request assembly on the client with one server-aggregated, read-only endpoint.

## Non-goals

- Full analytics, workload charts, cycle-time/lead-time (Feature 34).
- Task board rendering or drag-and-drop (Features 17/18).
- Task creation/editing/archiving (Feature 14) and task metadata (Feature 15).
- Workflow status configuration (Feature 13).
- Real-time delivery (Features 25/26), notifications (Feature 28), file attachments (Feature 21).
- Project activity feed (Feature 23) and task activity history (Feature 22).
- Permanent project deletion or export (Feature 40).
- New Prisma models, migrations, environment variables, Socket.IO events, BullMQ jobs, or S3 objects.

## User flows

1. A user opens a project (from the project list or a deep link with `?workspaceId=`). The app resolves the workspace, calls the overview endpoint, and renders the overview card: name, key, description, lifecycle badge, visibility badge, access badge, start/target dates, created/updated timestamps, creator.
2. The overview shows a member summary (active counts by project role) and a "Members" action that expands/reuses the existing members panel for users with `canManageMembers`; read-only viewers see counts only.
3. The overview shows a task summary card. Because the Task model does not exist until Feature 14, it renders an explicit "Tasks are not available yet" empty state with zero counts and `available: false`. No fabricated metrics are shown.
4. Primary actions are shown only when `access` permits them: Edit project / lifecycle transitions (canManageProject), Manage members (canManageMembers), Restore (when archived and canManageProject). Archived projects show the read-only banner and the restore action.
5. Navigation placeholders for Board, Task list, Activity, and Settings are rendered as disabled, focusable controls with an accessible "not available yet" label. They are not links to non-existent routes. When those features ship, they become enabled links without changing the overview contract.
6. A new project with no activity beyond the creator shows a "Next steps" empty state: invite/add members, edit project details, and placeholders for upcoming task/workflow features. No fake counts or charts.

## Acceptance criteria

- Authorized users see the correct project overview and actions for their access level.
- Private project access follows Feature 11 (404 for unauthorized, including workspace guests without explicit membership).
- Dashboard metrics are derived from persisted data and have documented definitions; task metrics are explicitly marked unavailable rather than fabricated.
- Empty projects show useful next steps without fake data.
- Query behavior avoids N+1 and unbounded collection loads (single project row + bounded aggregations).
- Archived projects remain readable by authorized users and show the archived banner and restore action.
- The endpoint is read-only and does not mutate project state.

## Assumptions (non-blocking)

1. The overview is served by a dedicated read-only endpoint rather than overloading `GET .../projects/:projectId`, so the existing detail/edit flow and its tests remain unchanged.
2. "Member summary" counts active `ProjectMembership` rows grouped by `ProjectRole`, plus a removed-count. Workspace owners/admins who have override access without a membership row are not counted as project members (they are not `ProjectMembership` rows); the summary reports project members only. This is documented to avoid implying workspace admins are project members.
3. "Recently updated project information" reuses the existing `Project.updatedAt` (and `createdAt`/`createdBy`). No separate activity model is introduced (Feature 22/23).
4. Task summary is a stable placeholder shape with `available: false` until Feature 14 introduces the Task model; at that point the same endpoint is extended to compute real counts. This is a documented, intentional forward-compatible shape, not a fabricated metric.
5. Navigation placeholders for not-yet-shipped features are rendered client-side as disabled controls; no backend route is added for them.
6. No new database index is required: existing `@@index([projectId, status])` on `ProjectMembership` supports the grouped count; the single-project lookup uses the primary key and the workspace-scoped unique path already indexed.

## Unresolved questions

- None blocking. (Whether to count workspace admins in the member summary could be revisited when Feature 34 analytics land; current decision is "project members only", documented above.)

## API endpoints under `/api/v1`

Base path: `/api/v1/workspaces/:workspaceId/projects/:projectId`

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/overview` | Bearer access token (requireAuth) | Read-only project overview aggregation. |

Request: no body. Params validated by the existing `projectIdParamSchema` (`workspaceId`, `projectId`). No query parameters in v1 (kept bounded and simple; pagination is not needed because the endpoint returns aggregates, not collections).

Response `200`:

```json
{
  "data": {
    "overview": {
      "project": { /* ProjectDto, same as GET project */ },
      "access": { /* ProjectAccessDto */ },
      "memberSummary": {
        "activeTotal": 0,
        "byRole": { "MANAGER": 0, "CONTRIBUTOR": 0, "VIEWER": 0 },
        "removedTotal": 0
      },
      "taskSummary": {
        "available": false,
        "total": 0,
        "byStatus": {},
        "overdue": 0,
        "dueSoon": 0
      },
      "lastUpdatedAt": "2026-..."
    }
  }
}
```

Errors:
- `401 UNAUTHENTICATED` — missing/invalid access token.
- `404 PROJECT_NOT_FOUND` — unknown project, wrong workspace, or no read access (same policy as `getProject`; no existence leak).
- `400 VALIDATION_ERROR` — malformed params (handled by validation middleware, consistent shape).

No `403` is returned for read denial; it is collapsed to `404` to avoid leaking existence, matching `getProject`.

## Zod schemas

- Reuse `projectIdParamSchema` (params: `workspaceId`, `projectId`) — no new schema required.
- No body/query schema required.
- No environment changes.

## Authentication middleware, authorization, and trusted server-derived fields

- Route protected by the existing `requireAuth` middleware (same as all project routes).
- Actor identity derived from `req.auth.userId` only; never from params/body.
- Workspace membership verified via `getActiveMembership(workspaceId, actorUserId)` (existing).
- Project read access enforced via `canReadProjectAccess(workspaceRole, visibility, hasActiveMembership, isCreatorWithoutRow)` (Feature 11 policy), including the creator-fallback rule and the `REMOVED`-membership guard.
- `canManageProject` / `canManageMembers` computed with the existing helpers and returned in `access`; the frontend uses them for action gating, but the server remains authoritative for any future mutation.
- Trusted fields: `workspaceId`/`projectId` are validated params but authorization is re-derived from the membership/project rows; `actorUserId` from session. No client-supplied role/access flags are honored.
- Archived projects remain readable (no read block), consistent with `getProject`.

## Prisma models, relations, constraints, migration, deletion/retention

- No schema changes. Reuses `Project` and `ProjectMembership`.
- Existing constraints used: `ProjectMembership @@unique([projectId, userId])`, `@@index([projectId, status])`, `Project @@unique([workspaceId, key])`, `@@unique([workspaceId, name])`.
- No `deletedAt` added (lifecycle already modeled by `status`/`archivedAt`; AGENTS.md §6).
- No migration. No destructive operations.

## Query shape, selected fields, pagination, transactions, concurrency, scale risks

- Single project row fetched via the existing `getProjectRow`/`projectSelect` (explicit `select`, nested `createdBy` select) — no raw model serialization.
- Member summary computed with bounded aggregations:
  - `prisma.projectMembership.groupBy({ by: ['role'], where: { projectId, status: 'ACTIVE' }, _count: { _all: true } })`
  - `prisma.projectMembership.count({ where: { projectId, status: 'REMOVED' } })`
  - No `findMany` over members; no unbounded collection load.
- No N+1: project fetch includes `createdBy`; member counts are two aggregate queries. No per-row queries.
- No transaction required (read-only, single aggregate). No writes.
- Concurrency: read-only; no version/optimistic checks needed. Stale client state is corrected by refetch.
- Scale risks: `groupBy` over `project_memberships` is supported by `@@index([projectId, status])`. Project count is O(1) PK lookup. If project membership grows very large, aggregation remains DB-side. No in-memory filtering.
- Task summary is a constant placeholder (no query) until Feature 14; at that point it must use a bounded DB aggregation (e.g. `groupBy status`) and be added behind the same access check.

## Service decision

- Add `getProjectOverview(workspaceId, actorUserId, projectId)` to `apps/api/src/services/project.service.ts`. Rationale: the function performs multi-step authorization (workspace membership + project read policy + creator fallback) plus two aggregate queries and DTO mapping; keeping it in the service keeps the controller thin and matches the existing `getProject` pattern. It is reused by exactly one endpoint; no separate repository is introduced because the queries are short, use Prisma directly, and do not need focused optimization beyond the existing index. The controller remains HTTP-only (parse validated input, call service, shape `{ data: { overview } }`).

## React routes/pages/components, API client, server-state/cache, forms, types, states

- Route: keep `/app/projects/:projectId` as the project landing (overview). No new route in v1; the existing `ProjectDetailPage` is refactored to consume the overview endpoint for its summary section while retaining the edit form via the existing `getProject` (or `overview.project`).
  - Alternative considered: a separate `/app/projects/:projectId/overview` route. Rejected for v1 to avoid a redirect and duplicate page; the overview becomes the landing and sub-routes (board/tasks/activity/settings) are added by their own features.
- New/updated frontend pieces:
  - `apps/web/src/features/projects/project-overview-api.ts` (or extend `project-api.ts`) with `getProjectOverview(workspaceId, projectId)` returning `{ overview: ProjectOverview }`.
  - `apps/web/src/types/project.ts`: add `ProjectMemberSummary`, `ProjectTaskSummary`, `ProjectOverview` interfaces mirroring the DTO.
  - `apps/web/src/pages/project-detail-page.tsx` (or renamed `project-overview-page.tsx`): overview summary cards, member summary, task summary placeholder, primary actions, empty-state next steps, disabled navigation placeholders, loading/error/permission-denied states.
  - Reuse existing `ProjectAccessBadge`, `ProjectStatusBadge`, `ProjectVisibilityBadge`, `ProjectMembersPanel`.
- Server state: TanStack Query key `['project-overview', workspaceId, projectId]`; invalidate alongside `['project', ...]` and `['projects', ...]` after mutations (archive/restore/update/membership changes). No client-side duplication of server data.
- Forms: no new forms. Edit form continues to use `getProject`/`updateProject`. Member management continues to use the existing panel and invalidates overview + project + members queries.
- States: loading skeleton, error with retry, not-found/permission-denied (reuse `ErrorState`), empty project next steps, archived banner, disabled "not available yet" controls with `aria-disabled` and accessible labels.
- Accessibility: semantic headings, visible focus, disabled controls not removed from tab order? Prefer `aria-disabled="true"` on focusable elements with tooltip; or render as disabled buttons. Keyboard-accessible.

## Socket.IO / S3 / BullMQ

- None. Read-only aggregation; no events, no uploads, no jobs. Real-time refresh can be added by Feature 26 later (invalidate overview query on task/project events).

## Test matrix

Backend (Vitest + Supertest, real MySQL test DB):
- T1: overview returns project + access + memberSummary + taskSummary + lastUpdatedAt for an authorized member.
- T2: member summary counts match active memberships by role and removed count; project with only creator-manager returns `{ activeTotal: 1, byRole: { MANAGER: 1, ... }, removedTotal: 0 }`.
- T3: private project overview returns 404 for a non-member workspace member; 200 for creator/owner/admin.
- T4: workspace guest without explicit membership gets 404 on a private project overview.
- T5: cross-workspace/cross-project ID tampering returns 404 (no existence leak).
- T6: archived project overview is readable and returns `status: ARCHIVED`; access flags still computed.
- T7: role-aware actions: a viewer's `access.canManageProject`/`canManageMembers` are false; manager's are true.
- T8: taskSummary is `{ available: false, total: 0, byStatus: {}, overdue: 0, dueSoon: 0 }` (documented placeholder, not fabricated).
- T9: member summary uses DB aggregation (verified by query shape / no unbounded findMany) — asserted indirectly via correctness on a multi-member fixture.
- T10: removed member no longer has read access (404) after removal.
- T11: empty project (no description, no dates, only creator) renders valid overview with zero/empty aggregates and no null crashes.
- T12: query bound — endpoint makes a bounded number of queries (project + 2 aggregates); no per-row queries. (Asserted via correctness + code review; optional query-count instrumentation if test infra supports it.)
- T13: unauthenticated request returns 401.

Frontend (Vitest + Testing Library):
- F1: renders overview summary fields from the API response.
- F2: renders member summary counts.
- F3: renders task summary placeholder with "not available yet" copy.
- F4: shows primary actions only when access flags allow; archived banner + restore when archived.
- F5: shows empty-state next steps for a new project.
- F6: disabled navigation placeholders are present with accessible labels and not navigable.
- F7: loading and error states render with retry.
- F8: permission-denied/not-found state renders safely.

## Security/performance risks

- Risk: existence leak via 404 vs 403. Mitigation: collapse all read denials to 404, matching `getProject`.
- Risk: member details leak. Mitigation: endpoint returns counts only, never member identities/emails; member list remains behind `canManageMembers` via the existing panel.
- Risk: unbounded aggregation. Mitigation: `groupBy`/`count` with `projectId` filter and existing index; no `findMany`.
- Risk: stale client state after membership revocation. Mitigation: server re-checks access on every request; cached query invalidated on membership mutations; reconnect refetch later (Feature 26).
- Risk: fabricated metrics. Mitigation: `available: false` placeholder with zero counts and documented definition; no Task table queried.

## Rollout/compatibility notes

- Additive, read-only endpoint; no migration; no breaking change to existing project endpoints.
- Frontend continues to work if the overview endpoint is unavailable (can fall back to `getProject`); but implementation should use overview for the landing.
- Spec headers for Features 8–11 remain "Draft for review" despite approval; this spec follows the same header convention. Updating those headers is a documentation-only cleanup, out of scope here but noted.

## Implementation sequence (after approval)

1. Backend: add `getProjectOverview` to `project.service.ts`; add controller handler and route `GET /overview` in `projects.routes.ts`; wire validation reuse.
2. Backend tests: add `project-overview.test.ts` (or extend `projects.test.ts`) covering T1–T13.
3. Frontend: add types + API client function; refactor `ProjectDetailPage` (or new overview page) to consume overview; add member summary + task placeholder + empty state + disabled nav placeholders; invalidate queries on mutations.
4. Frontend tests: update `project-detail-page.test.tsx` for new states.
5. Run checks: `pnpm --filter @taskforge/api exec vitest run tests/project-overview.test.ts tests/projects.test.ts tests/project-membership.test.ts`; `pnpm --filter @taskforge/web exec vitest run`; `pnpm typecheck`; `pnpm lint`; `pnpm format:check`; `pnpm build`.

## Actual verification commands found in repository

- `pnpm --filter @taskforge/api exec vitest run tests/projects.test.ts`
- `pnpm --filter @taskforge/api exec vitest run tests/project-membership.test.ts`
- `pnpm test` (API + web)
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm db:status` / `pnpm db:status:test`
- No Playwright E2E locally (browser binaries unavailable); `pnpm test:e2e` not run in prior features.

## Completion note

This spec adds no application code. Implementation requires explicit user approval via `/develop`. STOP.