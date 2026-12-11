# Feature 39 - Administrative audit log and security review tools

## 1. Overview alignment

- **Feature:** 39 - Administrative audit log and security review tools (Phase 8, Production quality and portfolio completion).
- **Product source:** `project-overview.md` `## Feature 39 - Administrative audit log and security review tools` (lines 1436-1463 in current file), plus shared business/engineering rules (lines 69-322).
- **Dependencies (all satisfied, evidence):**
  - **F8 Workspace memberships, invitations, roles, and permissions** - satisfied. `memory.md` records F8 implemented+verified (`7e14d86`). Spec: `docs/specs/feature-08-workspace-memberships-invitations-roles-and-permissions.md`. Code evidence: `apps/api/prisma/schema.prisma` (`WorkspaceMembership`, `WorkspaceInvitation`, `WorkspaceRole`), `apps/api/src/services/membership.service.ts`, `apps/api/src/services/invitation.service.ts`, `apps/api/src/policies/workspace.policy.ts`, `apps/api/src/routes/workspaces.routes.ts`.
  - **F9 Workspace settings and member administration** - satisfied. `memory.md` records F9 implemented+verified (`d44dc62`). Spec: `docs/specs/feature-09-workspace-settings-and-member-administration.md`. Code evidence: `apps/api/src/services/workspace.service.ts` (`updateWorkspaceSettings`, `transferOwnership`, ownership re-auth + row lock), `apps/api/src/controllers/workspace.controller.ts`, workspace settings routes in `apps/api/src/routes/workspaces.routes.ts`.
  - **F22 Task activity history and change tracking** - satisfied. `memory.md` records F22 implemented+agent-verified (`a329281`). Spec: `docs/specs/feature-22-task-activity-history-and-change-tracking.md`. Code evidence: `apps/api/src/services/task-activity.service.ts` (append-only task/project activity recording pattern, safe metadata allowlist), `apps/api/prisma/schema.prisma` (`TaskActivity`, `TaskActivityEventType`). F39 audit is intentionally distinct from F22 product activity (per overview rule 9).
- **Dependency blocker check:** none found. No implementation may start before explicit user approval of this spec.

### In scope (honored)
- Record sensitive actions such as role changes, invitations, membership removal/suspension, ownership transfer, project access changes, workspace settings changes, and data export/deletion requests.
- Store actor, action, target, workspace, timestamp, request correlation ID, and safe metadata.
- Provide a paginated/searchable audit view for users with the designated permission.
- Add filters for date, actor, action type, and target where appropriate.
- Protect audit records from ordinary user modification/deletion.

### Out of scope (honored)
- Full SIEM integration, IP intelligence, external compliance certification, and unrestricted request-body logging.
- Security/admin audit editing/deletion by ordinary users (and no user-facing mutation API at all).
- Cross-workspace/global admin console.
- Export/download of audit logs (not requested by F39; F40 handles workspace export requests).
- Automated alerting/risk scoring.

### Overview acceptance criteria mapped

| Overview acceptance criterion | Spec coverage / test mapping |
|---|---|
| Selected sensitive operations create accurate audit events. | Audit service called from existing F8/F9/F11 workspace/project admin flows; tests assert event row created with correct actor/action/target/workspace/requestId/safe metadata for role change, invite create/resend/revoke, member suspend/remove, ownership transfer, project access add/change/remove, workspace settings change. |
| Unauthorized users cannot view or alter audit logs. | GET-only endpoint; no PATCH/DELETE/POST mutation routes. AuthZ requires active workspace membership and designated permission (OWNER/ADMIN). Tests: guest/member denied 403, non-member 404, cross-workspace denied, no mutation routes. |
| Audit records identify actor, target, time, and safe action metadata. | Prisma model stores actorUserId, action, targetType, targetId, workspaceId, requestId, metadata JSON, createdAt; DTO exposes safe fields only. Tests verify DTO fields and no secrets/tokens/URLs/raw bodies. |
| Log search is paginated and scoped. | Workspace-scoped list endpoint with bounded page/limit, allowlisted filters (actionType, actorUserId, targetType, targetId, dateFrom/dateTo, q). Tests: pagination bounds, workspace scoping, filter combinations, invalid filter rejection. |
| Secrets and sensitive payloads are redacted. | Metadata allowlist per action; no passwords/tokens/cookies/reset/invitation tokens/presigned URLs/file contents/request bodies. Tests assert sensitive fields absent from stored metadata and API response. |

### Documented rule refinements (must be written down before implementation)

1. **"Designated permission" (overview leaves open) = workspace OWNER or ADMIN (active membership).** This matches the existing F8/F9 admin boundary (`canManageMembers` / `canManageWorkspaceSettings`) and keeps audit visibility limited to workspace administrators. MEMBER/GUEST are denied. Assumption; if product wants OWNER-only, tighten policy before implementation.
2. **"Security review tools" interpreted narrowly for F39.** The deliverable is the administrative audit-log review surface (paginated/filterable list + detail fields in DTO) and safe metadata for security review. No SIEM, no IP intelligence, no automated scanner. This honors F39 in-scope/out-of-scope literally.
3. **Audit log is separate from TaskActivity (F22).** `WorkspaceAuditLog` is a new workspace-scoped, security/admin-oriented append-only model. Do not reuse/extend `TaskActivity` or project activity feed. F22 remains product history; F39 remains admin/security history.
4. **Data export/deletion request actions are schema-supported now, emitted when F40 exists.** F39 defines action types and service contract for `WORKSPACE_EXPORT_REQUESTED`, `WORKSPACE_ARCHIVE_REQUESTED`, `WORKSPACE_DELETION_REQUESTED` (names finalized in implementation) so F40 can record them without schema churn, but F39 does not implement F40 flows. Tests for these specific actions may use service-level/unit integration fixtures only if F40 is absent; otherwise record when F40 lands.
5. **"Access to audit logs is itself a sensitive action and may be recorded" = record successful list reads as `AUDIT_LOG_VIEWED`.** To avoid noisy write amplification, record one audit row per successful `GET /audit-logs` request (not per row returned), with metadata containing only safe query summary (filters used, page/limit, resultCount). No request bodies/headers/tokens. This is best-effort and written after successful authorization and query; if the audit-write fails, the request fails with 500 (no silent security-log bypass). Assumption documented.
6. **Append-only enforcement.** No update/delete API. Service exposes only `recordWorkspaceAuditEvent` and `listWorkspaceAuditLogs`. DB-level immutability trigger is not required for this portfolio/MySQL/Prisma baseline (not currently used); application-layer enforcement + no mutation endpoints + tests are the guard. Reviewer should confirm no raw SQL/update path is added.
7. **Actor/target retention.** `actorUserId` is nullable FK (`SetNull`) so audit survives account deletion workflows; `actorDisplayName` snapshot is stored as nullable string for readability when actor row is later unavailable (safe, non-secret). Target is represented by `targetType` + `targetId` string (no polymorphic FK) because targets span users/memberships/invitations/projects/workspaces.
8. **Request correlation ID source.** Use existing request ID from `getRequestId(req)` / `X-Request-Id` middleware (`apps/api/src/lib/request-id.ts`, `apps/api/src/lib/http-logger.ts`). Store as string (max 128). Do not generate a second unrelated ID.

## 2. Goal / non-goals

**Goal:** Provide a trustworthy, tenant-scoped, append-only administrative audit trail for sensitive workspace/admin actions, with a restricted paginated review UI for workspace owners/admins.

**Non-goals:**
- No SIEM/export pipeline, IP reputation, compliance certification.
- No editing/deleting audit rows.
- No global/platform admin audit surface.
- No full request-body logging or secret capture.
- No new realtime/socket events for audit logs (sensitive admin surface; polling/list refresh is sufficient).
- No background job/Redis/S3 changes.

## 3. User flows

1. **Owner/admin reviews audit log:** opens Workspace Settings > Audit Log (or workspace admin area). UI loads page 1 with newest-first entries. User filters by action/date/actor/target and paginates.
2. **Sensitive action produces event:** owner/admin changes a member role, invites/resends/revokes invitation, suspends/removes member, transfers ownership, changes workspace settings, or changes project access. The existing mutation succeeds and an audit row is committed in the same DB transaction.
3. **Unauthorized user attempts access:** member/guest/non-member calls GET audit endpoint or navigates to page; API returns 403/404 (no workspace existence leak to non-member). UI shows permission-denied state.
4. **Audit review action is recorded:** successful audit list request records `AUDIT_LOG_VIEWED` with safe query summary metadata.

## 4. Acceptance criteria

- Selected sensitive operations create accurate audit events (see matrix in section 11).
- Unauthorized users cannot view or alter audit logs.
- Audit records identify actor, target, time, and safe action metadata.
- Log search is paginated and scoped.
- Secrets and sensitive payloads are redacted.
- Failed business transactions do not leave misleading audit events.
- Cross-workspace audit IDs/filters cannot expose another workspace's records.
- Invalid filter values return 400/422 validation errors (no SQL errors).

## 5. Assumptions / unresolved questions

**Assumptions (non-blocking):**
- A1: OWNER/ADMIN can view audit logs; MEMBER/GUEST cannot. (Refinement 1.)
- A2: `AUDIT_LOG_VIEWED` is recorded per successful list request (Refinement 5).
- A3: Actor display name snapshot is stored as nullable string for historical readability; no email snapshot stored.
- A4: `q` search is a bounded `contains` match over action/targetType/targetId/actorDisplayName/requestId (allowlisted columns only), not full-text index in v1.
- A5: Date filters are UTC ISO datetime bounds (`dateFrom` inclusive, `dateTo` exclusive or inclusive by documented schema) applied to `createdAt`.
- A6: F40 export/deletion request event emission is deferred until F40 implementation; F39 provides schema/service support only.
- A7: Project access changes are audited when F11 project-membership mutation endpoints run (add/update role/remove). Current code paths are in `apps/api/src/services/project-membership.service.ts`.

**Blocking questions:** none. Safe defaults exist.

## 6. API design

All endpoints require `requireAuth` and are workspace-scoped under `/api/v1`. Responses use existing `{ data }` / `{ error: { code, message, requestId, details? } }` envelope.

### GET `/api/v1/workspaces/:workspaceId/audit-logs`
- **Purpose:** paginated/searchable audit review for designated admins.
- **AuthZ:** active workspace membership required. Role must be OWNER or ADMIN (`canManageWorkspaceSettings` / explicit audit-read policy function; same boundary). Non-member => 404 `WORKSPACE_NOT_FOUND` (existing pattern). Member/guest => 403 `FORBIDDEN`.
- **Params (Zod):** `workspaceId` string min 1 max 64.
- **Query (Zod):** 
  - `page` coerced int min 1 default 1
  - `limit` coerced int min 1 max 50 default 20
  - `action` optional enum (allowlisted `WorkspaceAuditAction` values)
  - `actorUserId` optional cuid/string id
  - `targetType` optional allowlisted enum/string (e.g. `WORKSPACE`, `WORKSPACE_MEMBERSHIP`, `WORKSPACE_INVITATION`, `PROJECT_MEMBERSHIP`, `USER`)
  - `targetId` optional string max 64
  - `dateFrom` optional ISO datetime
  - `dateTo` optional ISO datetime
  - `q` optional trimmed string max 100
  - `.refine` dateFrom <= dateTo when both present.
- **Response 200:**
  ```json
  {
    "data": {
      "items": [
        {
          "id": "...",
          "action": "WORKSPACE_MEMBER_ROLE_CHANGED",
          "actor": { "id": "...", "displayName": "..." } | null,
          "actorDisplayName": "...",
          "targetType": "WORKSPACE_MEMBERSHIP",
          "targetId": "...",
          "requestId": "...",
          "metadata": { "safe": "subset" },
          "createdAt": "2026-..."
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 123
    }
  }
  ```
- **Errors:** 400/422 validation, 401 unauthenticated, 403 forbidden, 404 workspace not found (non-member), 429 not expected (read endpoint; no special rate limit beyond global unless added), 500 unexpected.
- **Side effect:** records `AUDIT_LOG_VIEWED` after successful query (Refinement 5).

### No mutation endpoints
- No POST/PATCH/DELETE for audit logs. Any attempt hits existing 404/not-found route handling.

## 7. Zod schemas

New file: `apps/api/src/schemas/audit-log.schemas.ts`.

- `workspaceIdParamSchema` reuse existing pattern or local schema matching workspace routes.
- `auditLogListQuerySchema` as above; all enums allowlisted.
- `workspaceAuditActionSchema = z.enum([...])` for query validation.
- `workspaceAuditTargetTypeSchema = z.enum([...])`.
- Export inferred types for controller/service.

No request body schema (GET only).

## 8. Authentication / authorization / trusted fields

- **Authentication:** `requireAuth` middleware; actor from `req.auth.userId`.
- **Workspace access:** resolve active membership via existing `getActiveMembership(workspaceId, actorUserId)` (404 for non-member, consistent with tenant no-leak pattern). Then check designated permission.
- **Designated permission:** new policy helper `canViewWorkspaceAuditLog(role: WorkspaceRole): boolean` returning OWNER/ADMIN only. Place in `apps/api/src/policies/workspace.policy.ts` (pure, testable) or equivalent local policy; keep consistent with F8/F9 matrix.
- **Trusted server-derived fields:** `workspaceId` from validated param after membership check; `actorUserId` from auth; `requestId` from request context; `createdAt` DB default; `action`/metadata constructed by server code only. Client never supplies audit action/metadata.
- **No resource enumeration leak:** non-members receive 404 workspace-not-found, not 403.

## 9. Prisma models / migration / constraints / indexes

Add to `apps/api/prisma/schema.prisma`:

```prisma
enum WorkspaceAuditAction {
  WORKSPACE_SETTINGS_UPDATED
  WORKSPACE_OWNERSHIP_TRANSFERRED
  WORKSPACE_MEMBER_ROLE_CHANGED
  WORKSPACE_MEMBER_SUSPENDED
  WORKSPACE_MEMBER_REACTIVATED
  WORKSPACE_MEMBER_REMOVED
  WORKSPACE_INVITATION_CREATED
  WORKSPACE_INVITATION_RESENT
  WORKSPACE_INVITATION_REVOKED
  PROJECT_ACCESS_ADDED
  PROJECT_ACCESS_ROLE_CHANGED
  PROJECT_ACCESS_REMOVED
  WORKSPACE_EXPORT_REQUESTED      // F40 future emission
  WORKSPACE_ARCHIVE_REQUESTED     // F40 future emission
  WORKSPACE_DELETION_REQUESTED    // F40 future emission
  AUDIT_LOG_VIEWED
}

enum WorkspaceAuditTargetType {
  WORKSPACE
  WORKSPACE_MEMBERSHIP
  WORKSPACE_INVITATION
  PROJECT_MEMBERSHIP
  USER
  WORKSPACE_EXPORT
  WORKSPACE_AUDIT_LOG
}

model WorkspaceAuditLog {
  id               String                    @id @default(cuid())
  workspaceId      String
  actorUserId      String?
  actorDisplayName String?                   @db.VarChar(120)
  action           WorkspaceAuditAction
  targetType       WorkspaceAuditTargetType
  targetId         String?                   @db.VarChar(64)
  requestId        String?                   @db.VarChar(128)
  metadata         Json?
  createdAt        DateTime                  @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  actor     User?     @relation("WorkspaceAuditActor", fields: [actorUserId], references: [id], onDelete: SetNull)

  @@index([workspaceId, createdAt, id])
  @@index([workspaceId, action, createdAt, id])
  @@index([workspaceId, actorUserId, createdAt, id])
  @@index([workspaceId, targetType, targetId, createdAt, id])
  @@map("workspace_audit_logs")
}
```

**Relation additions:** `Workspace.auditLogs` and `User.workspaceAuditActions` (named relation) back-references.

**Migration:** one additive migration (`feature39_workspace_audit_log`). Add enums, table, FKs, indexes. No destructive change. Existing data unaffected.

**Integrity notes:**
- `workspaceId` FK cascade on workspace delete is acceptable for tenant cleanup (audit belongs to workspace). F40 deletion flow must consider retention; but F40 not in scope - document as follow-up consideration.
- `actorUserId` SetNull preserves row when actor is deleted.
- No unique constraint needed (append-only events).
- `metadata` JSON must remain small/safe (no blobs). Service enforces allowlisted shape.
- Indexes support tenant-scoped newest-first list and filters by action/actor/target. `q` uses existing columns; no full-text index in v1 (A4).

## 10. Query shape / pagination / transaction / concurrency

- **List query:** `findMany` scoped by `workspaceId` + optional filters; `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`; bounded `take = limit`, `skip = (page-1)*limit`; parallel `count` with same where.
- **Select:** explicit select only (no full workspace/user records). Actor relation select `{ id, displayName }` only.
- **No unbounded reads:** max limit 50.
- **N+1:** none (single query + count; actor included via relation select).
- **Transactions:** audit write for a business action must use the same Prisma transaction/client as the action when the action is transactional (role change, suspend/remove with project-membership side effect, ownership transfer, project membership changes). `recordWorkspaceAuditEvent(tx, ...)` accepts Prisma tx/client.
- **Failure behavior:** if action transaction fails, audit row rolls back. If audit write fails, action fails (do not commit admin mutation without audit record for in-scope auditable actions). This is a deliberate integrity choice; document in code review.
- **Concurrency:** append-only inserts; no row-lock contention beyond business action's own locks. Audit list is read-only.
- **Audit-log-viewed write:** performed after successful list query; if it fails, return 500 (Refinement 5).

## 11. Service / repository decision

- **Service: yes (`apps/api/src/services/audit-log.service.ts`).** Justified: shared append-only writer used by multiple existing services (membership, invitation, workspace settings/ownership transfer, project membership, future F40). Centralizes metadata allowlist/redaction and DTO mapping.
- **Repository: no.** Single-table Prisma access is simple; no complex reusable query layer needed beyond service function.
- **Policy helper: yes (`canViewWorkspaceAuditLog` in workspace policy).** Pure/testable, consistent with existing policy module.
- **Controller/route/schema:** standard thin controller + Zod schema + route file.

**Integration points (implementation must add calls):**
- `apps/api/src/services/membership.service.ts` - role change, suspend, reactivate, remove (self leave vs admin action can be distinguished in metadata/action if useful; at minimum record action).
- `apps/api/src/services/invitation.service.ts` - create, resend, revoke. (Acceptance/decline are actor-by-invitee flows; not listed in F39 scope - do not add unless explicitly approved.)
- `apps/api/src/services/workspace.service.ts` - settings update, ownership transfer.
- `apps/api/src/services/project-membership.service.ts` - add/change role/remove project access.
- Future F40 service - export/archive/delete requests.

**Metadata allowlist (safe fields only):**
- Settings updated: changed field names only (e.g. `["name","slug"]`), old/new for non-secret values like slug/name/description/logoUrl? logoUrl is a URL but not a presigned secret; description may contain user text but is workspace setting, not file content - prefer storing field names + truncated/safe values only where useful; safest is changed field names plus old/new for slug/name/logoUrl presence flags. Implementation must not store secrets.
- Role change: `membershipId`, `targetUserId`, `oldRole`, `newRole`.
- Suspend/reactivate/remove: `membershipId`, `targetUserId`, `oldStatus`, `newStatus`, `actorIsSelf`.
- Invitation create/resend/revoke: `invitationId`, `inviteeEmailMasked` (e.g. `a***@example.com`) or email domain only? Email is personal data; overview says avoid unnecessary personal data. Better store `invitationId`, `targetUserId` if known, `roleGranted`, and omit raw email; if email needed for audit usefulness, store masked email. Decision: store masked email (local-part first char + `***` + domain) - useful for admin review, limited exposure; no token.
- Ownership transfer: `fromUserId`, `toUserId`, `membershipId`.
- Project access changes: `projectId`, `projectMembershipId`, `targetUserId`, `oldRole/newRole` or `role`.
- Audit log viewed: `filters` summary (action/actorUserId/targetType/targetId/dateFrom/dateTo/q present booleans or values except q raw maybe omitted), `page`, `limit`, `resultCount`.
- Never include: passwords, currentPassword, tokens, cookies, Authorization headers, invitation/reset tokens, presigned URLs, file contents, raw request bodies.

## 12. React routes/pages/components / server-state / UI states

- **Route:** `/app/workspaces/:workspaceId/audit-logs` (workspace-scoped admin page). Add nav entry in workspace settings/admin area visible only when current membership role is OWNER/ADMIN.
- **Page:** `apps/web/src/pages/workspace-audit-logs-page.tsx` (or similarly named).
- **API client:** `apps/web/src/features/workspace-audit/api.ts` or `features/audit-logs/api.ts` using existing typed Axios client.
- **Types:** `apps/web/src/types/audit-log.ts` DTOs matching API.
- **Server state:** TanStack Query key factory e.g. `['workspace-audit-logs', workspaceId, query]`. Keep previous data while paginating. No socket invalidation.
- **UI states:** loading skeleton/spinner, empty state ("No audit events yet"), error state, permission-denied state (403 rendered clearly), filter controls, paginated table/list, date range inputs, action/actor/target filters. Accessible labels, keyboard focus, responsive layout.
- **Components:** reuse existing table/badge/input/select/button primitives. Show action badge, actor display name, target summary, timestamp (formatted in user timezone via existing formatter), request ID small muted text, metadata rendered as safe key/value summary (no raw JSON dump of secrets - metadata is already safe).
- **No sensitive data rendering:** do not render tokens/URLs; metadata is allowlisted.

## 13. Socket.IO / S3 / BullMQ / Redis

- **Socket.IO:** none. No new events/rooms.
- **S3:** none.
- **BullMQ/Redis/outbox:** none.
- **Email:** none.

## 14. Test matrix

**API integration (Vitest + Supertest + real MySQL test DB):**
- Success: OWNER lists audit logs; ADMIN lists audit logs; pagination works; filters by action/actorUserId/targetType/targetId/date range/q work; newest-first ordering.
- AuthZ: unauthenticated 401; non-member 404; MEMBER 403; GUEST 403; cross-workspace actor denied.
- Event creation: workspace settings update emits `WORKSPACE_SETTINGS_UPDATED`; ownership transfer emits `WORKSPACE_OWNERSHIP_TRANSFERRED`; member role change emits `WORKSPACE_MEMBER_ROLE_CHANGED`; suspend emits `WORKSPACE_MEMBER_SUSPENDED`; reactivate emits `WORKSPACE_MEMBER_REACTIVATED`; remove emits `WORKSPACE_MEMBER_REMOVED`; invitation create/resend/revoke emit corresponding actions; project access add/role change/remove emit corresponding actions.
- Integrity: failed business action (e.g. invalid ownership transfer password, last-owner protection) emits no audit row; audit row contains requestId and actor.
- Redaction: metadata contains no password/token/invitation token/reset token/cookie/presigned URL. Invitation email masked/no raw token.
- Validation: invalid page/limit/date/action/targetType rejected 400/422; dateFrom>dateTo rejected.
- Audit log viewed: successful list creates `AUDIT_LOG_VIEWED` row (assert count/metadata summary) without infinite recursion/noise beyond one row per request.
- Append-only: no mutation routes; direct service has no update/delete methods.
- Tenant isolation: workspace A admin cannot read workspace B logs; target/actor filters do not leak other workspace rows.

**Web (Vitest + RTL where practical):**
- Audit log page renders rows, loading, empty, error, permission-denied states.
- Filters update query params/state and refetch.
- Navigation link visible only for OWNER/ADMIN.

**E2E (Playwright, optional/smoke):** admin opens audit log, performs a role change, sees new audit entry.

**Regression checks:** existing F8/F9/F11 tests still pass after audit hook integration.

## 15. Security / performance risks

- **Sensitive data leakage:** highest risk. Mitigate with metadata allowlist per action, no request body capture, masked emails, no tokens/URLs/secrets, explicit tests.
- **Tenant isolation:** all queries scoped by workspaceId after active membership check; no global ID lookup.
- **Authorization bypass:** enforce on every list request; UI hidden but server authoritative.
- **Append-only bypass:** no mutation endpoints; code review ensures no update/delete calls.
- **Audit-write failure blocks business action:** intentional for in-scope auditable mutations; may increase coupling. Acceptable for security trail; keep audit write simple.
- **Audit-log-viewed amplification:** one row per list request can grow table. Acceptable for portfolio; can be filtered out in UI or later sampled. Documented.
- **Performance:** indexes cover common filters; bounded pagination; count query may be heavier on large tables (acceptable at portfolio scale). No unbounded `findMany`.
- **User deletion / FK:** actor SetNull preserves audit; displayName snapshot keeps readability.

## 16. Rollout / compatibility / implementation sequence

**Migration/compatibility:** additive schema only. Safe to deploy before UI. Existing actions before code deploy will not have historical audit rows (acceptable; audit starts at feature rollout).

**Implementation sequence (after approval):**
1. Prisma schema: enums + `WorkspaceAuditLog` model + relations; generate migration SQL; review SQL; deploy to dev/test DB.
2. Zod schemas (`audit-log.schemas.ts`) and policy helper (`canViewWorkspaceAuditLog`).
3. Audit service (`audit-log.service.ts`) with allowlisted metadata builders/helpers and list/record functions.
4. Integrate `recordWorkspaceAuditEvent` into existing transactional flows: workspace settings/ownership transfer, membership role/status/remove, invitation create/resend/revoke, project membership add/update/remove. Pass requestId from controllers through service params.
5. Audit-log controller/route (`GET /workspaces/:workspaceId/audit-logs`) mounted in routes index/workspaces router; record `AUDIT_LOG_VIEWED`.
6. Web types/API client/query hook/page/nav wiring + permission-aware visibility.
7. Tests: service/schema unit where useful; API integration for authZ/scoping/events/redaction/pagination; web component tests; run targeted suites then broader checks.
8. Update `memory.md`/handoff only via `/remember save` workflow when requested.

## 17. Verification commands (actual repo)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$env:SHADOW_DATABASE_URL" --script --output prisma/_tmp_f39.sql` (PowerShell env pattern; review then remove temp SQL)
- `pnpm --filter @taskforge/api db:deploy`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api exec vitest run tests/audit-logs.test.ts --reporter=verbose` (new targeted test)
- `pnpm --filter @taskforge/api test` (full API suite, feasible check)
- `pnpm --filter @taskforge/web test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`

## 18. Checklist

- [x] Overview alignment and dependency evidence recorded
- [x] Scope boundaries and refinements documented
- [x] Tenant isolation / authZ rules explicit
- [x] Safe metadata/redaction rules explicit
- [x] Append-only/no-mutation contract explicit
- [x] Test matrix covers success/authZ/validation/redaction/tenant isolation/failure behavior
- [x] No application code/migrations/packages changed by this spec step
- [ ] User approval received for implementation
