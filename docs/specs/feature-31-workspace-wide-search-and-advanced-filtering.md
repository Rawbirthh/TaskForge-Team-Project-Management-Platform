# Feature 31 — Workspace-wide search and advanced filtering

## 1. Overview alignment

- **Feature number / title:** Feature 31 — Workspace-wide search and advanced filtering (Phase 6 — Productivity and insights).
- **Product source:** `project-overview.md` Feature 31 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 10, 11, 14, 15, 16. Feature 32+ consulted only to avoid scope collision (My Work/saved views/analytics are out of scope).
- **Roadmap position:** Phase 6 first feature; builds on project/task/list foundations before My Work (F32), saved views (F33), and analytics (F34).
- **Dependency status (evidence):**
  - **Feature 10 — Project CRUD and lifecycle management:** SATISFIED. `memory.md` records F10 implemented+verified (`39d12bf`). Repo evidence: `apps/api/src/routes/projects.routes.ts`, `apps/api/src/controllers/project.controller.ts`, `apps/api/src/services/project.service.ts` (`listProjects` with workspace-scoped pagination/filter/search-by-name-key, visibility/role constraints), `apps/api/src/schemas/project.schemas.ts`, Prisma `Project` model/indexes in `apps/api/prisma/schema.prisma`, web project list page/API/types.
  - **Feature 11 — Project membership and visibility controls:** SATISFIED. `memory.md` records F11 implemented+verified (`c1f14c3`). Repo evidence: `apps/api/src/services/project-access.ts` (`resolveProjectAccess`), `apps/api/src/policies/workspace.policy.ts` (`canReadProjectAccess`/project-role rules), `ProjectMembership` model, project member routes/service, task/board/activity services all gate reads/writes through project access.
  - **Feature 14 — Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` records F14 implemented+verified (`b6a4fc0`). Repo evidence: `Task` model (`key`, `title`, `description`, `workspaceId`, `projectId`, `statusId`, `archivedAt`, creator/assignee/timestamps), task routes/controller/service/schemas, task detail/list/board web surfaces.
  - **Feature 15 — Task assignment, priority, labels, dates, and estimates:** SATISFIED. `memory.md` records F15 implemented+verified (`b327d9a`). Repo evidence: `TaskPriority`, `Task.assigneeId/startDate/dueDate/estimate`, `ProjectLabel`/`TaskLabel`, metadata filters in `task.service.ts` (`buildTaskMetadataWhere`), task schemas/UI.
  - **Feature 16 — Task list view, filters, sorting, and pagination:** SATISFIED. `memory.md` records F16 implemented+verified (`99739cf`). Repo evidence: `GET /workspaces/:workspaceId/projects/:projectId/tasks` with Zod-validated bounded query (`taskListQuerySchema`), `listTasks` service (workspace/project access check, allowlisted sort, escaped LIKE search key/title, metadata filters, page/limit max 50), URL-driven task list UI (`task-list-page.tsx`, `task-list-filters.tsx`, `task-list-params.ts`).
- **Repo baseline evidence:** `docs/architecture/baseline.md` exists (Feature 1 audit artifact). Current stack/commands confirmed by root `package.json`, `apps/api/package.json`, `apps/web/package.json`.
- **Dependency check result:** no blocker. All F31 dependencies are satisfied by memory + repository evidence.

### In scope (this feature, per overview)
- Search tasks by key/title and approved text fields across accessible projects.
- Search projects by name/key.
- Filter by project, status, assignee, priority, label, due date, and task state.
- Provide grouped search results with useful summaries and deep links.
- Apply server-side pagination and query limits.
- Use MySQL indexes/full-text capabilities where justified by query needs; begin with a measured, maintainable approach.

### Out of scope (per overview)
- External search clusters, fuzzy AI search, semantic/vector search, and public search indexing.

### Deferred by roadmap / not added here
- Saved views/reusable filters (Feature 33).
- Personal My Work dashboard (Feature 32).
- Project analytics/team workload (Feature 34).
- Full-text search infrastructure (Elasticsearch/OpenSearch/Meilisearch), semantic ranking, autocomplete index service.
- Cross-workspace/global-admin search.
- Bulk actions from search results.
- Description/body/comment/attachment-content search.
- Any new Socket.IO events, background jobs, S3 behavior, or schema tables for search.

### Overview-rule refinements (documented before implementation)

1. **Approved task text fields (initial):** task search matches `Task.key` and `Task.title` only. `Task.description` is excluded from F31 initial query because F16 explicitly deferred description search pending acceptable query performance and description is larger/unindexed text; adding it would expand LIKE-scan cost and snippet-leak surface. Description search may be proposed as a follow-up only after EXPLAIN/representative-data measurement and explicit spec/update. Project search matches `Project.key` and `Project.name` only (existing F10 pattern); `Project.description` excluded for same bounded-query reason.
2. **Workspace-scoped search endpoint family:** F31 adds workspace-scoped read endpoints under `/api/v1/workspaces/:workspaceId/search/*` (not project-scoped task routes). This is required by "workspace-wide search" while preserving the existing project-scoped task list contract.
3. **Grouped results contract:** `GET /search` returns grouped project and task sections in one response, each independently bounded and paginated by its own page/limit params. This satisfies "grouped search results" and bounded pagination without creating an unbounded combined payload. `scope=projects|tasks|all` controls which sections are computed; omitted sections return a zeroed empty section (not computed) to keep work bounded.
4. **Project filter semantics:** `projectId` filter is accepted only when it belongs to the requested workspace and is currently accessible to the actor under Feature 11 rules. An inaccessible/foreign project ID is treated as "no accessible match" (empty result), not as a permission leak and not as a 403 that confirms existence. The server never trusts submitted project IDs as access grants.
5. **Status filter semantics (cross-project):** because workflow statuses are project-specific IDs, `statusId` is allowed only when a valid accessible `projectId` filter is also provided; otherwise request is rejected with 400 validation error. For cross-project filtering, F31 uses `statusCategory=TODO|IN_PROGRESS|DONE` (stable category) and/or existing task-state filters. This avoids ambiguous cross-project status IDs while honoring "filter by status" intent.
6. **Label filter semantics:** `labelId` is project-specific; it is allowed only when a valid accessible `projectId` filter is provided and the label belongs to that project. Otherwise 400 validation error. Cross-project label-name filtering is deferred (non-unique across projects).
7. **Task state filter:** `taskState=ACTIVE|ARCHIVED|ALL` maps to existing `archivedAt` semantics (`ACTIVE` default). "Task state" is interpreted as archive state for F31; lifecycle beyond archive remains out of scope.
8. **Authorization source of truth:** project visibility/membership rules reuse the same logic as `listProjects`/`resolveProjectAccess` (workspace active membership required; guest only explicitly shared active project memberships; member sees WORKSPACE-visible projects plus active memberships/creator-without-removed-row fallback; owner/admin see workspace projects subject to normal workspace membership). Task results are additionally constrained to accessible projects and never returned by global task ID scan.
9. **No sensitive leakage in summaries/snippets:** results return safe summaries only (project key/name/visibility/status; task key/title/status/priority/due/assignee/project ref). No descriptions, comments, attachment metadata, presigned URLs, secrets, or private member emails. Counts/totals are computed only over authorized result sets.
10. **Search/query complexity cap:** `q` is trimmed, max 100 chars, and may be empty only when at least one advanced filter is present (to support "advanced filtering" without forcing text search). Each section enforces `limit <= 25` (default 10 for grouped endpoint, 20 for dedicated endpoints) and page minimum 1. Sort fields are allowlisted. No unbounded OR expansion from client-supplied arrays.
11. **Index strategy (measured, maintainable):** F31 starts with existing schema/indexes and bounded LIKE/escaped-pattern queries (`escapeLikePattern` already used). No new index is added blindly. Implementation must capture EXPLAIN evidence for representative project/task search queries; add a narrowly justified MySQL index/fulltext migration only if evidence shows need and the migration is reviewed. This satisfies "begin with a measured, maintainable approach."

## 2. Goal / non-goals

**Goal:** provide a workspace-scoped, permission-safe search and advanced filtering experience that lets authorized users quickly find projects and tasks they can access, with bounded paginated grouped results and deep links.

**Non-goals:**
- No global/cross-workspace search.
- No fuzzy/semantic/ranked relevance engine.
- No external search service or indexing worker.
- No saved views (F33), My Work dashboard (F32), or analytics (F34).
- No description/comment/attachment content indexing.
- No new write endpoints or domain-model behavior changes.

## 3. User flows

1. **Workspace member searches by text:** authenticated user opens Search from app shell, enters `q`; UI calls grouped search endpoint for selected workspace. Results show Projects and Tasks sections with safe summaries and links; only accessible resources appear.
2. **Member narrows task results:** user applies project/status category/assignee/priority/label/due/task-state filters. UI updates URL query params and refetches paginated task search results. Invalid filter combos (e.g. label without project) show field-specific validation errors.
3. **Member opens a result:** clicking a project/task navigates to existing project/task detail routes (`/app/projects/:projectId...`) with workspace context preserved.
4. **No access / revoked access:** user without workspace membership gets 404/standard workspace access denial. Private project/task results never appear. A stale deep-linked project/task still resolves through existing resource authorization.
5. **Empty/no-match state:** empty query without filters prompts user to enter search/filter; valid query with no matches shows clear "No matching projects/tasks" empty states.

## 4. Acceptance criteria

- AC-1: Authenticated workspace member can search accessible projects by key/name and accessible tasks by key/title across the workspace.
- AC-2: Search results are grouped into Projects and Tasks sections with safe summary fields and deep-linkable IDs/keys.
- AC-3: Task filters support project, status (category; statusId only with project), assignee, priority, label (only with project), due date, and task state; filters are allowlisted/validated.
- AC-4: All search endpoints require active workspace membership and enforce project visibility/membership rules before returning results; no private/inaccessible data leaks in items, totals, or grouping.
- AC-5: Pagination/limits are bounded and validated; no unbounded query/list response.
- AC-6: Invalid query/filter input returns consistent 400 validation errors; unknown/foreign/inaccessible project filter does not leak existence.
- AC-7: Frontend search UI provides loading/empty/error/no-permission states, URL-backed filters, and keyboard-accessible controls.
- AC-8: Implementation includes EXPLAIN/performance evidence notes for representative queries; any new index is justified by measurement.

## 5. Assumptions / unresolved questions

- **Assumption (safe default):** `q` minimum length is 1 trimmed char when provided. A request with no `q` and no filters returns 400 `SEARCH_QUERY_REQUIRED` (or equivalent validation message) to avoid accidental expensive "list everything" scans.
- **Assumption:** task search uses key/title only in F31 initial delivery; description excluded (see refinement 1).
- **Assumption:** `statusCategory` is the cross-project status filter. `statusId` requires `projectId`. This is a documented refinement of "filter by status" for project-specific workflow IDs.
- **Assumption:** assignee filter accepts `UNASSIGNED` or a CUID/user ID string; non-member/non-existent IDs simply yield no matches after access scoping (no existence leak).
- **Assumption:** due-date filter reuses existing semantics (`OVERDUE`, `UPCOMING`, `NONE`) and actor timezone (`User.timeZone`) for "today" boundary.
- **Assumption:** project search results include ACTIVE/PAUSED/COMPLETED/ARCHIVED projects that are accessible; default sort is `updatedAt desc` then id desc. Task default remains `updatedAt desc` with stable tie-breaker.
- **Unresolved question (non-blocking):** whether workspace search should be exposed as a top nav item now (recommended: yes, add a `Search` nav item) or hidden behind project pages. Spec assumes a nav item for discoverability.
- **Unresolved question (non-blocking):** include project `description` in project search? Default no for F31; can be added later with measurement.
- **Resolved for spec:** no new DB table/model required.

## 6. API endpoints

All endpoints remain under `/api/v1`, return `{ data }` / `{ error: { code, message, requestId, details? } }`.

| Method | Path | AuthZ | Purpose | Request | Response | Status/errors |
|---|---|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/search` | `requireAuth` + active workspace membership (`getActiveMembership`) | Grouped workspace search (projects + tasks) | query `WorkspaceSearchQuerySchema` | `200 { data: WorkspaceSearchResponse }` | 400 validation, 401 unauth, 404 workspace not found/inaccessible |
| GET | `/workspaces/:workspaceId/search/projects` | same | Paginated project-only search/filter | query `ProjectSearchQuerySchema` | `200 { data: ProjectSearchResponse }` | 400, 401, 404 |
| GET | `/workspaces/:workspaceId/search/tasks` | same | Paginated task-only search/filter across accessible projects | query `TaskSearchQuerySchema` | `200 { data: TaskSearchResponse }` | 400, 401, 404 |

**Decision:** implement all three. `/search` uses smaller default limits for grouped UI; dedicated endpoints support "view more" pagination without overloading one shape. If implementation ships only `/search` plus `scope`, equivalent bounded pagination behavior is still required.

### Response shapes (DTOs)

```ts
type ProjectSearchItemDto = {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  visibility: 'WORKSPACE' | 'PRIVATE';
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
  updatedAt: string;
  createdAt: string;
};

type TaskSearchItemDto = {
  id: string;
  workspaceId: string;
  projectId: string;
  project: { id: string; key: string; name: string };
  key: string;
  title: string;
  statusId: string;
  status: { id: string; key: string; name: string; category: 'TODO'|'IN_PROGRESS'|'DONE'; color: string | null };
  assigneeId: string | null;
  assignee: { id: string; displayName: string } | null;
  priority: 'LOW'|'MEDIUM'|'HIGH'|'URGENT';
  dueDate: string | null; // YYYY-MM-DD
  archivedAt: string | null;
  updatedAt: string;
  createdAt: string;
};

type Paginated<T> = { items: T[]; page: number; limit: number; total: number; hasMore: boolean };

type WorkspaceSearchResponse = {
  query: { q: string | null; scope: 'all'|'projects'|'tasks' };
  projects: Paginated<ProjectSearchItemDto>;
  tasks: Paginated<TaskSearchItemDto>;
};
```

Notes:
- No description/comment/secret fields.
- `hasMore` derived from `page * limit < total`.
- Totals count only authorized rows.

## 7. Zod schemas / validation

New schema file: `apps/api/src/schemas/search.schemas.ts`.

- `workspaceIdParamSchema` reused for params.
- `q`: optional `string.trim().min(1).max(100)`.
- Scope: `all|projects|tasks` default `all`.
- Pagination: `page` int min 1 max 1000 default 1. Grouped limits default 10 max 25; dedicated limits default 20 max 25.
- Project filters: `projectStatus`, `projectVisibility`/`visibility`, `projectSort` (`updatedAt|createdAt|name|key`), direction `asc|desc`.
- Task filters: `projectId`, `statusId`, `statusCategory` (`TODO|IN_PROGRESS|DONE`), `assigneeId` (`UNASSIGNED` or id), `priority`, `labelId`, `due` (`OVERDUE|UPCOMING|NONE`), `taskState` (`ACTIVE|ARCHIVED|ALL`, default ACTIVE), `taskSort` (`updatedAt|createdAt|dueDate|priority|key`), direction.
- Super-refinements:
  - require `q` or at least one meaningful filter;
  - `statusId` requires `projectId`;
  - `labelId` requires `projectId`;
  - reject malformed/unknown values via existing validation middleware conventions.

## 8. Authentication / authorization / trust boundaries

- **Authentication:** all routes use existing `requireAuth`.
- **Workspace authorization:** service starts with `getActiveMembership(workspaceId, actorUserId)`. Missing/removed/suspended membership preserves existing workspace 404 semantics.
- **Project authorization:** never trust `projectId` query filter as authorization.
  - Project search composes the same access rules as `listProjects` (extract helper to avoid drift).
  - Task search constrains by accessible projects only (`project` relation filter). If `projectId` is supplied, verify it is an accessible workspace project before using as filter; inaccessible/unknown => empty result (no existence leak), malformed => 400.
- **Task row tenant safety:** every task query is scoped through `project.workspaceId = workspaceId` and accessible-project predicate; never global task search by text only.
- **Field trust:** actor comes only from `req.auth.userId`. No client-supplied actor/role/workspace ownership fields.
- **Rate limiting:** existing API/global rate limiting applies; no new endpoint-specific limiter required.
- **Logging/telemetry:** do not log raw sensitive data; existing request-id/error handling remains.

## 9. Prisma / MySQL / migration impact

- **Schema changes:** none expected. No new models/tables/columns.
- **Existing indexes used:** `Project` (`workspaceId,status,visibility`, `workspaceId,updatedAt,id`, unique key/name), `Task` (`projectId,archivedAt,updatedAt,id`, status/assignee/priority/due indexes), `ProjectMembership` (`projectId,status`, `userId,status`), workspace membership indexes.
- **Migration:** none by default. Only add a narrowly justified index/FULLTEXT migration after EXPLAIN evidence on representative data; migration must be reviewed and non-destructive.
- **Query shape:** Prisma `findMany`/`count` with explicit `select`, bounded `take/skip`, allowlisted `orderBy` + stable `id` tie-breaker. Use existing `escapeLikePattern` for `contains` searches.
- **Transactions:** none (read-only).

## 10. Query shape / pagination / performance

- **Project search:** where = `workspaceId` + accessible-project predicate (+ optional q/status/visibility). Sort allowlisted + `id` tie-breaker. `skip=(page-1)*limit`, `take=limit`.
- **Task search:** resolve actor timezone for due-date filter (`User.timeZone`, default UTC). Build accessible-project predicate first; if `projectId` filter given, resolve accessible project and return empty page when not accessible. Apply q/statusCategory/statusId/assignee/priority/label/due/taskState filters. Label/statusId filters additionally constrained to resolved project.
- **q filter:** escaped `contains` on project `key|name` or task `key|title` only.
- **Counts:** same where clause as list query.
- **Bounds:** grouped default 10 max 25; dedicated default 20 max 25.
- **Performance evidence:** capture EXPLAIN/Prisma query logs for representative project and task searches (plain q, q+project, q+filters). Record outcome in implementation notes.

## 11. Service / repository / controller decision

- **Route:** `apps/api/src/routes/search.routes.ts`, mounted in `apps/api/src/routes/index.ts` at `/workspaces/:workspaceId/search`.
- **Controller:** `apps/api/src/controllers/search.controller.ts` (thin).
- **Schema:** `apps/api/src/schemas/search.schemas.ts`.
- **Service:** `apps/api/src/services/search.service.ts`.
  - **Why service:** cross-entity read composition (workspace membership + project access + project/task search) is reusable and security-sensitive; too much for controller.
  - **Repository decision:** no generic repository. Add a small shared helper for accessible-project where composition (extract from `listProjects` or place in `project-access.ts`) to prevent auth-rule drift. This is the only abstraction justified.
- **No domain rewrite:** existing project/task endpoints remain unchanged.

## 12. Frontend routes / pages / components

- **Route:** add `/app/search` in `apps/web/src/app/routes.tsx` (protected app shell).
- **Nav:** add `Search` item in `apps/web/src/components/layout/app-shell.tsx` (Lucide `Search` icon) linking to `/app/search`.
- **Page:** `apps/web/src/pages/search-page.tsx`.
  - Uses selected workspace context; prompts to select workspace when missing.
  - URL-backed state (`useSearchParams`) for q/scope/filters/pages/sort.
  - Debounce text input (local state + timeout/useDeferredValue) before query key updates.
- **API client/types:** `apps/web/src/features/search/search-api.ts`, `apps/web/src/types/search.ts`.
- **Components:** small local/search components for filter controls and result sections as needed.
- **Deep links:** project -> `/app/projects/:projectId?workspaceId=...`; task -> `/app/projects/:projectId/tasks/:taskId?workspaceId=...`.
- **States:** loading, empty prompt, no results, error/retry, no workspace selected, no access.
- **Accessibility:** labeled controls, keyboard operable, visible focus, semantic headings/tables/lists, polite result summary.

## 13. TanStack Query / server-state behavior

- Query keys include workspaceId + normalized params.
- `enabled` only when workspaceId exists and request has q or valid filters.
- `keepPreviousData`/placeholder behavior to reduce layout jump on page/filter changes.
- Read-only; no mutation cache invalidation required beyond existing resource mutations.

## 14. Socket.IO / realtime / background jobs / S3

- None. No new realtime events, no queue jobs, no object storage.

## 15. Security and privacy

- Active workspace membership required.
- Project visibility/membership enforced before returning data.
- No inaccessible project/task existence leak via filters/totals/results.
- Allowlisted filters/sorts; bounded limits; q/filter required.
- LIKE wildcard escaping for search text.
- DTO-only responses; no descriptions/comments/attachments/secrets.
- No SQL interpolation.

## 16. Test matrix

### Backend integration (Vitest + Supertest + real MySQL test DB)

- Happy path grouped search returns matching accessible projects/tasks.
- Project search matches key/name only; pagination/total/hasMore correct.
- Task search matches key/title only across accessible projects.
- Filters: projectId, statusCategory, statusId+projectId, assignee/UNASSIGNED, priority, labelId+projectId, due, taskState, sort allowlist.
- Validation: missing q+filters, invalid scope/sort/page/limit, labelId/statusId without projectId, overlong/empty q.
- AuthZ/isolation: no workspace membership 404; cross-workspace denied; private project hidden from non-member/member-without-access; guest only shared projects; revoked access excluded.
- Leakage: inaccessible projectId filter yields empty result, not existence confirmation.
- Wildcard escaping: `%` and `_` treated literally.
- Due-date semantics use actor timezone reference date.

### Frontend (Vitest + Testing Library)

- Renders prompt/empty/loading/error/no-workspace states.
- URL-backed query/filter changes trigger API calls with normalized params.
- Results render grouped sections and correct deep links.
- Project-dependent task filters disabled/explained until project selected.
- Pagination controls work.

### E2E (Playwright, critical flow only)

- Search task by key/title and navigate to task detail.
- Unauthorized/private project results not visible.

### Regression

- Existing project list and task list pages/endpoints unaffected.

## 17. Risks / rollout / compatibility

- **Risk: access-rule drift (high).** Mitigation: shared access-predicate helper + isolation tests.
- **Risk: expensive LIKE scans.** Mitigation: bounded limits, q/filter required, EXPLAIN evidence, no description search.
- **Risk: cross-project status/label ambiguity.** Mitigation: statusCategory cross-project; statusId/labelId require projectId.
- **Risk: leakage via totals/snippets.** Mitigation: authorized where clauses + safe DTO selects.
- **Rollout:** additive read endpoints + web page/nav item. No migration/env/worker/socket changes.

## 18. Implementation sequence

1. Spec approval (this document) — STOP until explicit approval.
2. Add schemas/controller/service/routes; extract shared accessible-project predicate helper.
3. Add backend search integration tests.
4. Capture EXPLAIN/perf evidence for representative queries.
5. Add frontend types/API/page/route/nav.
6. Add frontend tests.
7. Run targeted checks, then broader checks.
8. Run `/review` before commit (tenant authz/query safety).

## 19. Actual verification commands (repository)

```bash
# workspace/typecheck/lint/build
pnpm typecheck
pnpm lint
pnpm build

# API
pnpm --filter @taskforge/api typecheck
pnpm --filter @taskforge/api test
pnpm --filter @taskforge/api test -- tests/search.test.ts
pnpm --filter @taskforge/api build

# Web
pnpm --filter @taskforge/web typecheck
pnpm --filter @taskforge/web test
pnpm --filter @taskforge/web test -- tests/search-page.test.tsx
pnpm --filter @taskforge/web build
pnpm --filter @taskforge/web test:e2e

# DB only if a justified migration is later approved
pnpm --filter @taskforge/api db:migrate
pnpm --filter @taskforge/api db:migrate:test
pnpm --filter @taskforge/api db:status
```

## 20. Open questions for approval (non-blocking defaults applied)

- Confirm nav placement: add a `Search` item in app shell (recommended; assumed).
- Confirm cross-project status filter UX: `statusCategory` cross-project; `statusId` only when `projectId` selected (assumed).
- Confirm task text fields remain key/title only for F31 (assumed).

No blocking question prevents a safe design; defaults above are conservative.
