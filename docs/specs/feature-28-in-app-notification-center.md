# Feature 28 — In-app notification center

## 1. Overview alignment

- **Feature number / title:** Feature 28 — In-app notification center (Phase 5 — Real-time collaboration and notifications).
- **Product source:** `project-overview.md` Feature 28 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 5, 8, 14, 20, 24. Feature 25 (Socket.IO foundation) was also inspected because F28 requires realtime delivery signals when available.
- **Roadmap position:** Phase 5; completes the persistent notification slice before F29 (background jobs/reliable event processing) and F30 (due-date reminders/email notifications).
- **Dependency status (evidence):**
  - **Feature 5 — Authentication and account lifecycle:** SATISFIED. `memory.md` records F5 implemented+verified, committed `b343650`/`d25e701`/`d0bba48`. Repo evidence: `apps/api/src/middleware/auth.ts` (`requireAuth`), `apps/api/src/services/auth.service.ts` (JWT + DB session revocation check), `apps/api/src/routes/users.routes.ts`, `apps/web/src/features/auth/*`.
  - **Feature 8 — Workspace memberships, invitations, roles, and permissions:** SATISFIED. `memory.md` records F8 implemented+verified, committed `7e14d86`. Repo evidence: `apps/api/src/services/membership.service.ts`, `apps/api/src/services/invitation.service.ts`, `apps/api/src/policies/workspace.policy.ts`, workspace/invitation routes/controllers/schemas.
  - **Feature 14 — Task creation, editing, viewing, and archiving:** SATISFIED. `memory.md` records F14 implemented+verified, committed `b6a4fc0`. Repo evidence: `apps/api/src/services/task.service.ts`, task routes/controllers/schemas, `apps/api/prisma/schema.prisma` `Task` model.
  - **Feature 20 — Task comments and mentions:** SATISFIED. `memory.md` records F20 implemented+verified, committed `b196bac`. Repo evidence: `apps/api/src/services/task-comment.service.ts` (mention eligibility + create/edit/delete/reaction flows), comment routes/controllers/schemas, `TaskComment`/`TaskCommentMention` schema.
  - **Feature 24 — Task watchers and followers:** SATISFIED. `memory.md` records F24 implemented+committed, `7cff9df`. Repo evidence: `apps/api/src/services/task-watcher.service.ts` exposes `listEligibleTaskWatcherRecipientIds(...)` as the F28 access-filtered watcher-recipient contract; watcher routes/schemas/tests exist.
  - **Feature 25 (realtime foundation, not listed as F28 dep but required by F28 realtime delivery):** SATISFIED. Committed `749708d`; `apps/api/src/realtime/realtime-server.ts` already authenticates sockets and joins `user:<userId>` room on connect; `realtime-rooms.ts` exports `userRoom`.
- **In scope (this feature, per overview):** persist notifications with recipient, type, concise safe payload/reference, created time, read time, and optional deduplication key; paginated notification list and unread count; mark one notification as read and mark all as read; deep-link to the related task/project/workspace only after navigation re-checks access; create notifications for approved events such as assignment, mention, invitation, watched-task update, and access change; deliver notification-created and unread-count-changed signals over Socket.IO when available.
- **Out of scope (per overview):** email delivery (Feature 30), mobile push, user-defined notification rules, and third-party integrations.
- **Deferred by roadmap (not added here):** BullMQ/Redis workers and transactional outbox (F29), due-date/reminder scheduling and email (F30), notification preferences beyond existing product fields, Slack/Teams/webhooks/public API.

### Documented refinements of overview rules (must be written before implementation)

1. **F29 boundary (no outbox/BullMQ in F28):** Overview shared rule 6 says important async side effects should use a transactional outbox or equivalent reliable dispatch mechanism. F29 owns outbox/BullMQ/Redis and is not an F28 dependency. F28 will satisfy the safety intent without F29 by: (a) persisting notification rows in the same DB transaction as the source business change when the source change is already transactional (task assignment/update, comment create/edit mention handling, membership/project-membership access changes); (b) for invitation create/resend (where email send is currently post-commit), persisting notification rows in a dedicated DB transaction before the socket emit and after invitation row persistence is confirmed; (c) emitting Socket.IO signals only after the notification row transaction commits; (d) using idempotent deduplication keys so any future F29 retry/dispatcher can replay safely. Socket delivery remains best-effort (no delivery guarantee) and the REST list is authoritative. F29 may later move dispatch behind outbox/workers without changing the Notification schema or client contract.
2. **Invitation recipient resolution (registered users only):** A notification recipient must be a TaskForge user record. If an invited email has no matching registered user at invite/resend time, F28 creates no in-app notification (email invitation remains handled by existing flow; F30/email preferences are separate). If a user later registers with the same email, old invite notifications are not retroactively created (non-blocking limitation; can be revisited with F30/F29).
3. **Access-change event scope (explicit):** "Access change" is limited to direct membership/access mutations that affect a user's ability to access workspace/project resources: workspace member role changed, workspace member suspended, workspace member removed/reactivation that restores access is not notified (noise) unless easy, project member role changed, project member removed. Ownership transfer is treated as a role/access change for affected users where applicable. The actor who performed the change does not receive their own access-change notification.
4. **Watched-task update scope (explicit):** "Watched-task update" means a committed task mutation that changes task state visible to collaborators: task updated (title/description/status/priority/dates/labels/estimate/parent/assignee as applicable), task moved, task archived, task restored. Task creation does not notify watchers because watchers cannot exist before creation except none; comment creation uses the mention event, not watched-task update, to avoid duplicate/noisy notifications. The actor who performed the mutation does not receive a watched-task notification.
5. **Self-notification suppression:** No event notifies the actor about their own action (self-assign, self-mention, self-watch-triggered action, actor revoking own access is impossible by existing rules). This prevents noise while preserving audit/activity history elsewhere.
6. **No private content in payload:** Notification payload stores only IDs, type, safe enum/string metadata, actor display name snapshot (optional, bounded), task key/title snapshot is **not stored** for mention/comment body privacy and staleness reasons; UI fetches/links by IDs and handles missing resources. No comment body, no attachment URL/object key, no tokens, no email addresses.
7. **Read-state model:** `readAt` null = unread, non-null = read. "Mark all as read" updates only the current recipient's unread rows and returns the new unread count.

## 2. Goal / non-goals

**Goal:** Provide a secure, persistent, per-user in-app notification center that records approved collaboration/access events, exposes paginated list + unread count APIs, supports mark-read actions, deep-links safely to existing authorized pages, and delivers best-effort realtime unread/list update signals over the existing Socket.IO user room.

**Non-goals:**
- Email delivery, digests, push notifications, SMS (F30 / out of scope).
- User-configurable notification rules/preferences UI (out of scope).
- BullMQ/Redis/outbox/worker processing (F29).
- Notification creation for every possible activity type; only approved F28 events.
- Cross-user/admin notification management.
- Full-text search/filtering of notifications.
- Soft-delete or archive of notifications (read state only in F28).

## 3. User flows

1. **Mention notification:** User A comments on a task and mentions User B (eligible member). After the comment transaction commits, a notification row is created for B (dedupe by comment+recipient+type). B's user-room receives `notification:created` and `notification:unread-count`; B sees unread badge increment and the notification in the center. Clicking opens the task detail route; task/comment access is re-checked by existing APIs/pages.
2. **Assignment notification:** User A assigns task to User B. After task update commits, B receives an assignment notification (not if B is A). Link opens task detail.
3. **Invitation notification:** Admin invites an existing registered user email. After invitation row is persisted, invited user receives invitation notification linking to workspace/invitations acceptance context (`/accept-invitation` route with safe tokenless context; acceptance still uses existing token flow from email). If no registered user exists, no in-app row.
4. **Watched-task update:** User A moves/updates/archives a watched task. Eligible watchers except A receive one watched-task notification per committed mutation (dedupe key includes task+event+occurredAt/version marker). Link opens task detail.
5. **Access change:** Admin removes User B from project/workspace or changes role. B receives access-change notification persisted in same transaction. Link opens workspace/projects context; if access revoked, target page shows existing permission/not-found state.
6. **Read flow:** User opens notification center, sees paginated newest-first list with unread styling. User marks one read or marks all read; unread badge updates via API response and realtime signal.
7. **Revoked access deep-link:** User opens an old notification for a resource they can no longer access. Navigation succeeds to route shell but resource API returns 403/404; UI shows existing error/permission state. Notification remains readable/mark-read-able because it belongs to recipient.

## 4. Acceptance criteria

- AC1: Authenticated user can list only their own notifications (paginated, newest-first, bounded limit).
- AC2: Authenticated user can fetch their own unread count.
- AC3: Authenticated user can mark one own notification as read (idempotent if already read).
- AC4: Authenticated user can mark all own notifications as read; unread count becomes 0.
- AC5: User cannot read/mark another user's notifications (404/403 by ownership scoping; no existence leak across users).
- AC6: Approved events create notification rows for correct recipients: mention, assignment, invitation (existing registered user), watched-task update (eligible watchers), access change.
- AC7: Actor does not receive self-notification for their own action.
- AC8: Notification rows are persisted before Socket.IO notification signals are emitted.
- AC9: Duplicate/retried processing does not create duplicates when dedupe key is defined (unique constraint + upsert/ignore).
- AC10: Notification payload contains no comment body, no attachment URL/object key, no tokens/secrets, no private file contents.
- AC11: Deep-link targets are limited to internal app routes and require normal route/API authorization checks; revoked resource access is handled safely.
- AC12: Realtime delivery (when connected) emits user-room signals for notification created/unread-count changed; disconnected users recover via REST list/count.
- AC13: Cross-tenant isolation: recipient resolution never uses client-supplied recipient IDs; watcher/mention/assignment recipients are validated against current access.
- AC14: List/count/read endpoints enforce auth and return consistent `{ data }` / `{ error }` shapes.

## 5. Assumptions / unresolved questions

- **A1:** Registered-user match for invitation notifications uses case-insensitive email match on `User.email` (existing normalized email storage). If none, skip in-app notification.
- **A2:** Invitation notification deep-link goes to `/accept-invitation` (existing route) without embedding raw token; user still accepts via email token flow. Notification message is generic ("You were invited to workspace X").
- **A3:** Assignment notification is created only when assignee changes to a non-null user different from previous assignee and different from actor.
- **A4:** Watched-task update notifications are created for committed task update/move/archive/restore mutations; one notification per mutation per watcher (dedupe includes task id + mutation kind + task `updatedAt`/occurredAt ISO). Comment edits/deletes do not create watched-task notifications (comment-specific mention flow covers mentions; avoids noise).
- **A5:** Access-change notifications are created for: workspace member removed/suspended/role changed; project member removed/role changed. They are not created for invitation revocation (invited person may not be a user) or for normal leave where product chooses silence (can be added later). If actor == recipient (not possible by current admin flows), suppress.
- **A6:** Notification list default page size 20, max 50. Unread count is integer total.
- **A7:** No notification deletion endpoint in F28 (read-only lifecycle + mark-read). Retention/cleanup can be later lifecycle work.
- **A8:** F29 outbox is not required; this is a documented dependency-boundary refinement (see §1).

**Blocking questions:** none for a safe first implementation. Product may optionally confirm A4/A5 event granularity before coding; defaults above are conservative.

## 6. API design (under `/api/v1`)

All endpoints require `requireAuth`. Actor is `req.auth.userId` from verified JWT/session. No recipient/userId accepted from client. Responses use existing `{ data }` envelope and centralized error handler.

### 6.1 List notifications

- **Method/path:** `GET /api/v1/notifications`
- **Query (Zod):** `page` int >=1 default 1; `limit` int 1..50 default 20; `unreadOnly` optional boolean-ish (`true|false`) default false.
- **AuthZ:** authenticated user only; query scoped by `recipientUserId = actorUserId`.
- **Response 200:**
  ```json
  {
    "data": {
      "items": [
        {
          "id": "noti_...",
          "type": "TASK_MENTION",
          "createdAt": "2026-12-08T10:00:00.000Z",
          "readAt": null,
          "actor": { "id": "usr_...", "displayName": "Ada" },
          "workspaceId": "ws_...",
          "projectId": "prj_...",
          "taskId": "tsk_...",
          "commentId": "cmt_...",
          "invitationId": null,
          "payload": {
            "taskKey": "TF-123",
            "projectName": "Website",
            "workspaceName": "Acme"
          }
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 42,
      "unreadCount": 7
    }
  }
  ```
- **Notes:** `payload` is a small JSON object with safe display metadata only (names/keys already visible to recipient at event time). No body/content/URLs. Fields nullable by type. `unreadCount` returned for convenience (same as count endpoint).
- **Errors:** 400 validation, 401 unauthenticated.

### 6.2 Unread count

- **Method/path:** `GET /api/v1/notifications/unread-count`
- **Response 200:** `{ "data": { "unreadCount": 7 } }`
- **Errors:** 401 unauthenticated.

### 6.3 Mark one notification read

- **Method/path:** `PATCH /api/v1/notifications/:notificationId/read`
- **Params (Zod):** `notificationId` cuid/string min 1.
- **Body:** empty object or none.
- **AuthZ:** notification must belong to `actorUserId`.
- **Behavior:** if already read, return success with existing `readAt` (idempotent). If not found for this user, 404 `NOTIFICATION_NOT_FOUND`.
- **Response 200:** `{ "data": { "notification": { "id": "...", "readAt": "..." }, "unreadCount": 6 } }`
- **Errors:** 400, 401, 404.

### 6.4 Mark all notifications read

- **Method/path:** `POST /api/v1/notifications/read-all`
- **Body:** empty.
- **AuthZ:** actor only.
- **Behavior:** update many where `recipientUserId = actor` and `readAt is null`; set `readAt = now()`.
- **Response 200:** `{ "data": { "updatedCount": 7, "unreadCount": 0 } }`
- **Errors:** 401.

### 6.5 No create endpoint

No public POST create endpoint. Notifications are created only by trusted server-side services.

## 7. Zod schemas / validation

- `notificationListQuerySchema`: `{ page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20), unreadOnly: z.enum(['true','false']).optional().transform(...) }` (follow existing boolean query conventions).
- `notificationIdParamsSchema`: `{ notificationId: z.string().min(1).max(64) }` (match existing cuid/id style).
- No request body for read endpoints (or strict empty object).
- Realtime payload schemas (server-side): `notificationCreatedPayloadSchema`, `notificationUnreadCountPayloadSchema` in `apps/api/src/realtime/realtime.schemas.ts`.
- Env: no new env vars required.

## 8. Authentication / authorization / trust boundaries

- All notification endpoints behind `requireAuth`.
- Recipient is always derived from authenticated session user ID.
- Mark-read queries include `recipientUserId = actorUserId`; never fetch by notification ID alone then check later in a way that leaks existence.
- Notification creation services accept actor/recipient IDs from trusted server code only.
- Recipient eligibility for event-generated notifications:
  - **Mention:** reuse F20 mention eligibility (`assertMentionEligibility`) / only persisted mentions create notifications.
  - **Assignment:** only valid assignee (existing F15 validation) receives notification.
  - **Watched-task update:** use `listEligibleTaskWatcherRecipientIds` (F24 contract) which filters active workspace + active project membership and read access.
  - **Invitation:** registered user lookup by normalized email; no client recipient ID.
  - **Access change:** recipient is the affected member user ID from the authorized membership mutation path.
- Deep links are client navigation targets only; target resource APIs (`tasks`, `projects`, `workspaces`, `invitations`) remain authoritative and enforce access.
- Realtime signals are emitted only to `user:<recipientUserId>` room (server-managed; joined on authenticated socket connect). No workspace/project broadcast of notification payloads.

## 9. Prisma schema / migration

### 9.1 Enum

```prisma
enum NotificationType {
  TASK_ASSIGNED
  TASK_MENTION
  WORKSPACE_INVITATION
  TASK_WATCHED_UPDATE
  ACCESS_CHANGED
}
```

### 9.2 Model

```prisma
model Notification {
  id              String           @id @default(cuid())
  recipientUserId String           @map("recipient_user_id")
  actorUserId     String?          @map("actor_user_id")
  type            NotificationType
  workspaceId     String?          @map("workspace_id")
  projectId       String?          @map("project_id")
  taskId          String?          @map("task_id")
  commentId       String?          @map("comment_id")
  invitationId    String?          @map("invitation_id")
  dedupeKey       String?          @map("dedupe_key") @db.VarChar(255)
  payload         Json
  readAt          DateTime?        @map("read_at")
  createdAt       DateTime         @default(now()) @map("created_at")

  recipient User       @relation("NotificationRecipient", fields: [recipientUserId], references: [id], onDelete: Cascade)
  actor     User?      @relation("NotificationActor", fields: [actorUserId], references: [id], onDelete: SetNull)
  workspace Workspace? @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project   Project?   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  task      Task?      @relation(fields: [taskId], references: [id], onDelete: Cascade)
  comment   TaskComment? @relation(fields: [commentId], references: [id], onDelete: Cascade)
  invitation WorkspaceInvitation? @relation(fields: [invitationId], references: [id], onDelete: Cascade)

  @@unique([recipientUserId, dedupeKey])
  @@index([recipientUserId, createdAt, id])
  @@index([recipientUserId, readAt, createdAt, id])
  @@index([workspaceId])
  @@index([projectId])
  @@index([taskId])
  @@map("notifications")
}
```

**Notes:**
- `dedupeKey` is nullable to allow future non-deduped types, but all F28-created rows must set a dedupe key.
- `@@unique([recipientUserId, dedupeKey])` enforces per-recipient idempotency. MySQL allows multiple NULLs in unique indexes; since F28 always sets dedupeKey this is safe. Documented.
- `actorUserId` nullable for system-generated future cases; F28 events have an actor where known.
- Relations use `onDelete: Cascade/SetNull` so deleted workspace/project/task/comment/invitation do not block cleanup; notification row may remain (cascade) or lose nullable ref. Prefer cascade for resource-owned references to avoid orphan PII-ish rows; recipient cascade removes user-owned notifications. (Final choice in implementation: cascade for workspace/project/task/comment/invitation references is acceptable because notification is recipient-owned history; if product wants to keep notification after resource deletion, switch those refs to SetNull and keep IDs in payload — this is a schema decision to confirm in PR; default recommendation: **SetNull for resource refs + keep IDs in payload** so notification remains readable after resource deletion, while recipient cascade still deletes on user deletion.)
- **Schema decision (recommended):** use `SetNull` on workspace/project/task/comment/invitation relations and keep copied IDs in scalar fields/payload for deep-link attempt + safe "resource unavailable" handling. Add `@@index` on recipient/readAt/createdAt for list/count.

### 9.3 Migration / rollout

- Migration name pattern: `20261208010000_notifications` (or next timestamp at implementation time).
- Add enum, table, FKs, indexes, unique key. No backfill.
- Zero-downtime additive migration. No destructive change.
- Verify MySQL FK compatibility with existing `cuid()` string IDs.
- Rollback: drop table/enum only if no dependent data; prefer forward fix.

## 10. Query shape / performance

- List: `findMany` where `{ recipientUserId }` (+ optional `readAt: null`), `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`, `skip/take` bounded by max 50. Select only DTO fields + minimal actor relation (`id`, `displayName`).
- Count: `count` where `{ recipientUserId, readAt: null }` for unread; list total uses `count` same where.
- Mark one read: `updateMany` where `{ id, recipientUserId, readAt: null }` (or update then read) to avoid TOCTOU leak; return resulting row by scoped read.
- Mark all read: `updateMany` where `{ recipientUserId, readAt: null }`.
- Dedupe: `createMany({ skipDuplicates: true })` or `upsert` by unique (`recipientUserId`, `dedupeKey`) depending on Prisma/MySQL support; fallback to P2002 catch per row in small batches. Recipient batches are bounded (watchers capped by existing helper take 500; mentions capped by comment max mentions / project members).
- No unbounded `findMany`. No N+1 in list (single query with actor select).

## 11. Service / repository / controller decisions

- **Routes:** `apps/api/src/routes/notifications.routes.ts` mounted at `/notifications` in `routes/index.ts`.
- **Controller:** `notifications.controller.ts` — parse query/params via Zod, call service, return DTO.
- **Service:** `notifications.service.ts` — list/count/markRead/markAllRead and internal `createNotificationsForRecipients(...)` helper used by domain services.
- **Publisher:** `apps/api/src/realtime/notification-realtime.publisher.ts` — emits `notification:created` and `notification:unread-count` to `userRoom(recipientUserId)` after commit; no-op when realtime disabled; validates payload.
- **No repository layer** (consistent with codebase; Prisma used directly in services).
- **Domain integration points (small, explicit):**
  - `task.service.ts`: on assignment change in committed task update/create path, call notification helper after commit with assignment dedupe key.
  - `task-comment.service.ts`: on comment create (and on edit when mentions added), notify newly mentioned users after commit.
  - `task.service.ts`/task watcher integration: on committed watched-task update/move/archive/restore, resolve eligible watcher recipients via F24 helper and create notifications after commit.
  - `invitation.service.ts`: after invitation create/resend persistence, create notification for registered user match (if any).
  - `membership.service.ts` / `project-membership.service.ts`: on role change/removal/suspension actions, create access-change notification in same transaction or immediately after commit per action shape.

All side-effect emissions happen after commit.

## 12. React / frontend design

### 12.1 Routes / navigation

- Add `/app/notifications` page route in `routes.tsx` (protected app shell).
- Add notification bell button in `app-shell.tsx` header (near workspace switcher/account menu) with unread badge (`aria-label` includes count).
- Bell opens either a dropdown panel (small) or navigates to `/app/notifications`; recommended: bell with dropdown preview + "View all" link to `/app/notifications` for MVP simplicity. Keep accessible.

### 12.2 API client / types

- `apps/web/src/types/notification.ts` — DTO types.
- `apps/web/src/features/notifications/notification-api.ts` — list/unreadCount/markRead/markAllRead.
- `apps/web/src/features/notifications/notification-queries.ts` or inline query keys: `['notifications', { page, unreadOnly }]`, `['notifications','unread-count']`.

### 12.3 Server state

- TanStack Query for list and unread count.
- Mark-read mutations invalidate/update unread-count and relevant list queries.
- Realtime handler invalidates `notifications` queries and unread-count query on `notification:created` / `notification:unread-count`; do not duplicate local store.

### 12.4 UI states

- Loading skeleton/spinner.
- Empty state ("No notifications yet" / "You're all caught up").
- Error state with retry.
- Unread/read visual distinction (badge/dot/background) with accessible text.
- Mark-all-read button disabled when none unread / pending.
- Deep-link click marks notification read (optimistic or after click) then navigates.

### 12.5 Deep-link mapping

- `TASK_ASSIGNED` / `TASK_WATCHED_UPDATE` / `TASK_MENTION` with task/project/workspace IDs -> `/app/projects/:projectId/tasks/:taskId` (existing route; workspace selected context handled by existing app behavior) or include workspace-aware path if needed. Since current routes are project-scoped under `/app/projects/:projectId/...`, use project/task IDs; page resolves access.
- `WORKSPACE_INVITATION` -> `/accept-invitation` (existing). Do not include token.
- `ACCESS_CHANGED` -> `/app/projects/:projectId` when project-scoped, else `/app` or `/app/workspaces/:workspaceId/settings` depending on payload; prefer safe generic destination (`/app`) when access may be revoked.

## 13. Socket.IO design

- **No new room.** Use existing authenticated `user:<userId>` room joined on connect (`realtime-server.ts`).
- **Server-to-client events:**
  - `notification:created` payload `{ v:1, notificationId, recipientUserId, type, createdAt, workspaceId?, projectId?, taskId?, commentId?, invitationId? }` (IDs only/safe metadata; no body).
  - `notification:unread-count` payload `{ v:1, recipientUserId, unreadCount }`.
- **Emitter:** `notification-realtime.publisher.ts` uses `getRealtimeServer()` + `userRoom(recipientUserId)`. No-op when disabled. Validate with Zod. Catch/log emit errors.
- **Ordering:** persist notification row, commit, then emit `notification:created`, then emit/count `notification:unread-count` (or single event; two are fine if small). Clients may also refetch.
- **No client-to-server join needed.**
- **Revocation:** existing session/workspace/project revocation logic already disconnects/evicts sockets as appropriate; user room is per-user. No extra room auth.
- **Multi-instance note:** without Redis adapter, only same-instance sockets receive event; REST remains authoritative. Documented limitation consistent with F25.

## 14. Test matrix

### Backend (Vitest + Supertest + real MySQL)

- **Auth/ownership:** list/count/mark-read/mark-all require auth; user B cannot read/mark user A notification (404).
- **List pagination/bounds:** defaults, max limit rejection/handling, unreadOnly filter, ordering newest-first.
- **Mark read:** one read sets `readAt`, idempotent repeat, unread count decrements.
- **Mark all read:** updates only recipient unread rows, returns updatedCount/unreadCount.
- **Mention event:** creating comment with mention creates notification for mentioned eligible user; no self-notify; no duplicate on retry/dedupe key.
- **Assignment event:** assignee change creates notification for new assignee only; unassign/no-op/no self-assign cases.
- **Watched-task update:** watcher receives notification on task update/move/archive/restore; actor excluded; revoked/non-eligible watcher excluded (uses F24 helper behavior).
- **Invitation event:** existing registered invited email gets notification; unknown email gets none.
- **Access change:** project/workspace membership removal/role change creates notification for affected user.
- **Payload safety:** response/persisted payload contains no comment body, tokens, object keys, presigned URLs.
- **Realtime:** publisher emits to user room after commit (mock/io spy) / no emit on failure before commit.
- **Migration/schema:** unique dedupe constraint prevents duplicates.

### Frontend (Vitest + RTL)

- Bell renders unread badge/count.
- Notification page renders loading/empty/error/list.
- Mark one read / mark all read mutations update UI.
- Realtime event invalidates queries (hook/unit).
- Deep-link navigation targets correct route.
- Revoked resource case: clicking notification routes to page that shows existing not-found/forbidden state (smoke/integration-level confidence).

### E2E (Playwright, if practical)

- Two users: mention/assignment creates visible notification for recipient; mark read updates badge.

## 15. Security / privacy / performance / abuse cases

- Tenant isolation: never notify users without current eligibility for resource-tied events; dedupe keys include recipient + resource + event.
- No client-controlled recipient/type/payload.
- No sensitive payload fields (comment text, file URLs, tokens, emails).
- Rate/volume: notification creation bounded by event cardinality (one assignee, bounded mentions, bounded watchers). List endpoints paginated and indexed.
- Idempotency: unique `(recipientUserId, dedupeKey)` prevents duplicates on retry.
- Deleted resource: resource FKs use safe delete behavior (recommended SetNull) so stale notifications don't break reads; deep link leads to authorized 404/403.
- XSS: render notification text as plain text; no HTML.

## 16. Implementation sequence

1. **Spec approval** (this document). No code before approval.
2. Inspect existing membership/invitation/task/comment service transaction boundaries for exact hook points.
3. Prisma schema + migration + regenerate client.
4. Zod schemas (API query/params + realtime payloads).
5. Notification service (list/count/mark/read-all/create helper with dedupe).
6. Realtime notification publisher + server type/schema updates.
7. Domain integrations (assignment, mention, watched-task update, invitation, access change) with post-commit emit.
8. Routes/controller mount.
9. Web types/API/queries/hooks.
10. Web UI (bell/badge, notifications page/panel, deep links).
11. Tests (backend first for authz/dedupe/events, then web, then targeted e2e if available).
12. Verification commands, diff review, `/review` recommendation (critical boundary: authz + tenant isolation + realtime emit ordering).

## 17. Verification commands (actual repo)

- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api test -- tests/notification*.test.ts` (new)
- `pnpm --filter @taskforge/web test -- tests/notification*.test.tsx` (new)
- Targeted regression: `pnpm --filter @taskforge/api test -- tests/task-comments.test.ts tests/task-watchers.test.ts tests/invitations*.test.ts tests/membership*.test.ts tests/project-membership*.test.ts tests/realtime*.test.ts`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- Full gates when practical: `pnpm --filter @taskforge/api test`, `pnpm --filter @taskforge/web test`

## 18. Risks / rollback / open follow-ups

- **Risk:** notification fan-out inside hot paths could add latency. *Mitigation:* bounded recipient sets, single bulk insert, post-commit emit, no N+1.
- **Risk:** duplicate notifications on retries/races. *Mitigation:* dedupe key unique constraint.
- **Risk:** access-change definition too broad/noisy. *Mitigation:* explicit event mapping in code + tests; adjust before merge.
- **Risk:** stale deep links after deletion/revocation. *Mitigation:* keep notification readable, SetNull refs, existing 404/403 UI.
- **Risk:** no outbox means process crash between commit and emit loses realtime signal (not row). *Mitigation:* row is source of truth; client refetches list/count; F29 adds outbox later.
- **Rollback:** additive migration/table; can disable notification creation paths behind small guard if needed; no destructive data migration.

## 19. Approval gate

This is a **spec only**. No application code, migrations, package installs, or destructive commands were run. 

**Requested next step:** explicit user approval to implement Feature 28 via `/develop` (one feature). After approval, implementation should follow AGENTS.md rules, keep changes minimal, add tests, and run verification.
