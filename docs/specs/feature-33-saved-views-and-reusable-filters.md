# Feature 33 — Saved views and reusable filters

## 1. Overview alignment

- **Feature number / title:** Feature 33 — Saved views and reusable filters (Phase 6 — Productivity and insights).
- **Product source:** `project-overview.md` Feature 33 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 16 and 31. Features 32/34 consulted only to avoid scope collision (My Work dashboard/analytics are out of scope).
- **Roadmap position:** Phase 6 feature after workspace-wide search (F31, committed `1355280`) and personal My Work (F32, committed in git as `79250f3` per repo evidence) and before analytics (F34).
- **Dependency status (evidence):**
  - **Feature 16 — Task list view, filters, sorting, and pagination:** SATISFIED. `memory.md` records F16 implemented+verified (`99739cf`). Repo evidence: `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks` (`apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts` `list`), Zod allowlisted query `taskListQuerySchema` (`apps/api/src/schemas/task.schemas.ts`) with bounded `page/limit<=50`, allowlisted sort/direction, single-value filters (`q,statusId,assigneeId,priority,labelId,due,archived`), service `listTasks` (`apps/api/src/services/task.service.ts`) enforcing project access + metadata/query shaping; URL-driven UI (`apps/web/src/pages/task-list-page.tsx`, `apps/web/src/features/projects/task-list-params.ts`, `apps/web/src/components/tasks/task-list-filters.tsx`).
  - **Feature 31 — Workspace-wide search and advanced filtering:** SATISFIED. `memory.md` records F31 implemented+committed (`1355280`). Repo evidence: workspace-scoped search endpoints (`apps/api/src/routes/search.routes.ts` -> `GET /api/v1/workspaces/:workspaceId/search`, `/projects`, `/tasks`), Zod allowlisted schemas (`apps/api/src/schemas/search.schemas.ts`) with bounded limits, query/filter validation, project-scoped statusId/labelId constraints, and access-safe service (`apps/api/src/services/search.service.ts`, `buildAccessibleProjectsWhere` reuse). Web search page (`apps/web/src/pages/search-page.tsx`, `apps/web/src/features/search/search-api.ts`, `apps/web/src/types/search.ts`) uses URL-backed filters.
- **Repo baseline evidence:** `docs/architecture/baseline.md` exists (F1 artifact). Stack/commands verified from root/apps package scripts (`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`; API/web `vitest run`, TS typecheck/build).
- **Dependency check result:** no blocker. F16 and F31 are satisfied by memory + repository evidence.

### In scope (this feature, per overview)
- Save a named view with validated filter/sort configuration.
- Edit, duplicate, reorder, and delete the user's saved views.
- Support personal views initially; shared workspace views may be included only with a clearly defined permission model.
- Re-run the saved filter against current data and current access rules.
- Display a view selector in task list/search interfaces.

### Out of scope (per overview)
- Full custom report builder, arbitrary SQL filters, and cross-workspace sharing.

### Deferred by roadmap / not added here
- Shared/team/workspace-public saved views (needs separate permission model/spec approval before implementation).
- Project analytics/team workload (Feature 34) and any saved analytics views.
- Saved views for My Work, board, notifications, admin audit, or arbitrary pages beyond task list/search.
- Arbitrary SQL/JSON query language, user-defined operators, formula fields, or cross-resource joins.
- Bulk actions, export from saved view, background refresh/subscriptions for views.
- New Socket.IO events, S3 usage, BullMQ jobs, or Redis changes.

### Overview-rule refinements (documented before implementation)

1. **Personal views only (v1):** F33 implements personal saved views owned by the authenticated user and scoped to one workspace. Shared workspace views are explicitly deferred because the overview requires "a clearly defined permission model" before inclusion; adding sharing now would invent role/ACL rules not present in F33. The schema leaves room for future sharing (`visibility`/owner model) only as a follow-up spec decision, not implemented behavior.
2. **Supported surfaces (task list/search interfaces):** v1 supports exactly two allowlisted surfaces that already exist: `TASK_LIST` (project task list, F16) and `WORKSPACE_SEARCH` (workspace search, F31). My Work is not included because F32 owns that surface and its filter contract differs; adding it would widen scope. Board is not included because F17/F18 board has a narrower filter contract and drag-order semantics.
3. **Execution model = stored config + existing authorized endpoints:** "Re-run the saved filter..." is satisfied by loading the saved view config, validating it client-side against the same allowlists, applying it to URL/query state, and executing the existing authorized list/search API endpoints. No server-side dynamic SQL and no new "execute view" endpoint are added. This guarantees current access rules/data are enforced by existing F11/F16/F31 server paths.
4. **Config schema is allowlisted and versioned:** saved config is a strict JSON object (`schemaVersion: 1`) whose fields are an allowlisted subset of existing F16/F31 query contracts. Unknown keys are rejected on write and ignored/stripped only by explicit client migration code if ever needed; server never stores unknown fields. No raw SQL, Prisma where fragments, operator trees, or arbitrary field names.
5. **Project-bound task-list views:** a `TASK_LIST` saved view stores `projectId` plus F16 filter/sort fields. Opening it navigates to the existing task list route for that project and applies filters. If the project is inaccessible/deleted after save, the existing project/task-list endpoint returns its normal not-found/forbidden-safe behavior; the saved view itself remains owned by the user but may be unusable until deleted/edited. This preserves "saved view cannot grant access".
6. **Workspace-search views:** a `WORKSPACE_SEARCH` view stores only workspace-search allowlisted filters (including optional `projectId` filter as data). On re-run, inaccessible project/status/label IDs naturally produce empty/no-match results through existing search authorization/filter validation; server does not leak resource existence.
7. **Name and limits:** view name is trimmed, 1..60 chars, unique per user+workspace+surface (case-insensitive by normalized compare in app logic; DB uniqueness uses a stored normalized name column) to prevent confusing duplicates. Max 50 saved views per user per workspace per surface (enforced in service transaction) to bound list queries/storage abuse.
8. **Reorder semantics:** reorder uses integer `position` (gap/append strategy) scoped to user+workspace+surface. Reorder endpoint accepts a full ordered ID list for the surface to keep concurrency simple and deterministic; partial reorder is rejected.
9. **Duplicate semantics:** duplicate creates a new personal view in same workspace/surface with copied validated config, name `"<name> (copy)"` (or incremented suffix within length limit), and next position.
10. **No sensitive data in configs:** configs may contain only filter/sort identifiers already used in URLs (projectId/statusId/labelId/assigneeId/keywords/primitives). No secrets, tokens, emails, file URLs, or free-form SQL.

## 2. Goal / non-goals

### Goal
- Let an authenticated workspace member save, manage, and re-apply their own frequent task-list/search filters safely.
- Keep saved-view ownership and execution authorization server-enforced and tenant-safe.
- Reuse existing validated F16/F31 filter contracts and existing query endpoints/UI patterns.

### Non-goals
- No shared/public/team views or permission delegation.
- No server-side query builder/execution engine.
- No new search/list filter capabilities beyond what F16/F31 already support.
- No saved views outside task list and workspace search.
- No notifications/realtime activity/audit events for saved-view CRUD.

## 3. User flows

1. **Save current task-list filters:** user is on project task list with filters applied; clicks "Save view", enters name; client submits surface=`TASK_LIST`, projectId, validated config snapshot. Server validates membership/ownership, config allowlist, limits, and stores view. View appears in selector.
2. **Apply saved task-list view:** user selects view from selector on task list page (or a workspace-level saved-views entry point). Client loads view config, validates it, navigates to `/app/projects/:projectId/tasks?...` with encoded filters/sort/page reset to 1. Existing task-list query runs under current auth.
3. **Save/apply workspace-search view:** user on `/app/search` with filters applied saves a `WORKSPACE_SEARCH` view. Applying it restores URL-backed filters and triggers existing search query (only when query/filter validity rules pass).
4. **Manage views:** user renames, duplicates, reorders, or deletes own views from a small "Saved views" manager (dialog/panel) on each supported surface. Actions update only own records.
5. **Stale/inaccessible references:** saved view references a project/status/label/assignee no longer accessible. Re-running returns authorized empty/normal API results; UI shows existing empty/no-match/not-found states and allows editing/deleting the saved view.
6. **No access:** unauthenticated user redirected by existing auth guard. User without active workspace membership gets 404-style workspace access denial. Another user's view ID is not readable/mutable.

## 4. Acceptance criteria

- AC-1: Authenticated active workspace member can create/list/get/update/duplicate/reorder/delete only their own personal saved views in that workspace.
- AC-2: Saved view create/update rejects missing/invalid name, unsupported surface, malformed config, unknown config keys, invalid enum/sort/filter values, and invalid project-bound config.
- AC-3: Task-list saved view stores only allowlisted F16 filter/sort fields plus required `projectId`; applying it reproduces the same URL/query state and results as manually setting those filters.
- AC-4: Workspace-search saved view stores only allowlisted F31 filter fields; applying it reproduces the same URL/query state and results as manually setting those filters.
- AC-5: Re-running/applied views never return resources outside current workspace/project access; inaccessible referenced IDs do not leak existence.
- AC-6: User cannot read/update/delete/reorder another user's saved view by ID (404/ownership denial; no existence leak across users).
- AC-7: Personal view list is paginated/bounded and ordered deterministically by `position asc, createdAt asc`.
- AC-8: Duplicate creates a new owned view with copied validated config and distinct name/ID.
- AC-9: Frontend shows view selector + save/manage actions on task list and search pages, with loading/empty/error/validation states and keyboard-accessible controls.
- AC-10: No schema migration stores secrets/raw SQL; config is strict JSON allowlist.

## 5. Assumptions / unresolved questions

### Assumptions (safe defaults)
- **A1:** Personal views only in F33; no shared views.
- **A2:** Surfaces are `TASK_LIST` and `WORKSPACE_SEARCH` only.
- **A3:** Max 50 views per user per workspace per surface; list endpoint default limit 20 max 50.
- **A4:** Name max 60 chars after trim; empty/whitespace-only invalid.
- **A5:** Duplicate name conflicts return 409 `SAVED_VIEW_NAME_CONFLICT`.
- **A6:** Reorder is full-surface ordered ID list for current user; missing/extra/foreign IDs => 400.
- **A7:** `TASK_LIST` config includes `projectId` and only F16 fields (`q,statusId,assigneeId,priority,labelId,due,archived,sort,direction`); `page` is not stored (always reopen at page 1).
- **A8:** `WORKSPACE_SEARCH` config stores F31 filters/sorts but not page numbers (`projectPage/taskPage` reset to 1 on apply).
- **A9:** For `WORKSPACE_SEARCH` config, `projectId` is optional filter data; server validates format but cannot fully prove access at save time without making save depend on mutable project state. Save is allowed for well-formed IDs; execution remains access-safe via existing search endpoints.
- **A10:** No new audit log / activity / notification events for CRUD in F33.

### Questions that would block safe implementation (needs confirmation before `/develop`)
- **Q1 (blocking for schema scope):** Confirm v1 is **personal-only** and excludes shared workspace views. (Recommended default: yes, personal-only.)
- **Q2 (blocking for UI/API surface):** Confirm supported surfaces are **project task list + workspace search only** (not My Work/board). (Recommended default: yes.)
- **Q3 (blocking for data model):** Confirm storing `projectId` inside `TASK_LIST` saved-view config is acceptable even though project access may change later (apply will safely fail/empty through existing auth). Alternative is saving only workspace-global task views, which does not fit existing project-scoped task-list route.

If answers are not provided, implementation should proceed only with A1-A3/Q1-Q3 defaults after explicit user approval of this spec.
## 6. API contract

All endpoints require `requireAuth`, are workspace-scoped under `/api/v1`, and return `{ data: ... }` success envelopes / existing error envelope. Actor comes only from `req.auth.userId`; workspace membership is verified from DB.

### 6.1 List saved views
- **Method/path:** `GET /workspaces/:workspaceId/saved-views`
- **Query (Zod):**
  - `surface` (required): `TASK_LIST | WORKSPACE_SEARCH`
  - `page` int min 1 default 1
  - `limit` int min 1 max 50 default 20
- **AuthZ:** active workspace member (`getActiveMembership`); caller sees only own rows (`ownerUserId = actorUserId`).
- **Response 200:**
  ```json
  { "data": { "items": [SavedViewSummary...], "page": 1, "limit": 20, "total": 0 } }
  ```
- **Errors:** 400 validation, 401 unauthenticated, 404 workspace not found/membership denied by existing policy.

### 6.2 Create saved view
- **Method/path:** `POST /workspaces/:workspaceId/saved-views`
- **Body (Zod):**
  - `name`: string trim 1..60
  - `surface`: `TASK_LIST | WORKSPACE_SEARCH`
  - `config`: discriminated by `surface` (see §7)
- **Server-derived trusted fields:** `workspaceId` (param), `ownerUserId` (auth), `schemaVersion=1`, `position` (next), normalized name, timestamps.
- **Behavior:** validates membership, config allowlist, count limit, uniqueness; inserts row.
- **Response 201:** `{ "data": { "savedView": SavedViewDetail } }`
- **Errors:** 400 invalid, 401, 404 workspace access, 409 `SAVED_VIEW_NAME_CONFLICT`, 409/400 `SAVED_VIEW_LIMIT_REACHED` (use 409 `SAVED_VIEW_LIMIT_REACHED`).

### 6.3 Get saved view
- **Method/path:** `GET /workspaces/:workspaceId/saved-views/:viewId`
- **Params:** `workspaceId`, `viewId`
- **AuthZ:** active workspace member + owner row only.
- **Response 200:** `{ "data": { "savedView": SavedViewDetail } }`
- **Errors:** 400 invalid params, 401, 404 workspace access/not found (no cross-user existence leak).

### 6.4 Update saved view
- **Method/path:** `PATCH /workspaces/:workspaceId/saved-views/:viewId`
- **Body:** strict object, at least one field
  - `name?`
  - `config?` (must match stored surface; surface is immutable)
- **Behavior:** owner-only; validates config against stored surface; updates normalized name/updatedAt.
- **Response 200:** detail payload.
- **Errors:** 400, 401, 404, 409 name conflict.

### 6.5 Duplicate saved view
- **Method/path:** `POST /workspaces/:workspaceId/saved-views/:viewId/duplicate`
- **Body:** empty object optional.
- **Behavior:** owner-only; copies surface+validated config; generates unique copy name; appends to end; enforces limit.
- **Response 201:** created detail payload.
- **Errors:** 400, 401, 404, 409 limit/name conflict.

### 6.6 Reorder saved views
- **Method/path:** `POST /workspaces/:workspaceId/saved-views/reorder`
- **Body:**
  - `surface`: enum
  - `orderedViewIds`: string[] min 1, unique, max 50
- **Behavior:** owner/workspace scoped; verifies the ID set exactly matches current owner's saved view IDs for workspace+surface; updates positions in transaction.
- **Response 200:** `{ "data": { "items": SavedViewSummary[] } }` (reordered list)
- **Errors:** 400 invalid set/order, 401, 404 workspace access.

### 6.7 Delete saved view
- **Method/path:** `DELETE /workspaces/:workspaceId/saved-views/:viewId`
- **Behavior:** owner-only hard delete (personal setting row, no audit/history requirement). Idempotency not required; missing row => 404.
- **Response 200:** `{ "data": { "deleted": true, "viewId": "..." } }`
- **Errors:** 400, 401, 404.

### 6.8 DTOs

`SavedViewSummary`:
```json
{
  "id": "...",
  "workspaceId": "...",
  "surface": "TASK_LIST",
  "name": "My overdue tasks",
  "position": 1024,
  "createdAt": "ISO",
  "updatedAt": "ISO"
}
```

`SavedViewDetail` = summary + `config`:
```json
{
  "...summary": "...",
  "config": {
    "schemaVersion": 1,
    "projectId": "...",           // TASK_LIST only
    "q": "bug",
    "statusId": "...",
    "assigneeId": "UNASSIGNED",
    "priority": "HIGH",
    "labelId": "...",
    "due": "OVERDUE",
    "archived": "ACTIVE",
    "sort": "dueDate",
    "direction": "asc"
  }
}
```

No execution endpoint. Frontend uses existing F16/F31 read endpoints after applying config.

## 7. Zod schemas

New file: `apps/api/src/schemas/saved-view.schemas.ts`.

- `savedViewSurfaceSchema = z.enum(['TASK_LIST', 'WORKSPACE_SEARCH'])`
- `savedViewIdParamSchema = workspaceIdParamSchema.extend({ viewId: z.string().min(1).max(64) })`
- `savedViewListQuerySchema = z.object({ surface: savedViewSurfaceSchema, page, limit })`

Config schemas (strict, no unknown keys):

```ts
const taskListSavedConfigSchema = z.object({
  schemaVersion: z.literal(1),
  projectId: z.string().min(1).max(64),
  q: z.string().trim().min(1).max(100).optional(),
  statusId: z.string().min(1).max(64).optional(),
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: z.enum(['LOW','MEDIUM','HIGH','URGENT']).optional(),
  labelId: z.string().min(1).max(64).optional(),
  due: z.enum(['OVERDUE','UPCOMING','NONE']).optional(),
  archived: z.enum(['ACTIVE','ARCHIVED','ALL']).optional(),
  sort: z.enum(['createdAt','updatedAt','dueDate','priority','key']).optional(),
  direction: z.enum(['asc','desc']).optional(),
}).strict();

const workspaceSearchSavedConfigSchema = z.object({
  schemaVersion: z.literal(1),
  q: z.string().trim().min(1).max(100).optional(),
  projectStatus: z.enum(['ACTIVE','PAUSED','COMPLETED','ARCHIVED']).optional(),
  projectVisibility: z.enum(['WORKSPACE','PRIVATE']).optional(),
  projectSort: z.enum(['updatedAt','createdAt','name','key']).optional(),
  projectDirection: z.enum(['asc','desc']).optional(),
  projectId: z.string().min(1).max(64).optional(),
  statusId: z.string().min(1).max(64).optional(),
  statusCategory: z.enum(['TODO','IN_PROGRESS','DONE']).optional(),
  assigneeId: z.union([z.literal('UNASSIGNED'), z.string().min(1).max(64)]).optional(),
  priority: z.enum(['LOW','MEDIUM','HIGH','URGENT']).optional(),
  labelId: z.string().min(1).max(64).optional(),
  due: z.enum(['OVERDUE','UPCOMING','NONE']).optional(),
  taskState: z.enum(['ACTIVE','ARCHIVED','ALL']).optional(),
  taskSort: z.enum(['updatedAt','createdAt','dueDate','priority','key']).optional(),
  taskDirection: z.enum(['asc','desc']).optional(),
}).strict().superRefine(/* same projectId-required rule as F31 for statusId/labelId; require q or at least one filter */);
```

Create body:
```ts
z.discriminatedUnion('surface', [
  z.object({ surface: z.literal('TASK_LIST'), name: nameSchema, config: taskListSavedConfigSchema }).strict(),
  z.object({ surface: z.literal('WORKSPACE_SEARCH'), name: nameSchema, config: workspaceSearchSavedConfigSchema }).strict(),
])
```

Update body:
```ts
z.object({ name: nameSchema.optional(), config: z.union([taskListSavedConfigSchema, workspaceSearchSavedConfigSchema]).optional() }).strict().refine(atLeastOneField)
```
Service additionally verifies `config` matches stored row surface.

Reorder body: `z.object({ surface: savedViewSurfaceSchema, orderedViewIds: z.array(z.string().min(1).max(64)).min(1).max(50) }).strict()` plus uniqueness refinement.

No env var changes.

## 8. Authentication / authorization / trusted fields

- **Authentication:** `requireAuth` on every route; reject missing auth with existing 401.
- **Workspace authorization:** resolve active workspace membership by `(workspaceId, actorUserId)` via `getActiveMembership` (or existing equivalent). No workspace existence leak to non-members.
- **Resource authorization:** every read/write scoped by `workspaceId + ownerUserId + id`. No admin override for personal views in v1.
- **Trusted server-derived fields:** `ownerUserId`, `workspaceId` (validated param + membership scope), `schemaVersion`, `position`, `normalizedName`, timestamps. Client never submits owner/workspace IDs in body.
- **Apply/re-run authorization:** no new execution path; existing task-list/search/project-access services enforce current membership/project visibility. Saved view possession never bypasses project/task auth.
- **CSRF/rate limit:** JSON bearer-auth endpoints follow existing API conventions; no cookie-auth mutation added. Standard global API rate limit applies; no new tighter limiter required (small personal CRUD).

## 9. Prisma / MySQL / migration impact

### New enum/model

Add enum:
```prisma
enum SavedViewSurface {
  TASK_LIST
  WORKSPACE_SEARCH
}
```

Add model:
```prisma
model SavedView {
  id             String           @id @default(cuid())
  workspaceId    String           @map("workspace_id")
  ownerUserId    String           @map("owner_user_id")
  surface        SavedViewSurface
  name           String           @db.VarChar(60)
  normalizedName String           @map("normalized_name") @db.VarChar(60)
  config         Json
  position       Int              @default(0)
  schemaVersion  Int              @default(1) @map("schema_version")
  createdAt      DateTime         @default(now()) @map("created_at")
  updatedAt      DateTime         @updatedAt @map("updated_at")

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  owner     User      @relation(fields: [ownerUserId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, ownerUserId, surface, normalizedName], map: "saved_views_owner_surface_name_uq")
  @@index([workspaceId, ownerUserId, surface, position, createdAt], map: "saved_views_owner_surface_order_idx")
  @@index([ownerUserId], map: "saved_views_owner_idx")
  @@map("saved_views")
}
```

Add back-relations on `Workspace` and `User`.

### Migration
- One additive migration: create enum/table/indexes/FKs only. No existing table rewrites.
- Roll forward only; no destructive down migration.
- JSON column stores strict allowlisted config; app validates before write.

### Risks
- MySQL JSON type is fine for small config objects; no unbounded arrays.
- Name uniqueness uses normalizedName column (lowercased/collapsed whitespace in app) because MySQL collation/case behavior should not be the only guard.
- Position integer gaps are acceptable; reorder transaction rewrites contiguous positions for the surface.

## 10. Query shape / pagination / scale

- List query: `WHERE workspace_id=? AND owner_user_id=? AND surface=? ORDER BY position ASC, created_at ASC, id ASC` with `skip/take` and `count` in transaction or parallel safe reads.
- Bounded: max 50 per page, max 50 IDs in reorder, max 50 views per surface enforced by count.
- No N+1: list/detail select only saved-view columns; no relation includes needed.
- Reorder: single transaction reads owner-surface IDs, validates exact set, applies `UPDATE` per row (max 50) or `updateMany` by id after validation. Small N acceptable (<=50).
- No full-table scans; indexes cover owner+surface ordering.

## 11. Service / repository / controller decision

- **Route:** `apps/api/src/routes/saved-views.routes.ts` mounted at `/workspaces/:workspaceId/saved-views`.
- **Controller:** `saved-view.controller.ts` (HTTP parse/validate/auth extraction/response mapping only).
- **Schema:** `saved-view.schemas.ts` (Zod runtime allowlist).
- **Service:** `saved-view.service.ts` (business rules): membership check, normalize name, config validation against surface, per-surface limit, uniqueness conflict mapping, reorder set validation, duplicate naming, DTO mapping. Service is justified because rules are reused across 6+ endpoints and contain non-trivial invariants.
- **Repository:** none. Prisma access is simple and local to one table; no reused complex query shape beyond one list query.
- **No domain events/audit/outbox/socket.**
## 12. React routes/pages/components / client behavior

### Routes / navigation
- Keep existing routes:
  - task list: `/app/projects/:projectId/tasks?workspaceId=...`
  - search: `/app/search`
- No new top-level route required. Saved views are managed inline on supported surfaces.
- Optional future route (`/app/saved-views`) deferred; not needed for acceptance.

### Components / pages
- `apps/web/src/pages/task-list-page.tsx`: add Saved Views control cluster (selector + "Save current view" + "Manage views").
- `apps/web/src/pages/search-page.tsx`: same pattern for `WORKSPACE_SEARCH` surface.
- New shared components (small, focused):
  - `components/saved-views/saved-view-selector.tsx` (select/apply)
  - `components/saved-views/save-view-dialog.tsx` (name input + save)
  - `components/saved-views/manage-saved-views-dialog.tsx` (rename/duplicate/delete/reorder)
- Reuse existing `Dialog`, `Button`, `Input`, `Card`, `EmptyState/ErrorState/LoadingState` primitives.

### API client / types
- `apps/web/src/types/saved-view.ts`: `SavedViewSurface`, config types, summary/detail/list DTOs.
- `apps/web/src/features/saved-views/saved-view-api.ts`: list/create/get/update/duplicate/reorder/delete calls via `apiRequest`.
- `apps/web/src/features/saved-views/saved-view-query.ts`: query keys + helpers (`savedViewsQueryKey`, config->URL params serializers/parsers).

### Server-state / cache
- TanStack Query for saved-view list/detail.
- Query key: `['saved-views', workspaceId, surface]` (and include page if paginated in manager; default first page only is enough since <=50; can fetch all pages or use limit 50).
- Mutations invalidate `['saved-views', workspaceId, surface]` on success.
- Applying a view does not mutate server state except optional "recently used" is out of scope; it only updates URL/search params and lets existing task/search queries refetch naturally.

### Apply behavior
- **Task list:** selecting a saved view sets URL params to `workspaceId`, view's F16 filters/sort, clears `page` (back to 1). It preserves route projectId from config by navigating to that project's task-list route.
- **Search:** selecting a saved view replaces search-related URL params with config values, resets `projectPage/taskPage` to 1, preserves selected workspace context.
- "Save current view" snapshots current parsed/allowlisted URL state only (no page numbers). Disabled when no meaningful filter/sort differs? allow saving defaults only if name provided; prefer allowing but validate schema.
- Config parsing on apply uses strict allowlist; unknown/invalid stored config surfaces an inline error/toast and does not crash page.

### Forms / UI states / accessibility
- Save/rename dialog: labeled name input, inline validation (`required`, max 60), pending submit state, server error display.
- Selector: labeled `<select>`/combobox with accessible name "Saved view"; empty option "Select a saved view…".
- Manager list: keyboard-accessible reorder controls (Up/Down buttons) in addition to any pointer drag (drag optional; buttons required for accessibility). Each row shows name + actions.
- States: loading skeleton/spinner for list, empty state ("No saved views yet"), error state with retry, permission/workspace-missing state via existing page guards.
- Delete confirmation: simple confirm dialog/button with clear irreversible text.

## 13. Socket.IO / realtime / S3 / BullMQ

- **Socket.IO:** none. Saved-view CRUD is low-frequency personal settings; existing pages already refetch on focus/mutation invalidation. No new events/rooms.
- **S3:** none.
- **BullMQ/Redis/outbox:** none.
- **Background jobs:** none.

## 14. Test matrix

### API integration (Vitest + Supertest + real MySQL test DB)
- Success: create/list/get/update/duplicate/reorder/delete personal TASK_LIST view; same for WORKSPACE_SEARCH.
- Validation: missing name/surface/config, overlong name, unknown config keys, invalid enum values, invalid sort, statusId/labelId without projectId (search config), empty search config with no q/filters, page/limit bounds, duplicate IDs in reorder, reorder set mismatch.
- AuthZ/tenant isolation: unauthenticated 401; non-member workspace 404; user B cannot list/get/update/delete/duplicate/reorder user A view by ID (404, no leak); workspace A view IDs not accessible in workspace B context.
- Persistence/constraints: normalized-name uniqueness conflict (case/whitespace variants), max 50 per surface limit, position ordering stable after reorder/duplicate/delete.
- Config safety: server stores only allowlisted fields; unknown extra field rejected (`.strict()`); schemaVersion enforced.
- Regression: existing task list/search endpoints unaffected.

### Web unit/component tests (Vitest + RTL where configured)
- config serializer/deserializer for both surfaces (round-trip, page reset, unknown keys ignored client-side only when reading malformed local input defensively).
- selector renders saved views, applies selection to URL params.
- save dialog validates name and submits expected payload.
- manage actions invoke correct mutations and render loading/empty/error states.

### E2E (Playwright, if practical in feature pass)
- save a task-list view, navigate away, re-apply view, see filters restored.
- save a workspace-search view, re-apply, see URL/results state restored.

### Manual verification
- sign in as two users in same workspace: user A sees only own views.
- apply view referencing inaccessible project: no data leak; existing not-found/empty behavior shown.
- keyboard-only save/apply/rename/delete/reorder controls.

## 15. Security / performance / risks

- **Access leakage risk (highest):** mitigated by owner+workspace scoping on every CRUD query and by reusing existing F16/F31 execution paths for actual data access.
- **Stored filter injection risk:** mitigated by strict Zod allowlists/enums/lengths; no SQL/Prisma fragments stored.
- **ID oracle risk:** inaccessible project/label/status IDs in configs may reveal existence only through existing endpoints; mitigated by existing F31/F16 behavior (inaccessible project filter returns empty/not-found as designed) and by not adding existence-probing endpoints.
- **Unbounded growth:** per-surface cap (50) + bounded list pagination.
- **Stale config risk:** referenced resources may be removed; apply path must handle gracefully.
- **Concurrency:** duplicate create/reorder race handled by DB unique constraint + transaction; return conflict/validation.
- **No sensitive logging:** configs contain only IDs/filter primitives; do not log request bodies unnecessarily.

## 16. Rollout / compatibility

- Additive DB migration only; safe for existing data.
- No API contract changes to existing endpoints.
- Frontend deploy can ship after API; feature degrades to hidden/empty saved-view controls if endpoint unavailable (handle error state).
- No backfill required.

## 17. Implementation sequence

1. **Spec approval** (this document) — STOP until explicit approval.
2. **Prisma/model/migration:** add `SavedViewSurface` enum + `SavedView` model + back-relations; generate additive migration; run local deploy/test-db deploy.
3. **Zod schemas:** add strict config/list/create/update/reorder schemas and exported types.
4. **Service:** add `saved-view.service.ts` (membership/authz, normalization, limit, CRUD, duplicate, reorder, DTO mapping).
5. **Controller/routes:** add controller + routes; mount in `routes/index.ts` under workspace scope.
6. **API tests:** integration tests for success/validation/authz/limits/conflicts.
7. **Web types/API/query:** add types, API client, query keys.
8. **Web UI:** add selector/save/manage components; integrate into task list and search pages; wire URL apply/snapshot.
9. **Web tests:** serializer/unit/component tests.
10. **Verification:** run targeted API/web tests, typecheck/lint/build as available; record exact results.
11. **Review:** independent `/review` recommended before commit because this is tenant-scoped authz + persisted config surface.

## 18. Verification commands (actual repo)

- API tests (targeted): `pnpm --filter @taskforge/api exec vitest run tests/saved-views.test.ts --reporter=verbose`
- Web tests (targeted): `pnpm --filter @taskforge/web exec vitest run tests/saved-view-query.test.ts --reporter=verbose`
- API typecheck: `pnpm --filter @taskforge/api typecheck`
- Web typecheck: `pnpm --filter @taskforge/web typecheck`
- Lint: `pnpm lint`
- Full tests: `pnpm test`
- Full typecheck: `pnpm typecheck`
- Build: `pnpm build`
- Prisma client/migration workflow (when implementing): `pnpm --filter @taskforge/api prisma:generate`, `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --shadow-database-url "$env:SHADOW_DATABASE_URL" --script` (per repo convention), then `pnpm --filter @taskforge/api db:deploy` and `pnpm --filter @taskforge/api db:migrate:test` (exact env-safe commands to be confirmed at implementation time).

## 19. Acceptance-criteria to test mapping

- AC-1 owner-only CRUD/list -> API integration CRUD + cross-user denial tests.
- AC-2 strict validation -> schema/service tests for bad name/config/unknown keys/invalid enums.
- AC-3 task-list config fidelity -> API config round-trip + web URL apply serializer test + manual/E2E.
- AC-4 search config fidelity -> API/web serializer tests + manual/E2E.
- AC-5 no access escalation -> cross-workspace/non-member/inaccessible-project apply tests.
- AC-6 no cross-user access by ID -> API 404 ownership tests.
- AC-7 bounded deterministic list -> pagination/order tests.
- AC-8 duplicate -> API duplicate test.
- AC-9 UI states/accessibility -> component/manual checks.
- AC-10 no secrets/raw SQL -> schema strictness + code review.

## 20. Open questions (blocking for safe implementation)

1. **Confirm personal-only v1 (no shared workspace views)?** Recommended: yes.
2. **Confirm surfaces are task list + workspace search only?** Recommended: yes.
3. **Confirm `TASK_LIST` saved view stores `projectId` in config (apply navigates to that project and remains access-safe)?** Recommended: yes.

No other blocking questions identified. Non-blocking assumptions A1-A10 are recorded above and can be adjusted before `/develop`.
