# Feature 43 — Workspace team chat (real-time)

## 1. Overview alignment

- **Feature:** 43 — Workspace team chat (real-time) (Phase 5, Real-time collaboration and notifications).
- **Product source:** `project-overview.md` `## Feature 43 — Workspace team chat (real-time)` (lines ~1559-1634), plus shared rules (tenant boundary, real-time rules, comments/files/notifications safety, dates/time zones/privacy) and shared engineering rules.
- **Dependencies (status + evidence):**
  - **F5 Authentication and account lifecycle — satisfied.** `memory.md` records F5 committed; auth/session/JWT middleware exists (`apps/api/src/middleware/auth.ts`, `apps/api/src/services/auth.service.ts`, session model in Prisma). Realtime handshake reuses `authenticateAccessToken` (`apps/api/src/realtime/realtime-server.ts`).
  - **F7 Workspace creation, onboarding, and switching — satisfied.** `memory.md` records F7 committed; workspace routes/service/model exist (`apps/api/src/routes/workspaces.routes.ts`, `apps/api/src/services/workspace.service.ts`, `Workspace` model).
  - **F8 Workspace memberships, invitations, roles, and permissions — satisfied.** `memory.md` records F8 committed; active-membership checks and member listing exist (`apps/api/src/services/membership.service.ts` `getActiveMembership`/`listMembers`), workspace membership model/states/roles in Prisma.
  - **F25 Socket.IO authentication, authorization, and event foundation — satisfied.** `memory.md` records F25 committed; realtime server/registry/rooms/schemas/types/eviction exist (`apps/api/src/realtime/*`), server-authorized workspace/project joins and revocation hooks implemented.
  - **F28 In-app notification center — satisfied (dependency met).** `memory.md` records F28 committed; notification model/service/realtime fan-out exist. F43 does **not** add chat notifications in v1 (see assumptions).
- **Repository evidence inspected (targeted):** `memory.md`, `git status --short`, `project-overview.md` (shared rules + F5/F7/F8/F25/F28/F43), `apps/api/prisma/schema.prisma` (User/Workspace/WorkspaceMembership/Notification; no chat models), `apps/api/src/routes/index.ts`, `apps/api/src/routes/workspaces.routes.ts`, `apps/api/src/services/membership.service.ts`, `apps/api/src/realtime/realtime-server.ts`, `realtime.types.ts`, `realtime.schemas.ts`, `realtime-rooms.ts`, `realtime-registry.ts`, `realtime-eviction.ts`, `apps/web/src/app/routes.tsx`, `apps/web/src/components/layout/app-shell.tsx`, `apps/web/src/types/realtime.ts`, `docs/specs/` naming.

### In scope (honored)
- Workspace-scoped General channel (one default per workspace) + workspace-scoped 1:1 DMs between two active members of the same workspace.
- Authorized send/read for accessible conversations only; paginated history.
- Persisted conversations/messages in MySQL with workspace/conversation scope, participants, author, body, created timestamp, safe edit/delete metadata.
- Real-time delivery via authorized Socket.IO conversation rooms after DB commit.
- Simple workspace chat UI (conversation list General + DMs, message list, composer, send state, empty/loading/error states).
- Start/open 1:1 DM from active workspace member context (same workspace only).
- Author-only edit/delete with clear history behavior (soft-delete tombstone; no admin moderation in v1 — documented assumption).
- Sender identity (display name/avatar fallback) and timestamps.
- Rate-limited message sending.

### Out of scope (honored)
- Public/anonymous/cross-workspace chat, group DMs (>2 participants), chat attachments, voice/video, threads, reactions, read receipts, typing indicators, AI chat, E2EE, external integrations.
- Message search beyond simple pagination.
- DM/mention push notifications (optional in overview) — excluded from v1 by assumption below.

### Overview acceptance criteria mapped
| Overview acceptance criterion | Spec coverage / test mapping |
|---|---|
| Active member can open workspace General channel and see paginated history for that workspace only | API list/create-general + list messages; UI chat page; tests: success, pagination, cross-workspace denial |
| Active member can start/open 1:1 DM with another active same-workspace member and see paginated history | Idempotent DM open endpoint; tests: same-workspace success, non-member/other-workspace denial, duplicate returns existing |
| Member can send valid message (channel or DM) and it appears for authorized recipients in real time | POST message persists then emits after commit; Socket.IO integration test |
| Messages persist after refresh/relogin and remain scoped to correct workspace/conversation | DB persistence + REST refetch; integration test |
| Guests/unauthenticated/non-members/non-participants cannot read/send/subscribe | Auth middleware + active-membership + participant checks + socket join auth; negative tests |
| Invalid/oversized messages rejected with safe validation errors | Zod schema tests |
| Revoked workspace membership removes channel and DM chat access on subsequent API requests and socket subscriptions | API checks active membership every request; workspace eviction extended to conversation rooms; revocation test |
| Cross-workspace or non-participant message access/join attempts denied and covered by tests | Scoped queries + explicit 404/403 behavior + socket join denial tests |

### Documented rule refinements / assumptions (must be confirmed before implementation)
1. **No chat notifications in v1 (assumption).** Overview makes DM/mention notifications optional. V1 excludes new notification types/fan-out for chat to keep scope focused; chat is discovered via Chat nav/page and realtime updates. If product wants unread badges/DM notifications, add a follow-up spec change before implementation.
2. **General channel provisioning = lazy, idempotent (assumption).** The default General channel is created by the service on first `GET /chat/conversations` (or first send) inside a transaction with a uniqueness guard. This avoids backfilling existing workspaces in migration. Migration adds schema only.
3. **DM identity is canonicalized pair (assumption).** One DM conversation per workspace per unordered user pair. Service canonicalizes participant IDs (`min/max`) before lookup/create to prevent duplicate DM rows under concurrency.
4. **Message edit/delete policy (refinement).** Author-only for both channel and DM in v1. No admin moderation override (overview allows only if explicitly approved; not approved here). Delete is a soft-delete tombstone: `deletedAt`, `deletedByUserId` set, `body` redacted to empty string, `editedAt` unchanged; API returns tombstone metadata and hides body for deleted messages. Edit updates body and sets `editedAt`; editing a deleted message is rejected.
5. **No mentions parsing in v1 (assumption).** Body is plain text only; no `@mention` entity resolution/notifications. Rendering escapes text (React default) and never uses `dangerouslySetInnerHTML`.
6. **Conversation membership for channel = active workspace membership (rule-aligned).** Any active workspace member (OWNER/ADMIN/MEMBER/GUEST) may read/send General channel messages unless later restricted; this matches "active workspace member" in overview. UI may be placed in app shell; server enforces.
7. **DM participant eligibility (assumption).** A DM may be started only with a user who currently has an ACTIVE workspace membership in the same workspace. Starting a DM with self is rejected. If a participant later becomes non-active, they lose access (API 404/403 per access check; sockets evicted on workspace eviction); historical conversation/messages remain for the still-authorized participant.
8. **Conversation room model (assumption).** Both General and DM use a single server-managed room namespace `conversation:<conversationId>` after server authorization. This keeps event routing simple. Workspace eviction must also evict conversation-room memberships (requires registry extension).
9. **Message max length (assumption).** 2000 Unicode chars (trimmed, non-empty after trim), matching comment-body ergonomics and limiting abuse payload size.

## 2. Goal / non-goals

**Goal:** Deliver a safe, workspace-scoped real-time chat vertical slice: persisted General channel + 1:1 DMs, REST history/send/edit/delete, Socket.IO live delivery, and a minimal accessible UI.

**Non-goals:** group DMs, attachments, reactions, threads, typing/read receipts, message search, AI, E2EE, external chat, cross-workspace chat, notification fan-out for chat, moderation UI beyond author delete/edit.

## 3. User flows

1. **Open chat:** Authenticated user opens Chat in app shell for selected workspace. Frontend loads conversations (`GET`). Service lazily ensures General channel exists and returns it plus user's DM conversations. User selects General by default.
2. **Read history:** Frontend loads latest messages page for selected conversation (`GET messages?limit=50&cursor=...`). UI shows loading/empty/error states; scrollable message list.
3. **Send message:** User composes text and submits. Frontend validates non-empty locally for UX; POSTs to API. API validates with Zod, confirms access, persists message in DB, returns message DTO; emits `chat:message-created` to `conversation:<id>` after commit. Sender sees confirmed message; other connected participants see realtime update.
4. **Start/open DM:** User picks an active workspace member from a DM-start picker (loaded from workspace members endpoint, filtered client-side to active/non-self; server revalidates). Frontend calls idempotent `POST /chat/dm` with `participantUserId`. API returns existing or newly created DM conversation; UI navigates/selects it.
5. **Edit/delete own message:** Author opens message actions, edits body or deletes. API revalidates author + access + not deleted (for edit), persists change, emits update/delete event after commit.
6. **Revocation:** Workspace admin suspends/removes member. Existing membership revocation flow evicts realtime sockets from workspace/project/chat rooms; next API call fails active-membership check (404 WORKSPACE_NOT_FOUND as existing convention).

## 4. Assumptions and unresolved questions

- **Assumptions (safe defaults):** A1-A9 above; no schema reuse of task comments; no Redis adapter/outbox required (single-process realtime delivery same as F25/F26/F27); no new env vars.
- **Non-blocking questions (do not block spec):** should GUEST role be allowed to send channel messages in all workspaces? (default: yes, any active member); should DM be allowed with GUESTs? (default: yes, any active workspace member); should chat page live under `/app/chat` using selected workspace context (consistent with Search/My Work) or under workspaceId route? (default: `/app/chat` using selected workspace, consistent with existing app shell pattern).

## 5. API endpoints (`/api/v1`)

All endpoints require `requireAuth`. Workspace access requires active membership (`getActiveMembership`) and returns 404 `WORKSPACE_NOT_FOUND` when missing (existing convention; prevents workspace enumeration). Conversation access requires conversation belongs to workspace and actor is authorized (channel: active member; DM: active participant). Non-participant DM access returns 404 `CHAT_CONVERSATION_NOT_FOUND` (no existence leak across participants/workspaces).

### 5.1 Conversations
- `GET /api/v1/workspaces/:workspaceId/chat/conversations`
  - Query: none (small bounded list). Returns General + actor's DM conversations only.
  - 200 `{ data: { items: ChatConversationSummaryDto[] } }` (bounded: 1 general + up to 200 recent DMs; paginated later if needed — assumption; v1 cap with `limit` not exposed).
  - Ensures General channel exists (idempotent lazy create).

- `POST /api/v1/workspaces/:workspaceId/chat/dm`
  - Body: `{ participantUserId: string }`
  - 200 existing / 201 created `{ data: { conversation: ChatConversationSummaryDto } }`
  - Errors: 400 `VALIDATION_ERROR`, 400 `CHAT_DM_SELF_NOT_ALLOWED`, 400 `CHAT_DM_PARTICIPANT_INVALID` (target not active workspace member), 404 workspace not found, 429 rate limited.

### 5.2 Messages
- `GET /api/v1/workspaces/:workspaceId/chat/conversations/:conversationId/messages`
  - Query: `cursor?: string` (opaque message id cursor), `limit?: number` default 50 max 100.
  - Sort: newest-first in query (`createdAt desc, id desc`) for chat pagination; response includes `items` in chronological ascending order for rendering convenience (documented) OR returns newest-first consistently — **decision: return chronological ascending within page, cursor based on oldest returned item; initial load without cursor returns latest page**. (Implementation detail; spec requires stable pagination and "latest loading behavior appropriate for chat".)
  - 200 `{ data: { items: ChatMessageDto[]; nextCursor: string | null; hasMore: boolean } }`

- `POST /api/v1/workspaces/:workspaceId/chat/conversations/:conversationId/messages`
  - Body: `{ body: string }`
  - 201 `{ data: { message: ChatMessageDto } }`
  - Errors: 400 validation, 403/404 access, 404 conversation not found, 409 `CHAT_MESSAGE_CONFLICT` not expected (no optimistic concurrency), 429.

- `PATCH /api/v1/workspaces/:workspaceId/chat/conversations/:conversationId/messages/:messageId`
  - Body: `{ body: string }`
  - 200 `{ data: { message: ChatMessageDto } }`
  - Errors: 400 validation, 403 `CHAT_MESSAGE_FORBIDDEN` (not author), 404 not found, 409 `CHAT_MESSAGE_DELETED` (cannot edit deleted).

- `DELETE /api/v1/workspaces/:workspaceId/chat/conversations/:conversationId/messages/:messageId`
  - 200 `{ data: { message: ChatMessageDto } }` (tombstone)
  - Errors: 403 not author, 404 not found.

### 5.3 Errors/status codes
- 200/201 success; 400 validation/business rule; 401 unauthenticated (middleware); 403 forbidden where role/author check applies without leaking existence; 404 workspace/conversation/message not found (scoped); 429 rate limited.

## 6. Zod schemas

All in `apps/api/src/schemas/chat.schemas.ts` (new).

- `workspaceChatParamsSchema = z.object({ workspaceId: z.string().cuid() })`
- `workspaceChatConversationParamsSchema = workspaceChatParamsSchema.extend({ conversationId: z.string().cuid() })`
- `workspaceChatMessageParamsSchema = workspaceChatConversationParamsSchema.extend({ messageId: z.string().cuid() })`
- `createDmSchema = z.object({ participantUserId: z.string().cuid() })`
- `listChatMessagesQuerySchema = z.object({ cursor: z.string().cuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) })`
- `createChatMessageSchema = z.object({ body: z.string().trim().min(1).max(2000) })`
- `updateChatMessageSchema = createChatMessageSchema`
- Realtime payload schemas (extend `realtime.schemas.ts`): `chatJoinConversationSchema = z.object({ v: z.literal(1), workspaceId: z.string().cuid(), conversationId: z.string().cuid() })`; `chatLeaveConversationSchema` same shape.
- Outbound event payload schema: `chatMessageCreatedPayloadSchema` / `chatMessageChangedPayloadSchema` with `v:1`, `workspaceId`, `conversationId`, `messageId`, `actorUserId`, `occurredAt` ISO datetime, and minimal message snapshot (`id`, `conversationId`, `workspaceId`, `authorUserId`, `body` nullable/empty for deleted? better omit body in delete event and include `deletedAt`; for created/updated include body) — see section 11.

No env/config changes required.

## 7. Authentication, authorization, and trusted fields

- **Authn:** existing `requireAuth` for all routes. Socket handshake uses existing access-token auth (`socket.handshake.auth.token`) and session revocation check.
- **Workspace access:** every route resolves active membership via `getActiveMembership(workspaceId, req.user!.id)`. No trust of client workspace role/membership.
- **Conversation access:** service loads conversation by `id + workspaceId` with participants; returns 404 if missing. Channel: active workspace membership is sufficient. DM: actor must be an active participant row for that conversation; non-participant gets 404.
- **Message access:** message must belong to conversationId + workspaceId; same conversation access rules apply.
- **Author-only mutations:** edit/delete compare `message.authorUserId === actorUserId`; else 403 `CHAT_MESSAGE_FORBIDDEN`.
- **Trusted server-derived fields:** `workspaceId` from validated path after membership check; `conversationId` from path; `authorUserId` from `req.user.id`; timestamps server-generated; `editedAt`/`deletedAt` server-generated; participant pair canonicalized server-side; General channel type/name server-controlled.
- **Never trusted from client:** sender/actor IDs, workspaceId in body, participant arrays, role, message timestamps, deleted flags.
- **Rate limiting:** add chat-specific rate limiter (follow existing rate-limit pattern, `skip` in test unless test explicitly exercises it) on POST message and POST DM (abuse-prone). Suggested env-default-like constants only if consistent; otherwise hardcoded conservative limiter in route like lifecycle limiters use existing auth limiter settings — **decision:** reuse existing limiter config pattern (`env.AUTH_RATE_LIMIT_*`) with dedicated limiter instances for chat send/create DM (simple, no new env vars).
- **Workspace archived/read-only:** chat is not a workspace-content mutation governed by F40 project/archive rules except workspace lifecycle; messages remain communication records. **Assumption:** archived/deletion-pending workspaces block new messages/DM creation/edits/deletes via `assertWorkspaceWritable(workspaceId)`; read history may remain allowed for active members if workspace is archived but still accessible (consistent with "archived workspaces reject ordinary writes") — confirm during implementation against existing workspace lifecycle semantics.

## 8. Prisma models, relations, constraints, indexes, migration

Additive migration only (no edits to applied migrations).

### Enums
- `ChatConversationType` : `WORKSPACE_CHANNEL`, `WORKSPACE_DM`
- (No message status enum needed; deleted is timestamp)

### Models
- `ChatConversation`
  - `id String @id @default(cuid())`
  - `workspaceId String`
  - `type ChatConversationType`
  - `name String? @db.VarChar(80)` (General channel name; null for DM)
  - `slug String? @db.VarChar(80)` (`general` for channel; null for DM) — supports unique channel per workspace
  - `dmKey String? @db.VarChar(64)` (canonical `minUserId:maxUserId` for DMs; null for channel)
  - `createdByUserId String?` (nullable; system/lazy creator possible)
  - `createdAt DateTime @default(now())`
  - `updatedAt DateTime @updatedAt` (touch on new message for conversation ordering)
  - relations: workspace, createdBy, participants, messages
  - uniques:
    - `@@unique([workspaceId, type, slug])` for channel uniqueness (workspace + WORKSPACE_CHANNEL + `general`)
    - `@@unique([workspaceId, type, dmKey])` for DM pair uniqueness
  - indexes:
    - `@@index([workspaceId, updatedAt, id])`
    - `@@index([workspaceId, type, updatedAt, id])`

- `ChatConversationParticipant`
  - `id String @id @default(cuid())`
  - `conversationId String`
  - `workspaceId String` (tenant copy for integrity/indexing)
  - `userId String`
  - `joinedAt DateTime @default(now())`
  - relations: conversation, workspace, user
  - uniques: `@@unique([conversationId, userId])`
  - indexes:
    - `@@index([userId, workspaceId])`
    - `@@index([workspaceId, conversationId])`
    - `@@index([conversationId, workspaceId])`

- `ChatMessage`
  - `id String @id @default(cuid())`
  - `workspaceId String` (tenant copy)
  - `conversationId String`
  - `authorUserId String`
  - `body String @db.VarChar(2000)` (empty string when soft-deleted)
  - `editedAt DateTime?`
  - `deletedAt DateTime?`
  - `deletedByUserId String?`
  - `createdAt DateTime @default(now())`
  - `updatedAt DateTime @updatedAt`
  - relations: workspace, conversation, author, deletedBy
  - indexes:
    - `@@index([conversationId, createdAt, id])`
    - `@@index([workspaceId, conversationId, createdAt, id])`
    - `@@index([authorUserId, createdAt])` (bounded/admin lookups only; optional)

### Referential integrity / deletion semantics
- `ChatConversation.workspaceId -> Workspace.id` on delete CASCADE (workspace deletion lifecycle already handles workspace data cleanup; cascade acceptable for tenant-owned chat records).
- `ChatConversation.createdByUserId -> User.id` on delete SET NULL.
- `ChatConversationParticipant.conversationId -> ChatConversation.id` on delete CASCADE.
- `ChatConversationParticipant.workspaceId -> Workspace.id` on delete CASCADE.
- `ChatConversationParticipant.userId -> User.id` on delete CASCADE (user deletion removes participation rows; messages remain with author relation behavior below).
- `ChatMessage.conversationId -> ChatConversation.id` on delete CASCADE.
- `ChatMessage.workspaceId -> Workspace.id` on delete CASCADE.
- `ChatMessage.authorUserId -> User.id` on delete RESTRICT (preserve author reference; consistent with task/comment history safety) — **or SET NULL only if product wants user deletion to erase attribution**. Assumption: RESTRICT to avoid orphaned anonymous chat history; revisit if account-deletion feature requires cascade/anonymization.
- `ChatMessage.deletedByUserId -> User.id` on delete SET NULL.

### Migration / MySQL risks
- Additive tables/enums only; low risk.
- Unique constraints enforce no duplicate General channel / no duplicate DM pair.
- No backfill required; lazy General creation handles existing workspaces.
- `dmKey` canonicalization must be deterministic in code; DB uniqueness is final guard.
- Keep body `VarChar(2000)` to bound storage/index impact; no full-text index in v1.
- If workspace deletion uses soft lifecycle (F40), DB cascade only applies on hard row delete; service-level lifecycle behavior must remain consistent.

## 9. Query shape, pagination, transactions, concurrency, scale

- **Conversation list:** scoped by `workspaceId` and membership/participation. General channel fetched by `workspaceId+type+slug`; DMs fetched by participant rows for `userId+workspaceId` with `include` limited to participants+user displayName. Bound DM list (e.g., latest 200 by `updatedAt desc`) to avoid unbounded `findMany`.
- **Message list:** `findMany` where `workspaceId` and `conversationId` match authorized conversation, ordered `createdAt desc, id desc`, `take = limit + 1` for cursor pagination; return ascending for UI. Select only DTO fields + author summary. No N+1 (single query with author select).
- **Create DM:** transaction: assert active actor membership; assert target active membership in same workspace; canonicalize dmKey; find existing by unique key; if exists return it; create conversation + two participant rows. Handle unique-constraint race by catching P2002 and re-reading.
- **Send message:** transaction: assert workspace writable (if applied), assert conversation access, create message, update conversation `updatedAt`. Emit realtime after commit.
- **Edit/delete:** transaction or conditional update: `updateMany`/`update` guarded by `id, conversationId, workspaceId, authorUserId, deletedAt:null` (for edit) to avoid TOCTOU; return 404/409 as appropriate.
- **Scale notes:** indexes support conversation list and message pagination. No unbounded collection endpoints. Realtime emits minimal payloads; clients refetch on reconnect. Large history uses cursor pagination; no full-table scans.
- **Concurrency:** DM creation protected by unique key + P2002 retry/read. Message ordering by `(createdAt, id)`.

## 10. Service / repository decision

- **Service: yes (`chat.service.ts`).** Needed for multi-step business rules: lazy General channel provisioning, DM canonicalization/idempotent create, conversation authorization (channel vs DM), message send/edit/delete invariants, workspace-writable checks, DTO mapping, and post-commit realtime emission coordination.
- **Repository/query helper: no new repository layer.** Prisma queries are straightforward and local to one service; existing codebase does not use repository-per-model pattern. Add small private helpers in service for selects/mappers.
- **Realtime publisher helper: yes (`chat-realtime.publisher.ts`).** Consistent with existing task/comment/notification publisher pattern; validates payload, no-ops on emit failure (logs) after commit.

## 11. Realtime design (Socket.IO)

### Rooms
- Add `conversationRoom(conversationId)` => `conversation:${conversationId}` in `realtime-rooms.ts`.
- Keep existing `user`/`workspace`/`project` rooms unchanged.

### Client-to-server events
- `realtime:join-conversation` payload `{ v:1, workspaceId, conversationId }` ack `RealtimeAck<{ workspaceId, conversationId }>`
- `realtime:leave-conversation` same payload/ack.

### Server authorization for join
- Validate payload with Zod.
- Require socket authenticated (existing middleware).
- `getActiveMembership(workspaceId, socket.data.userId)`.
- Load conversation by `id=conversationId, workspaceId`; 404 if missing.
- If DM: require participant row for socket user; else 404.
- Join room `conversation:${conversationId}`.
- Track in registry as conversation join with workspaceId (see registry changes).
- Ack success.

### Server-to-client events
- `chat:message-created` payload `{ v:1, workspaceId, conversationId, message: ChatMessageRealtimeDto, occurredAt }`
- `chat:message-updated` payload same shape (edited body / tombstone state)
- `chat:message-deleted` payload same shape (tombstone)
  - `ChatMessageRealtimeDto`: `{ id, conversationId, workspaceId, authorUserId, authorDisplayName, body: string | null, createdAt, editedAt, deletedAt }` (body `null` when deleted; never include secrets/tokens).

### After-commit / ordering
- Persist message/create/update/delete transaction commits first.
- Emit realtime event only after commit.
- On emit failure, log error and do not fail the already-committed HTTP response (same pattern as existing publishers).
- No outbox/Redis adapter in v1.

### Revocation / registry changes
- Extend `RealtimeRegistry` to track conversation memberships per socket: `conversationIds: Map<string, string>` (conversationId -> workspaceId) plus track/join/leave methods.
- On `evictUserFromWorkspace`, also leave all conversation rooms whose workspaceId matches and emit `realtime:authorization-revoked` scope `workspace` (or `session` style not needed) with workspaceId; include reason `WORKSPACE_ACCESS_REVOKED`.
- On disconnect, unregister should clean conversation tracking (no presence fan-out needed).
- No project-specific eviction needed for chat.

## 12. Frontend design

### Routes / nav
- Add `/app/chat` route in `apps/web/src/app/routes.tsx` using selected-workspace context (consistent with Search/My Work/Analytics).
- Add `Chat` nav item in `app-shell.tsx` (Lucide `MessagesSquare` or similar existing icon set) after Projects/Search as appropriate; visible in normal nav.

### Pages/components
- `apps/web/src/pages/chat-page.tsx` (new): workspace-scoped page; handles no-selected-workspace empty state.
- `apps/web/src/features/chat/chat-api.ts`: typed REST calls.
- `apps/web/src/features/chat/use-chat-realtime.ts`: joins selected conversation room, listens for message events, invalidates/refetches message query; handles reconnect by refetch.
- `apps/web/src/features/chat/chat-panel.tsx` (or split components): conversation list, DM start control, message list, composer, message actions.
- Reuse existing UI primitives (`Button`, `Input`/textarea, `Badge`, skeleton/spinner/empty patterns).

### Server-state / cache
- TanStack Query keys: `['chat-conversations', workspaceId]`, `['chat-messages', workspaceId, conversationId, {cursor/limit}]` (or infinite query for load older).
- Send/edit/delete mutations invalidate conversations (for updatedAt ordering) and active message query; realtime also invalidates.
- Store access token only in memory as existing.

### UX states
- Loading skeletons for conversations/messages.
- Empty: no DMs yet (General always present after load), no messages yet.
- Error + retry.
- Permission/no workspace selected state.
- Composer pending/disabled during submit; prevent accidental double-submit.
- Edit inline/simple modal; delete confirmation (lightweight).
- Deleted message renders tombstone ("Message deleted") without original body.
- Safe text rendering only (no HTML).

### DM start UX
- Use existing workspace members list endpoint (`GET /api/v1/workspaces/:workspaceId/members?status=ACTIVE&limit=...`) or add a small picker that loads active members; filter out self. Server validates anyway.
- If many members, simple search input using existing `q` filter.

### Accessibility
- Keyboard-operable conversation selection, composer, send, edit/delete actions.
- Visible focus states, semantic labels, `aria-live` polite for incoming messages optional/minimal; no focus trap bugs.
- Responsive layout (stacked on mobile).

## 13. Security / privacy / abuse controls

- Tenant isolation on every query by `workspaceId` + membership/participant checks.
- No client-trusted IDs for actor/workspace/role.
- Zod validation on params/query/body and socket payloads.
- Message body plain text, trimmed, max 2000; rendered as text.
- Rate limit DM creation and message send.
- No secrets/tokens/presigned URLs in payloads/logs.
- Do not expose DM existence across workspaces/non-participants (404).
- Soft-delete redacts body.
- Workspace archive/deletion-pending blocks writes (assumption; align with F40 helper).

## 14. Test matrix

### API integration (real MySQL)
- **Auth/tenancy:** unauthenticated 401; non-member 404; cross-workspace conversation/message ID access 404; revoked member loses access.
- **Conversations:** GET creates/returns General channel lazily; returns only actor DM conversations; no duplicates.
- **DM:** create success 201; idempotent repeat returns same conversation 200; self DM rejected; target not active member rejected; cross-workspace target rejected; concurrency/duplicate pair does not create two DMs.
- **Messages list:** pagination/cursor bounds; newest-page behavior; workspace/conversation scoping; empty state.
- **Send:** success persists message and updates conversation updatedAt; invalid/empty/oversized rejected; non-participant DM send denied; revoked member denied.
- **Edit/delete:** author can edit/delete; non-author forbidden; edit deleted rejected; deleted tombstone hides body.
- **Workspace writable:** archived/deletion-pending workspace blocks writes (if helper used).

### Socket.IO integration
- Authenticated socket can join authorized conversation room; unauthenticated/invalid token denied.
- Non-member/non-participant join denied.
- Message create emits `chat:message-created` to authorized room after commit; no emit on validation failure.
- Cross-workspace / non-participant sockets do not receive event.
- Revoked workspace membership evicts conversation room subscription.

### Frontend tests (Vitest/RTL where practical)
- Chat page renders loading/empty/error/success states.
- Composer validates empty and shows pending state.
- Conversation selection loads messages.
- Realtime event invalidates/refetches (mocked socket/query client).
- Deleted message renders tombstone safely.
- DM start flow calls API and selects conversation.

### E2E (Playwright, follow-up/minimal if time)
- Optional smoke: two users in same workspace exchange channel message; second user sees it after realtime/refetch. (Only if stable test harness supports.)

### Regression
- Existing workspace member list, realtime project/task/comment, notifications unaffected.

## 15. Risks and rollout notes

- **Registry eviction gap (main risk):** current registry tracks only workspace/project joins. Without conversation tracking, revoked members could remain in conversation rooms until disconnect. **Mitigation:** extend registry/meta/eviction and add tests.
- **DM uniqueness race:** concurrent DM-create requests. **Mitigation:** canonical `dmKey` unique constraint + P2002 retry/read.
- **Workspace lifecycle interaction:** F40 archived/deletion-pending semantics must block chat writes consistently. **Mitigation:** use `assertWorkspaceWritable` in write paths.
- **Message body safety:** XSS via chat body. **Mitigation:** plain text only, React text rendering, no HTML.
- **Unbounded conversation/message lists:** mitigate with caps/cursor pagination/indexes.
- **No notifications:** users may miss DMs when offline (accepted v1 assumption).
- **Migration:** additive only; no destructive changes.

## 16. Implementation sequence

1. Prisma schema + migration (conversation/participant/message models/enums/indexes). Run generate/migrate test DB.
2. Zod schemas (`chat.schemas.ts`) + realtime schema/type extensions.
3. Realtime rooms/registry/eviction/server join-leave handlers for conversation rooms.
4. Chat service (access checks, lazy General, DM idempotent create, list/send/edit/delete, DTOs).
5. Chat realtime publisher.
6. Controller + routes + route index mount + rate limiters.
7. API integration tests (REST + socket).
8. Frontend types/API/hooks/page/nav/route.
9. Frontend tests + typecheck/lint/build.
10. Manual smoke: two browsers same workspace (channel + DM), revoked member access loss.

## 17. Verification commands (actual repo)

- `pnpm --filter @taskforge/api test -- --run` (or targeted chat test files first)
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web test -- --run`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm format:check`
- `pnpm build`
- Feature-targeted first, then broader suite. DB-dependent tests require local MySQL test DB (`taskforge_test`) per existing setup.

## 18. Approval gate

This is a spec-only deliverable. **STOP here.** Do not implement application code, migrations, package installs, or destructive commands until the user explicitly approves this spec (e.g., `/develop Feature 43` after approval). If approval requests changes, update this spec first.
