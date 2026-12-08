# Feature 26 — Real-time project board and task updates

## 1. Overview alignment

- **Feature number/title:** Feature 26 — Real-time project board and task updates.
- **Roadmap phase:** Phase 5 — Real-time collaboration and notifications.
- **Objective (overview):** Keep authorized project boards synchronized when teammates create, update, move, assign, or archive tasks.
- **Dependencies (overview):** Feature 25, Feature 17, Feature 18, Feature 22.
- **Dependency status (verified):**
  - Feature 25: **met**. Committed `749708d` (`feat(realtime): add socket.io auth and room foundation (Feature 25)`). Spec: `docs/specs/feature-25-socketio-auth-authorization-and-event-foundation.md`. Repo evidence: `apps/api/src/realtime/realtime-server.ts` (JWT handshake auth via `handshake.auth.token`, DB session check via `authenticateAccessToken`, server-managed `user/workspace/project` rooms, Zod-validated join/leave, project access via `resolveProjectAccess`, registry/eviction), `apps/api/src/realtime/realtime.types.ts`, `apps/web/src/lib/realtime-client.ts` (refresh-on-connect-error), `apps/web/src/types/realtime.ts`, API test `apps/api/tests/realtime.test.ts`.
  - Feature 17: **met**. Committed `10b10d3` (memory). Repo evidence: `apps/api/src/services/board.service.ts` / board route/controller present, `apps/web/src/pages/task-board-page.tsx`, board filters/components.
  - Feature 18: **met**. Committed `72c595d` (memory). Repo evidence: `moveTask` in `apps/api/src/services/task.service.ts` uses transaction, workflow-status row lock, stale `expectedUpdatedAt` conflict (`TASK_MOVE_CONFLICT`), board position calculation; board page has optimistic drag-and-drop and conflict rollback.
  - Feature 22: **met**. Committed `a329281` (memory). Repo evidence: `apps/api/src/services/task-activity.service.ts` and task mutations record activity inside the same DB transaction (`createTask`, `updateTask`, `moveTask`, `setArchived`).
- **In scope (honored):**
  - Publish task-created, task-updated, task-moved, task-archived, and relevant assignment/priority/date changes to authorized project rooms.
  - Update or invalidate the corresponding frontend query cache for connected project members.
  - Show a subtle live-update indicator or conflict message when another user changes a task currently being edited.
  - Reconcile client state through API refetch after reconnect or missed events.
  - Ensure event publication occurs only after the database transaction commits.
- **Out of scope (honored):** Cross-project global broadcasting, real-time comments (Feature 27), offline editing, and multi-region event delivery. No Redis adapter, no BullMQ/outbox, no notification fan-out (F28/F29), no presence (F27), no new task domain fields.
- **Acceptance criteria mapping (overview -> test matrix):**
  1. Task change by one connected user appears for other authorized project members without page refresh -> backend publish integration test (two sockets in same project room) + frontend cache update/invalidation tests.
  2. Users outside the project do not receive the event -> backend integration test (socket not joined / different project / no access denied at join).
  3. Disconnected user can recover current state through API refetch after reconnect -> frontend reconnect handler invalidation/refetch test + manual verification.
  4. Failed transactions do not emit success events -> backend test (force failure/validation/conflict path; assert no event).
  5. Board ordering/status remains consistent after concurrent updates or conflict refresh -> existing move conflict tests remain green + realtime invalidation/refetch on conflict/stale event test.

## 2. Goal / non-goals

### Goal
Deliver a minimal, safe real-time synchronization layer for project task/board state on top of Feature 25: server publishes small task-change signals to authorized project rooms after committed mutations; web clients join the project room and invalidate/refetch authoritative TanStack Query data (board, task list, task detail/activity as relevant) so connected members see changes without refresh.

### Non-goals
- No realtime comment delivery, typing, or presence (Feature 27).
- No notification creation/unread counters (Feature 28).
- No Redis adapter / horizontal Socket.IO scaling.
- No BullMQ/outbox/durable delivery guarantees for socket events (Feature 29). Missed events are recovered by refetch/reconnect.
- No offline mutation queue, CRDT/OT, or collaborative text editing.
- No new REST endpoints for tasks/board (reuse existing).
- No schema/migration changes.

## 3. User flows

1. **Board live update:** User A and User B are authorized project members viewing the same project board. User A moves/creates/edits/archives a task. API commits the change, then publishes a project-room task event. User B's client receives it and invalidates board/task queries; board refetches and shows the new state without manual refresh.
2. **Task detail live update:** User B is viewing a task detail page. User A updates status/assignee/priority/dates/title/description or archives/restores/moves the task. User B receives the event; if B is not actively editing, the task query is invalidated/refetched. If B has unsaved local edits, B sees a subtle "This task changed elsewhere" indicator with a refresh action; local edits are not silently overwritten.
3. **List view update:** User B is on task list view for the project. A task change event invalidates the project task-list queries so the visible list refetches (bounded/paginated as today).
4. **Reconnect recovery:** User B disconnects briefly. On reconnect, the realtime hook invalidates active project task/board/detail queries and refetches authoritative API state. No client-side event replay is required.
5. **No access / revocation:** User C cannot join the project room without project read access (Feature 25). If access is revoked, Feature 25 eviction removes the socket from the project room; C receives no further task events.
6. **Stale/conflicting action:** User B drags a stale card and receives `TASK_MOVE_CONFLICT`; existing rollback/refetch behavior remains. A concurrent remote move also triggers invalidation/refetch, keeping board consistent.

## 4. Assumptions / unresolved questions

- **Assumption (safe, follows overview):** Socket delivery is best-effort. The API/DB remains authoritative and clients refetch on event/reconnect; no outbox is required for Feature 26. This satisfies "reconnect must recover missed state through API refetch..." and avoids introducing F29 infrastructure early.
- **Assumption:** A single additive server-to-client event name `task:changed` (versioned payload with `kind`) is preferable to multiple near-identical event names because it keeps the F25 contract small and makes frontend handling uniform. The payload `kind` will cover overview-required cases: `TASK_CREATED`, `TASK_UPDATED`, `TASK_MOVED`, `TASK_ARCHIVED`, `TASK_RESTORED` (and field-level update reasons are represented as `TASK_UPDATED` with safe summary flags/ids; no free-text).
- **Assumption:** "Task currently being edited" means the task detail page has an active edit interaction with unsaved local changes (title/description/status/metadata form dirty state) or a pending mutation. The board has no inline text editor; board drag conflict is already handled. The spec implements the indicator on task detail edit surfaces; board shows existing conflict/error feedback plus refetch.
- **Assumption:** Events include `actorUserId` so the originating client can ignore its own echo (prevents redundant refetch flicker) while still being safe if duplicate/self events are applied.
- **Assumption:** No new env vars/packages are needed. Feature uses existing `REALTIME_ENABLED` and existing socket.io packages.
- **Unresolved blocking question:** none identified. (If product wants per-field granular event names instead of `task:changed.kind`, that is a non-blocking contract choice; default below uses `task:changed`.)

## 5. Acceptance criteria

1. Authorized connected project members receive a task change signal for create/update/move/archive/restore mutations affecting that project.
2. Signals are emitted only after the DB transaction commits successfully; rolled-back/failed mutations emit nothing.
3. Event payload is minimal and safe: IDs, kind, actor, timestamps/version fields needed for reconciliation; no description bodies, comment bodies, secrets, tokens, presigned URLs, or unrelated tenant data.
4. Only authorized project room members can receive project task events; unauthorized join remains denied by Feature 25.
5. Board page updates without manual refresh by invalidating/refetching board queries (and task detail/list caches where relevant).
6. Task detail page shows a subtle stale/conflict indicator when the viewed task changes remotely while local edits are dirty; user can refresh to load authoritative data.
7. Reconnect/disconnect recovery refetches authoritative state (no missed-event replay required).
8. Existing REST/task/board/activity behavior remains unchanged.
9. No schema/migration/package/env changes.

## 6. API / realtime contract

### REST API
- **No new REST endpoints.** Existing endpoints remain authoritative:
  - `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks` (create)
  - `PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId` (update)
  - `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/move` (move)
  - `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/archive`
  - `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/restore`
  - `GET /api/v1/workspaces/:workspaceId/projects/:projectId/board`
  - `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks`
  - `GET /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`

### Socket.IO server-to-client event (additive)

- **Event:** `task:changed`
- **Room:** `project:<projectId>` only (server-managed; already authorized by F25 join). Never global/workspace-wide broadcast for task content.
- **Emit timing:** after successful service mutation commit completes. Never inside an open Prisma transaction.

**Payload (`v:1`, Zod-validated on server before emit):**
```ts
{
  v: 1,
  kind: 'TASK_CREATED' | 'TASK_UPDATED' | 'TASK_MOVED' | 'TASK_ARCHIVED' | 'TASK_RESTORED',
  workspaceId: string,
  projectId: string,
  taskId: string,
  actorUserId: string,
  occurredAt: string, // ISO
  task: {
    id: string,
    projectId: string,
    workspaceId: string,
    statusId: string,
    assigneeId: string | null,
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT',
    dueDate: string | null, // YYYY-MM-DD or null
    startDate: string | null,
    updatedAt: string, // ISO
    archivedAt: string | null,
    boardPosition: number,
    parentTaskId: string | null
  },
  changedFields?: Array<
    'title' | 'description' | 'statusId' | 'assigneeId' | 'priority' |
    'startDate' | 'dueDate' | 'estimate' | 'labelIds' | 'archivedAt' | 'boardPosition'
  >
}
```

**Payload rules:**
- No `title`, no `description`, no comment/file content, no emails, no tokens.
- `changedFields` is optional and only for `TASK_UPDATED` (safe enum values, not values themselves except IDs already in `task`).
- `occurredAt` is server time. `task.updatedAt` comes from committed task row.
- Payload is constructed from trusted server data after commit (not from raw request body).

### Client-to-server events
- No new client-to-server events. Reuse F25 `realtime:join-project` / `realtime:leave-project`.

### Errors
- No new realtime ack errors. Existing F25 validation/authz errors remain.

## 7. Zod schemas / env

- **No env changes.** Reuse `REALTIME_ENABLED`, `REALTIME_MAX_CONNECTIONS_PER_USER`, `REALTIME_HANDSHAKE_TIMEOUT_MS`.
- **New/extended server schemas (Zod):**
  - `taskRealtimeChangedPayloadSchema` in `apps/api/src/realtime/realtime.schemas.ts` (or a dedicated `task-realtime.schemas.ts`) validating outbound payload before emit in non-production/asserted path; TypeScript type is source of truth, runtime schema guards accidental unsafe fields.
  - Optional `taskChangedKindSchema` enum.
- **No request body/query schema changes.** Existing task schemas unchanged.
- **Web types:** extend `apps/web/src/types/realtime.ts` with `TaskChangedPayload` and `ServerToClientEvents['task:changed']` (additive).

## 8. Authentication / resource-level authorization / trust boundaries

- **Authentication:** unchanged; F25 handshake authenticates JWT + DB session.
- **Authorization:** unchanged; project room join requires `resolveProjectAccess(workspaceId, projectId, userId)` (F25). Publish target is `projectRoom(projectId)` only.
- **Trust boundaries:**
  - Do not trust client to request task event delivery. There is no client emit path.
  - Server derives all payload fields from committed DB result / trusted service context (`workspaceId/projectId/taskId/actorUserId` from route authz + DB records).
  - Never emit to workspace room or global namespace for task payloads.
  - Revocation: F25 registry/eviction already removes sockets from project rooms on workspace/project access loss and disconnects on session revocation. No new revocation mechanism.
  - Sensitive socket actions: none added; only existing join/leave.
- **Tenant isolation:** payload includes `workspaceId` and `projectId` from authorized scope; publisher helper requires both IDs and emits only to `projectRoom(projectId)`. Defense in depth: client ignores events whose projectId/workspaceId do not match active joined scope.

## 9. Data model / migration / deletion-retention

- **No Prisma schema changes. No migration. No new tables.**
- Existing `Task`, `TaskActivity`, `ProjectWorkflowStatus`, `ProjectMembership`, `WorkspaceMembership` models are reused.
- Deletion/retention unchanged (tasks archived/restored; activity append-only).

## 10. Query shape / performance

- **No new DB queries for publishing path beyond existing mutation reads/writes.** The publish uses data already returned/known after commit (task row fields selected in existing mutation result / small follow-up select already used by `toTaskResult` where needed).
- **Avoid extra refetch amplification:** frontend invalidates by query key prefix (`['board', workspaceId, projectId]`, `['tasks', workspaceId, projectId]`, `['task', workspaceId, projectId, taskId]`) only for the affected project/task. Do not invalidate unrelated workspaces/projects.
- **Board/list remain bounded:** existing board/list endpoints and limits unchanged.
- **Event size:** small fixed payload; no relation expansion.
- **Duplicate/stale events:** client handlers are idempotent (invalidate/refetch authoritative state). For task detail, ignore stale events when `event.task.updatedAt` is older than current cached `updatedAt` except archive/restore state reconciliation still refetches.
- **Indexes:** none needed (no new queries).

## 11. Service / repository / module decision

- **No new Repository.** No complex reusable query.
- **Extend task service mutation flow:** keep business logic in existing `task.service.ts`. Add a small publish call after each successful commit/return point:
  - `createTask`: after transaction returns created row.
  - `updateTask`: after transaction commits (needs task snapshot for payload; capture before/after in tx result or return minimal snapshot).
  - `moveTask`: after transaction commits.
  - `setArchived` (archive/restore): after transaction commits for real state change; no emit on idempotent no-op early return.
- **New narrow module:** `apps/api/src/realtime/task-realtime.publisher.ts` (or `realtime-publisher.ts`) with `publishTaskChanged(...)`:
  - no-op when `getRealtimeServer()` is null/disabled.
  - builds/validates payload.
  - emits to `projectRoom(projectId)`.
  - catches/logs emit errors without affecting the committed HTTP response (commit already succeeded; logging only). This is a small, justified separation for testability and to keep socket concerns out of controllers.
- **Why not controller publish:** controller would miss service-level nuances and duplicate code; service owns transaction boundary.
- **Why not emit inside transaction:** forbidden by overview/rules (side effects after commit only).

## 12. React / frontend

### Routes/pages/components
- No new routes.
- Update existing pages/components:
  - `apps/web/src/pages/task-board-page.tsx`: join project realtime room and handle `task:changed` invalidation/refetch; preserve existing optimistic move conflict behavior.
  - `apps/web/src/pages/task-detail-page.tsx` / `apps/web/src/components/tasks/task-detail.tsx`: join project realtime room and surface subtle "changed elsewhere" indicator when remote event affects current task and local edit state is dirty.
  - `apps/web/src/pages/task-list-page.tsx` (and task list mutations if present): invalidate/refetch on task changes for same project.

### New frontend modules
- `apps/web/src/features/projects/use-project-task-realtime.ts` (or similar): dedicated realtime hook.
  - inputs: `workspaceId`, `projectId`, `enabled`, `currentUserId` (optional for self-echo suppression), handlers/options.
  - obtains singleton client via `getRealtimeClient(getAccessToken)`.
  - connects (safe if already connected), joins project room on mount / key change, leaves on cleanup.
  - listens for `task:changed`.
  - on event for matching project/workspace: call provided invalidation callback or directly invalidate query keys via passed QueryClient.
  - on `connect` / reconnect: invalidate active project task queries to recover missed events.
  - cleans up listeners and leaves room.
- Extend `apps/web/src/lib/realtime-client.ts` only if needed for typed event subscription ergonomics (keep minimal; current client already exposes raw socket).
- Extend `apps/web/src/types/realtime.ts` with task event payload/types.

### Server-state/cache behavior
- TanStack Query remains source of server state.
- On `task:changed` (not from self, or even if from self, still safe):
  - invalidate `['board', workspaceId, projectId]`
  - invalidate `['tasks', workspaceId, projectId]`
  - if `taskId` matches open task detail: invalidate `['task', workspaceId, projectId, taskId]` and `['task-activity', ...]` / `['task-comments', ...]` only when relevant? **Assumption:** invalidate task detail and task-activity for that task; comments unnecessary for F26.
- On socket reconnect: invalidate the same active keys for mounted project views.
- Do not store canonical task/board data in Zustand/context/local socket store.

### UI states / accessibility
- Board: keep existing loading/empty/error/permission-denied states. Live updates are silent refetches; existing action error/success patterns remain.
- Task detail: when remote change detected and local edit form is dirty, show an inline accessible status banner (`role="status"` / polite) with text like "This task was updated by someone else. Refresh to see the latest version." and a Refresh button. Do not discard edits automatically.
- If task archived remotely while editing, refetch will surface archived/read-only state through existing task detail behavior.
- Keep keyboard/focus behavior unchanged.

## 13. Socket.IO / realtime behavior details

- **Namespace:** default `/` (existing).
- **Rooms:** existing `project:<projectId>`.
- **Join/leave:** client joins project room when entering board/task detail/list page for that project; leaves on unmount/project change.
- **Auth:** existing handshake JWT + session check.
- **After commit only:** publisher called after `prisma.$transaction` resolves / mutation completes.
- **No event on rollback/failure:** publish calls are placed only on success paths.
- **Reconnect:** `connect` event triggers query invalidation/refetch; socket.io auto-reconnect remains managed by F25 client.
- **Duplicate/stale delivery:** possible; handlers invalidate/refetch and compare `updatedAt` for conflict indicator. No client-side canonical merge.
- **Ordering:** not guaranteed across reconnects; refetch reconciles.
- **Multi-instance note:** unchanged from F25 (no Redis adapter). Documented limitation.

## 14. S3 / BullMQ / Redis

- **Not used.** No S3, no BullMQ, no Redis, no outbox table.
- **Justification:** Feature 26 is realtime delivery of already-committed task state. Overview allows Redis adapter only when multi-instance delivery is actually deployed; BullMQ only when background jobs required. Missed socket delivery is recoverable by API refetch.

## 15. Test matrix

### API integration (Vitest + Supertest + real MySQL test DB + socket.io-client)
- **Publish after commit (happy path):**
  - create task -> authorized project-room socket receives `task:changed` kind `TASK_CREATED` with matching IDs and no description/title body.
  - update task (title/description/status/assignee/priority/dates/labels) -> receives `TASK_UPDATED` with expected `changedFields`/IDs.
  - move task -> receives `TASK_MOVED` with new statusId/boardPosition/updatedAt.
  - archive task -> receives `TASK_ARCHIVED`; restore -> `TASK_RESTORED`.
- **No emit on failure/rollback:**
  - invalid move (`TASK_MOVE_CONFLICT`) emits nothing.
  - invalid update (validation/archived project/task) emits nothing.
  - create key conflict retry path emits only on actual success (if observable); at minimum no event on final failure.
  - idempotent archive/restore no-op emits nothing.
- **Authorization/isolation:**
  - socket connected but not joined to project room receives nothing.
  - socket joined to different project receives nothing.
  - unauthenticated/unauthorized project join still denied (existing F25 coverage remains).
  - cross-workspace/project event isolation (user in project A does not get project B event).
- **Payload safety:** payload contains no `description`, no `title`, no secrets/tokens; has `v`, `kind`, IDs, actorUserId, occurredAt.

### Frontend tests (Vitest + RTL where configured)
- `useProjectTaskRealtime` joins project room, invalidates board/tasks/task detail keys on `task:changed`.
- ignores events for different project/workspace.
- reconnect (`connect` after initial) triggers refetch/invalidation.
- self-echo does not cause harmful duplicate state (invalidation is idempotent) or is ignored by actorUserId when configured.
- task detail shows stale-change indicator only when dirty edit state exists; refresh action refetches.
- board page keeps existing move-conflict rollback behavior (existing tests) and refetches on remote event.

### E2E (Playwright, if practical in env)
- two browser sessions same project: move/create/update task in one, other board updates.
- reconnect recovery smoke (if feasible).

### Regression / checks
- existing `apps/api/tests/realtime.test.ts` remains green.
- existing task/board/activity tests remain green.
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web test`

## 16. Security / performance / risks

- **Security:** no new auth surface; project room authz remains F25. Payload minimizes data leakage. No cross-tenant room broadcast. No client-controlled publish.
- **Risk: missed events** (process restart, disconnect, multi-instance without adapter). Mitigation: refetch on reconnect and on event-driven invalidation; API remains authoritative.
- **Risk: event storms/refetch loops.** Mitigation: invalidate (deduped by TanStack Query) rather than immediate forced refetch per duplicate event; ignore self-echo where easy; no polling.
- **Risk: stale UI overwriting edits.** Mitigation: task detail dirty-edit indicator; do not auto-merge remote payload into form state.
- **Risk: publishing before commit / on rollback.** Mitigation: publish only after transaction resolution; tests assert no emit on failures.
- **Risk: payload leakage.** Mitigation: explicit schema/type, omit title/description/body, tests.
- **Performance:** small event payloads; bounded existing queries. No N+1 additions.

## 17. Rollout / compatibility

- Additive realtime contract (new server-to-client event). Older clients ignore unknown events.
- `REALTIME_ENABLED=false` disables server; publisher no-ops.
- No migration; deploy API + web together preferred but not schema-coupled.
- No data backfill.

## 18. Implementation sequence

1. Extend realtime types/schemas (server + web) with `task:changed` payload.
2. Add server publisher helper (`publishTaskChanged`) with no-op when realtime disabled.
3. Capture committed task snapshot in `task.service.ts` mutations and publish after commit (create/update/move/archive/restore).
4. Add/extend API integration tests for publish/no-publish/authz/isolation.
5. Add web realtime hook for project task events + reconnect invalidation.
6. Wire hook into board page, task detail page, and task list page; add dirty-edit stale indicator on task detail.
7. Run targeted tests/typecheck/lint/format/build; then full API/web tests.
8. Update memory/spec notes only after verification/approval flow as appropriate.

## 19. Actual verification commands (repository)

Verified from repo scripts (`apps/api/package.json`, `apps/web/package.json`, root `package.json`):
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/api exec vitest run tests/realtime.test.ts`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web test`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm format`
- `pnpm build`

Feature-specific during implementation (expected): add/target `apps/api/tests/realtime.task-events.test.ts` (or extend realtime tests) and targeted web test files for the realtime hook/pages.
