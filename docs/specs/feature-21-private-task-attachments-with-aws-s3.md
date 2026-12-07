# Feature 21 — Private task attachments (S3-compatible storage abstraction)

Spec status: Draft for review (2026-12-07). No implementation started. This file is the Feature 21 source of truth and must be approved before `/develop`.

## Overview alignment

- Feature number/title: Feature 21 — Private task attachments with AWS S3 (`project-overview.md`).
- Dependencies: Feature 14, Feature 11, Feature 2.
  - Dependency status: **met** (repository evidence).
  - Evidence: Feature 14 committed (`b6a4fc0`, memory) with task CRUD/archive/restore (`apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/task.service.ts`, `apps/api/src/schemas/task.schemas.ts`, `apps/api/prisma/schema.prisma` `Task`). Feature 11 committed (`c1f14c3`) with project visibility/membership and `resolveProjectAccess` / `canReadProjectAccess` / `canWriteTaskAccess` / `canManageProjectAccess` (`apps/api/src/services/project-access.ts`, `apps/api/src/policies/workspace.policy.ts`). Feature 2 implemented (memory) with Express `/api/v1`, Zod env/config validation (`apps/api/src/config/env.ts`), centralized errors, request IDs, CORS, Helmet, rate limiting, consistent `{ data }` / `{ error }` responses.
- In scope honored (mapped to overview): private attachments; authorization before upload/download; metadata in MySQL; short-lived authorized download access; safe metadata validation; bounded list/remove; cleanup of abandoned pending uploads and deleted objects/files.
- **Documented refinement (user-requested, 2026-12-07):** Overview F21 names AWS S3. User requested development-first implementation that is **not S3 now** but remains **S3-compatible later**. This spec implements a `StorageProvider` abstraction with a **local private-disk provider** as the default for development/test now, and defines an **S3 provider contract** for later configuration without changing attachment domain model/API authorization rules. S3 SDK/bucket/presigned-S3 URLs are **deferred** until the S3 provider is implemented/configured. This is a documented scope refinement; the security invariants (private storage, auth before access, opaque keys, metadata validation, no public URLs, cleanup) remain the same.
- Out of scope honored: public file sharing, arbitrary file hosting, virus scanning (unless separately approved), previews for every format, files attached to unrelated entities, Socket.IO, BullMQ/Redis, comment/reaction/activity/notification fan-out.
- **F20 handoff decision:** comment-level attachments are deferred (task-level only in F21).

### Acceptance criteria mapping

| Overview criterion | Spec coverage / test |
|---|---|
| Authorized users can upload, list, download, and remove permitted attachments. | Integration tests for init-upload -> upload bytes -> confirm -> list -> download -> delete; web tests for section flow. |
| Users without task access cannot obtain upload/download URLs. | AuthZ tests for no member/non-project/private-project/revoked/wrong-scope on init/confirm/download/list/delete. |
| Invalid type/size or mismatched upload metadata is rejected. | Zod + service tests (type/ext/size/filename/key/status mismatch). |
| Objects are private and use short-lived signed access. | Local mode: files outside web root, served only by authorized API endpoint with short-lived signed upload/download token; S3 mode contract requires presigned URL. No public paths. |
| DB metadata and storage lifecycle remain consistent after failures/retries. | Confirm idempotency, stale pending cleanup, delete retry safety, no false-success on storage delete failure. |

## Goal

Add secure, private task attachments with MySQL metadata and a storage abstraction. Development uses local private storage now; production can switch to S3 later by implementing/configuring the S3 provider without changing domain rules.

## Non-goals

- S3 SDK/bucket configuration now (deferred).
- Public/anonymous links, comment attachments, previews, virus scanning, Socket.IO, queues, activity/notification integration.

## User flows

1. **List:** Authorized reader opens task detail; UI loads bounded ACTIVE attachments.
2. **Upload (two-phase, storage-provider agnostic):** Client requests upload slot (`init-upload`) with filename/contentType/size. API authZ + validates + creates PENDING attachment + server-generated opaque storage key + short-lived upload token/URL. Client uploads bytes to returned URL (local provider: authenticated/authorized TaskForge upload endpoint; future S3 provider: presigned S3 PUT). Client calls `confirm`; API verifies stored object metadata (size/content type) and marks ACTIVE.
3. **Download:** Client requests download; API fresh-authZ and returns short-lived download URL/token. Local provider URL is an authorized TaskForge download endpoint; future S3 provider URL is presigned GET.
4. **Delete:** Authorized writer deletes; API removes storage object then metadata row (or returns error if storage delete fails).
5. **Cleanup:** Idempotent maintenance removes stale PENDING rows/objects.

## Key design (S3-compatible later)

- `StorageProvider` interface (narrow): `prepareUpload({key, contentType, sizeBytes})`, `putLocal?`/upload handling, `headObject(key)`, `getDownloadUrl({key, fileName, contentType})`, `deleteObject(key)`.
- **Local provider (now):** stores bytes under `STORAGE_LOCAL_ROOT` (default `apps/api/.data/attachments`, gitignored). Keys map to safe filesystem paths. Upload/download URLs point to TaskForge API endpoints carrying short-lived signed tokens (HMAC/JWT-like signed payload using existing config secret, or DB-backed one-time token) scoped to attachmentId + purpose + expiry. API endpoint streams bytes to/from disk after validating token + authZ + scope.
- **S3 provider (later):** same metadata/confirm flow; `prepareUpload/getDownloadUrl` return presigned S3 URLs; confirm uses HeadObject. No domain/API contract change except URL host/headers.
- **Why this stays compatible:** attachment metadata, authZ, Zod validation, confirm step, opaque key, lifecycle states, and client flow (init -> upload to URL -> confirm) remain identical.

## API endpoints (all under `/api/v1`, auth required)

Base: `/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/attachments`

1. `GET /` — list ACTIVE attachments (paged, max 50). Read access.
2. `POST /init-upload` — validate metadata, create PENDING row, return `{ attachment, upload: { method, url, headers, expiresAt } }`. Write access + not archived + rate limited.
3. `PUT /:attachmentId/upload-content` — **local-provider upload endpoint** (accepts raw bytes `application/octet-stream`, bounded by declared size). Validates short-lived upload token + authZ + pending state; writes file; returns 204. (S3 mode will not use this endpoint; client uses returned URL.)
4. `POST /:attachmentId/confirm` — verifies object metadata from storage (`headObject`) matches PENDING record; marks ACTIVE. Write access.
5. `GET /:attachmentId/download` — returns `{ download: { url, expiresAt, method } }` after fresh authZ. For local provider URL points to endpoint below.
6. `GET /:attachmentId/content` — **local-provider download endpoint**. Validates short-lived download token + authZ + ACTIVE state; streams file with safe `Content-Type` and `Content-Disposition: attachment; filename="..."`.
7. `DELETE /:attachmentId` — write access; deletes storage object then DB row; idempotent.

Errors: 400 validation, 401 unauth, 403 forbidden, 404 not found/hidden, 409 (`PROJECT_ARCHIVED`, `TASK_ARCHIVED`, `ATTACHMENT_NOT_PENDING`, `ATTACHMENT_METADATA_MISMATCH`, `ATTACHMENT_LIMIT_REACHED`), 429 rate limited, 503 storage unavailable.

## Zod schemas

`task-attachment.schemas.ts`:
- params: workspaceId/projectId/taskId/attachmentId.
- list query: `page`, `limit<=50`.
- init upload body: `fileName` (trim 1..255, safe chars), `contentType` allowlist, `sizeBytes` int 1..max, optional `checksumSha256`.
- confirm: empty body.
- upload/download token query/body schema as needed (signed token string).

Env (Zod; safe defaults):
- `STORAGE_PROVIDER=local|s3` default `local`.
- `STORAGE_LOCAL_ROOT` default `.data/attachments` (resolved safely).
- `ATTACHMENT_MAX_BYTES` default 10485760.
- `ATTACHMENT_MAX_PER_TASK` default 50.
- `ATTACHMENT_PENDING_CLEANUP_MINUTES` default 1440.
- `ATTACHMENT_UPLOAD_TOKEN_TTL_SECONDS` default 300.
- `ATTACHMENT_DOWNLOAD_TOKEN_TTL_SECONDS` default 120.
- `UPLOAD_SIGNING_RATE_LIMIT_WINDOW_MS/MAX` defaults.
- S3 vars optional now (used only when `STORAGE_PROVIDER=s3` later): `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, presign TTLs.

## AuthZ / trusted fields

- Same as existing task access model. No client-trusted actor/tenant/ownership/object key.
- Server derives uploader, object key, status, timestamps, storage path/key, token scope.
- Upload/download content endpoints require valid token AND fresh authZ/scope check (defense in depth).

## Prisma model

`TaskAttachment` (new): id, workspaceId, projectId, taskId, uploadedByUserId, storageProvider, objectKey (unique), fileName, contentType, sizeBytes, checksumSha256?, status (`PENDING|ACTIVE`), uploadedAt, confirmedAt?, deletedAt? (optional; prefer hard delete), createdAt, updatedAt. Composite FK to task/project tenant; uploader Restrict; task/project/workspace cascade. Indexes for task list and tenant.

Migration via `prisma migrate diff --script` then deploy (repo convention).

## Query/transaction rules

- Bounded list `where {taskId,projectId,workspaceId,status:ACTIVE}` order `createdAt desc,id desc`.
- Init-upload: transaction locks task row (`FOR UPDATE`) before count+insert to enforce per-task limit safely.
- Confirm: scoped conditional update from PENDING -> ACTIVE after storage head/size/type verification.
- No unbounded findMany; select only DTO fields.

## Service / abstraction decision

- **Service:** `task-attachment.service.ts` (yes) — authZ, limit, state machine, storage coordination.
- **Storage abstraction:** `storage/storage-provider.ts` + `storage/local-storage.provider.ts` (yes). S3 provider file/contract later; no AWS SDK now.
- **Repository:** no.
- **Controller/route:** `task-attachment.controller.ts`, extend `tasks.routes.ts`.

## React UI

- Task detail section `task-attachments-section.tsx` (list/upload/download/delete states).
- API client `task-attachment-api.ts`; types `task-attachment.ts`.
- Upload uses returned URL; local mode sends `PUT` to TaskForge content endpoint with token/header as specified by init-upload response. Same flow shape as S3 presign.
- TanStack Query invalidation on confirm/delete.

## Test matrix

- API integration (real MySQL, local temp storage root): init/upload/confirm/list/download/delete happy path; authZ/tenant isolation; invalid type/size/ext; metadata mismatch; pending/archived conflicts; limit; cleanup idempotency.
- Unit: filename sanitization, key builder, token signing/expiry, content-type allowlist.
- Web: attachment section states/actions.
- No S3 test dependency now.

## Implementation order

1. Approve spec.
2. Env/config + `.env.example`/README local-storage notes.
3. Prisma schema/migration/generate.
4. Storage abstraction + local provider + token/key helpers.
5. Zod schemas.
6. Service + controller + routes + rate limit.
7. Web types/API/UI.
8. Tests/checks.

## Risks / notes

- Local upload endpoint handles bytes through API (acceptable for dev/small files; S3 mode removes this path).
- Tokens must be short-lived and scope-limited; never log tokens/URLs.
- Disk cleanup needed for stale pending/local files.
- `.data/attachments` must be gitignored and outside static web root.

## Verification commands (actual repo)

- `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script --config prisma.config.ts`
- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api db:deploy`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/task-attachments.test.ts`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/web exec vitest run tests/task-detail.test.tsx`
- `pnpm --filter @taskforge/web test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

Manual: start API/web, upload/download/delete a small file, verify it lands in local storage root (not public), refresh persistence, verify unauthorized/archived-task behavior.
