# Feature 25 — Socket.IO Authentication, Authorization, and Event Foundation

## 1. Overview alignment

- **Feature:** 25 — Socket.IO authentication, authorization, and event foundation (`project-overview.md` line 1039).
- **Dependency status (evidence):**
  - **F2 (Backend API foundation and application architecture): met.** HTTP server is created via `node:http` and wraps the Express app (`apps/api/src/server.ts`); centralized errors/config/logging/CORS allowlist/Zod validation exist (`apps/api/src/app.ts`, `apps/api/src/config/env.ts`, `apps/api/src/middleware/*`, `apps/api/src/lib/*`).
  - **F5 (Authentication and account lifecycle): met (memory: implemented+verified, committed).** JWT access token + server-side session in MySQL, access token carries `sub`/`sid`, `authenticateAccessToken(token)` verifies JWT and checks session exists/not revoked/not expired (`apps/api/src/services/auth.service.ts`), `requireAuth` uses it for HTTP (`apps/api/src/middleware/auth.ts`).
  - **F8 (Workspace memberships, invitations, roles, and permissions): met (memory: implemented+verified, committed).** Active workspace membership resolution (`apps/api/src/services/membership.service.ts#getActiveMembership`), role/permission policies (`apps/api/src/policies/workspace.policy.ts`), revocation/removal flows exist.
  - **F11 (Project membership and visibility controls): met (memory: implemented+verified, committed).** `resolveProjectAccess(...)` enforces workspace membership + project visibility/membership/creator fallback and returns opaque 404 for non-readers (`apps/api/src/services/project-access.ts`).
- **In scope (honored):** attach Socket.IO to existing HTTP server with explicit CORS/origin policy; authenticate handshakes with access token in `handshake.auth` (never query string) using same verification + session-revocation check as API; typed client/server event contracts + payload validation + versioning expectations + error acknowledgements; narrowly scoped server-managed room naming for user/workspace/project contexts; authorized join/leave validating current workspace/project membership; handle disconnect/reconnect/access-token expiry+refresh/session revocation/membership revocation/role changes; connection/error logging with safe redaction and basic connection limits; document how to add an event without bypassing authorization.
- **Out of scope (honored):** no task/board event publishing (F26), no comment live updates/presence indicators (F27), no Redis adapter, no background queue delivery, no notification persistence/delivery (F28/F29), no new domain REST features.
- **Overview acceptance criteria mapping (test matrix ids):** authenticated connect via approved JWT (`T-AUTH-01`); guests/revoked sessions cannot connect (`T-AUTH-02/03`); users join only currently authorized rooms (`T-ROOM-01/02`); cross-workspace/project room subscriptions denied (`T-ROOM-03/04`); event payload validation and error acknowledgements consistent (`T-CONTRACT-01/02`); membership revocation removes protected socket access (`T-REVOCATION-01/02/03`).
- **Documented rule refinements (written before implementation):**
  1. **Handshake transport for token:** overview states "sent in the handshake `auth` payload, never in a URL query string". Spec refines this to: server reads token only from `socket.handshake.auth.token` (string, Bearer-less raw JWT). Server ignores `handshake.query.token` and logs no token value. Client must not place tokens in query.
  2. **Revocation effect timing:** overview says "remove access after membership/project-role changes" and "Active socket subscriptions must also be removed..." Spec refines: on session revocation/logout/password reset, server disconnects affected sockets for that session (or all user sessions when policy revokes all) using a server-side registry; on workspace membership loss/suspension/removal, server forces affected user sockets to leave that workspace room and all project rooms belonging to that workspace and emits a typed `realtime:authorization-revoked` event before/with disconnect-from-room action; on project membership removal/loss of read access, server forces leave of that project room. Re-check also occurs on every join attempt. This is the documented "immediate" mechanism for active sockets (no waiting for token expiry).
  3. **No Redis / single-process assumption:** first implementation is single Node process (matches current `server.ts`). In-memory socket registry is allowed for this feature only; Redis adapter is explicitly deferred (out of scope).
  4. **Event naming/versioning:** all realtime events use `realtime:` prefix and a versioned envelope `{ v: 1, ... }` for server-emitted domain/foundation payloads; ack callbacks use a consistent result shape. This is a conservative contract so F26/F27 can extend without breaking F25 clients.

## 2. Goal / non-goals

**Goal:** Provide a secure, typed Socket.IO foundation that future features can reuse for authorized realtime delivery without duplicating authz logic.

**Non-goals:** publishing business/domain events; presence; Redis adapter; queues/outbox; notification center; UI redesign; client-wide realtime state store.

## 3. User flows

1. **Authenticated connect:** signed-in user opens app -> frontend obtains/has valid access token in memory -> creates Socket.IO client with `auth: { token }` -> server validates JWT+session -> connection accepted; server joins socket to server-managed personal room `user:<userId>`.
2. **Join workspace room:** client emits `realtime:join-workspace` with `{ workspaceId }` -> server validates payload, verifies active workspace membership via DB -> joins `workspace:<workspaceId>` -> returns ack `{ ok: true, data: { workspaceId } }`.
3. **Join project room:** client emits `realtime:join-project` with `{ workspaceId, projectId }` -> server validates payload, verifies project read access via existing `resolveProjectAccess` (which also verifies workspace membership and project belongs to workspace) -> joins `project:<projectId>` -> ack success. (Server never trusts a room name; only IDs.)
4. **Leave room:** client emits `realtime:leave-workspace` / `realtime:leave-project` with IDs -> server validates and leaves matching server-managed room -> ack success.
5. **Access token expiry / refresh:** access token expires while app is open -> existing socket may remain connected until server-side check/disconnect policy triggers; on reconnect attempt client refreshes access token via existing HTTP refresh flow, then reconnects with new token. Handshake with expired/invalid token is rejected with typed auth error.
6. **Session revocation / logout:** logout/password reset/password change revokes session(s) -> server eviction helper disconnects sockets bound to revoked session IDs (or all sessions for user when applicable) with `SESSION_REVOKED` reason; client falls back to normal auth flow.
7. **Membership/role change:** admin removes/suspends workspace member or removes project access -> API path that performs change calls realtime eviction helper -> affected sockets leave relevant rooms / receive `realtime:authorization-revoked` and lose protected subscriptions immediately; subsequent join attempts fail authorization.

## 4. Assumptions / unresolved questions

- **Assumption (safe):** F25 ships server foundation + minimal client realtime client/helper (connection lifecycle + typed join/leave helpers) but no feature UI consumption beyond wiring needed for tests/dev verification. This satisfies "foundation" without inventing F26/F27 UI.
- **Assumption:** Access-token refresh remains the existing HTTP `/api/v1/auth/refresh` flow; Socket.IO does not mint tokens. Client is responsible for refreshing before reconnect.
- **Assumption:** Basic connection limit defaults to a small per-user cap (e.g. 10 live sockets/user) configurable by env; exceeding limit rejects handshake with `RATE_LIMITED`/`TOO_MANY_CONNECTIONS` style error. Final number is conservative and can be tuned.
- **Assumption:** Project room authorization uses `canReadProjectAccess` (same as `resolveProjectAccess`) — any role that can read project may join project room. No write-only room in F25.
- **Unresolved (non-blocking):** whether to emit a user-room event on forced revocation for multi-tab UX; foundation will support user-room emission, F26+ can consume.
- **Blocking question:** none identified. Design can proceed safely with assumptions above.

## 5. Acceptance criteria

1. Socket.IO server is attached to the existing HTTP server and uses the same explicit CORS allowlist/origin rules as the API (no wildcard).
2. Handshake authenticates only via `handshake.auth.token` JWT using the same verification/session-revocation check as API; missing/invalid/expired/revoked/wrong-session tokens are rejected.
3. No token is accepted from query string; tokens/cookies are not logged.
4. On successful auth, socket is associated with `userId` and `sessionId` and joined to server-managed `user:<userId>`.
5. `realtime:join-workspace` / leave validates payload (Zod) and allows only active workspace members; non-members/cross-tenant attempts denied.
6. `realtime:join-project` / leave validates payload and allows only users who pass current project read access for that workspace/project; private-project non-members denied.
7. Room names are server-composed; client cannot join arbitrary rooms.
8. Event payload validation failures and authorization failures return consistent typed ack/error responses.
9. Session revocation and membership/project-access revocation remove protected socket access (forced leave/disconnect) in a documented, testable way.
10. Disconnect/reconnect is supported; reconnect requires fresh valid auth and re-authorization for rooms.
11. Connection/error logs are structured and redact secrets.
12. Basic connection/rate limits prevent abusive connection storms.

## 6. API / realtime contract

No new REST endpoints required. Existing HTTP endpoints remain authoritative.

### Socket namespace / path
- Default Socket.IO path `/socket.io` (library default) on same HTTP server/port as API.
- CORS: reuse `corsOrigins` allowlist from `apps/api/src/config/env.ts`; `credentials: true` only if needed (not required for auth payload); do not reflect wildcard.

### Handshake auth (client -> server)
```ts
// socket.io client options
{
  auth: { token: "<access-jwt>" }, // required
  // no query token
}
```
Server rejects when `auth.token` is missing/non-string/empty/invalid/revoked/expired.

### Client-to-server events (validated by Zod)

| Event | Payload | Ack success | Ack/error codes |
|---|---|---|---|
| `realtime:join-workspace` | `{ v: 1, workspaceId: string(uuid) }` | `{ ok: true, data: { workspaceId } }` | `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`/`WORKSPACE_NOT_FOUND` (opaque), `RATE_LIMITED` |
| `realtime:leave-workspace` | `{ v: 1, workspaceId: string(uuid) }` | `{ ok: true, data: { workspaceId } }` | `VALIDATION_ERROR` |
| `realtime:join-project` | `{ v: 1, workspaceId: string(uuid), projectId: string(uuid) }` | `{ ok: true, data: { workspaceId, projectId } }` | `VALIDATION_ERROR`, `UNAUTHENTICATED`, `PROJECT_NOT_FOUND` (opaque), `FORBIDDEN` only where existing policy uses it; prefer opaque 404 via existing access service |
| `realtime:leave-project` | `{ v: 1, workspaceId: string(uuid), projectId: string(uuid) }` | `{ ok: true, data: { workspaceId, projectId } }` | `VALIDATION_ERROR` |

### Server-to-client events

| Event | Payload | Purpose |
|---|---|---|
| `realtime:connected` | `{ v: 1, userId: string, sessionId: string }` | optional confirmation after auth; minimal safe data |
| `realtime:error` | `{ v: 1, code: string, message: string, requestId?: string }` | server-pushed error (e.g. forced revocation notice) |
| `realtime:authorization-revoked` | `{ v: 1, scope: 'session'|'workspace'|'project', workspaceId?: string, projectId?: string, reason: 'SESSION_REVOKED'|'WORKSPACE_ACCESS_REVOKED'|'PROJECT_ACCESS_REVOKED' }` | informs client before room eviction/disconnect |

### Ack envelope (all client-invoked events)
```ts
type RealtimeAck<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };
```
No stack traces/internal details.

### Error behavior
- Handshake auth failure: reject connection (`next(new Error(...))` or Socket.IO auth error) with safe message/code; client sees `connect_error`.
- Invalid payload: ack `{ ok:false, error:{code:'VALIDATION_ERROR', ...}}`.
- Unauthorized room join: ack opaque not-found/forbidden consistent with existing service behavior (project uses opaque 404).

## 7. Zod schemas / env

**New schemas (API):** `apps/api/src/schemas/realtime.schemas.ts`
- `socketAuthSchema` (internal): `z.object({ token: z.string().min(1).max(4096) })` (or strict bound) for handshake auth payload shape.
- `realtimeWorkspaceRoomSchema`: `{ v: z.literal(1), workspaceId: z.string().cuid() }`.
- `realtimeProjectRoomSchema`: `{ v: z.literal(1), workspaceId: z.string().cuid(), projectId: z.string().cuid() }`.
- Export inferred types for handlers.

**External payloads validated:** all handshake auth payloads and every client-to-server realtime event payload before use.

**Env additions (Zod-validated in `config/env.ts`, conservative defaults):**
- `REALTIME_ENABLED` (`true/false`, default `true`) — allows disabling in rare local/test scenarios; default keeps feature on.
- `REALTIME_MAX_CONNECTIONS_PER_USER` (int, min 1, max 100, default 10).
- `REALTIME_HANDSHAKE_TIMEOUT_MS` (int, default 10000) / use Socket.IO built-in where appropriate.
- No Redis env vars in F25.

`.env.example` update required if new env vars added (names only, no secrets).

## 8. Authorization / trust boundaries

- **Actor identity:** derived only from verified access token -> `authenticateAccessToken(token)` result `{ userId, sessionId }`. Never trust client-supplied userId/workspaceId role claims.
- **Handshake:** same JWT verification + DB session revocation/expiry check as HTTP. Uses existing `authenticateAccessToken`.
- **Workspace room join:** call `getActiveMembership(workspaceId, userId)`; if not active member, deny (opaque not found/forbidden consistent with service; prefer existing `WORKSPACE_NOT_FOUND` AppError mapping to ack error).
- **Project room join:** call `resolveProjectAccess(workspaceId, projectId, userId)`; allow only when it returns (read access). This preserves private-project opacity and tenant scoping.
- **Server-managed rooms only:**
  - `user:${userId}` (personal, joined automatically after auth)
  - `workspace:${workspaceId}` (joined only after workspace authz)
  - `project:${projectId}` (joined only after project authz)
  Client never supplies room name; server computes from validated IDs.
- **Sensitive actions:** every join/leave validates payload and re-checks current DB access (no stale socket-session authorization cache for room joins).
- **Revocation:** on session revoke/logout/password reset, disconnect sockets for session/user as applicable. On membership/project access loss, force leave affected rooms. This enforces "revoked membership must take effect across ... Socket.IO rooms".
- **Trust boundaries:** Socket handshake payload, join/leave payloads, disconnect events, reconnect attempts are untrusted.

## 9. Data model / migration

- **No Prisma schema change. No migration.** F25 uses existing `User`, `Session`, `WorkspaceMembership`, `Project`, `ProjectMembership` tables via existing services.
- **Indexes:** none added; existing membership/project lookups already used by services.
- **Retention:** no new persisted realtime data. In-memory socket registry only (process-local), cleared on disconnect/shutdown.

## 10. Query shape / performance

- Join handlers perform bounded, indexed single-record lookups through existing services (`getActiveMembership`, `resolveProjectAccess`) — no unbounded lists.
- No N+1: one join = one authorization resolution.
- Revocation helpers should target sockets by indexed in-memory maps (`sessionId -> socketIds`, `userId -> socketIds`, `workspaceId/projectId -> socketIds` as needed) to avoid scanning all sockets.
- Scale risk: in-memory registry is single-instance only (acceptable per scope/MVP). Multi-instance requires Redis adapter (deferred).
- Rate/connection limits: cap connections per user; rely on Socket.IO ping/timeouts; keep payloads small.

## 11. Service / repository decision

- **New service/module (needed):** `apps/api/src/realtime/` (or `socket/`) with small focused modules:
  - `realtime.types.ts` — typed event maps, ack types, socket data (`userId`, `sessionId`).
  - `realtime.schemas.ts` or reuse `schemas/realtime.schemas.ts` — Zod payload validation.
  - `realtime-auth.ts` — handshake auth adapter calling `authenticateAccessToken`.
  - `realtime-rooms.ts` — server-managed room name helpers and join/leave authorization handlers.
  - `realtime-registry.ts` — in-memory socket tracking for revocation/connection limits.
  - `realtime-server.ts` — `createRealtimeServer(httpServer)` wiring CORS, middleware, events, logging.
  - `index.ts` export.
  **Why:** cross-cutting realtime concerns reused by F26/F27 and by revocation hooks; keeps `server.ts` small and avoids duplicating authz in event handlers.
- **No repository layer:** no new DB access patterns beyond existing services; reuse `membership.service` and `project-access.ts`.
- **No controller layer for sockets:** Socket.IO handlers are not HTTP controllers; keep them as small realtime handlers calling services/helpers.
- **Existing service touch points (minimal, justified):** auth/session revocation and membership/project-membership mutation paths may call a realtime eviction function (dependency-injected or module-level no-op safe default) so revocation takes effect on active sockets. This is a small integration, not a new abstraction layer.

## 12. React / frontend

- **New files (minimal foundation):** `apps/web/src/lib/realtime-client.ts` (Socket.IO client singleton/factory, auth token provider hook-in, connect/disconnect/reconnect helpers) and typed event constants/types under `apps/web/src/types/realtime.ts`.
- **No new pages/routes required for F25.** Foundation only; F26/F27 will consume.
- **Integration point:** use existing in-memory access token from `apps/web/src/lib/api-client.ts` / auth context. On `connect_error` due to auth expiry, client should attempt one refresh via existing refresh flow then reconnect with new token (bounded retry to avoid loop).
- **State:** local hook/module state only (connection status, last error). No global realtime data store. Server state remains TanStack Query.
- **UI states for future consumers:** expose connection status (`disconnected|connecting|connected|error`) for optional badge later; no required visual change in F25 except maybe dev-only/manual verification.
- **Accessibility:** no new user-facing controls required.

## 13. Socket.IO / realtime behavior details

- **Path:** `/socket.io` default.
- **CORS:** same allowlist as API (`CORS_ORIGINS`); reject unknown origins.
- **Auth:** `handshake.auth.token` only. Validate shape with Zod. Verify via `authenticateAccessToken`.
- **Room naming (server-only):** `user:${userId}`, `workspace:${workspaceId}`, `project:${projectId}`. IDs validated as UUIDs before room composition.
- **Join/leave:** explicit client events; server authorizes on every join. Leave is idempotent.
- **After-commit rule:** F25 emits no domain data events; future F26/F27 must emit only after DB commit (documented in realtime module README/comment block and spec).
- **Re-check on sensitive actions:** joins always re-check DB. Revocation hooks evict active sockets.
- **Disconnect/reconnect:** on disconnect clean registry; on reconnect require fresh auth and re-join rooms (client re-issues joins). Do not assume room membership survives reconnect.
- **Access token expiry/refresh:** expired token fails handshake/reconnect; client refreshes via HTTP and retries connect. Existing socket may be disconnected on session revocation; optional server-side session check on join is already DB-backed.
- **Logging:** connect/disconnect/join/leave/deny/error with `requestId`-like correlation (socket id + userId/sessionId when known) but never log auth token, cookie, or full handshake headers.
- **Limits:** per-user max concurrent sockets (env), Socket.IO `maxHttpBufferSize` kept small (default or explicit small value), connection timeout/ping defaults reviewed.

## 14. S3 / BullMQ / Redis

- **S3:** not needed.
- **BullMQ/Redis:** not needed. No Redis adapter in F25. Documented scale-out note only.

## 15. Test matrix

| ID | Area | Scenario | Expected |
|---|---|---|---|
| T-AUTH-01 | Auth | valid access token in `handshake.auth.token` | connects; receives/has authenticated socket data; joined to user room |
| T-AUTH-02 | Auth | missing/malformed token | connect rejected with safe auth error |
| T-AUTH-03 | Auth | expired/invalid signature/wrong audience-issuer token | rejected |
| T-AUTH-04 | Auth | revoked session / logged-out session token | rejected |
| T-AUTH-05 | Auth | token supplied in query string only | rejected (server ignores query token) |
| T-ROOM-01 | Workspace authz | active member joins own workspace | ack ok; socket in `workspace:<id>` |
| T-ROOM-02 | Workspace authz | non-member/other-tenant workspace join | denied (opaque); not joined |
| T-ROOM-03 | Project authz | authorized project member joins project | ack ok; socket in `project:<id>` |
| T-ROOM-04 | Project authz | non-member/private project/other workspace project join | denied opaque; not joined |
| T-ROOM-05 | Validation | invalid UUID/missing fields/unknown version | `VALIDATION_ERROR` ack |
| T-ROOM-06 | Room naming | client cannot subscribe arbitrary room name | no arbitrary join path exposed; only server-managed joins |
| T-CONTRACT-01 | Contract | ack shape stable for success/error | `{ok:true,data}` / `{ok:false,error}` |
| T-CONTRACT-02 | Contract | server-pushed revocation/error payload shape | matches typed contract |
| T-REVOCATION-01 | Revocation | session revoked/logout invalidates socket access | socket disconnected or denied reconnect; cannot join protected rooms |
| T-REVOCATION-02 | Revocation | workspace membership removed/suspended | socket forced out of workspace/project rooms for that workspace; rejoins denied |
| T-REVOCATION-03 | Revocation | project membership removed / access lost | socket forced out of project room; rejoin denied |
| T-LIMIT-01 | Limits | per-user connection cap exceeded | extra connection rejected safely |
| T-RECONNECT-01 | Reconnect | disconnect then reconnect with fresh valid token | connect succeeds; rooms must be re-joined explicitly |
| T-LOG-01 | Logging/redaction | connect/deny/error logs | no token/cookie/secret values in logs |
| T-REG-01 | Regression | existing HTTP auth/API tests still pass | no regression |

**Required test types:** Vitest + real MySQL integration for authz/revocation paths (API), Socket.IO client integration tests against running in-process HTTP server, targeted frontend unit test for realtime client helper only if helper added. No full Playwright E2E required for foundation.

## 16. Security / performance / risks

- **Security:** handshake uses same JWT+session DB check as API (prevents revoked-session reconnect). No query-string tokens. No trust in client room names. Every join re-authorizes against DB. Revocation hooks remove active subscriptions. CORS allowlist reused. Logs redact secrets. Rate/connection limits reduce abuse.
- **Performance:** bounded DB lookups per join; in-memory maps for eviction; small payloads. No unbounded broadcasts (F25 has no broadcast fan-out features).
- **Risks:**
  - In-memory registry means multi-instance deployment would not propagate revocation/rooms (accepted; Redis adapter deferred).
  - If revocation hooks are missed in a future code path, stale sockets may remain until reconnect/join recheck; mitigate by centralizing eviction calls and re-checking on every join.
  - Socket auth runs DB check per handshake (same as API) — acceptable; avoid per-message DB checks except join/recheck actions.
  - Package addition (`socket.io`, `socket.io-client`) requires user approval before install.

## 17. Rollout / compatibility

- Additive feature. No DB migration.
- New env vars have defaults; `.env.example` updated with names only.
- Existing REST behavior unchanged.
- Frontend can lazy-init realtime client only when authenticated.
- Feature flag `REALTIME_ENABLED` defaults true for dev/test parity but allows safe disable.

## 18. Implementation sequence (after approval)

1. **Packages (approval required):** add `socket.io` to `apps/api`, `socket.io-client` to `apps/web` (exact versions chosen at implementation after registry/compat check).
2. **API config/env:** add realtime env vars + `.env.example` names.
3. **Realtime server foundation:** create `apps/api/src/realtime/*` (types, Zod schemas, auth adapter, room helpers, registry, server wiring). Attach in `server.ts` to existing HTTP server; keep `createApp()` unchanged.
4. **Revocation integration (minimal):** expose eviction helpers; call from logout/session revocation and workspace/project membership mutation points where access is removed/suspended/role-changed in ways that remove read access.
5. **Frontend client helper:** typed socket client wrapper using existing access-token source + refresh/reconnect handling; no feature UI.
6. **Tests:** API/socket integration tests (connect/auth/join/deny/revocation/limits), plus small web unit test for helper if added.
7. **Verification:** run targeted tests/typecheck/lint/build; report exact outcomes.

## 19. Actual verification commands (repository)

- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/api test` (or targeted `pnpm --filter @taskforge/api exec vitest run tests/<file>.test.ts`)
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/web test` (or targeted vitest)
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- DB/migration commands not required for F25 (no schema change): `pnpm --filter @taskforge/api db:generate` only if schema touched (not expected).

## 20. Documentation deliverable

- Spec file: `docs/specs/feature-25-socketio-auth-authorization-and-event-foundation.md`
- Implementation must add a short `apps/api/src/realtime/README.md` or header comment documenting "how to add an event without bypassing authorization" (server-managed rooms, Zod payload, authz re-check, after-commit emit rule, no token logging).

