# Realtime (Socket.IO foundation)

This module is the Feature 25 realtime foundation. REST + committed MySQL remain the source of truth.

## Rules for adding events

- **Authenticate first:** connections are accepted only with a valid access JWT in `socket.handshake.auth.token` (never query string). Auth uses the same verification + DB session revocation check as HTTP (`authenticateAccessToken`).
- **Authorize every room join:** never trust client-supplied room names or IDs as authorization. Validate payloads with Zod, then re-check current DB access (`getActiveMembership` / `resolveProjectAccess` or an equivalent resource-specific check).
- **Server-managed rooms only:** compose rooms on the server (`user:<id>`, `workspace:<id>`, `project:<id>`). Do not expose arbitrary `socket.join(roomName)` paths.
- **After commit only:** emit domain events only after the related Prisma transaction commits. If losing an event matters, use a transactional outbox/dispatch record (future features).
- **Minimal payloads:** send IDs/minimal safe metadata; clients refetch authoritative state via REST.
- **No secrets in logs:** never log tokens, cookies, auth headers, or full presigned URLs.
- **Revocation:** call eviction helpers when sessions/memberships/project access are revoked so active sockets lose access immediately.
- **Idempotent handlers:** clients may reconnect/retry; handlers/events must tolerate duplicates/stale delivery.
- **No Redis in single-instance mode:** Redis adapter is only for multi-instance delivery (out of F25 scope).
