# Feature 40 — Workspace data export, archive, and deletion lifecycle

## 1. Overview alignment

- **Feature:** 40 — Workspace data export, archive, and deletion lifecycle (Phase 8, Production quality and portfolio completion).
- **Product source:** `project-overview.md` Feature 40, plus shared business rules (tenant boundary, last-owner protection, archive/deletion lifecycle/privacy, audit/activity distinctions) and shared engineering rules.
- **Dependencies (status evidence):**
  - **F8 Workspace memberships, invitations, roles, and permissions — satisfied.** Memory: F8 implemented+verified/committed `7e14d86`. Repo evidence: `apps/api/src/services/membership.service.ts`, `apps/api/src/policies/workspace.policy.ts`, workspace role/membership models in `apps/api/prisma/schema.prisma`.
  - **F9 Workspace settings and member administration — satisfied.** Memory: F9 committed `d44dc62`. Repo evidence: `apps/api/src/services/workspace.service.ts` (`updateWorkspaceSettings`, `transferOwnership`), `apps/api/src/controllers/workspace.controller.ts`, `apps/web/src/pages/workspace-settings-page.tsx`.
  - **F21 Private task attachments with AWS S3 — satisfied (local-first implementation).** Memory: F21 committed `8ffc61a`. Repo evidence: `apps/api/src/storage/storage-provider.ts` (`LocalStorageProvider`, opaque keys, signed local upload/download tokens), `TaskAttachment` model with `storageProvider/objectKey/status/deletedAt`, `apps/api/src/jobs/handlers/attachment-cleanup.handler.ts`. Refinement documented below.
  - **F29 Background jobs and reliable event processing — satisfied.** Memory: F29 committed `c4b5b88`. Repo evidence: `apps/api/src/services/outbox.service.ts`, `apps/api/src/worker/outbox-dispatcher.ts`, `apps/api/src/worker.ts`, BullMQ queues/email+maintenance workers, outbox enum/payload patterns in `apps/api/prisma/schema.prisma` and `apps/api/src/schemas/job.schemas.ts`.
  - **F39 Administrative audit log and security review tools — satisfied (committed, review warnings open).** Memory: F39 committed `484d6d2`; open review warnings recorded (no-op settings audit, metadata minimization, audit UI filters, `q` coverage, test gaps). Repo evidence: `WorkspaceAuditLog` model and enum already include `WORKSPACE_EXPORT_REQUESTED`, `WORKSPACE_ARCHIVE_REQUESTED`, `WORKSPACE_DELETION_REQUESTED`; `apps/api/src/services/audit-log.service.ts`; audit routes/UI.
- **No dependency blockers.** F39 has non-blocking follow-up warnings; F40 must not regress F39 and should reuse its audit primitives.

### In scope (honored)
- Authorized owner can request a workspace export containing approved project/task/member/activity metadata.
- Export generated asynchronously and downloadable only by an authorized user through expiring access.
- Workspace archive behavior that prevents normal writes while preserving authorized read-only access.
- Permanent workspace deletion request, confirmation, delay/recovery window, and final cleanup strategy.
- Clean up S3/storage objects and queued work safely after deletion is approved.
- Define account departure behavior for users who belong to multiple workspaces.

### Out of scope (honored)
- Legal compliance claims, complex retention policy management, external backup platform, automated billing cancellation.
- Billing/paid plans, public exports, cross-workspace admin exports.
- Rewriting storage to real AWS S3 SDK (F21 is local-first; F40 uses the storage abstraction).
- Bulk per-record hard-delete UI for tasks/projects/comments (normal archive/retention rules remain).

### Overview acceptance criteria mapping
| Overview AC | Spec / test coverage |
|---|---|
| Only authorized owners can request export/archive/deletion operations. | Owner-only policy + endpoint authz tests; ADMIN/MEMBER/GUEST/outsider denied. |
| Export is generated asynchronously and downloadable only by an authorized user through expiring access. | Export request creates PENDING record + outbox job; worker generates artifact; download endpoint verifies owner/current membership + expiry + signed token; unauthorized/expired download denied. |
| Archived workspaces reject ordinary writes. | Central workspace write guard + representative write endpoint tests (project/task/comment/attachment/settings/member mutation) return 409/403 as specified; reads remain available to authorized members. |
| Deletion requires approved confirmation/recovery steps and cleans up dependent files/jobs safely. | Request requires password + slug + explicit confirmation; scheduled delay; cancel window; worker finalizer rechecks state; storage object cleanup before DB delete; idempotent retries; no ordinary unconfirmed delete. |
| A user's removal from one workspace does not affect their other workspaces. | Tests confirm only target workspace membership/access affected; other workspace data/access unchanged. |

### Documented rule refinements (must be written before implementation)
1. **Storage-provider refinement (F21 reality):** Overview text says "S3 objects"; the repository's implemented attachment storage is local-first (`LocalStorageProvider`) behind `StorageProvider`. F40 will clean up attachment/export objects through the `StorageProvider` abstraction (object keys) and must not require AWS SDK/bucket. When a real S3 provider is added later, the same object-key cleanup path applies. This preserves the overview's safety intent without inventing infrastructure.
2. **Export artifact format/scope (overview leaves details open):** Export is a single UTF-8 JSON file (`application/json`) containing approved workspace metadata only: workspace summary, memberships (role/status/timestamps + member displayName/email as already visible to workspace admins/owner in member management), invitations (metadata only; token hashes never exported), projects, workflow statuses/labels/milestones, tasks (including archived), comments (including tombstones metadata, no deleted bodies), task activity, project-safe attachment metadata (no storage keys, no signed URLs, no file bytes), and audit-log metadata already permitted by F39 DTO rules. No passwords, session tokens, refresh/reset/verification/invitation tokens, presigned URLs, object keys, or raw file bytes. Assumption pending approval.
3. **Archive read-only boundary (overview states "ordinary writes" denied):** Archive blocks mutating domain operations and settings/membership/invitation/project/task mutations. Allowed while archived: read/list endpoints for authorized members, export request/download by owner (explicitly authorized), deletion request/cancel/finalization lifecycle endpoints by owner, and owner unarchive/restore endpoint. Auth/session endpoints remain global. This is a conservative explicit boundary; any endpoint not classified as read-only must be treated as write and denied.
4. **Deletion recovery window (overview allows "delay/recovery window if selected"):** Selected for safety. Default delay is 7 calendar days (`WORKSPACE_DELETION_DELAY_DAYS`, default 7). Owner may cancel before finalization. Finalization runs only via worker after `scheduledFor` and only when workspace is still deletion-pending and not cancelled. Assumption pending approval.
5. **Deletion confirmation:** Request requires owner role, active session, re-authentication with current password, exact workspace slug match, and `confirmPhrase` equal to workspace slug (or explicit `confirm: true` per schema; spec uses slug+password+explicit boolean for clarity). This is stronger than an ordinary unconfirmed request and satisfies "explicit authorization/confirmation".
6. **Account departure behavior (overview requires definition):** Leaving a workspace (existing self-remove/member removal) affects only that workspace membership/project memberships and revokes access as already implemented. It does not delete the global user account or affect other workspaces. A user who belongs to multiple workspaces retains access to others. User account deactivation/deletion remains the separate global flow from F6/F40 boundary; workspace deletion does not delete member user accounts. If the departing user is the last owner, departure/role demotion is blocked until ownership transfer (existing F8/F9 rule).

## 2. Goal / Non-goals

### Goal
Deliver a secure, owner-controlled workspace lifecycle: export workspace data for offboarding, archive a workspace to stop normal writes without hiding authorized read access, and permanently delete a workspace only after explicit confirmation + recovery window, with safe storage/job cleanup and audit visibility.

### Non-goals
- No legal/compliance export guarantees (GDPR/DSAR certification, legal hold, eDiscovery).
- No per-user selective export, no cross-workspace export.
- No external backup/restore system.
- No billing cancellation.
- No public links.
- No hard-delete of individual resources beyond existing rules.
- No new microservice/queue infrastructure beyond existing BullMQ/Redis outbox pattern.

## 3. User flows

1. **Owner requests export**
   - Owner opens workspace settings/lifecycle section and clicks "Request export".
   - API validates owner + active membership + workspace exists/not permanently deleted. Creates `WorkspaceExport` row (`PENDING`) and outbox event in one transaction; records audit event. Returns 202/export record.
   - Worker claims outbox job, gathers approved metadata with bounded queries, writes JSON artifact through storage provider, marks export `READY` with expiry and artifact metadata. Failures mark `FAILED` with safe error code.
   - Owner polls export list/status and downloads via short-lived signed download endpoint. Download checks owner/current access and expiry, streams file, records audit download/request as appropriate (download action optional; at minimum request is audited).

2. **Owner archives workspace**
   - Owner confirms archive action (optional password not required; explicit action is enough).
   - API records audit event and sets workspace archived lifecycle fields in transaction. Active sockets/workspace writes become denied by workspace write guard; reads still work.
   - UI shows archived/read-only banner and disables write actions.

3. **Owner unarchives workspace**
   - Owner unarchives before deletion finalization. API audits and clears archive state (only if not deletion-pending/finalized).

4. **Owner requests deletion**
   - Owner enters slug + current password + explicit confirmation.
   - API verifies owner + password + slug + no active finalization; sets deletion-pending state (`deletionRequestedAt`, `deletionScheduledFor = now + delay`, requester, confirmation metadata) and clears/invalidates pending export artifacts optionally (or leaves them but blocks after delete). Audit recorded.
   - Workspace becomes read-only (same write guard) and shows deletion-pending banner with cancel deadline.

5. **Owner cancels deletion**
   - Before scheduled time/finalization, owner cancels with explicit action (and password re-auth recommended; assumption: require password+slug same as request for symmetry). API clears deletion-pending fields, keeps archive state as previously configured (assumption: cancellation returns workspace to archived read-only state; owner can unarchive explicitly). Audit recorded.

6. **Worker finalizes deletion**
   - Scheduled outbox/job runs after `scheduledFor`. Re-checks workspace is deletion-pending and not cancelled.
   - Collects attachment/export object keys for workspace.
   - Deletes storage objects (idempotent; missing object tolerated) with bounded batching/retries.
   - In DB transaction: records final audit event (if row retained) / prepares final state, then hard-deletes workspace row (cascades DB relations) or marks tombstone then deletes in controlled order. Preferred: delete workspace row after storage cleanup succeeds; if storage cleanup partially fails, retry job (idempotent) without deleting DB until objects are removed or a bounded "orphan object" record is stored for ops. Assumption: DB delete happens only after storage cleanup pass completes without unknown errors; missing objects are ok.
   - Revokes sessions/realtime access by natural cascade/effect (workspace membership/access no longer exists); emits no private payloads.

7. **Account departure (multi-workspace)**
   - User leaves workspace or is removed. Existing membership removal flow applies only to target workspace; other workspace memberships remain active. If last owner, block.

## 4. Assumptions / unresolved questions (blocking vs non-blocking)

### Assumptions (non-blocking, conservative)
- Export is JSON file, not ZIP/CSV, to avoid new dependencies and keep content auditable.
- Export includes member emails/display names because owners/admins can already see them in member management; still marked sensitive and never logged.
- Export excludes raw file bytes; includes attachment metadata only.
- Deletion delay default 7 days, fixed by server config constant/env validated by Zod (not per-request).
- Deletion cancellation restores "archived + deletion-cancelled" state (workspace remains archived/read-only until owner explicitly unarchives) to prevent accidental write reopening.
- Download expiry default 15 minutes for signed URL/token and export artifact record expiry default 24 hours (configurable env with safe bounds). Assumption.
- One active pending/ready export per workspace at a time is not required; rate limit exports (owner-only) to prevent abuse.
- Final deletion removes DB rows via Prisma delete of workspace (leveraging existing cascades) after storage cleanup; no soft-deleted workspace tombstone retained after final delete except audit logs? Audit logs cascade on workspace delete currently (`WorkspaceAuditLog.workspace onDelete: Cascade`). This conflicts with "audit behavior" for deletion. **Potential blocker — see below.**

### Blocking questions (need confirmation before implementation)
1. **Audit log retention on final workspace deletion:** current schema cascades `WorkspaceAuditLog` when workspace is deleted, which would erase the audit trail including export/archive/deletion events. The overview says "explicit authorization, dependency handling, file cleanup, and audit behavior" and "Protect audit records..." but does not state whether workspace-scoped audit rows survive final workspace deletion. Options: (A) retain `WorkspaceAuditLog` rows by making workspace relation nullable / `onDelete: SetNull` and keeping `workspaceId` as snapshot text, (B) copy final deletion audit to a global/admin audit store (none exists), (C) accept cascade deletion but emit immutable operational log/export before delete. **Recommended:** (A) minimal schema change: keep `workspaceId` value as non-null snapshot column but detach FK (`workspaceId` becomes plain string, no relation cascade) or use `SetNull` plus `workspaceIdSnapshot`; needs careful migration. This affects F39 data model.
2. **Who can download an export:** owner only, or owner/admin? Overview says "authorized owner..." for request and "authorized user" for download. Recommended: owner only for both (simpler, least privilege).
3. **Post-cancel workspace state:** return to archived (safe default) or previous pre-archive state. Recommended: archived.

If you want, I can proceed with recommended defaults (A snapshot column, owner-only download, cancel => archived) and mark them as approved-by-spec assumptions; please confirm before `/develop`.

## 5. API endpoints (`/api/v1`)

All endpoints require `requireAuth`. All workspace-scoped routes validate `:workspaceId` via Zod `cuid()`. Owner-only endpoints also require CSRF/origin protection for cookie-auth flows is not needed because auth uses bearer tokens; still keep consistent middleware.

### Workspace lifecycle
| Method | Path | AuthZ | Purpose | Request | Response | Status/errors |
|---|---|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/lifecycle` | active workspace member (read) | Read lifecycle/export summary | params | `{ data: { lifecycle, latestExport, pendingDeletion } }` | 200, 401, 404 |
| POST | `/workspaces/:workspaceId/archive` | OWNER only, active member | Archive workspace | params + body `{ confirm: true }` | `{ data: { lifecycle } }` | 200, 400, 401, 403, 404, 409 `WORKSPACE_ALREADY_ARCHIVED` / `WORKSPACE_DELETION_PENDING` |
| POST | `/workspaces/:workspaceId/unarchive` | OWNER only | Unarchive workspace | params + body `{ confirm: true }` | `{ data: { lifecycle } }` | 200, 400, 401, 403, 404, 409 `WORKSPACE_NOT_ARCHIVED` / `WORKSPACE_DELETION_PENDING` |
| POST | `/workspaces/:workspaceId/deletion/request` | OWNER only + password re-auth | Request deletion (starts delay) | params + body `{ currentPassword, workspaceSlug, confirm: true }` | `{ data: { lifecycle } }` | 200/202, 400, 401, 403, 404, 409 `WORKSPACE_DELETION_ALREADY_PENDING` |
| POST | `/workspaces/:workspaceId/deletion/cancel` | OWNER only + password re-auth | Cancel pending deletion before finalization | params + body `{ currentPassword, workspaceSlug, confirm: true }` | `{ data: { lifecycle } }` | 200, 400, 401, 403, 404, 409 `WORKSPACE_DELETION_NOT_PENDING` / `WORKSPACE_DELETION_FINALIZING` |

### Exports
| Method | Path | AuthZ | Purpose | Request | Response | Status/errors |
|---|---|---|---|---|---|---|
| POST | `/workspaces/:workspaceId/exports` | OWNER only | Request async export | params + empty body `{}` | `{ data: { export } }` | 202, 400, 401, 403, 404, 409 `WORKSPACE_DELETED` / `WORKSPACE_EXPORT_RATE_LIMITED` |
| GET | `/workspaces/:workspaceId/exports` | OWNER only | List export requests (paginated) | params + query `page,limit` | `{ data: { items, page, limit, total } }` | 200, 400, 401, 403, 404 |
| GET | `/workspaces/:workspaceId/exports/:exportId` | OWNER only | Get export status | params | `{ data: { export } }` | 200, 401, 403, 404 |
| GET | `/workspaces/:workspaceId/exports/:exportId/download` | OWNER only | Download ready export via short-lived tokenized URL | params + query `token` (or server-issued redirect) | file stream (`application/json`, attachment) | 200, 400, 401, 403, 404, 409 `EXPORT_NOT_READY`, 410/403 `EXPORT_EXPIRED` |

**Response shape (lifecycle summary DTO):**
```ts
type WorkspaceLifecycleDto = {
  workspaceId: string;
  status: 'ACTIVE' | 'ARCHIVED' | 'DELETION_PENDING';
  archivedAt: string | null;
  archivedByUserId: string | null;
  deletionRequestedAt: string | null;
  deletionRequestedByUserId: string | null;
  deletionScheduledFor: string | null;
  deletionConfirmedAt: string | null;
  // no internal tokens/hashes
};
```

**Export DTO:**
```ts
type WorkspaceExportDto = {
  id: string;
  workspaceId: string;
  requestedByUserId: string;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'EXPIRED';
  format: 'JSON';
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  requestedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  expiresAt: string | null;
  failedAt: string | null;
  errorCode: string | null; // safe code only
  downloadAvailable: boolean;
};
```

Pagination: `page` default 1, `limit` default 20 max 50 for export list. No unbounded lists.

## 6. Zod schemas

- `workspaceIdParamSchema` reused.
- `workspaceLifecycleActionSchema = z.object({ confirm: z.literal(true) })`.
- `workspaceDeletionRequestSchema = z.object({ currentPassword: z.string().min(1).max(128), workspaceSlug: z.string().min(3).max(48), confirm: z.literal(true) })` (slug normalized/compared server-side to actual workspace slug).
- `workspaceDeletionCancelSchema` same as request for symmetry (assumption).
- `exportListQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) })`.
- `exportIdParamSchema = z.object({ workspaceId: z.string().cuid(), exportId: z.string().cuid() })`.
- `exportDownloadQuerySchema = z.object({ token: z.string().min(1).max(2048) })`.
- Outbox payload schemas (add to `job.schemas.ts` and `outboxPayloadByType`):
  - `workspaceExportGeneratePayloadSchema = { v:1, exportId:cuid, workspaceId:cuid, requestedByUserId:cuid }` strict.
  - `workspaceDeletionFinalizePayloadSchema = { v:1, workspaceId:cuid, scheduledFor: iso datetime string, trigger:'SCHEDULED'|'MANUAL' }` strict.
- Env additions (Zod-validated): `WORKSPACE_EXPORT_TOKEN_TTL_SECONDS` (default 900, bounds 60-3600), `WORKSPACE_EXPORT_ARTIFACT_TTL_HOURS` (default 24, bounds 1-168), `WORKSPACE_EXPORT_MAX_PENDING_PER_HOUR` (default 5), `WORKSPACE_DELETION_DELAY_DAYS` (default 7, bounds 1-30), `WORKSPACE_EXPORT_LOCAL_ROOT` (default `.data/workspace-exports`) or reuse storage root with prefix. No secrets.

## 7. Authentication, authorization, and trusted fields

- **AuthN:** existing `requireAuth` bearer access token + DB-backed session revocation check.
- **Workspace authZ:** resolve active membership via `getActiveMembership` (existing 404 for non-member). Owner-only checks via policy helpers (`canTransferOwnership` equivalent / new `canManageWorkspaceLifecycle(role)` returning owner only).
- **Resource authZ:** export rows queried by `id + workspaceId`; download requires owner membership in same workspace and matching export workspace. No ID-only global fetch.
- **Trusted server-derived fields:** `requestedByUserId`, `archivedByUserId`, `deletionRequestedByUserId`, timestamps, `scheduledFor`, export status transitions, file metadata, object keys, token hashes/payloads, audit actor/requestId. Client never supplies user IDs, status, object keys, or schedule.
- **Password re-auth:** required for deletion request/cancel (and optionally archive/unarchive not required). Use existing password verify against current user.
- **Last-owner protection:** unaffected (workspace deletion is owner action on workspace, not owner removal). No owner demotion/removal occurs.
- **Rate limiting:** add owner-only rate limiter for export request and deletion request/cancel endpoints (reuse `express-rate-limit` pattern).

## 8. Prisma / MySQL schema and migration

### Schema changes (additive)
- **Workspace** (extend): `archivedAt DateTime? @map("archived_at")`, `archivedByUserId String? @map("archived_by_user_id")`, `deletionRequestedAt DateTime? @map("deletion_requested_at")`, `deletionRequestedByUserId String? @map("deletion_requested_by_user_id")`, `deletionConfirmedAt DateTime? @map("deletion_confirmed_at")`, `deletionScheduledFor DateTime? @map("deletion_scheduled_for")`, `deletionCancelledAt DateTime? @map("deletion_cancelled_at")` (optional), `deletionFinalizedAt DateTime? @map("deletion_finalized_at")` (optional), relation to `User` for actors as needed with `onDelete: SetNull`. Indexes: `@@index([deletionScheduledFor])` for worker scan; existing slug unique unchanged.
- **New enum `WorkspaceExportStatus`**: `PENDING | PROCESSING | READY | FAILED | EXPIRED`.
- **New model `WorkspaceExport`** (`workspace_exports`):
  - `id cuid`, `workspaceId`, `requestedByUserId`, `status`, `format` (String/enum default JSON), `storageProvider`, `objectKey` nullable, `fileName` nullable, `contentType` nullable, `sizeBytes` nullable, `errorCode` nullable safe code, `requestedAt`, `startedAt`, `completedAt`, `expiresAt`, `failedAt`, `createdAt`, `updatedAt`.
  - Relations: workspace `onDelete: Cascade` (export metadata removed with workspace after final delete), requestedBy user `onDelete: Restrict` or `SetNull` with snapshot? Prefer `SetNull` + snapshot not needed since owner action; but keep simple with `SetNull`.
  - Indexes: `@@index([workspaceId, requestedAt, id])`, `@@index([workspaceId, status, requestedAt])`, `@@index([status, requestedAt])` for cleanup.
  - No tokens/URLs stored.
- **OutboxEventType enum extension:** add `WORKSPACE_EXPORT_GENERATE`, `WORKSPACE_DELETION_FINALIZE` (and optionally `WORKSPACE_EXPORT_CLEANUP` if artifact cleanup is queued separately).
- **WorkspaceAuditAction enum extension:** already contains export/archive/deletion requested actions; add `WORKSPACE_EXPORT_READY`? optional; minimum required actions are requested actions. Prefer also `WORKSPACE_EXPORT_DOWNLOADED`/`WORKSPACE_DELETION_CANCELLED`/`WORKSPACE_DELETION_FINALIZED`/`WORKSPACE_UNARCHIVED` for completeness; requires migration enum extension.
- **WorkspaceAuditTargetType extension:** already has `WORKSPACE_EXPORT`; add `WORKSPACE_LIFECYCLE`? not necessary.

### Migration / constraint notes
- Migration is additive (nullable columns, new table, enum values). No destructive rewrite.
- MySQL enum alteration requires Prisma migration SQL; review generated SQL.
- Existing workspaces default to active (null lifecycle fields).
- If audit retention option A is chosen (blocking question 1), migration must change `workspace_audit_logs.workspace_id` FK behavior carefully; that is a risky/destructive-constraint change and needs explicit reviewed SQL. Default spec assumes **A is approved** only after confirmation; otherwise implement B/C.
- `WorkspaceExport.objectKey` unique when present (optional) to avoid collisions.
- Export/artifact cleanup job must handle orphaned files/rows idempotently.

### Deletion/retention semantics
- Workspace archive: reversible, no data deletion.
- Workspace deletion finalization: hard-deletes workspace row after storage cleanup; cascades DB rows for workspace-owned entities (projects, tasks, comments, attachments metadata, memberships, invitations, notifications, audit logs unless decision A changes). File bytes in storage are removed by worker before DB delete.
- Exports: metadata may cascade with workspace; artifact objects must be cleaned before DB delete. Expired exports cleaned by maintenance job.
- User accounts are never deleted by workspace deletion.

## 9. Query shape, pagination, transactions, concurrency

- **Export list:** `findMany` scoped by `workspaceId`, ordered `requestedAt desc, id desc`, paginated with page/limit max 50. Select DTO fields only; never include objectKey/token.
- **Export generation worker:** load workspace by id; if missing/not eligible, mark export failed/skipped. Gather data with bounded queries per table (`select` explicit). For large workspaces, stream/write incrementally if possible; v1 assumption: load in bounded chunks per entity type (projects, tasks by project batches) to avoid one giant unbounded query. Document limit/scale risk.
- **Attachment/storage cleanup:** query attachment object keys by `workspaceId` in batches (`take` 200) ordered by id; delete objects; then continue. Also include export artifact object keys.
- **Transactions:**
  - Export request: transaction creates export row + audit log + outbox event.
  - Archive/unarchive/request/cancel deletion: transaction locks workspace row (`SELECT ... FOR UPDATE`), rechecks state, updates workspace, writes audit log. No external calls inside tx.
  - Finalization: worker performs storage cleanup outside DB tx; final DB step transaction locks workspace row, verifies still deletion-pending and `scheduledFor <= now`, optionally writes final audit row (if retained), then deletes workspace. If using cascade delete, deletion is a single `delete` statement in tx.
- **Concurrency/idempotency:**
  - Export create endpoint rate-limited; dedupeKey for outbox can be exportId.
  - Deletion finalize outbox/job dedupe by workspaceId+scheduledFor.
  - Worker handlers idempotent: if export already READY/FAILED for same terminal condition, no-op; if workspace already deleted, no-op success.
  - Archive/deletion state machine guarded by row lock + state checks to prevent double-finalize or cancel-after-finalize races.

## 10. Service / repository / module decisions

- **New `workspace-lifecycle.service.ts`** (or extend `workspace.service.ts` cautiously): needed because lifecycle logic (state machine, password/slug confirmation, archive guard, deletion scheduling/cancel/finalize) is substantial and reused by controller + worker. Prefer new service to keep `workspace.service.ts` readable.
- **New `workspace-export.service.ts`:** export request/list/get/download metadata and JSON assembly. Separate from lifecycle for clarity.
- **Repository/query helpers:** no new repository layer. Add small query helpers inside services for batched attachment/export object key reads.
- **Policy additions:** add `canManageWorkspaceLifecycle(role)` (owner only), `canRequestWorkspaceExport(role)` (owner only) in `workspace.policy.ts`.
- **Workspace write guard:** add `assertWorkspaceWritable(workspaceId, tx?)` / `getWritableWorkspaceContext(...)` used by mutating services (projects/tasks/comments/attachments/members/invitations/settings etc.). This is cross-cutting; implement via shared helper called at service entry points for workspace-scoped mutations. Avoid middleware-only solution because not every mutation route has same shape.
- **Storage provider:** extend interface with `readObject` already exists; add `writeObjectBuffer`/`putObject` or reuse `writeObject` from stream for export artifact generation. Prefer minimal addition: `putObject(objectKey, content: Buffer | string, contentType)` for small JSON artifacts.
- **No new packages** expected.

## 11. React routes/pages/components

- **Route:** keep workspace settings page `/app/workspaces/:workspaceId/settings` and add lifecycle section there; optionally add `/app/workspaces/:workspaceId/settings/lifecycle` anchor/tab. No new top-level route required.
- **Components:** extend `WorkspaceSettingsPage` with a "Workspace lifecycle" card/section:
  - Archive/Unarchive button (owner only) with confirmation dialog.
  - Request export button, export list/status table (paginated small list), download action when READY.
  - Danger zone: request deletion form (slug + password + confirm checkbox/text) and pending deletion banner with cancel action/countdown.
  - Clear read-only/deletion-pending banners.
- **API client:** `apps/web/src/features/workspaces/workspace-lifecycle-api.ts` (typed).
- **Server state:** TanStack Query keys `['workspace-lifecycle', workspaceId]`, `['workspace-exports', workspaceId, page]`; invalidate after mutations and after download/status changes.
- **UI states:** loading skeleton/error/empty exports, pending/processing/ready/failed/expired badges, permission denied (non-owner sees read-only lifecycle status but no actions), archived banner disables write-affordances where already permission-aware.
- **Accessibility:** dialogs use existing Radix Dialog; buttons labeled; form errors announced (`role=alert`/existing pattern); confirmation inputs labeled; destructive actions clearly named.

## 12. Socket.IO / realtime / background jobs

- **Socket.IO:** no new event types required. Lifecycle changes can reuse existing workspace/project eviction patterns when deletion/archive affects access; final deletion/cancel should evict workspace room members or rely on next auth check. If archived workspace denies writes, no new realtime domain events emitted because writes are denied.
- **Background jobs/outbox:**
  - `WORKSPACE_EXPORT_GENERATE` outbox event -> worker queue/handler generates export JSON, stores artifact, updates status. Idempotent by exportId/status.
  - `WORKSPACE_DELETION_FINALIZE` outbox event scheduled at `deletionScheduledFor` (or periodic dispatcher scans due deletions; prefer dispatcher scan for reliability after restart) -> handler finalizes deletion. Idempotent.
  - Optional `WORKSPACE_EXPORT_CLEANUP` maintenance for expired artifacts.
- **Queue:** maintenance queue acceptable (worker already processes maintenance jobs).
- **No Redis adapter changes.**

## 13. Test matrix

### API/integration (real MySQL)
- **AuthZ:** non-member 404; MEMBER/ADMIN/GUEST cannot request export/archive/delete/cancel/unarchive (403); owner can.
- **Export request:** creates PENDING export + outbox event + audit row; rate limit applies; invalid body rejected.
- **Export worker/handler:** generates JSON artifact with approved metadata only; marks READY; missing workspace/export -> safe no-op/failure; retry idempotent (no duplicate ready artifacts without cleanup).
- **Export download:** owner gets short-lived token/download; expired token denied; wrong workspace/export ID denied; non-owner denied; not-ready/conflict.
- **Archive:** owner archives ACTIVE workspace; audit recorded; archived workspace rejects representative writes (project create/update, task create/update/move, comment create, attachment init, member invite/role change, settings update) with consistent error; reads still succeed for authorized member.
- **Unarchive:** owner restores archived workspace; writes allowed again; cannot unarchive deletion-pending.
- **Deletion request:** wrong password/slug/confirm rejected; owner success sets pending+scheduledFor+audit; duplicate request conflict.
- **Deletion cancel:** owner can cancel before finalization; audit recorded; state returns archived.
- **Deletion finalize worker:** before scheduledFor no-op; cancelled no-op; pending+due finalizes; storage objects deleted (missing tolerated); DB workspace removed; retry after partial storage failure does not corrupt state; idempotent when already deleted.
- **Multi-workspace departure:** removing/leaving member in workspace A does not affect workspace B membership/access.
- **Tenant isolation:** export/download/deletion endpoints cannot access another workspace by ID.

### Unit/service tests
- Lifecycle state machine transitions.
- Export JSON redaction (no tokens/passwords/object keys/presigned URLs).
- Workspace write guard behavior for archived/deletion-pending states.
- Outbox payload schema validation.

### Frontend tests
- Settings lifecycle section renders owner actions; non-owner hides destructive actions.
- Export request shows pending then ready state; download action uses authorized endpoint.
- Archive/deletion banners and form validation errors.
- Deletion dialog requires slug/password/confirm.

### E2E (Playwright, if practical)
- Owner archives workspace => write action blocked / banner shown.
- Owner requests export => status becomes ready => download succeeds.

## 14. Security / performance / risks

- **Security:** owner-only lifecycle operations; password re-auth for deletion; no public export URLs; signed short-lived download tokens; no object keys/tokens/secrets in export/logs/audit metadata; workspace scoping on every query; preserve last-owner protections.
- **Data leak risk:** export content is sensitive; strict DTO/allowlist and tests required.
- **Archive enforcement risk:** cross-cutting write guard can be missed on a route; mitigate by central service helper and representative tests across major write surfaces.
- **Deletion risk:** DB cascade deletes many rows including audit logs by current FK. Blocking question #1 must be resolved before implementation.
- **Performance:** export generation may load many rows; use batched queries/selects and avoid N+1. No unbounded list endpoints. Cleanup jobs batch deletes.
- **Consistency:** generate export from committed DB snapshot; do not include storage bytes. Finalize deletion only after storage cleanup success.

## 15. Rollout / compatibility notes

- Additive migration first. Deploy API/worker with new handlers before enabling UI entry points.
- Worker must be running for export generation and deletion finalization.
- Existing workspaces default ACTIVE.
- If audit retention decision changes FK behavior, rollout requires careful migration review and backup.
- Local storage root for exports must be writable in dev; document env defaults.

## 16. Implementation sequence (after approval)

1. Confirm blocking decisions (audit retention on final delete, owner-only download, cancel state).
2. Prisma schema/migration for workspace lifecycle fields + `WorkspaceExport` + enum extensions; generate client; review SQL.
3. Add Zod schemas/env vars and outbox payload types/dispatcher wiring.
4. Implement policy + workspace lifecycle service (archive/unarchive/request/cancel/delete finalize guards) and audit events.
5. Implement export service (request/list/status/download token) + storage provider `putObject` support + worker handler.
6. Implement deletion finalizer worker handler + storage cleanup batching/idempotency.
7. Add workspace write guard to representative mutation services (settings/members/invitations/projects/tasks/comments/attachments/labels/milestones/recurrences/etc.) with consistent error code `WORKSPACE_ARCHIVED` / `WORKSPACE_DELETION_PENDING`.
8. Add controllers/routes/rate limits.
9. Add frontend lifecycle API + settings UI section.
10. Add/update tests (API integration, worker/service unit, frontend). Run targeted checks then broader suites.

## 17. Verification commands (actual repository)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api test`
- `pnpm --filter @taskforge/web test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- Focused API tests (once added): `pnpm --filter @taskforge/api exec vitest run tests/workspace-lifecycle.test.ts --reporter=verbose`
- Focused web tests (once added): `pnpm --filter @taskforge/web exec vitest run src/... --reporter=verbose`
- DB migration checks (when DB available): `pnpm db:migrate` / `pnpm db:deploy` and `pnpm --filter @taskforge/api db:migrate:test`
- Worker/manual checks (when Redis/DB available): `pnpm dev:worker`, `pnpm --filter @taskforge/api jobs:inspect`

## 18. Approval gate

This is a **specification only**. No application code, migrations, package installs, or destructive commands were run. Implementation must wait for explicit user approval of this spec (`/develop` after approval), including resolution of the blocking questions in section 4.
