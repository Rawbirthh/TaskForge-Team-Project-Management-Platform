# Feature 27 — Real-time comments and collaborator presence

**Status:** Proposed — revised 2026-12-08 to include realtime edit/delete broadcasts at the user's request. Implementation requires explicit user approval.

## 1. Overview alignment

- **Feature number/title:** Feature 27 — Real-time comments and collaborator presence.
- **Roadmap phase:** Phase 5 — Real-time collaboration and notifications.
- **Objective (overview):** Deliver task comments live and show lightweight collaboration context for users viewing the same project/task.
- **Dependencies (overview):** Feature 25, Feature 20, Feature 11.
- **Dependency status (verified):**
  - **Feature 25 — met.** Committed `749708d` (`feat(realtime): add socket.io auth and room foundation (Feature 25)`). Repository evidence: `apps/api/src/realtime/realtime-server.ts` (JWT handshake auth in `handshake.auth.token`, DB session check, server-managed `user/workspace/project` rooms, Zod-validated join/leave, project read authorization via `resolveProjectAccess`), `realtime-registry.ts` (connection/room tracking and revocation eviction), `realtime-eviction.ts`, `apps/web/src/lib/realtime-client.ts`, `apps/web/src/types/realtime.ts`, `apps/api/tests/realtime.test.ts`.
  - **Feature 20 — met.** Committed `b196bac` (`feat(comments): add task comments, mentions, and reactions (Feature 20)`). Repository evidence: `apps/api/src/services/task-comment.service.ts` (scoped comment CRUD, mentions, soft-delete, reactions, `TASK_COMMENT_CREATED` activity in the create transaction), `apps/api/src/controllers/task-comment.controller.ts`, `apps/api/src/schemas/task-comment.schemas.ts`, nested comment routes in `apps/api/src/routes/tasks.routes.ts`, `apps/api/tests/task-comments.test.ts`, `apps/web/src/components/tasks/task-comments-section.tsx`, `apps/web/src/features/projects/task-comment-api.ts`, `apps/web/src/types/task-comment.ts`.
  - **Feature 11 — met.** Committed `c1f14c3` (`feat(project): add project membership and visibility controls (Feature 11)`). Repository evidence: `apps/api/src/services/project-access.ts` (`resolveProjectAccess` resolves active workspace membership + project read access with opaque 404s), `apps/api/src/policies/workspace.policy.ts`, `apps/api/src/services/project-membership.service.ts`, `apps/api/tests/project-membership.test.ts`, and project access DTOs used by the web project/task pages.
- **Dependency conclusion:** All Feature 27 dependencies are committed and the required APIs are present. No blocker prevents architecture or implementation.
- **Related precedent (not a dependency):** Feature 26 (`8effd21`) established the post-commit publisher and project-room query-invalidation patterns. F27 follows those patterns rather than introducing a second event system.

### In scope (overview, plus approved extension)

- Broadcast newly persisted comment creates to authorized project viewers (overview requirement).
- Broadcast committed comment edits and soft-deletes to the same authorized viewers (user-requested extension approved during spec review, using the same event contract).
- Update comment query cache or invalidate the relevant paginated comment query.
- Add lightweight active-viewer presence for project/task viewers, clearly separate from persisted membership/assignment.
- Clean presence up on disconnect, timeout, or revoked access.
- Prove comment broadcasts occur only after the relevant database transaction commits.
- Recover authoritative comment history through REST after reconnect.

### Out of scope (honored)

- Audio/video calls, typing indicators, direct messages, group chat.
- Durable presence history or presence as an authorization signal.
- Guaranteed delivery of every transient presence event.
- Mention notifications (F28 owns notifications). Reaction mutations remain the existing REST endpoints; this amendment only adds identifiers-only realtime change events for committed reaction changes.
- Real-time project activity feed delivery beyond query invalidation.
- Redis Socket.IO adapter, BullMQ/Redis, transactional outbox, S3, email, or push delivery.
- New REST endpoints, database tables, migrations, environment variables, or packages.

### Overview acceptance criteria → test matrix

| Overview acceptance criterion | Planned verification |
|---|---|
| A newly posted comment appears for connected authorized viewers without refresh. | API socket test: two authorized project sockets receive `comment:changed` with `action: "created"` after a successful `POST .../comments`; frontend hook test: matching event invalidates the comment/task/activity queries. |
| Comment history remains available through the API after reconnect. | API test: comment persists and is returned by `GET .../comments` after disconnect/reconnect; frontend reconnect test invalidates comment queries. |
| Presence is limited to authorized users and expires after disconnect/timeout. | Socket test: project-room join/leave/disconnect updates presence; a socket outside the project room receives no presence event; revocation test removes the user. |
| Revoked users no longer receive project/task events or presence details. | Reuse F25 eviction; test project-membership removal updates presence and prevents subsequent comment/presence events. |
| Persist comments before broadcasting. | Service test/inspection: publisher called only after the comment transaction resolves; failed/denied creates, edits, and deletes emit no event. |
| XSS-safe rendering after live update. | Event carries no comment body; comments continue to render plain text from the existing REST DTO. |
| Events stay inside authorized scope. | Socket test: another project and non-member socket receive neither comment nor presence events. |

**User-requested extension (beyond the overview minimum), added 2026-12-08:** comment edits and soft-deletes also broadcast `comment:changed` so connected viewers converge without a refresh. Verified by the edit/delete rows in the test matrix.

### Documented refinements / decisions

1. **Presence is project-scoped, not task-scoped.** The overview allows project or task presence. Feature 27 derives presence from authorized membership in the existing `project:<projectId>` room instead of adding task rooms or a persisted presence store. This keeps the F25 room/eviction model authoritative and makes revocation behavior consistent. The UI labels it “Viewing now” and never uses it for access decisions.
2. **Presence liveness uses Socket.IO’s existing heartbeat/disconnect lifecycle.** No custom presence heartbeat event, TTL table, or periodic DB sweep is added. Socket.IO ping/pong detects dead transports; `disconnect` removes presence. This is the “short expiry/heartbeat approach” for this feature. Consequence: a background tab that remains connected can still appear as viewing until it disconnects; presence is an approximation, not proof of focus.
3. **Comment changes use one `comment:changed` event with an `action` discriminator.** Actions are `created`, `updated`, `deleted`, and `reaction_updated`. A single event name keeps the client handler and Zod schema small. Reactions remain REST-authoritative and use existing REST mutations, but committed reaction add/remove changes emit identifiers-only realtime events. This extends the overview's minimum "newly persisted comment" broadcast without changing REST authorization or persistence.
4. **Comment events carry identifiers only, not the body.** The event contains `action`, `workspaceId`, `projectId`, `taskId`, `commentId`, `actorUserId`, and `occurredAt`. The client invalidates the authoritative comment query; this avoids user-specific `canEdit/canDelete` flags, body/emoji payload duplication, and a second XSS surface.
5. **Reuse the project room for comment events.** Under F11, project read access grants access to the project's tasks and their comments. The project room is therefore the correct delivery scope for comment changes. No task-scoped room or broad workspace broadcast is introduced.
6. **Presence viewer list is bounded.** Unique viewers are capped at 20 entries in the event payload, with `viewerCount` carrying the full count. The UI shows a compact subset. This prevents an unbounded socket payload.
7. **No new persistence or infrastructure.** Presence is process-local and ephemeral; a server restart clears it. Comment events are best-effort delivery signals; committed MySQL + REST are authoritative. No outbox is required for F27.
8. **Every action is invalidate-and-refetch only.** The client never applies an edit or delete from an event payload. `updated` and `deleted` events still contain no body; after invalidation the list returns the committed body or tombstone. Out-of-order or duplicate actions are harmless because REST is authoritative.

## 2. Goal / non-goals

### Goal

Add a small, secure real-time layer on top of F25/F20: after a task comment is created, edited, or soft-deleted, notify authorized project viewers; on the web client, refresh the comment/count/activity state without a page reload. Show a lightweight “who is viewing this project” presence badge derived from authorized project-room membership, with automatic cleanup on leave, disconnect, or access revocation.

### Non-goals

- No typing indicators, presence history, or “last seen” persistence.
- No task-level presence rooms or per-task presence UI in this feature.
- No comment body, mention list, reactions, or user-specific permissions in socket payloads.
- Reaction REST endpoints remain the source of mutation; realtime emits only identifiers-only `comment:changed` (`action: "reaction_updated"`) after a committed add/remove.
- No notification records, unread counts, or email delivery.
- No Redis adapter, BullMQ, outbox, S3, or new package installation.
- No new REST endpoints, Prisma models, migrations, or environment variables.
- No offline editing or guaranteed event replay.

## 3. User flows

1. **Live comment on task detail (create).** User A and User B have access to the same private project and are viewing the same task. A posts a comment. The API commits the comment, mentions, and `TASK_COMMENT_CREATED` activity, then publishes `comment:changed` with `action: "created"` to the project room. B's project-realtime hook invalidates the comment query, task detail query (`commentCount`), task activity query, and project activity query. The comments section refetches the active page and shows the new comment when it belongs to that page; a polite “New comment added” notice announces the update.
2. **Live comment edit.** A edits their own comment. The API commits the body/mention changes and `editedAt`, then publishes `comment:changed` with `action: "updated"`. B refetches and sees the updated body and edited timestamp. A's own UI already reflects the PATCH response; invalidation still runs so A's other tabs converge.
3. **Live comment delete.** A (author) or a project manager deletes a comment. The API commits the soft delete (empty body, `deletedAt`, removed mentions/reactions), then publishes `comment:changed` with `action: "deleted"`. B refetches; the comments section renders the existing tombstone and the active comment count decreases. No deleted body or tombstone text is broadcast.
4. **Comment on another task / another project.** A comment event for a different task is ignored by the open task detail. A socket in another project room never receives the event. A non-member cannot obtain the project room.
5. **Presence join.** B opens the project board/list or a task detail page. The existing F26 hook joins the project room. The server records the socket in the project room and emits a fresh `presence:updated` snapshot to that room. The presence badge shows unique authorized viewers by display name.
6. **Presence leave/disconnect.** B navigates away, closes the tab, loses transport, or signs out. The socket leaves the project room or disconnects; the server removes B from the presence snapshot and emits an updated snapshot to remaining viewers. Multiple tabs for the same user do not create duplicate viewer entries.
7. **Presence revocation.** A workspace/project membership is removed while B is connected. F25 eviction removes B's socket from the affected project room(s) and emits `realtime:authorization-revoked`. The server emits an updated presence snapshot to the remaining room. B's client clears presence and stops receiving comment/presence events for that project.
8. **Reconnect recovery.** B reconnects. The hook rejoins the project room, receives a current presence snapshot, and invalidates comment/task/activity queries. Comments and edits already persisted in MySQL are returned by REST; missed deletes appear as tombstones. Missed transient presence events are replaced by the next snapshot.
9. **Realtime disabled/unavailable.** `REALTIME_ENABLED=false` or a socket connection failure leaves REST comments fully functional. No presence badge is shown; comment create/edit/delete still succeeds. The client does not block or error the page because presence is unavailable; other viewers see changes on their next REST refetch.

## 4. Assumptions / unresolved questions

- **A1 (presence scope):** Project-level presence is sufficient; task-level presence is deferred. This follows the overview's “project or task” allowance and avoids new task rooms and per-task registry state.
- **A2 (presence identity):** The presence payload exposes only `userId` and `displayName` (max 80 chars, matching the existing profile limit). No email, role, avatar URL, task name, or membership status is included.
- **A3 (presence privacy):** Project viewers can already discover eligible comment authors/mention candidates and project members. Showing project-viewing display names only to current project-room members is acceptable for this portfolio feature. A future privacy/opt-out setting is out of scope.
- **A4 (comment pagination):** Comments remain oldest-first, paginated (`page` default 1, `limit` max 50/default 20). Edits keep the original `createdAt` and page position. Soft-deletes leave an in-place tombstone (body omitted, `isDeleted`) while the active total excludes deleted comments. Live invalidation refreshes the active page, `commentCount`, and activity. If the changed comment is on a later page than the one loaded, the polite notice and updated total indicate new content; the user can use the existing “Load more” flow. The feature does not auto-jump pagination or reorder comments.
- **A5 (event payload):** No comment body is sent over Socket.IO for any action, including edits and deletes. This is intentional and avoids relying on per-recipient DTO permission flags.
- **A6 (presence liveness):** Presence follows live project-room membership and Socket.IO's built-in ping/pong timeout. No separate heartbeat interval or stale-entry TTL is added.
- **A7 (single instance):** Presence and emits are process-local. Multi-instance delivery requires the Redis adapter, which is out of scope. A server restart clears presence; clients rejoin and receive a new snapshot.
- **A8 (comment UX follow-up):** On task detail open, the comments UI scrolls to the latest loaded comment. After a successful local comment post, the UI moves to/show the latest comment (loading the last page when needed) so the new comment is visible without manual scrolling. This is presentation behavior only; comments remain oldest-first and paginated by the existing REST contract.
- **A8 (fan-out):** Comment events are emitted once to the project room, not per user. Presence snapshots are emitted to the project room after membership changes.
- **Unresolved blocking questions:** none identified.
- **Non-blocking future questions:** task-level presence, avatar URLs, presence opt-out, richer reaction event payloads, and multi-instance Redis delivery. None are required for this feature.

## 5. Acceptance criteria

1. A successful `POST /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments` commits the comment, mentions, and activity, then emits `comment:changed` with `action: "created"` to `project:<projectId>` only.
2. A successful `PATCH .../comments/:commentId` by the author commits the allowed body/mention changes and `editedAt`, then emits `comment:changed` with `action: "updated"` to the project room.
3. A successful `DELETE .../comments/:commentId` by the author or a project manager commits the soft delete (tombstone, cleared mentions/reactions), then emits `comment:changed` with `action: "deleted"` to the project room.
4. Authorized sockets currently in the project room receive the event for each action; sockets in another project, non-members, and disconnected sockets do not. The payload contains no comment body, mention text, reactions, or permission flags for any action.
5. A failed/denied/validation-error/conflict comment request, or a transaction that does not commit, emits no `comment:changed` event.
6. The web project-realtime hook handles a matching `comment:changed` by invalidating the task's comment queries, task detail query, task activity query, and the project activity query. It shows an accessible, action-specific notice (“New comment added”, “Comment updated”, “Comment deleted”) when the actor is not the current user on the open task; self-originated events still invalidate queries so other tabs converge.
7. Reconnect causes the same invalidation/refetch so persisted comments, edits, and tombstones remain available even if events were missed.
8. `presence:updated` is emitted after project-room join/leave, socket disconnect, and access eviction. Viewers are unique by user, sorted deterministically, and capped at 20 with a total `viewerCount`.
9. Presence is visible only to current project-room members, contains only display-safe user summary fields, and is never used by the server or client as an authorization decision.
10. Revoked users are removed from presence and receive no subsequent project comment/presence events. Existing F25 session/workspace/project eviction semantics are preserved.
11. Presence is announced accessibly as live context, is distinguishable from project membership/assignment, and degrades to no badge when realtime is unavailable.
12. No new REST endpoints, Prisma schema/migrations, environment variables, packages, Redis, BullMQ, outbox, S3, or notification side effects are introduced.
13. Existing comment REST behavior, soft-delete tombstones, comment pagination, XSS-safe plain-text rendering, and F25/F26 realtime tests remain green.

## 6. API endpoints (all under `/api/v1`)

F27 adds **no HTTP endpoints**. The existing comment endpoints are reused unchanged; the only new transport behavior is Socket.IO. The following contracts are relevant to the feature and are the event sources.

### Reused comment endpoints

| Method/path | AuthZ | Request | Success | Relevant errors |
|---|---|---|---|---|
| `GET /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments` | Authenticated + task/project read access. | Query `page` int ≥1 default 1; `limit` int 1..50 default 20. | `200 { data: { items: CommentDto[], page, limit, total } }`. Existing `CommentDto` shape (author summary, plain-text `body` or `null` tombstone, mentions, reactions, timestamps, `isDeleted`, `canEdit/canDelete/canReact`). | `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `404` inaccessible project/task. |
| `POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments` | Authenticated + `canWriteTaskAccess`; project/task not archived; mention eligibility checked. | Body `{ body: string(1..2000 trimmed), mentionUserIds?: string[] (max 20 unique) }`. | `201 { data: { comment: CommentDto } }`. | `400 VALIDATION_ERROR` / `INVALID_MENTION`, `401`, `403 FORBIDDEN`, `404`, `409 PROJECT_ARCHIVED` / `TASK_ARCHIVED`. |
| `PATCH /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId` | Authenticated + author only + `canWriteTaskAccess`; project/task not archived; comment not deleted. | Body `{ body?: string(1..2000 trimmed), mentionUserIds?: string[] (max 20 unique) }`, at least one field. | `200 { data: { comment: CommentDto } }` with updated body/mentions and `editedAt`. | `400 VALIDATION_ERROR` / `INVALID_MENTION`, `401`, `403 FORBIDDEN` (not author / no write access), `404 COMMENT_NOT_FOUND`, `409 PROJECT_ARCHIVED` / `TASK_ARCHIVED` / `COMMENT_DELETED`. |
| `DELETE /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId` | Authenticated + (author with write access) or project manager; project/task not archived. | No body. | `200 { data: { comment: CommentDto } }` soft-deleted tombstone (`isDeleted`, `body: null`, mentions/reactions empty). | `401`, `403 FORBIDDEN`, `404 COMMENT_NOT_FOUND`, `409 PROJECT_ARCHIVED` / `TASK_ARCHIVED` / `COMMENT_DELETED`. |

Existing reaction REST endpoints remain unchanged as the mutation surface. Their committed add/remove now also publish `comment:changed` (`action: "reaction_updated"`) as identifiers-only realtime state-change events. No presence REST endpoint is added; presence is ephemeral socket state.

### Socket namespace / path

- Existing Socket.IO server/path (default `/socket.io`) and handshake auth (`handshake.auth.token`, never query string) from F25.
- Existing server-managed room `project:<projectId>`. No new room type.
- Existing join/leave payloads and validation are unchanged. Joining a project room requires current `resolveProjectAccess` read access.
- Presence is derived from sockets currently in the project room; no client-supplied room name or presence payload is trusted.

### New server-to-client event: `comment:changed`

Emitted to `project:<projectId>` after the relevant comment transaction commits. One event name covers all three actions.

```json
{
  "v": 1,
  "action": "created",
  "workspaceId": "cuid",
  "projectId": "cuid",
  "taskId": "cuid",
  "commentId": "cuid",
  "actorUserId": "cuid",
  "occurredAt": "2026-12-08T12:00:00.000Z"
}
```

- `action` is `"created" | "updated" | "deleted"`.
- `actorUserId` is the authenticated user who created, edited, or deleted the comment.
- `occurredAt` is derived from the committed row: `createdAt` for `created`, `editedAt` for `updated`, and `deletedAt` for `deleted`.
- No `body`, `mentions`, `reactions`, `canEdit`, `canDelete`, email, role, or token fields are sent for any action.
- Delivery is best-effort. The REST list is authoritative; the event only signals that a refetch is needed.

### New server-to-client event: `presence:updated`

Emitted to `project:<projectId>` after a project-room membership change (join, leave, disconnect, or access eviction) or when the server closes. It is a complete snapshot, not a delta.

```json
{
  "v": 1,
  "workspaceId": "cuid",
  "projectId": "cuid",
  "viewers": [{ "userId": "cuid", "displayName": "Ada Lovelace" }],
  "viewerCount": 1,
  "occurredAt": "2026-12-08T12:00:00.000Z"
}
```

- `viewers` contains unique users, sorted by `displayName` then `userId`; maximum 20 entries.
- `viewerCount` is the total unique user count and is ≥ `viewers.length`.
- No email, role, avatar, task name, or membership status is included.
- The event is ephemeral; no persistence or history is created.

### Socket error behavior

- No new client-to-server events or acknowledgements are added, so F25's validation/ack behavior is unchanged.
- The comment publisher validates the server-derived payload before emit and logs invalid payload/emit failures without throwing or changing the already-committed HTTP response.
- Presence snapshots are built from server state; invalid snapshots are skipped and logged. Presence failures must not affect the project room or REST requests.

## 7. Zod schemas / environment

### HTTP schemas

No changes. Existing `apps/api/src/schemas/task-comment.schemas.ts` remains authoritative for comment params/query/body, including `updateTaskCommentSchema` (at least one of `body`/`mentionUserIds`). No mass-assignment changes are needed.

### New realtime payload schemas

Add to `apps/api/src/realtime/realtime.schemas.ts`:

```ts
export const COMMENT_CHANGED_ACTIONS = ['created', 'updated', 'deleted'] as const;

export const commentChangedPayloadSchema = z.object({
  v: z.literal(1),
  action: z.enum(COMMENT_CHANGED_ACTIONS),
  workspaceId: z.string().cuid(),
  projectId: z.string().cuid(),
  taskId: z.string().cuid(),
  commentId: z.string().cuid(),
  actorUserId: z.string().cuid(),
  occurredAt: z.string().datetime(),
});

export const presenceViewerSchema = z.object({
  userId: z.string().cuid(),
  displayName: z.string().trim().min(1).max(80),
});

export const projectPresencePayloadSchema = z
  .object({
    v: z.literal(1),
    workspaceId: z.string().cuid(),
    projectId: z.string().cuid(),
    viewers: z.array(presenceViewerSchema).max(20),
    viewerCount: z.number().int().min(0),
    occurredAt: z.string().datetime(),
  })
  .refine((value) => value.viewerCount >= value.viewers.length, {
    message: 'viewerCount must be at least the number of returned viewers',
    path: ['viewerCount'],
  });
```

No new client-to-server schemas: F25 room join/leave and handshake validation remain the only inbound boundaries.

### Environment changes

None. Existing `REALTIME_ENABLED`, `REALTIME_MAX_CONNECTIONS_PER_USER`, and `REALTIME_HANDSHAKE_TIMEOUT_MS` are reused. Presence limits are code constants (`PROJECT_PRESENCE_MAX_VIEWERS = 20`); Socket.IO's existing ping/pong settings provide liveness.

## 8. Authentication, authorization, and trust boundaries

### HTTP

- Existing `requireAuth` and `req.auth.userId`/`sessionId` semantics are unchanged.
- Comment access remains exactly F20: `resolveProjectAccess` first, task scoped by `workspaceId + projectId + taskId`, `canWriteTaskAccess` for creation, archived guards, and mention eligibility. Edits require authorship plus write access; deletes require authorship with write access or project-manage permission. Actor identity is server-derived; no author, role, timestamps, or access flags are accepted from the body.
- The comment response DTO remains the F20 DTO. No new fields are returned and no raw Prisma record is exposed.

### Socket

- Handshake auth is F25's JWT + DB session verification. Socket identity comes only from `socket.data.userId`/`sessionId`.
- Project room join remains F25's `resolveProjectAccess` check. Presence and comment events are only emitted to the server-managed project room; a client cannot choose a room name.
- No presence payload is accepted from the client. Presence is derived entirely from authorized room membership and server-side user summary data.
- Presence is **not** authorization. API/socket access checks remain independent of whether a user appears in a presence snapshot.
- Comment event fields are server-derived from the committed comment row (`id`, `taskId`, `createdAt`/`editedAt`/`deletedAt`) and the validated route/project scope. The service passes the action and actor explicitly; the event contains no client-supplied data.
- Revocation follows F25: session logout/revocation disconnects sockets; workspace/project membership removal evicts the socket from affected project rooms. The presence snapshot is recomputed after eviction, and the revoked socket must not receive later project events. The existing `realtime:authorization-revoked` event informs the client to clear presence state.
- Cross-tenant/cross-project IDs remain scoped by validated params and database checks; no global broadcast exists.

### Trusted server-derived fields

- Actor: `socket.data.userId` for socket-derived state; `req.auth.userId` for HTTP.
- Comment event: `action` from the executed service operation; `workspaceId`, `projectId`, `taskId` from the authorized service call; `commentId`, `actorUserId`, and `occurredAt` from the committed comment row.
- Presence: `userId` from the authenticated socket; `displayName` from the authenticated user record cached at connection time. No client-supplied display name is accepted.
- Timestamps and viewer counts are server-generated.

## 9. Prisma models, relations, constraints, indexes, and migration

- **No Prisma schema changes. No migration.**
- F20's existing models remain:
  - `TaskComment` (`workspaceId`, `projectId`, `taskId`, `authorUserId`, body, `editedAt`, `deletedAt`, `deletedByUserId`, timestamps; indexes on `[taskId, createdAt, id]`, `[projectId, createdAt]`, `[workspaceId, createdAt]`, `[authorUserId]`).
  - `TaskCommentMention` and `TaskCommentReaction` unchanged.
- Comment events use the already-committed row; no additional comment query/index is required. The task-detail `commentCount` query continues to use the existing scoped count that excludes soft-deleted rows.
- Presence has no database model. It lives only in the F25 in-memory realtime registry/process and disappears on disconnect, eviction, or server shutdown.
- Deletion/retention: existing F20 soft-delete/tombstone behavior is unchanged; F27 only broadcasts the tombstone transition. Presence has no history to retain. No new S3 or queue cleanup is relevant.
- Migration risk: none for F27. Do not create an empty migration.

## 10. Query shape, pagination, transactions, concurrency, and scale

- **Comment writes:** existing F20 `$transaction` blocks own create (comment + mentions + `TASK_COMMENT_CREATED` activity), update (mention replacement + body/`editedAt`), and soft-delete (clear mentions/reactions + tombstone fields). F27 calls the publisher only after each transaction promise resolves successfully. The publisher does not run inside a transaction and does not re-query the comment.
- **Comment event failure:** publisher validation/emit errors are caught and logged. The committed comment change and successful HTTP response remain valid; clients recover via REST/refetch.
- **Comment list:** unchanged, bounded `skip/take`, `page`/`limit`, stable `createdAt asc, id asc`, max 50. No N+1 changes. The event triggers invalidation of active comment queries; TanStack Query refetches the active page only. The active total excludes soft-deleted comments, while the page items retain in-place tombstones as F20 defines.
- **Presence aggregation:** registry tracks project-room membership per socket. Computing a snapshot is O(number of sockets in that project room), unique by user. Joining/leaving is O(1) map work. No database query occurs on presence changes; the user display name is cached at socket connection with one indexed primary-key lookup.
- **Presence payload bound:** max 20 viewer summaries; `viewerCount` carries the total. Deterministic sort by display name then user ID. No unbounded list is emitted.
- **Concurrency:** comment events and presence snapshots are idempotent signals. Duplicate or out-of-order `comment:changed` events only cause redundant invalidation; the latest REST state wins, so an `updated` or `deleted` event is never applied directly. Presence snapshots are complete state, so the latest snapshot wins; stale snapshots are harmless. No optimistic write to the database is introduced.
- **Scale:** single-process, in-memory presence and project-room fan-out are consistent with the portfolio/MVP scope. A comment burst can cause repeated active-query refetches; acceptable for small teams, with batching/debouncing as a future optimization if measured. Multi-instance delivery requires a Redis adapter and is out of scope. No claim of horizontal scale is made.

## 11. Service / repository decision

- **Service: extend the existing `task-comment.service.ts`.** F20 already owns the comment transactions, authorization, mentions, and activity. Add post-commit `publishCommentChanged(...)` calls after the create, update, and delete transactions return. This keeps the workflows in one place and guarantees publish-after-commit for every action.
- **New publisher module: `apps/api/src/realtime/comment-realtime.publisher.ts`.** Mirrors F26's `task-realtime.publisher.ts`: no-op when realtime is disabled/uninitialized, validate with Zod, emit only to `project:<projectId>`, log failures without throwing. This is a focused transport helper, not a generic event bus.
- **Realtime presence: extend `apps/api/src/realtime/realtime-registry.ts` and `realtime-server.ts`, with a small pure helper (for example `realtime-presence.ts`) for snapshot construction/validation.** The registry already owns socket/project-room membership and revocation; presence must come from that same source to keep eviction correct. A separate presence service with a second source of truth would risk stale/unauthorized viewers.
- **No new repository layer.** The only new DB read is the authenticated user's display name at socket connection (primary key lookup). Comment queries already exist and are appropriately bounded.
- **No new controller or REST route.** HTTP comments remain F20. Realtime handlers are small Socket.IO handlers, not Express controllers.
- **Frontend:** extend the existing project-realtime hook rather than adding an independent project-room join/leave lifecycle. This avoids reference-count conflicts when presence and task/comment events are used on the same page.

## 12. React routes, pages, components, API client, and server state

### Routes/pages

- No new routes.
- Reuse:
  - Project board page (already calls `useProjectTaskRealtime`).
  - Task list page (already calls `useProjectTaskRealtime`).
  - Task detail page (already calls `useProjectTaskRealtime`).
- The project overview page is not required to join the project room in F27; presence is shown on the board, list, and task detail surfaces. Adding it to the overview is a non-blocking future enhancement.

### Realtime hook

Extend `apps/web/src/features/projects/use-project-task-realtime.ts` (or extract a shared project realtime hook in the same feature folder) to own the single project-room subscription and return presence state:

```ts
interface UseProjectTaskRealtimeOptions {
  workspaceId: string | undefined;
  projectId: string | undefined;
  enabled?: boolean;
  currentUserId?: string | undefined;
  taskId?: string | undefined; // task detail only
  onTaskChanged?: (payload: TaskChangedPayload) => void;
  onCommentChanged?: (payload: CommentChangedPayload) => void;
}

interface ProjectRealtimeState {
  viewers: PresenceViewer[];
}
```

Behavior:

- On connect/reconnect: emit `realtime:join-project` (existing), invalidate board/task queries (existing). If `taskId` is provided, additionally invalidate `['task-comments', workspaceId, projectId, taskId]`, `['task', workspaceId, projectId, taskId]`, and `['task-activity', workspaceId, projectId, taskId]`. Invalidate `['workspaces', workspaceId, 'projects', projectId, 'activity']` where the project feed is active.
- On `comment:changed`:
  - Ignore events for another workspace/project.
  - If `taskId` is provided and `payload.taskId !== taskId`, ignore.
  - If no `taskId` is provided, ignore comment-specific invalidations (board/list do not display comments).
  - Invalidate the matching task's comment query prefix, task detail, task activity, and project activity for every action (`created`, `updated`, `deleted`).
  - Call `onCommentChanged` for a matching task only when `payload.actorUserId !== currentUserId`, to avoid duplicating the local mutation's own feedback. Query invalidation still occurs for self events so other tabs converge.
- On `presence:updated`:
  - Ignore events for another project.
  - Replace local `viewers` state with the snapshot (dedupe by `userId` defensively).
  - Clear `viewers` on socket `disconnect` and on `realtime:authorization-revoked` with a project/workspace/session scope.
- On cleanup/unmount: remove listeners, clear viewers, and keep the existing `realtime:leave-project` behavior. Do not create a second join/leave lifecycle for presence.
- If realtime is disabled or `connectRealtime()` returns null, return empty viewers and leave REST pages unaffected.

Presence is ephemeral local hook state, not TanStack Query server data and not a global store. Comment/task/activity cache invalidation remains the authoritative server-state mechanism.

### Components

- **New `apps/web/src/components/projects/project-presence.tsx`.**
  - Props: `viewers: PresenceViewer[]`.
  - Renders a compact “Viewing now” badge with up to three display names/initials; overflow as “+N”.
  - Uses a `role="status"`/`aria-live="polite"` region and an accessible label (“Active project viewers: Ada, Grace, and 2 more”).
  - Includes a tooltip or helper text that presence is live/approximate and not project membership or assignment.
  - Renders nothing when the list is empty; never blocks page content.
  - No interactive controls; no focus trap. Names are text, not color-only.
- **Task detail page:** use the hook return values, render `ProjectPresence` near the task header, and show a polite inline notice when `onCommentChanged` fires with an action-specific message (“New comment added”, “Comment updated”, “Comment deleted”). Include a dismiss button; no manual refresh is required because queries are invalidated. The notice must not overwrite the existing remote-task-change banner.
- **Board/list pages:** use the hook return values and render `ProjectPresence` in their headers. They do not need comment-specific invalidation.
- **Existing `TaskCommentsSection`:** no API/query-key redesign. It continues to render plain-text comments and tombstones from REST and load pages. Its active query refetches after invalidation. No comment body is rendered from socket data.
- **API client:** no new methods. `apps/web/src/types/realtime.ts` gains `CommentChangedAction`, `CommentChangedPayload`, `PresenceViewer`, and `ProjectPresencePayload`; comment REST client/types remain unchanged.
- **Tests/mocks:** update page tests that mock `useProjectTaskRealtime` to return `{ viewers: [] }` and accept the new optional `taskId`/callbacks.

### UI states / accessibility

- Presence: no loading spinner (socket presence is optional); empty list renders nothing; one/many viewer states are text-backed; reconnect temporarily empties the badge until the new snapshot. Use `aria-live="polite"` but avoid announcing on every duplicate snapshot.
- Comment live notice: `role="status"`, `aria-live="polite"`, dismissible; do not steal focus. The message reflects the action but never includes the comment body. Existing comment loading/empty/error/permission states remain.
- Permission-aware UI is unchanged: comment composer/actions are still controlled by existing REST-based access and server checks; presence never grants controls.
- If realtime/comment event delivery fails, the page still loads and mutations still work through REST.

## 13. Socket.IO events, authentication, rooms, after-commit behavior

| Direction | Event | Room | Timing | Payload |
|---|---|---|---|---|
| server → client | `comment:changed` | `project:<projectId>` | After the create/update/delete comment transaction commits, never inside it | `action` + IDs + timestamp only (no body) |
| server → client | `presence:updated` | `project:<projectId>` | After project-room join/leave/disconnect/eviction registry update | Full unique viewer snapshot, max 20 + total count |
| client → server | existing `realtime:join-project` / `leave-project` | F25-authorized project room | Unchanged | Existing Zod-validated payloads |
| server → client | existing `realtime:authorization-revoked` | Per F25 | On session/workspace/project revocation | Existing payload |

### Presence lifecycle

1. Socket authenticates via F25 and loads a cached `displayName` with one primary-key user lookup.
2. `realtime:join-project` validates current `resolveProjectAccess`, joins `project:<projectId>`, and records the socket in the registry.
3. Server emits a fresh `presence:updated` snapshot to the project room (including the joining viewer).
4. On leave, disconnect, or eviction, the registry removes the socket/user association and the server emits a new snapshot to the remaining room. Multiple sockets for one user produce one viewer entry; the user remains until the last socket leaves.
5. No presence event is emitted to a socket after it has been removed from the project room. The revoked socket may receive F25's revocation notice, but not subsequent comment/presence events.
6. Socket.IO ping/pong detects dead transports; disconnect cleanup is the expiry mechanism. No separate presence table, timer, or heartbeat event is added.

### Comment lifecycle

1. `createTaskComment` validates auth/access/task state/mentions and completes the existing transaction (comment + mentions + activity). After commit it publishes `comment:changed` with `action: "created"`.
2. `updateTaskComment` validates access/authorship/task state/mentions and completes the existing transaction (mention replacement + body and `editedAt`). After commit it publishes `comment:changed` with `action: "updated"`.
3. `deleteTaskComment` validates access/delete permission/task state and completes the existing transaction (clear mentions/reactions + tombstone fields). After commit it publishes `comment:changed` with `action: "deleted"`.
4. The publisher validates the payload and emits to the project room. Realtime disabled/no server -> no-op.
5. Validation, authorization, archived, mention, conflict, and transaction failures never reach the publisher. Event emit/log failure does not affect the HTTP response.
6. Reaction add/remove publishes `comment:changed` with `action: "reaction_updated"` only after the REST mutation succeeds/commits. The payload carries identifiers only; clients refetch the comment DTO through REST.

No Redis adapter, outbox, BullMQ, S3, email, or notification fan-out is introduced. Missed comment/presence events are recovered by REST refetch/reconnect; presence has no durable history.

## 14. Test matrix

### API / Socket.IO integration (Vitest + Supertest + `socket.io-client`, real MySQL test DB)

Create `apps/api/tests/realtime.comment-presence.test.ts` (or split presence and comment tests if clearer), reusing the F25/F26 server setup pattern.

- Authorized project sockets A and B join the same project room; A posts a comment through REST; both receive `comment:changed` with `action: "created"` after the 201 response, with correct IDs and timestamp and no `body`.
- A edits their comment through `PATCH`; both sockets receive `action: "updated"` after the 200 response with correct IDs/timestamp and no `body`; `GET .../comments` returns the updated body and `editedAt`.
- The author (and a project manager, for delete) removes a comment through `DELETE`; both sockets receive `action: "deleted"` after the response with no `body`; `GET .../comments` returns the tombstone (`isDeleted`, `body: null`), mentions/reactions cleared, and the active total decremented.
- A socket joined to another project receives no `comment:changed` for any action; a non-member cannot join the project room; an unauthenticated client cannot connect.
- Failed mutations emit no event for any action: validation error, invalid mention, editing another author's comment, deleting without permission, archived task/project, already-deleted comment; assert with a bounded timeout.
- Comment events are emitted after commit: mutation returns success and the event arrives; the committed state is visible through REST.
- Reconnect: disconnect B, reconnect and rejoin, then `GET .../comments` still returns persisted comments, edits, and tombstones; no event replay is required.
- Presence: joining a project room emits a snapshot containing the viewer; a second socket for the same user does not duplicate the viewer; leaving/disconnecting removes the viewer and emits an updated snapshot to the remaining socket.
- Presence auth: a socket in another project room receives no presence updates; a non-member join is denied; an evicted project member is removed from presence and receives no subsequent comment/presence events.
- Session revocation/workspace membership removal reuses F25 eviction; assert affected presence snapshots and no subsequent events.
- Payload schemas: unit tests accept valid payloads for all three actions and reject missing IDs, unknown actions, overlong viewer arrays, and `viewerCount < viewers.length`.
- Presence cap: unit test/registry test that more than 20 unique viewers produces 20 sorted summaries and the full `viewerCount`.
- Existing `apps/api/tests/task-comments.test.ts` remains green (REST behavior, pagination, mentions, tombstone, reactions, XSS-safe text).
- Existing `apps/api/tests/realtime.test.ts` and `realtime.task-events.test.ts` remain green.

### Frontend (Vitest/RTL)

- Hook unit test with a mocked `connectRealtime` socket and `QueryClient`:
  - matching `comment:changed` with each action invalidates `['task-comments', ...]`, `['task', ...]`, `['task-activity', ...]`, and project activity;
  - event for another project/task is ignored;
  - reconnect/join invalidates the same queries when `taskId` is provided;
  - `onCommentChanged` fires only for a matching task and non-self actor, with the action preserved;
  - `presence:updated` sets unique viewers, replaces snapshots, and clears on disconnect/revocation.
- `ProjectPresence` rendering: empty, one viewer, multiple, overflow, accessible label/live region, and explicit “live presence, not membership” text.
- Task detail page: renders presence from the hook; displays and dismisses the action-specific live notice; existing remote-change banner still works.
- Board/list pages: render presence without changing task/comment behavior; existing tests updated for the hook return shape.
- Existing task detail/comments tests remain green (plain-text rendering, pagination, permissions, tombstone).

### Unit

- `commentChangedPayloadSchema` (all actions plus invalid action) and `projectPresencePayloadSchema` validation.
- Realtime registry presence aggregation: unique users, multiple sockets, deterministic order, cap, leave/disconnect/eviction cleanup, and display-name caching assumptions.
- No database migration tests are needed (no schema change).

### Critical E2E / manual

- If the existing Playwright setup has an authenticated fixture, add a two-context flow: two users open the same task, one posts a comment, the other sees it without reload; the author edits and deletes, and the other context sees the edited body and tombstone; presence appears for both; closing one context removes that viewer.
- Otherwise, required manual verification: start API/web, log in as two users with project access, open the same task in two browsers, post a comment, confirm the second view updates and comment count/activity refresh; edit and delete the comment and confirm both views converge; confirm presence shows/deduplicates; close/disconnect one browser; remove project access and confirm events/presence stop; reconnect and confirm history remains. Record manual checks as user-performed, not agent-run.
- Existing Playwright smoke tests remain green; do not claim an authenticated E2E run unless it was actually configured and executed.

## 15. Security / performance / reliability risks

- **Authorization:** Comment/presence delivery relies on F25 project-room authorization and eviction. No client room name or presence payload is trusted. Edit/delete authorization remains F20 (authorship, write access, project-manage for delete). Test cross-project/non-member/revoked paths for every action.
- **Data minimization:** Comment events contain no body/mentions/reactions for create, update, or delete; presence contains only user ID and display name. No email, role, token, cookie, or private task text is emitted. A deleted comment's content is never broadcast.
- **XSS:** No new HTML rendering path; comments and tombstones are plain text from the existing REST DTO. Socket payloads never render raw comment content.
- **Presence privacy:** Presence reveals who is viewing a project to other authorized project viewers. This is intentional context, not persisted history. If product privacy changes, add an opt-out in a later feature.
- **Presence accuracy:** Socket.IO liveness is not proof of focus; background tabs may remain present until timeout/disconnect. UI labels presence as approximate/live and never uses it for authorization.
- **Revocation timing:** F25 eviction is the authority. Presence snapshots are recomputed after registry updates; transient final events during asynchronous room leave must not be treated as authorization. Tests assert no subsequent events after eviction.
- **Reconnect/duplicates:** Events are best-effort; duplicate/stale events only trigger refetches or replace snapshots. REST remains authoritative. Presence has no replay history. Out-of-order `comment:changed` actions are safe because payloads are never applied directly.
- **Fan-out/performance:** Presence snapshots are O(project-room sockets) on membership changes, capped at 20 payload entries; comment events invalidate active queries. Portfolio-scale acceptable; measure/debounce later if needed. Single-instance only.
- **Failure isolation:** Publisher/presence emit failures are logged and do not fail committed HTTP mutations or page loads. Realtime disabled is a supported mode.
- **No secrets in logs:** Log IDs/error summaries only; never log tokens, cookies, auth headers, comment bodies, or presence display-name lists unnecessarily.

## 16. Rollout / compatibility notes

- Additive socket event (`comment:changed`) and presence event; existing F25/F26 clients ignore unknown events. No REST contract or database change.
- The `action` discriminator is versioned inside the same `v: 1` payload; adding a future action would require a schema/client update but no database change. Unknown actions are rejected by server validation and ignored by client handlers.
- No package installation, environment variable, migration, Redis, BullMQ, outbox, S3, or notification work.
- Existing F20 comment behavior and F26 task events remain unchanged. The shared project hook must preserve its current task-change/reconnect behavior while adding comment/presence handling.
- Realtime disabled or unavailable: pages remain functional; no presence badge and no live comment notices; comment create/edit/delete persist and are fetched by REST.
- Multi-instance deployments would need a Redis adapter and a shared presence/event strategy; explicitly out of scope. Do not claim multi-instance presence.
- Approval gate: do not implement until the user explicitly approves this revised spec.

## 17. Implementation sequence (after approval)

1. Add realtime payload types and Zod schemas for `comment:changed` (three actions) and `presence:updated`.
2. Extend `RealtimeSocketData` with cached `displayName`; load it during socket setup with one indexed user lookup.
3. Extend `RealtimeRegistry` to aggregate unique project viewers and return affected projects on unregister/eviction; add the bounded snapshot helper.
4. Emit presence snapshots from `realtime-server.ts` after project join/leave, disconnect, and workspace/project eviction. Reuse F25 authorization/eviction; do not add inbound presence events.
5. Add `comment-realtime.publisher.ts`; call it from `task-comment.service.ts` after the create, update, and delete transactions commit, passing the correct action and committed timestamp.
6. Extend the web project-realtime hook for comment invalidation (all actions) and presence state; add `ProjectPresence` and the action-specific task-detail notice; wire board/list/task detail.
7. Add backend/frontend/unit tests; update existing mocks for the hook return shape.
8. Run targeted checks, then the full API/web suites, typecheck, lint, format check, and build; inspect the final diff and report exact outcomes. No migration commands are required.

## 18. Actual verification commands (repository)

Run from the repository root (`C:\Users\Asus\Desktop\Taskforge`) with the existing pnpm workspace:

```bash
# Targeted backend realtime/comment tests (after adding the new test file)
pnpm --filter @taskforge/api exec vitest run tests/task-comments.test.ts tests/realtime.test.ts tests/realtime.task-events.test.ts tests/realtime.comment-presence.test.ts

pnpm --filter @taskforge/api typecheck

# Targeted frontend checks (after adding/updating tests)
pnpm --filter @taskforge/web exec vitest run tests/task-detail.test.tsx tests/board-page.test.tsx tests/task-list-page.test.tsx tests/project-presence.test.tsx

pnpm --filter @taskforge/web typecheck

# Repository quality gates
pnpm format:check
pnpm lint
pnpm build
pnpm --filter @taskforge/api test
pnpm --filter @taskforge/web test

# Optional authenticated Playwright flow only if it is configured; otherwise manual two-browser verification
pnpm test:e2e
```

Notes:

- Do not run `prisma migrate`/database reset commands for F27; there is no schema change.
- `pnpm test:e2e` currently contains smoke coverage only; do not claim an authenticated realtime E2E pass unless a fixture/flow is added and actually run.
- Report exact pass/fail output and any environment blockers (MySQL, Redis not required for F27, browser/auth fixtures). Never claim manual verification as agent-performed.

## 19. Approval checklist

- [x] User requested realtime edit/delete broadcasts during spec review (2026-12-08); they are included in this revision.
- [ ] User approves project-level presence derived from project-room membership.
- [ ] User approves the unified `comment:changed` event (created/updated/deleted) with identifiers only and no comment body.
- [ ] User approves no new REST endpoints, DB migration, environment variables, packages, Redis, BullMQ, or outbox.
- [ ] Implementation begins only after explicit approval in a later `/develop` request; this spec does not modify application code.
