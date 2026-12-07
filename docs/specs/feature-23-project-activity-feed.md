# Feature 23 - Project activity feed

## Overview alignment

- **Feature number / title:** Feature 23 - Project activity feed.
- **Roadmap phase:** Phase 4 - Collaboration and work history.
- **Product source:** `project-overview.md` `## Feature 23 - Project activity feed` (lines 986-1011), plus shared rules: account/workspace model (tenant boundary), workspace roles/project access separation (sections 1-3, 5), comments/files/notifications visibility (7), activity/audit history (9), and shared engineering rules (API/Prisma/frontend/tests).
- **Dependencies (all met, evidence):**
  - **F22 Task activity history and change tracking** - met. Shared `TaskActivity` model/migration `20261207010000_task_activity_history`, `task-activity.service.ts` (shared writer + task-scoped list DTO), task/comment/attachment services record events in same DB transaction where required, task activity API/UI exists. Evidence: commit `a329281` (`feat(activity): add task activity history timeline (Feature 22)`), `apps/api/prisma/schema.prisma` (`TaskActivity`, `TaskActivityEventType`), `apps/api/src/services/task-activity.service.ts`, `docs/specs/feature-22-task-activity-history-and-change-tracking.md`.
  - **F11 Project membership and visibility controls** - met. Project membership model/service/controller/routes, project read access resolution (`resolveProjectAccess`) enforces workspace membership + project visibility/membership/creator fallback/owner-admin override rules; opaque 404 for non-readers. Evidence: memory F11 committed `c1f14c3`, `apps/api/src/services/project-access.ts`, `apps/api/src/services/project-membership.service.ts`, `apps/api/prisma/schema.prisma` (`ProjectMembership`), `docs/specs/feature-11-project-membership-and-visibility-controls.md`.
- **Dependency check result:** no blocker. Architect Feature 23 only.

### In scope (honored)

- Aggregate approved project activity such as task creation/movement, assignment, comments, attachments, and project membership changes.
- Provide paginated feed with actor, action summary, task reference, and timestamp.
- Support basic filters by activity type and actor if query cost is acceptable.
- Link activity items to the corresponding task/project page.

### Out of scope (honored)

- Workspace-wide audit reporting, security event details, and real-time feed delivery (Feature 27).
- No notification fanout (F28/F30), no background jobs/Redis/Socket.IO, no S3 changes.
- No audit-log/admin security review UI (F39).
- No edit/delete of activity records.
- No new "second" activity system or separate project-activity table.

### Overview acceptance criteria mapped

| Overview acceptance criterion | Spec / test coverage |
|---|---|
| Project members see only authorized project activity. | `GET .../projects/:projectId/activity` requires auth + `resolveProjectAccess` (same project-read rule as task/project read). Query scoped by `workspaceId` + `projectId` after access resolves. Integration tests: non-member/private project denied (opaque 404), cross-workspace/cross-project ID mismatch denied, revoked/removed member cannot read. |
| Activity summaries accurately describe persisted events. | Feed reuses persisted `TaskActivity` rows written by existing F22 writers + new project-membership writers using the same shared service. DTO includes `eventType`, safe `metadata`, actor, timestamp, and task reference summary for task events. Web renders typed human-readable summaries from allowlisted metadata; no raw JSON dump. Tests assert known events appear with expected type/actor/task ref/metadata shape. |
| Feed pagination and filters are stable. | Bounded pagination (`page`, `limit` max 50, default 20), deterministic order `createdAt desc, id desc`. Optional allowlisted filters: `eventType` (enum) and `actorUserId` (workspace/project-visible actor id validated as string id; query still scoped to project). Tests cover page/limit bounds, ordering, filter combinations, empty result. |
| Removed members cannot retrieve restricted activity through direct API calls. | Every request resolves current project access from DB (no cached authz). Integration test removes project membership / deactivates workspace membership then asserts feed endpoint denied. |

### Documented rule refinements (must be written before implementation)

1. **Shared model extension for project-membership events:** F22 `TaskActivity.taskId` is currently non-nullable and all event types are task-scoped. F23 scope explicitly includes "project membership changes" but also requires "Reuse the shared activity model; do not create a second incompatible history system". The spec refines the model by making `taskId` nullable (`String?`) and adding project-scoped event types. Task-scoped events continue to require `taskId`; project-membership events set `taskId = null` and `projectId/workspaceId` non-null. This is a backward-compatible Prisma schema/migration change (relaxing nullability) with no data rewrite.
2. **Project-membership event set (minimal, explicit):** add `PROJECT_MEMBER_ADDED`, `PROJECT_MEMBER_ROLE_CHANGED`, `PROJECT_MEMBER_REMOVED` to `TaskActivityEventType`. These cover the in-scope "project membership changes" surfaced by F11. No workspace-level membership/invitation/ownership events are added (workspace audit territory / F39).
3. **Metadata for membership events is safe and minimal:** `{ targetUserId, targetDisplayName, role }` for add; `{ targetUserId, targetDisplayName, fromRole, toRole }` for role change; `{ targetUserId, targetDisplayName, role }` for remove. No email, no invitation token, no permissions payload. Display names are already visible to authorized project managers/members through project member UI; feed audience is the same authorized project-read audience.
4. **Feed audience/read rule:** project activity feed uses existing project read access (`resolveProjectAccess`) - same rule as project overview/task reads. This keeps visibility consistent and avoids a new permission concept. It means any authorized project reader (including VIEWER/guest-with-project-access per existing policy) can read the project feed; this matches "Project members see only authorized project activity" and F22's "Activity visibility follows current task/project authorization".
5. **No comment body / no sensitive payload duplication:** feed DTO returns stored safe metadata only. It does not join/load comment bodies, attachment object keys, presigned URLs, or raw request payloads. Attachment file name remains in existing task-attachment metadata (already accepted in F22 for authorized readers); feed does not add new file metadata.
6. **Filters are narrow and allowlisted:** only `eventType` (valid enum) and `actorUserId` (CUID/string id shape) are accepted. No free-text search, no date-range filter, no arbitrary metadata filter (keeps query bounded/index-friendly).
7. **Project membership activity write path:** project-membership mutations currently run as plain Prisma operations (not all wrapped in explicit `$transaction`). For F23, add activity writes in the same transaction as the membership mutation (or wrap the mutation+activity in one transaction) so "no misleading activity event" applies. This is a small service refactor, no API shape change.

## Goal

Provide a project-scoped, paginated, tenant-safe activity feed that reuses the shared TaskActivity history model so authorized project members can review recent team actions (task changes already recorded by F22 plus project membership changes) without creating a parallel history system.

## Non-goals

- No workspace-wide feed, no admin/security audit log, no realtime feed delivery.
- No notification creation, no email, no background jobs.
- No backfill of pre-F22 task history and no backfill of pre-F23 project-membership changes.
- No comment/reaction edit/delete events, no attachment download/init events.
- No new project-membership API endpoints.

## User flows

1. **Authorized project member opens project detail:** sees a Project Activity section/feed with newest events first, actor, summary, timestamp, and task link when applicable; can load next/previous pages.
2. **Authorized user filters feed:** selects an event type and/or actor filter (if provided by UI) and sees filtered, paginated results.
3. **Task event happens (existing F22 flows):** task create/update/move/archive/restore/comment/attachment-confirm/delete creates TaskActivity row as today; project feed shows it because it queries by project.
4. **Authorized manager changes project membership:** add/change role/remove member records a project-membership activity row in same transaction; project feed shows it.
5. **Unauthorized/revoked access:** non-member, revoked workspace member, or cross-workspace/project user gets denied (opaque 404 where project access is hidden) and no rows leak.

## Acceptance criteria

- [ ] `TaskActivity.taskId` is nullable in Prisma schema/migration; existing task-scoped rows remain valid.
- [ ] `TaskActivityEventType` includes project-membership event types; event metadata shapes are allowlisted and typed.
- [ ] Project membership add/role-change/remove writes activity in same DB transaction as the mutation.
- [ ] `GET /api/v1/workspaces/:workspaceId/projects/:projectId/activity` returns paginated feed for authorized project readers only.
- [ ] Feed query is scoped by `workspaceId` + `projectId`, ordered `createdAt desc, id desc`, bounded `limit <= 50`.
- [ ] Filters `eventType` and `actorUserId` are Zod-validated and allowlisted; invalid values return 400.
- [ ] Feed DTO includes actor, event type, safe metadata, timestamp, and task reference (`taskId`, `taskKey`, `taskTitle`) for task events; no comment body/object key/URL/token.
- [ ] Project detail page shows Project Activity feed with loading/empty/error/forbidden states and links task events to task detail.
- [ ] Cross-workspace/project access and removed-member access are denied by API tests.
- [ ] No Socket.IO/S3/queue/Redis dependencies added.

## Assumptions

- Project membership changes are the only non-task project events added in F23. Other project-level events (project settings/lifecycle) are not currently in the TaskActivity model; adding them would expand scope and require touching project service. F23 focuses on the overview's named examples and the existing task activity stream.
- Actor filter uses `actorUserId` (ID) as the query parameter; UI may present a simple actor selector from currently loaded feed rows / project members. This avoids a new search endpoint.
- The feed includes activity from archived tasks because activity is historical and project-scoped; task links may still resolve to task detail (existing task detail already handles archived tasks read). This matches "history remains available" intent.
- Project detail page will replace the "Activity (coming soon)" placeholder with a real Activity section/panel (same page) rather than adding a new route; this is the smallest UI slice.
- "Action summary" is rendered by the frontend from typed eventType + metadata (consistent with F22 task activity rendering) rather than storing a localized prose string in DB.

## Unresolved questions (non-blocking)

- None blocking. If product later wants project lifecycle/settings events (archive/restore/rename/visibility) in the same feed, add them as a follow-up spec that extends the same TaskActivity model/event enum.

## API endpoints

All endpoints under `/api/v1`, JSON responses `{ data: ... }`, errors `{ error: { code, message, requestId, details? } }`.

### GET `/workspaces/:workspaceId/projects/:projectId/activity`

- **Purpose:** Paginated project activity feed.
- **Auth:** `requireAuth` + `resolveProjectAccess(workspaceId, projectId, actorUserId)`. Non-reader/inaccessible project returns existing opaque 404 (`PROJECT_NOT_FOUND`) per `resolveProjectAccess`.
- **Params (Zod):** `workspaceId` string min 1, `projectId` string min 1 (new `projectActivityParamSchema` or reuse existing project param schema pattern).
- **Query (Zod):** `projectActivityListQuerySchema`
  - `page`: coerced int, min 1, max 1000, default 1
  - `limit`: coerced int, min 1, max 50, default 20
  - `eventType`: optional enum `z.nativeEnum(TaskActivityEventType)` (or Zod enum matching Prisma enum)
  - `actorUserId`: optional string min 1
- **Response 200:**
  ```json
  {
    "data": {
      "items": [
        {
          "id": "string",
          "projectId": "string",
          "taskId": "string|null",
          "eventType": "TASK_STATUS_CHANGED",
          "actor": { "id": "string", "displayName": "string" },
          "task": { "id": "string", "key": "TF-123", "title": "..." } | null,
          "metadata": { },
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
- **Errors:** 400 invalid query/params, 401 unauthenticated, 404 project not found/inaccessible.

No write endpoint. Activity creation remains internal service calls from existing domain mutations.

## Zod schemas

- `projectActivityParamSchema` (`apps/api/src/schemas/project-activity.schemas.ts`):
  - `workspaceId: z.string().min(1)`
  - `projectId: z.string().min(1)`
- `projectActivityListQuerySchema`:
  - `page`, `limit` as above
  - `eventType: z.nativeEnum(TaskActivityEventType).optional()`
  - `actorUserId: z.string().min(1).optional()`
- Reuse existing route param validation pattern (`validate({ params, query })`, `getValidated`).
- No request body. No env changes.

## Authentication / authorization / trust boundaries

- **Authentication:** existing `requireAuth` middleware; actor from `req.auth.userId` only.
- **Authorization:** `resolveProjectAccess(workspaceId, projectId, actorUserId)` before any feed query. This enforces active workspace membership + project read visibility/membership rules and returns opaque 404 for inaccessible projects.
- **No ID trust:** `workspaceId`, `projectId`, `actorUserId` filter come from route/query but are only used inside project-scoped DB query after access check. `actorUserId` filter does not grant access; it only narrows results.
- **Revocation:** access resolved per request from DB; revoked workspace/project access takes effect immediately.
- **Tenant isolation:** every query includes `workspaceId` and `projectId`; task reference joined by relation but row itself is project-scoped. No global activity lookup.
- **Sensitive data:** metadata is allowlisted by server-side writers; API returns stored metadata as-is (JSON) but only for authorized project readers. No comment body, no attachment object keys, no presigned URLs, no tokens/secrets.

## Prisma / MySQL / migration

### Schema changes

- `TaskActivity.taskId` becomes nullable:
  - `taskId String? @map("task_id")`
  - relation `task Task? @relation(fields: [taskId], references: [id], onDelete: Cascade)`
- Add enum values to `TaskActivityEventType`:
  - `PROJECT_MEMBER_ADDED`
  - `PROJECT_MEMBER_ROLE_CHANGED`
  - `PROJECT_MEMBER_REMOVED`
- Keep existing indexes:
  - `@@index([taskId, createdAt, id])` remains useful for task timeline.
  - `@@index([projectId, createdAt, id])` is the primary feed index.
  - `@@index([workspaceId, createdAt])` remains.
- Consider optional additive index for actor filter only if needed after review: `@@index([projectId, actorUserId, createdAt, id])`. Default: do not add unless query plan/perf review shows need; base query already bounded by project+order+limit.

### Migration

- Prisma migration: `20261207020000_project_activity_feed` (or next timestamp at implementation time).
- SQL shape (review before apply):
  - `ALTER TABLE \`task_activities\` MODIFY \`task_id\` VARCHAR(191) NULL;` (nullable relaxation; preserves existing data).
  - `ALTER TABLE \`task_activity_event_type\`` / Prisma enum migration for MySQL as generated - verify generated SQL; Prisma handles enum value additions.
  - No data backfill.
- Rollback/recovery: additive/relaxing change; rollback would require ensuring no null-taskId rows before making column non-null again. Document in migration notes.
- Apply commands: `pnpm --filter @taskforge/api exec prisma migrate deploy` (dev) and `pnpm --filter @taskforge/api db:migrate:test` (test).

## Query shape / pagination / performance

- List query:
  ```ts
  prisma.taskActivity.findMany({
    where: {
      workspaceId,
      projectId,
      ...(eventType ? { eventType } : {}),
      ...(actorUserId ? { actorUserId } : {}),
    },
    select: {
      id: true,
      projectId: true,
      taskId: true,
      eventType: true,
      metadata: true,
      createdAt: true,
      actor: { select: { id: true, displayName: true } },
      task: { select: { id: true, key: true, title: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * limit,
    take: limit,
  })
  ```
- Count query same `where` in `$transaction` (consistent with existing list patterns).
- Bounded by `limit <= 50`. No unbounded `findMany`.
- Task relation is nullable; select minimal fields only.
- Index support: `projectId, createdAt, id` supports primary feed path. Actor/eventType filters are secondary; acceptable for portfolio scale. If slow, add composite index in follow-up migration after evidence.

## Service / repository decision

- **Service: extend existing `task-activity.service.ts`** (yes). Reason: F22 already established a shared activity-writing service (`recordTaskActivity/recordTaskActivities`) and task list DTO mapping; F23 adds project-feed listing and project-membership event recording. Keeping both in the same service preserves "one shared activity-writing approach" and avoids duplicate DTO mapping.
  - Add `listProjectActivity(workspaceId, projectId, actorUserId, query)`.
  - Add/extend typed metadata unions for membership events.
  - Keep `recordTaskActivity` generic but enforce taskId presence for task event types in TypeScript input (discriminated input or runtime guard) to prevent invalid rows.
- **Repository/query helper: no new repository layer.** Reason: single Prisma query with small where/select shape; no reuse beyond this service. A repository would add ceremony without benefit.
- **Project-membership service (small change):** wrap add/role-change/remove mutations in Prisma transaction and call `recordTaskActivity` with project-membership event metadata. This is the minimum change to satisfy "project membership changes" in scope and transaction consistency.

## Frontend

- **Route/page:** reuse existing project detail page (`apps/web/src/pages/project-detail-page.tsx`) and replace "Activity (coming soon)" / placeholder text with a `ProjectActivityFeed` section.
- **Components:**
  - `apps/web/src/components/projects/project-activity-feed.tsx` (new) - paginated feed list, filters, loading/empty/error states.
  - Optionally small `project-activity-utils.ts` for event labels/summaries (pure functions) to keep component readable.
- **API client:** `apps/web/src/features/projects/project-activity-api.ts`
  - `listProjectActivity(workspaceId, projectId, { page, limit, eventType, actorUserId })`.
- **Types:** `apps/web/src/types/project-activity.ts` (or extend task-activity types). Include `ProjectActivityItem` with nullable `task` ref and nullable `taskId`.
- **Server state:** TanStack Query key like `['workspaces', workspaceId, 'projects', projectId, 'activity', query]`. `keepPreviousData`/placeholder behavior optional; page navigation resets/maintains predictably.
- **UI states:** loading skeleton/spinner, empty ("No activity yet"), error with retry, access denied/error surfaced via existing API error handling. Pagination controls (Prev/Next) consistent with task activity.
- **Links:** task event rows link to `/app/projects/${projectId}/tasks/${taskId}?workspaceId=...` (existing task detail route pattern). Membership events have no task link; may link to project detail/members section anchor if present, otherwise no link.
- **Filters UI (minimal):** event type select (`All` + enum options) and actor select/input only if cheap from loaded data; minimum acceptable is event type filter + clear. Actor filter can be a simple select populated from project members (already loaded on project detail page) to avoid new endpoint.
- **Accessibility:** semantic list, buttons/links keyboard accessible, filter controls labeled, loading/error announced politely where consistent with existing patterns.

## Socket.IO / realtime

- None for F23. Out of scope per overview. No Socket.IO rooms/events.

## S3 / BullMQ / Redis

- None. No file storage or background jobs.

## Security / privacy / performance risks

- **Tenant isolation:** must scope by workspaceId+projectId after `resolveProjectAccess`; tests must include cross-workspace and removed-member cases.
- **IDOR:** direct feed endpoint with guessed project/task IDs must not leak existence beyond existing 404 behavior.
- **Metadata leak:** do not add comment bodies, attachment keys/URLs, tokens, emails. Membership metadata limited to target user id/display name/role.
- **Mass assignment:** no write endpoint; internal writers map explicit fields only.
- **Unbounded query:** max limit 50, indexed order.
- **N+1:** single query with `select` + relation selects for actor/task.
- **Migration risk:** nullable relaxation is safe; enum addition must be checked in generated MySQL migration.
- **Stale access:** per-request DB access check handles revocation.

## Test matrix

### API integration (real MySQL, Vitest + Supertest)

| Case | Expected |
|---|---|
| Happy path: project with mixed task activity returns feed | 200, items ordered newest-first, includes actor/task ref/metadata/timestamp |
| Task-created/status/assignment/comment/attachment events appear in project feed | Correct eventType and task reference; metadata safe |
| Project member added records activity | Membership add creates `PROJECT_MEMBER_ADDED` row in same tx; feed returns it with null taskId |
| Project member role changed records activity | `PROJECT_MEMBER_ROLE_CHANGED` with from/to role |
| Project member removed records activity | `PROJECT_MEMBER_REMOVED` |
| Pagination | `page/limit` respected, `total/totalPages` correct, max limit enforced |
| Filter by eventType | Only matching type returned |
| Filter by actorUserId | Only matching actor returned |
| Invalid query (bad page/limit/eventType) | 400 validation |
| Unauthenticated | 401 |
| Non-member cannot read private project feed | 404/403 per existing access (opaque 404) |
| Cross-workspace/project mismatch | 404/no leak |
| Removed member cannot read after revocation | denied |
| Transaction consistency (membership mutation failure path if feasible) | no orphan activity row |

### Web unit/component tests (Vitest + RTL where configured)

| Case | Expected |
|---|---|
| Feed renders items and summaries | actor, action text, timestamp, task link visible |
| Loading/empty/error states | correct UI |
| Pagination controls | request next page / disable at bounds |
| Filter change updates query params/state | refetch with filter |
| Membership event without task | renders without task link, no crash |

### Manual verification

- Open project detail as authorized member: activity feed loads.
- Create/update/move/archive task, add comment, confirm attachment: feed shows new events after refresh/query invalidation.
- Add/change/remove project member: feed shows membership events.
- Unauthorized user/direct API call cannot access another project's feed.

## Implementation sequence

1. **Prisma/schema/migration:** make `TaskActivity.taskId` nullable; add membership event enum values; generate migration; inspect SQL; apply dev/test.
2. **Shared activity service:** extend metadata/input union for project-membership events; add `listProjectActivity`; keep task list behavior unchanged.
3. **Project membership service:** wrap mutations in transactions and record membership activity events.
4. **API schema/controller/route:** add project-activity Zod schemas, controller, route under projects router (`GET /:projectId/activity`).
5. **Web API/types/UI:** add project-activity API/type; create feed component; integrate into project detail page replacing placeholder.
6. **Tests:** API integration tests for feed authz/pagination/filters/membership events; update/extend web tests as practical.
7. **Verification:** run targeted tests/typecheck/lint/build; report exact outcomes.

## Verification commands (actual repo)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api db:deploy` (after migration SQL is ready)
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/project-activity.test.ts`
- `pnpm --filter @taskforge/api exec vitest run tests/task-activity.test.ts tests/project-membership.test.ts`
- `pnpm --filter @taskforge/web test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

## Risks / rollout notes

- **Enum migration on MySQL/Prisma:** verify generated SQL adds enum values safely; avoid manual enum table drift.
- **Nullable taskId:** existing code that assumes `taskId` non-null must be updated (DTO/types/selects). TypeScript will surface most spots.
- **Project membership write path:** adding transactions is low risk but touches F11 service; keep mutation semantics identical.
- **No backfill:** pre-F23 membership changes will not appear; acceptable per assumption.
- **Feed volume:** bounded pagination + existing project/time index is enough for portfolio scale; no pre-aggregation.

## Implementation readiness

- Safe to implement after explicit approval. No blocking product questions identified.
- Feature 24+ remains out of scope until separately specified/approved.
