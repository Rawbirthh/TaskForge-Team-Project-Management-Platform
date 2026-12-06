# Feature 20 — Task comments and mentions

Spec status: Draft for review (2026-12-06). No implementation started. This file is the Feature 20 source of truth and must be approved before `/develop`.

## Overview alignment

- Feature number/title: Feature 20 — Task comments and mentions.
- Dependencies: Feature 14, Feature 11, Feature 8.
  - Dependency status: **met** (repository evidence).
  - Evidence: Feature 14 is committed (`b6a4fc0`, memory) and present in code (`apps/api/src/routes/tasks.routes.ts`, `apps/api/src/controllers/task.controller.ts`, `apps/api/src/services/task.service.ts`, `apps/api/src/schemas/task.schemas.ts`, `apps/api/prisma/schema.prisma` `Task` model, task detail web UI). Feature 11 is committed (`c1f14c3`) with project membership/visibility and `resolveProjectAccess` / `canReadProjectAccess` / `canWriteTaskAccess` / `canManageProjectAccess` (`apps/api/src/services/project-access.ts`, `apps/api/src/policies/workspace.policy.ts`, `apps/api/src/routes/project-members.routes.ts`). Feature 8 is committed (`7e14d86`) with workspace memberships/roles/invitations and active-membership enforcement (`apps/api/prisma/schema.prisma` `WorkspaceMembership`, workspace policy/services). `memory.md` records F8/F11/F14 as implemented+verified.
- In scope honored:
  - Create, list, and edit comments on a task.
  - Record author and timestamps; preserve edit metadata.
  - Support plain text or a deliberately limited Markdown subset.
  - Mention eligible users using a validated member reference and readable display name.
  - Provide paginated comment history and load-more behavior.
  - Support comment deletion according to a documented policy (soft-delete with tombstone or restricted delete).
  - Show comment counts/previews on task detail where useful.
- **Documented refinement (user-requested):** Emoji reactions on comments are included in Feature 20 as a lightweight collaboration extension. The overview F20 out-of-scope list names "reactions"; this spec explicitly refines scope to include a bounded emoji-reaction toggle (no custom emoji, no reaction notifications, no realtime). Emoji characters inside comment text are supported by the plain-text format.
- Out of scope honored: real-time delivery (Feature 27), file attachments (Feature 21), threaded replies, external chat, notification delivery/fan-out (Feature 28/29), and any Socket.IO/queue/S3 work.
- **File attachments boundary (explicit):** Comment file/image attachments are **not** part of Feature 20. They belong to Feature 21 (private task attachments with AWS S3). When F21 is architected/implemented, its spec should include comment-level attachment association (task comment as an allowed attachment parent) if product wants files inside comments; F20 makes no S3/presigned-URL/schema provision for files.
- Dependency contracts reused: F14 task routes/service/DTOs and task-level project scoping; F11 project access (`resolveProjectAccess`, read/write/manage decisions) and private-project visibility; F8 active workspace membership/roles and revocation semantics. Feature 20 does not create a second task lifecycle, auth system, or permission model.

### Overview acceptance criteria → test matrix

| Overview acceptance criterion | Covered by |
|---|---|
| Authorized project users can create and view comments. | API create/list success for authorized project reader/writer; web comment list + composer render/persist after refetch; integration tests. |
| Users cannot read or comment on tasks outside their access scope. | Workspace/project/task scoping tests (no membership, wrong workspace, wrong project/task pair, PRIVATE project non-member, revoked member, guest without project access) return 404/403 per existing access contract. |
| Mentioned users are eligible project participants. | Zod mention ID validation; server resolves mentioned users and rejects non-existent/non-eligible users (no active workspace membership or no current project read access); duplicate/self mention normalization tests. |
| Comments persist after refresh and paginate correctly. | DB integration create/list; stable chronological pagination (`createdAt asc, id asc`) with `page/limit/total`; web query refetch/load-more behavior. |
| Malicious HTML/script input is displayed safely. | Backend stores plain text only (no HTML interpretation); frontend renders as React text (no `dangerouslySetInnerHTML`); XSS payload persistence/render test. |
| Edit/delete behavior follows the approved history policy. | Edit sets `editedAt`, preserves author/createdAt; delete is soft-delete tombstone preserving record metadata and hiding body from normal DTO; author/manager permission tests. |
| (Refinement) Emoji reactions are safe and scoped. | Reaction toggle/add-remove API tests: allowed emoji only, no duplicates, read/write access enforced, no reaction on deleted/missing comment, counts/reactedByCurrentUser correct. |

## Goal

Add persistent, tenant-safe task comments with validated mentions and bounded emoji reactions so authorized project participants can discuss work in context. Comments are stored in MySQL via Prisma, exposed through bounded REST endpoints under `/api/v1`, and rendered in the existing task detail page with safe plain-text output.

## Non-goals

- No Socket.IO events, presence, or live comment delivery (Feature 27).
- No notification rows/delivery for mentions/comments/reactions (Feature 28/29).
- No attachments, file uploads, image embedding, threaded replies, comment drafts autosave, or rich-text/Markdown rendering.
- No custom emoji uploads, arbitrary reaction strings, or reaction notifications.
- No task-activity timeline writes (Feature 22) beyond what this feature itself stores.
- No global/user-wide comment search (Feature 31).
- No new packages, Redis, BullMQ, or S3.

## User flows

1. **View comments:** An authorized user opens a task detail page. The page loads task detail and the first page of comments (oldest-first). The user can load more pages.
2. **Create comment:** A user with task write access enters plain-text body (emoji characters allowed), optionally selects mention candidates, submits. Server validates access, body, and mention eligibility, stores comment + mention rows, returns created comment DTO. UI refreshes comment query/count.
3. **Mention user:** Composer offers a bounded mention-candidate picker (authorized project participants). Selected users are sent as `mentionUserIds`; server revalidates eligibility. Mentioned users render as readable display names in comment metadata/chips (not executable markup).
4. **Edit comment:** The author (with current task write access) edits their own non-deleted comment. Server stores new body/mentions, sets `editedAt`, returns updated DTO. UI shows “edited”.
5. **Delete comment:** Author or project manager/owner-admin override deletes a comment. Server soft-deletes (tombstone), preserving author/timestamps and hiding body. UI shows a deleted placeholder.
6. **React to comment:** A user with task write access toggles an allowed emoji reaction on a non-deleted comment. Server adds/removes the reaction idempotently and returns updated reaction summary. UI updates reaction chips/counts.
7. **Denied/edge flows:** Unauthenticated -> 401. No project/task access -> 404 (opaque). Read-only viewer can read but cannot create/edit/delete/react (403). Archived project/task blocks create/edit/delete/react (409). Invalid mention/user/task IDs return 400/404/422 as specified.

## Acceptance criteria

- Comment CRUD uses `/api/v1` routes nested under the existing task resource.
- All params/query/body are Zod-validated; unknown/invalid values return consistent 400 validation errors.
- Actor identity comes only from authenticated session (`req.auth.userId`); no client-supplied author/role/workspace/project IDs are trusted.
- Every read/write resolves project access from DB and scopes task lookup by `workspaceId + projectId + taskId`.
- PRIVATE project comments are inaccessible to non-members; workspace non-members cannot access by guessing IDs.
- Comment list is paginated/bounded (`limit` max 50, default 20), stable order `createdAt ASC, id ASC`.
- Create/edit rejects empty/whitespace-only/overlong bodies and invalid/non-eligible mentions.
- Mentions resolve only to active workspace members who currently have project read access for that task's project; duplicates are rejected.
- Comment body is plain text; emoji characters are allowed as text. XSS payloads are stored as plain text and rendered safely (no HTML execution).
- Edit preserves `createdAt` and author; sets `editedAt`.
- Delete uses soft-delete tombstone: record remains, `deletedAt`/`deletedByUserId` set, body/mentions/reaction actions hidden or disabled per DTO rules, UI renders “Comment deleted”.
- Reactions use a fixed allowlisted emoji set; one reaction per user per emoji per comment; toggle is idempotent; counts are correct.
- Task detail shows comment count (non-deleted) and paginated comments; loading/empty/error/permission-denied states are present.
- No Socket.IO, S3, Redis/BullMQ, or notification side effects.

## Assumptions / decisions (documented)

- **A1 (text format refinement):** Plain text comments (newline-preserved) for v1. No Markdown/HTML rendering and no sanitizer package. Unicode emoji characters in body are allowed naturally as text.
- **A2 (delete policy):** Soft-delete tombstone. `DELETE` sets `deletedAt` and `deletedByUserId`, keeps author/createdAt/editedAt, redacts body in DB for deleted comments (`body` becomes empty string) and removes mention rows for that comment; DTO exposes `body: null`, `mentions: []`, `isDeleted: true`. Hard delete is out of scope.
- **A3 (edit/delete authorization):** List = project read access. Create = `canWriteTaskAccess` and project/task not archived. Edit = comment author AND current `canWriteTaskAccess` AND comment not deleted AND project/task not archived. Delete = (comment author OR `canManageProjectAccess`) AND comment not deleted AND project/task not archived.
- **A4 (archived behavior):** Archived projects/tasks are read-only for comment mutations. Comment list/read remains allowed when the user can read the task.
- **A5 (mention eligibility):** “Eligible project participant” = active workspace member with current project read access for the same project (includes active project members and workspace owner/admin override/creator fallback cases recognized by access resolution; excludes revoked/non-members/guests without project access).
- **A6 (mention picker support):** Bounded mention-candidates read endpoint under the task returns only safe fields (`id`, `displayName`) for eligible users.
- **A7 (comment count):** Add `commentCount` (non-deleted) to Task detail DTO only. Task list/board DTOs unchanged.
- **A8 (limits):** body 1..2000 chars after trim; mentionUserIds max 20 unique IDs; page default 1; limit default 20 max 50.
- **A9 (reactions refinement):** Fixed allowlist for v1: `👍`, `❤️`, `😄`, `🎉`, `😕`, `👀` (stored as the emoji string). Only users with task write access may add/remove reactions (keeps read-only/viewer role semantics simple); reactions blocked on archived project/task and deleted comments. No reaction notifications/realtime.
- **A10 (files):** No comment file attachments in F20. F21 spec must handle attachments (including whether a comment can own an attachment) when F21 is architected.

## API endpoints (all under `/api/v1`)

All endpoints require authentication (`requireAuth`), use existing Zod validation middleware, and return `{ data: ... }` success envelopes / existing error envelope.

### 1) List comments
- Method/path: `GET /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments`
- AuthZ: authenticated + task/project read access. Opaque 404 when project/task not readable.
- Query: `page` (int >=1 default 1), `limit` (int 1..50 default 20).
- Response 200:
  ```json
  {
    "data": {
      "items": [
        {
          "id": "cuid",
          "taskId": "cuid",
          "author": { "id": "cuid", "displayName": "..." },
          "body": "plain text",
          "mentions": [{ "id": "cuid", "displayName": "..." }],
          "reactions": [{ "emoji": "👍", "count": 2, "reactedByCurrentUser": true }],
          "editedAt": "ISO-8601|null",
          "deletedAt": null,
          "createdAt": "ISO-8601",
          "updatedAt": "ISO-8601",
          "isDeleted": false,
          "canEdit": true,
          "canDelete": true,
          "canReact": true
        }
      ],
      "page": 1,
      "limit": 20,
      "total": 0
    }
  }
  ```
  For tombstoned comments: `isDeleted: true`, `body: null`, `mentions: []`, `reactions: []`, `canEdit/canDelete/canReact: false`, author/timestamps preserved.
- Errors: 400 validation, 401 unauthenticated, 404 project/task not found or inaccessible.

### 2) Mention candidates (composer helper)
- Method/path: `GET /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/mention-candidates`
- AuthZ: authenticated + task/project read access.
- Query: `q` optional trimmed string (max 100), `limit` default 10 max 20.
- Response 200: `{ "data": { "items": [{ "id": "cuid", "displayName": "..." }] } }`
- Errors: 400, 401, 404.

### 3) Create comment
- Method/path: `POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments`
- AuthZ: task/project write access (`canWriteTaskAccess`); project and task must not be archived.
- Body: `{ "body": "string", "mentionUserIds": ["cuid"] }` (`mentionUserIds` optional, defaults `[]`).
- Response 201: `{ "data": { "comment": { ...comment DTO... } } }`
- Errors: 400 validation, 401, 403 no write access, 404 inaccessible project/task, 409 project archived/task archived, 400/422 mention not eligible (`INVALID_MENTION`).

### 4) Edit comment
- Method/path: `PATCH /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId`
- AuthZ: author + current task/project write access; not deleted; project/task not archived.
- Body: `{ "body"?: "string", "mentionUserIds"?: ["cuid"] }` (at least one field required).
- Response 200: `{ "data": { "comment": { ... } } }`
- Errors: 400, 401, 403 not author/no write access, 404 inaccessible/not found, 409 archived project/task / comment deleted (`COMMENT_DELETED`), 400/422 invalid mention.

### 5) Delete comment (soft-delete tombstone)
- Method/path: `DELETE /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId`
- AuthZ: (author OR project manager/owner-admin override via `canManageProjectAccess`) + project/task not archived; comment not already deleted.
- Response 200: `{ "data": { "comment": { ...tombstone DTO... } } }`
- Errors: 400, 401, 403, 404, 409 archived/deleted.

### 6) Add reaction
- Method/path: `POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId/reactions`
- AuthZ: task/project write access; project/task not archived; comment not deleted.
- Body: `{ "emoji": "👍" }` (allowlisted value only).
- Response 200: `{ "data": { "commentId": "cuid", "reactions": [ ...summary... ] } }` (idempotent if already reacted).
- Errors: 400 invalid emoji, 401, 403, 404, 409 archived/deleted comment.

### 7) Remove reaction
- Method/path: `DELETE /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments/:commentId/reactions/:emoji`
- AuthZ: task/project write access; project/task not archived; comment not deleted.
- Response 200: `{ "data": { "commentId": "cuid", "reactions": [ ...summary... ] } }` (idempotent if absent).
- Errors: 400 invalid emoji param, 401, 403, 404, 409.

## Zod schemas (API)

New `apps/api/src/schemas/task-comment.schemas.ts`:
- `taskCommentParamSchema = z.object({ workspaceId: z.string().min(1), projectId: z.string().min(1), taskId: z.string().min(1), commentId: z.string().min(1) })`
- `commentReactionParamSchema = taskCommentParamSchema.extend({ emoji: reactionEmojiSchema })` (path param decoded/validated against allowlist).
- `taskCommentListQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) })`
- `mentionCandidatesQuerySchema = z.object({ q: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(20).default(10) })`
- `commentBodySchema = z.string().trim().min(1).max(2000)` (plain text; emoji chars allowed)
- `mentionUserIdsSchema = z.array(z.string().min(1)).max(20).default([])` with uniqueness refinement
- `reactionEmojiSchema = z.enum(['👍','❤️','😄','🎉','😕','👀'])`
- `createTaskCommentSchema = z.object({ body: commentBodySchema, mentionUserIds: mentionUserIdsSchema })`
- `updateTaskCommentSchema = z.object({ body: commentBodySchema.optional(), mentionUserIds: mentionUserIdsSchema.optional() }).refine(v => v.body !== undefined || v.mentionUserIds !== undefined, { message: 'At least one field must be provided' })`
- `addCommentReactionSchema = z.object({ emoji: reactionEmojiSchema })`

No environment variable changes required.

## Authentication, authorization, and trusted fields

- Auth: existing `requireAuth` middleware + `req.auth.userId` only.
- Project/task access: `resolveProjectAccess(workspaceId, projectId, actorUserId)` first for every operation. Use read semantics for list/candidates; `canWriteTaskAccess` for create/edit/reaction; `canManageProjectAccess` or author for delete.
- Task scoping: fetch task by `id = taskId AND projectId AND workspaceId` before comment operations; 404 if missing.
- Archived checks: reject create/edit/delete/react when project archived or task archived (409).
- Mention eligibility: for each unique mentionUserId, verify active workspace member with current project read access. Batch-load and evaluate with existing policy helpers; do not trust client claims.
- Trusted server-derived fields: `authorUserId`, scoped IDs from validated path, `editedAt`, `deletedAt`, `deletedByUserId`, timestamps, `isDeleted`, `reactedByCurrentUser`. Never accept author/timestamps/deleted flags/access roles/counts from body.
- Mass assignment: build Prisma `create`/`update` objects with explicit mapped fields only.

## Prisma / MySQL data model

Add to `apps/api/prisma/schema.prisma`:

```prisma
model TaskComment {
  id              String    @id @default(cuid())
  workspaceId     String    @map("workspace_id")
  projectId       String    @map("project_id")
  taskId          String    @map("task_id")
  authorUserId    String    @map("author_user_id")
  body            String    @db.VarChar(2000)
  editedAt        DateTime? @map("edited_at")
  deletedAt       DateTime? @map("deleted_at")
  deletedByUserId String?   @map("deleted_by_user_id")
  createdAt       DateTime  @default(now()) @map("created_at")
  updatedAt       DateTime  @updatedAt @map("updated_at")

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project   Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  task      Task      @relation(fields: [taskId], references: [id], onDelete: Cascade)
  author    User      @relation("TaskCommentAuthor", fields: [authorUserId], references: [id], onDelete: Restrict)
  deletedBy User?     @relation("TaskCommentDeletedBy", fields: [deletedByUserId], references: [id], onDelete: Restrict)
  mentions  TaskCommentMention[]
  reactions TaskCommentReaction[]

  @@index([taskId, createdAt, id])
  @@index([projectId, createdAt])
  @@index([workspaceId, createdAt])
  @@index([authorUserId])
  @@map("task_comments")
}

model TaskCommentMention {
  commentId String   @map("comment_id")
  userId    String   @map("user_id")
  createdAt DateTime @default(now()) @map("created_at")

  comment TaskComment @relation(fields: [commentId], references: [id], onDelete: Cascade)
  user    User        @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([commentId, userId])
  @@index([userId])
  @@map("task_comment_mentions")
}

model TaskCommentReaction {
  commentId String   @map("comment_id")
  userId    String   @map("user_id")
  emoji     String   @db.VarChar(16)
  createdAt DateTime @default(now()) @map("created_at")

  comment TaskComment @relation(fields: [commentId], references: [id], onDelete: Cascade)
  user    User        @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([commentId, userId, emoji])
  @@index([commentId])
  @@index([userId])
  @@map("task_comment_reactions")
}
```

Notes:
- `TaskComment` stores tenant IDs for scoped indexes/defense-in-depth; service always queries by task+project+workspace.
- Soft delete redacts `body` to empty string and removes mentions; reactions may remain in DB but are not actionable and DTO returns empty reactions for tombstones (or they can be deleted on tombstone — decision: delete mention/reaction rows on soft-delete for cleanliness).
- `emoji` is validated by Zod allowlist before write; DB column is bounded `VarChar(16)`.
- Add back-relations on `User`, `Task`, `Project`, `Workspace`.
- No S3/file attachment columns/tables.

Migration:
- New migration `apps/api/prisma/migrations/<timestamp>_task_comments/migration.sql`.
- Create `task_comments`, `task_comment_mentions`, `task_comment_reactions` tables, FKs, indexes.
- Additive/backward compatible; no destructive change to existing tables.

## Query shape / pagination / transactions

- List comments: `findMany` scoped by `workspaceId, projectId, taskId` with `orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]`, bounded `skip/take`, `select` only DTO fields + author + mentions.user + reactions (or aggregate separately). Separate `count` same where.
- Reactions summary: aggregate in memory from selected reaction rows for the page's comment IDs (bounded by page limit) or use grouped counts; include `reactedByCurrentUser` by comparing userId.
- Mention candidates: query active workspace memberships for workspace with bounded name filter, then filter by project read eligibility; select only `userId`, `user.displayName`; limit <=20.
- Create: transaction creates comment and mention rows.
- Edit: transaction updates comment, replaces mention rows (deleteMany for comment + createMany).
- Delete: transaction soft-deletes comment (scoped update where `deletedAt: null`), redacts body, deletes mentions and reactions.
- Reactions add/remove: scoped single-row insert/delete (idempotent via unique key / deleteMany count check) inside transaction with comment archived/deleted checks.

## Service / repository decision

- **Service: yes (`task-comment.service.ts`)**. Handles scoping, access checks, mention eligibility, pagination DTO mapping, edit/delete authorization, reaction toggles, and transactions.
- **Repository: no**. Prisma queries are straightforward and feature-local; existing codebase uses services directly.
- **Controller/route:** `task-comment.controller.ts`; extend `tasks.routes.ts` with nested comment/reaction routes.

## React UI / client state

Routes/pages:
- Reuse existing task detail route/page: `/app/workspaces/:workspaceId/projects/:projectId/tasks/:taskId`.

Components:
- Update `TaskDetail` collaboration area to replace Comments placeholder with `TaskCommentsSection`.
- New `apps/web/src/components/tasks/task-comments-section.tsx`: list, load-more, composer, mention picker, inline edit, delete confirmation, reaction chips.
- Optional `task-comment-item.tsx` for readability.

API/types:
- New `apps/web/src/types/task-comment.ts`.
- New `apps/web/src/features/projects/task-comment-api.ts`.
- Extend `Task` detail type with `commentCount: number`.

Server state:
- TanStack Query keys scoped by workspace/project/task. Mutations invalidate comment list queries and task detail query (for `commentCount`).
- Use paged query or controlled load-more accumulation with reset on task change/mutation invalidate (follow existing project patterns; no new global store).

Forms/UI states:
- Composer: multiline textarea, submit disabled while pending/empty, server field errors shown.
- Mention picker: bounded search/select from mention-candidates query; selected mentions as removable chips; keyboard accessible.
- Emoji reactions: small allowlisted reaction bar/buttons per comment; active state for current user's reaction; disabled/hidden when `canReact` false.
- Edit: inline form with save/cancel.
- Delete: confirmation dialog (Radix Dialog).
- States: loading, empty, error with retry, permission-aware controls, deleted tombstone row.
- Accessibility: labeled textarea/buttons, visible focus, dialog focus trap, keyboard-operable reaction controls.

## Socket.IO / realtime / S3 / queues

- No Socket.IO events/rooms in Feature 20 (Feature 27). No outbox/queue needed.
- No S3/file handling (Feature 21). Comment-file attachments explicitly deferred to F21.

## Test matrix

### API integration (real MySQL via Vitest/Supertest)
- Create/list comment success (authorized writer/reader) persists author/body/mentions/reactions/timestamps.
- Pagination totals/order/limit cap.
- Read access allowed for authorized reader; opaque 404 for inaccessible project/task.
- Unauthenticated => 401.
- Viewer/guest without write access cannot create/edit/delete/react => 403.
- Invalid body/IDs/query/duplicate mentions/invalid emoji => 400.
- Mention eligibility rejects non-existent/non-member/inaccessible/revoked users; accepts eligible member.
- Edit by author sets `editedAt`, preserves `createdAt`/author; non-author denied; deleted comment cannot be edited.
- Delete by author or project manager succeeds (tombstone, body redacted, mentions/reactions cleared); unrelated contributor denied; cannot delete again.
- Archived project/task blocks create/edit/delete/react; list still works for readable archived task/project as allowed by existing read rules.
- XSS payload stored/rendered as plain text.
- Mention rows replaced correctly on edit.
- Reaction add/remove idempotent; counts and `reactedByCurrentUser` correct; invalid emoji rejected; deleted comment reaction rejected.
- Comment count in task detail reflects non-deleted comments only.

### Frontend (Vitest/RTL)
- Renders loading/empty/error/populated comments.
- Composer submit/validation/server errors; clears on success.
- Read-only user cannot create/edit/delete/react.
- Deleted comment renders tombstone.
- Edit flow shows edited marker.
- Load more appends next page.
- Mention selection sends IDs and displays names.
- Reaction toggle updates summary/active state.

### E2E (optional/manual)
- Create comment with emoji text + mention, refresh persistence, edit/delete tombstone, reaction toggle. If not added, document as gap.

## Security / performance / reliability risks

- **Tenant isolation:** every query scoped by workspace/project/task IDs and `resolveProjectAccess`; never fetch comment by commentId alone.
- **Mass assignment:** only map `body` and validated `mentionUserIds` / `emoji`.
- **XSS:** plain-text storage/rendering; no HTML sinks.
- **Mention oracle:** mention-candidates endpoint returns only eligible users, bounded, safe fields.
- **Authorization drift:** edit/delete/react re-check current access (revoked members lose access).
- **Pagination/indexes:** cap limit 50; index `(taskId, createdAt, id)`.
- **N+1:** select author/mentions/reactions in bounded page shape.
- **Archived/read-only:** block mutations on archived project/task.
- **Race conditions:** scoped updates/transactions for mention replacement and reaction uniqueness.
- **Body retention:** soft-delete redacts body and clears mentions/reactions.

## Rollout / compatibility notes

- Additive Prisma migration only.
- Existing task detail DTO gains additive `commentCount`.
- No env/config changes. No new packages.
- Deploy order: migration -> API -> web.

## Implementation sequence (after approval)

1. Prisma: add `TaskComment`, `TaskCommentMention`, `TaskCommentReaction` models/relations + migration; regenerate client.
2. Zod schemas for comment params/query/body, mention candidates, reactions.
3. Service: task-scoped access helpers, mention eligibility validation, list/create/edit/delete/mention-candidates/reactions with explicit selects/transactions.
4. Controller + routes under task router.
5. Task detail DTO/service: add non-deleted `commentCount`.
6. Web types/API client/hooks/components; integrate into task detail page.
7. Tests (API first, then web), typecheck/lint/build, diff review.

## Verification commands (actual repo)

- `pnpm --filter @taskforge/api db:generate`
- `pnpm --filter @taskforge/api exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script --config prisma.config.ts`
- `pnpm --filter @taskforge/api db:deploy`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api exec vitest run tests/task-comments.test.ts`
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/web test`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm build`
- `pnpm --filter @taskforge/api test`

## F21 handoff note (files on comments)

Feature 21 owns private attachments/S3. When `/architect Feature 21` is run, include comment-attached files as an explicit F21 design decision: allow attachments to target a task and optionally a task comment (same task/project scope), with the same private-S3/presigned-URL authorization model. Do **not** implement file attachments in Feature 20.
