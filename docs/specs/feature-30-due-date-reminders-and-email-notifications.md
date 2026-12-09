# Feature 30 - Due-date reminders and email notifications

## 1. Overview alignment

- **Feature number / title:** Feature 30 - Due-date reminders and email notifications (Phase 5 - Real-time collaboration and notifications).
- **Product source:** `project-overview.md` Feature 30 section (read for this spec), plus shared business/engineering rules and dependency sections for Features 6, 15, 28, 29. Feature 31+ consulted only to avoid scope collision.
- **Roadmap position:** Phase 5; completes reminder/email delivery on top of the durable outbox/worker foundation (F29) before Phase 6 productivity features.
- **Dependency status (evidence):**
  - **Feature 6 - User profile and account preferences:** SATISFIED. `memory.md` records F6 implemented+verified (`a923058`). Repo evidence: `apps/api/prisma/schema.prisma` `User.timeZone`/`locale`/`emailVerifiedAt`/`pendingEmail`, profile routes `apps/api/src/routes/users.routes.ts` (`/api/v1/users/me/profile`, email change, password, sessions), Zod schemas `apps/api/src/schemas/profile.schemas.ts`, service `apps/api/src/services/profile.service.ts`, profile UI usage exists in web app.
  - **Feature 15 - Task assignment, priority, labels, dates, and estimates:** SATISFIED. `memory.md` records F15 implemented+verified (`b327d9a`). Repo evidence: `Task.dueDate` (`@db.Date`, nullable), `Task.startDate`, `Task.assigneeUserId`, task create/update validation in `apps/api/src/services/task.service.ts` (`assertDateOrder`, `fromDateOnly`/`toDateOnly`, `TASK_DUE_DATE_CHANGED` activity, assignment notification hook), task schemas/routes/controllers and task UI metadata.
  - **Feature 28 - In-app notification center:** SATISFIED. `memory.md` records F28 implemented+committed (`df0eac0`), user-reported manual verification passed. Repo evidence: `Notification` model/migration, `apps/api/src/services/notification.service.ts` (`createNotificationsForRecipients` writes durable outbox fan-out in same DB client/tx), notification routes `/api/v1/notifications`, realtime publisher/dispatcher, web bell panel + `useNotificationRealtime`.
  - **Feature 29 - Background jobs and reliable event processing:** SATISFIED (implementation committed; verification gaps remain). `memory.md` was stale but git/repo evidence confirms commits `c4b5b88` and `938099c` on `main` and clean working tree. Repo evidence: `OutboxEvent` model/migration `20261208020000_outbox_events`, `apps/api/src/services/outbox.service.ts`, API notification outbox dispatcher, BullMQ worker `apps/api/src/worker.ts`, queue-backed outbox dispatcher, invitation email handler, attachment cleanup handler, `mailer` (`apps/api/src/lib/mailer.ts`), env/config for Redis/SMTP/jobs, scripts `jobs:inspect`/`jobs:retry-failed`, `scripts/dev-all.mjs`. **Rollout risk (not a dependency blocker):** memory records F29 manual E2E verification incomplete (invitation email worker flow/UI fan-out/cleanup runtime) and F24-F27/F29 independent `/review` not performed.
- **In scope (this feature, per overview):** define default reminder timing (one day before and/or at due date) with a limited initial policy; schedule reminders when due dates are created/changed and cancel or supersede outdated scheduled work; send notifications to assignees and optionally watchers according to approved recipient rule; add email templates for selected high-value notifications and account flows; provide notification preferences for email categories and reminder behavior where practical; display overdue/upcoming status in task UI using the user's time zone.
- **Out of scope (per overview):** SMS, paid messaging channels, complex calendar scheduling, arbitrary per-task recurring reminder rules.
- **Deferred by roadmap / not added here:** recurring task schedules (F37), user-defined per-task reminder rules, push/mobile notifications, Slack/Teams/webhooks/public API, digest batching, marketing emails, admin audit export jobs beyond existing scope, Redis Socket.IO adapter, S3 migration.

### Overview-rule refinements (documented before implementation)

1. **Reminder dispatch source of truth (durable, equivalent mechanism):** a MySQL `task_due_date_reminders` table is the durable reminder-occurrence record. Rows are created/superseded in the same DB transaction as the task due-date change (or create) so a committed due-date change cannot lose its reminder intent. A BullMQ periodic worker job (`due-date-reminder-dispatch`) claims due rows and delivers them idempotently. This uses F29's Redis/BullMQ worker lifecycle but does not require one outbox row per reminder occurrence; the reminder row itself is the durable dispatch record with unique dedupe key + claim/sent/cancelled state (equivalent to the overview's durable dispatch mechanism requirement).
2. **Default reminder timing (limited initial policy):** two occurrence kinds only: `DUE_TOMORROW` (24 hours before calendar due date) and `DUE_TODAY` (on calendar due date). Scheduled send time is **09:00:00 in the recipient user's current `timeZone`** for the relevant calendar day, converted to UTC for storage/dispatch. This is time-zone aware while keeping date-only due dates as calendar dates (no UTC shift of the stored `Task.dueDate`). If the computed send time is already past at scheduling time, that occurrence is not created (no backfill spam); the other occurrence may still be valid.
3. **Recipient rule (approved by this spec):** recipients are the task assignee (if present) and task watchers. Delivery re-checks current eligibility at send time: active user, active workspace membership, current project read access (same rule as F24/F28 access-filtered recipients), task not archived, and task status category not `DONE`. Actor is not applicable (system reminder). Duplicate recipients are deduped. Access-losing users receive nothing.
4. **Notification channels for reminders:** each delivered reminder creates an in-app notification (`TASK_DUE_REMINDER`) when the recipient's reminder in-app preference is enabled, and sends a reminder email when the recipient's reminder email preference is enabled and the recipient has a verified email address. Either channel may be enabled independently; at least the in-app path works without SMTP. Email failure is retried by the job/worker attempt; in-app creation is idempotent by dedupe key.
5. **Selected high-value notification emails (limited):** add email delivery for `TASK_ASSIGNED` and `TASK_MENTION` (existing in-app types) and for new `TASK_DUE_REMINDER`. Account-flow emails already exist (verification/reset/email change) and remain unchanged. Invitation email remains existing F8/F29 flow. No other notification types get email in F30.
6. **Preference model (practical initial set):** a one-to-one `user_notification_preferences` record (created lazily with defaults) stores booleans: `emailTaskAssigned`, `emailTaskMention`, `emailDueDateReminders`, `inAppDueDateReminders` (all default `true`). "Reminder behavior" is limited to enable/disable due-reminder channels; no arbitrary per-task schedule.
7. **Email content/privacy:** reminder/notification emails contain minimal safe data only (recipient display name context not required, workspace/project name, task key, task title, due date, and app link). No task description, comment body, attachment names/URLs, tokens, or secrets. Links point to the app route; authorization is re-checked when opened.
8. **Date-only semantics:** `Task.dueDate` remains a MySQL `DATE` (`YYYY-MM-DD`) and is never converted to a UTC instant for meaning. Overdue/upcoming UI uses the viewer's current time zone (`User.timeZone`) and compares calendar dates in that zone. Reminder send-time conversion uses recipient `User.timeZone`.

## 2. Goal / non-goals

**Goal:** deliver reliable, time-zone-aware due-date reminders and limited high-value notification emails without blocking API requests, while preserving TaskForge's DB-authoritative, tenant-isolated, idempotent architecture.

**Non-goals:**
- No SMS/push/Slack/webhooks.
- No custom per-task reminder times, snooze, or recurring reminder rules.
- No digest/batching engine.
- No marketing email system.
- No exact-once delivery claim (idempotent handlers/dedupe required).
- No Socket.IO room/presence changes.

## 3. User flows

1. **User sets preferences:** authenticated user opens profile/preferences, sees notification email/reminder toggles (defaults on), saves; server validates and persists.
2. **Assignee gets due reminders:** manager sets task due date and assignee; system schedules DUE_TOMORROW/DUE_TODAY occurrences for eligible recipients. Worker sends in-app notification and/or email at scheduled time if still eligible and preferences allow.
3. **Due date changes:** user changes due date; pending unsent reminders for old due date are superseded/cancelled in same transaction; new occurrences scheduled for new date.
4. **Due date removed / task archived / task completed:** pending unsent reminders are cancelled/superseded; no future reminder is sent.
5. **High-value notification email:** task assignment or mention creates in-app notification (existing) and, when preference+verified email allow, enqueues an email job through durable outbox/BullMQ.
6. **User opens task UI:** task detail/list/board shows overdue/upcoming/due-today status based on viewer's time zone and date-only due date; no extra API call required beyond existing task payloads.

## 4. Acceptance criteria

- AC-1: Eligible task due dates create reminder occurrences for the limited default policy (day before and due day) using recipient time zone and date-only semantics.
- AC-2: Due-date create/change/remove, task archive/restore, and status changes to/from DONE supersede/cancel obsolete pending reminders so no stale reminder is sent.
- AC-3: Reminder delivery is idempotent; duplicate worker/job delivery does not create duplicate in-app notifications or duplicate emails for the same occurrence/recipient/channel.
- AC-4: Reminder recipients are only current assignee/watchers with current workspace/project access at send time; revoked/inaccessible users are skipped.
- AC-5: User notification preferences (email assignment, email mention, email reminders, in-app reminders) can be read/updated by the authenticated owner only; defaults apply when no record exists.
- AC-6: Selected high-value emails (assignment, mention, reminder) are sent only when allowed by preference and verified-email policy; account-flow emails remain functional.
- AC-7: Task UI shows overdue/upcoming/due-today indicators using the viewer's time zone without shifting date-only due dates.
- AC-8: Email/outbox/job failures do not roll back the originating task/profile update; failures are observable via existing job/outbox inspection.
- AC-9: No private task description/comment/attachment/secret/token is placed in email payloads/logs/templates beyond approved minimal fields.

## 5. Assumptions / unresolved questions

- **Assumption (safe default):** reminder send time is 09:00 in recipient `User.timeZone` (IANA). Configurable per-user send time is out of scope.
- **Assumption:** `DUE_TOMORROW` means calendar day before `dueDate`; `DUE_TODAY` means calendar `dueDate`. No overdue-repeat reminders in F30 (overdue is shown in UI; avoids spam). This satisfies "upcoming or overdue tasks" at product level via UI + due-day reminder.
- **Assumption:** reminder emails require `emailVerifiedAt != null` and not deactivated/deletion-requested. In-app reminder still possible if in-app preference enabled (subject to same access checks) because in-app is already an authenticated channel.
- **Assumption:** watcher reminders are included (overview allows "optionally watchers") because watchers explicitly opted into task updates (F24); recipient can disable via reminder preferences.
- **Assumption:** assignment/mention email templates use existing mailer transport (`MAIL_PROVIDER=console|smtp|disabled`) and app links built from `APP_PUBLIC_URL`; no new provider.
- **Assumption:** status category `DONE` suppresses future due reminders; moving back to non-DONE with a still-future due date reschedules eligible occurrences.
- **Unresolved question (non-blocking):** exact product copy/branding for emails. Spec defines minimal safe template content; copy can be refined during implementation without schema/API change.
- **Unresolved question (non-blocking):** whether owners/admins who are not assignee/watchers should receive reminders. Default is no (least surprise, least noise).

## 6. API endpoints

All endpoints remain under `/api/v1`, `{ data }` success / `{ error: { code, message, requestId, details? } }` failure.

| Method | Path | AuthZ | Purpose | Request | Response | Status/errors |
|---|---|---|---|---|---|---|
| GET | `/users/me/profile` | authenticated active session (`requireAuth`) | Read own profile including notification preferences | none | `200 { data: { user: ProfileWithPreferencesDto } }` | 401/403 existing |
| PATCH | `/users/me/profile` | authenticated active session, self only | Update profile fields and/or notification preferences | body `ProfileUpdateSchema` (extended) | `200 { data: { user: ProfileWithPreferencesDto } }` | 400 validation, 401/403 |
| GET | `/users/me/notification-preferences` | authenticated active session, self only | Convenience read (optional alias; may be omitted if profile payload is sufficient) | none | `200 { data: { notificationPreferences: NotificationPreferencesDto } }` | 401/403 |
| PUT | `/users/me/notification-preferences` | authenticated active session, self only | Idempotent full preference update | body `NotificationPreferencesUpdateSchema` | `200 { data: { notificationPreferences: NotificationPreferencesDto } }` | 400, 401/403 |

**Decision:** implement either profile-embedded preferences or dedicated `/users/me/notification-preferences` endpoints, not both redundant shapes. Recommended: keep `GET/PATCH /users/me/profile` as source and add dedicated `GET/PUT /users/me/notification-preferences` only if frontend ergonomics require it; prefer one clear contract. Final choice documented in implementation PR notes; spec allows either but tests must cover the chosen contract.

**No new public reminder endpoint.** Reminder scheduling/dispatch is internal worker behavior. Existing task endpoints remain the trigger surface:
- `POST /workspaces/:workspaceId/projects/:projectId/tasks` (create with dueDate/assignee)
- `PATCH /workspaces/:workspaceId/projects/:projectId/tasks/:taskId` (dueDate/assignee/status/archive changes)
- `POST /workspaces/:workspaceId/projects/:projectId/tasks/:taskId/move` (status category may become DONE)
- restore/archive actions via task PATCH

Existing notification endpoints unchanged:
- `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:notificationId/read`, `POST /notifications/read-all`.

## 7. Zod schemas / validation

- **Extend `profileUpdateSchema`** (`apps/api/src/schemas/profile.schemas.ts`) with optional `notificationPreferences` object:
  - `emailTaskAssigned: z.boolean().optional()`
  - `emailTaskMention: z.boolean().optional()`
  - `emailDueDateReminders: z.boolean().optional()`
  - `inAppDueDateReminders: z.boolean().optional()`
  - `.strict()`; refine that at least one profile field or preference field is present.
- **New `notificationPreferencesUpdateSchema`** (if dedicated endpoint used): strict object requiring all four booleans for PUT (idempotent full replacement) or all optional for PATCH; prefer PUT with full object to avoid ambiguous partial defaults.
- **New internal job/outbox payload schemas** (`apps/api/src/schemas/job.schemas.ts`):
  - extend `outboxEventTypeSchema` with `TASK_DUE_REMINDER_DISPATCH` (queue-backed periodic dispatch trigger) and/or `NOTIFICATION_EMAIL_SEND` for high-value notification emails.
  - `taskDueReminderDispatchPayloadSchema`: `{ v: 1, trigger: 'SCHEDULED'|'MANUAL', limit: number.int.min(1).max(500) }`.
  - `notificationEmailSendPayloadSchema`: `{ v: 1, notificationType: 'TASK_ASSIGNED'|'TASK_MENTION'|'TASK_DUE_REMINDER', recipientUserId: cuid, workspaceId: cuid|null, projectId: cuid|null, taskId: cuid|null, dedupeKey: string.min(1).max(255), templateData: { taskKey?: string, taskTitle?: string, projectName?: string, workspaceName?: string, dueDate?: string, actorDisplayName?: string, appPath: string } }` (no description/comment/body/secret/token).
- **Env schema** (`apps/api/src/config/env.ts`) additions (all optional/defaulted):
  - `REMINDERS_ENABLED` boolean default `true`.
  - `REMINDER_DISPATCH_INTERVAL_MS` int min 15000 default 60000.
  - `REMINDER_DISPATCH_BATCH_SIZE` int min 1 max 500 default 100.
  - `REMINDER_DEFAULT_HOUR_LOCAL` int min 0 max 23 default 9 (used by scheduler; keeps policy explicit).
- **Route params:** no new path params except existing; any new endpoint params use existing cuid/id patterns.
- **External payloads:** none. SMTP/mail transport is outbound.

## 8. Authentication / authorization / trust boundaries

- All new endpoints require `requireAuth` and active, non-deactivated account (existing profile service checks).
- Actor is always `req.user.id` / authenticated session user; no userId in params/body/query.
- Profile/preferences are self-only; there is no admin override in F30.
- Reminder scheduling uses trusted server-side task data (task id/project/workspace/dueDate/assignee/status) from DB transaction; never client-supplied recipient IDs.
- Reminder dispatch re-checks at send time:
  - recipient user exists, not deactivated, not deletion-requested.
  - `User.emailVerifiedAt` required for email channel.
  - active workspace membership exists for task workspace.
  - `canReadProjectAccess` equivalent project access still granted (including PRIVATE project rules).
  - task still exists, not archived, dueDate unchanged for occurrence, workflow status category != DONE.
- Notification email worker loads data by IDs and re-validates access/eligibility before send; payload IDs are trusted only as lookup keys.
- No secrets/tokens in job payloads, logs, or emails. Invitation/reset/verification token flows remain existing.

## 9. Data model / Prisma / migration

### New enum
- `TaskReminderKind` (`DUE_TOMORROW`, `DUE_TODAY`) - map to snake case in DB.

### New table: `user_notification_preferences`
- `user_id` PK/FK -> `users.id` ON DELETE CASCADE.
- `email_task_assigned` Boolean default true.
- `email_task_mention` Boolean default true.
- `email_due_date_reminders` Boolean default true.
- `in_app_due_date_reminders` Boolean default true.
- `created_at`, `updated_at`.
- No workspaceId (global per-user preference per F6 account scope).

### New table: `task_due_date_reminders`
- `id` cuid PK.
- `workspace_id` FK -> workspaces.
- `project_id` FK -> projects.
- `task_id` FK -> tasks ON DELETE CASCADE.
- `recipient_user_id` FK -> users ON DELETE CASCADE.
- `kind` `TaskReminderKind`.
- `due_date` DATE (copy of task due date for occurrence).
- `scheduled_for` DateTime(3) UTC.
- `status` enum `TaskReminderStatus` (`PENDING`,`PROCESSING`,`SENT`,`CANCELLED`,`SKIPPED`) default PENDING.
- `claimed_at` DateTime? / `claimed_by` VarChar(100)?
- `sent_at` DateTime? / `cancelled_at` DateTime?
- `skip_reason` VarChar(100)? (safe enum-like code: `PREF_DISABLED`,`NO_ACCESS`,`TASK_DONE`,`TASK_ARCHIVED`,`DUE_DATE_CHANGED`,`EMAIL_UNVERIFIED`,`USER_INACTIVE`).
- `dedupe_key` VarChar(255) unique (e.g. `task-reminder:v1:${taskId}:${recipientUserId}:${kind}:${dueDate}`).
- `created_at`, `updated_at`.
- Indexes: `(status, scheduled_for)`, `(task_id, status)`, `(recipient_user_id, scheduled_for)`, unique `(dedupe_key)`.
- Composite/tenant consistency: include workspace/project/task IDs and FK relations; service always scopes by task row's workspace/project.

### Existing model changes
- `NotificationType` enum add `TASK_DUE_REMINDER`.
- `OutboxEventType` enum add `TASK_DUE_REMINDER_DISPATCH` and `NOTIFICATION_EMAIL_SEND` (or one generic email type; prefer explicit types).
- No change to `Task.dueDate` semantics.

### Migration
- One additive Prisma migration (next timestamp after F29). Create enums/tables/indexes/FKs; alter notification/outbox enums additively.
- No destructive rewrite. Backfill not required (defaults apply when preference row missing).
- Rollback note: additive tables/enum values are forward-safe; rollback requires code rollback before schema rollback in dev only.

## 10. Query shape / transactions / concurrency

- **Scheduling on task write:** in the same Prisma transaction as task create/update/move/archive/restore when dueDate/assignee/status/archive state changes:
  - load task snapshot (id, workspaceId, projectId, dueDate, assigneeUserId, archivedAt, status.category).
  - compute desired occurrences for current dueDate/recipients.
  - cancel pending reminders for task when dueDate changed/removed or task archived/DONE (`updateMany` where taskId/status=PENDING and dedupeKey not in desired set, or simpler cancel all pending for task then recreate desired pending rows with deterministic dedupe keys and skipDuplicates/create-if-missing).
  - create missing reminder rows with `createMany({ skipDuplicates: true })` using deterministic dedupe keys.
- **No external calls in tx.** Email send / realtime fan-out remains after commit via existing outbox/worker patterns.
- **Dispatch worker:** periodic BullMQ job reads due `PENDING` reminders in bounded batches (`status=PENDING AND scheduledFor <= now` order by scheduledFor asc, take N). Claim row via `updateMany` status guard (`PENDING -> PROCESSING`, claimedAt/claimedBy). Process one row transactionally for state transition; send email outside row-state transaction only after deciding channel eligibility, then mark SENT/SKIPPED with result. Idempotent by dedupe key + status guards.
- **Recipient computation:** for each reminder, candidate recipients = assignee + watchers. Resolve watchers through existing `listEligibleTaskWatcherRecipientIds`/equivalent access-filtered query; compute assignee eligibility similarly. Filter by preferences and email verification.
- **Overdue/upcoming UI:** pure client-side derivation from existing `dueDate` and current user's time zone; no unbounded list query. Existing task list filters (`due=OVERDUE|UPCOMING|NONE`) remain server-side and must use same calendar-date semantics in actor timezone where already implemented (verify current behavior).
- **Scale risks:** reminder table grows with tasks*recipients*2; indexes on `(status, scheduled_for)` and `(task_id, status)` required. Batch size bounded. Cleanup/retention of old SENT/CANCELLED rows can be deferred (small portfolio scale) but schema supports future cleanup job.

## 11. Service / repository / module decisions

- **`task-reminder.service.ts` (new, justified):** owns occurrence computation, timezone conversion, schedule/cancel/supersede logic, recipient eligibility, and dispatch/idempotency. Reused by task create/update/move flows and worker handler.
- **`notification-preferences.service.ts` (new, small):** get-or-create defaults, update self preferences, map DTO. Can be folded into profile service if smaller; prefer small service to keep profile service focused.
- **Extend `notification.service.ts`:** add `TASK_DUE_REMINDER` type, helper for creating reminder in-app notification with dedupe key, and optionally enqueue notification email outbox when channel enabled.
- **Extend `mailer.ts`:** add methods for assignment/mention/reminder emails with minimal safe templates.
- **Extend `outbox.service.ts`/job schemas/worker dispatcher:** support `TASK_DUE_REMINDER_DISPATCH` and `NOTIFICATION_EMAIL_SEND` queue-backed types.
- **No new repository layer.** Prisma access stays in services; query shape is simple/bounded.
- **Controller/route:** extend profile controller/routes; no new reminder controller.
- **Worker handler:** `due-date-reminder-dispatch.handler.ts` and `notification-email-send.handler.ts`.

## 12. React / frontend

- **Routes/pages:** reuse existing profile page/section (`/app/profile` or current profile route). Add a "Notification preferences" card/section with four toggles and save action.
- **Task UI:** display due-date status badge/text (`Overdue`, `Due today`, `Upcoming`, or none) on task detail and where task cards already show due date (board card, list row) using viewer time zone from profile/query.
- **API client/types:** extend `ProfileUser`/DTO types with `notificationPreferences`; add `updateNotificationPreferences` call only if dedicated endpoint chosen.
- **Server state:** TanStack Query profile query invalidated after preference save. Task due status is computed locally from task payload + user timeZone (no new query).
- **UI states:** loading skeleton/spinner for profile/preferences; save pending/disabled; success toast/message; inline/server validation errors; permission-denied handled by existing auth flow. If email reminders enabled but email not verified, show non-blocking hint.
- **Accessibility:** labeled switches/checkboxes, keyboard operable, visible focus, `aria-describedby` for hints/errors, no color-only overdue indicator (text + icon/badge).
- **No Socket.IO changes.** In-app reminder notifications use existing F28 notification realtime.

## 13. Socket.IO / realtime

- No new Socket.IO events/rooms. Reminder in-app notifications reuse existing `notification:created` / `notification:unread-count` fan-out after DB commit via existing outbox dispatcher.
- No presence/board/comment event changes.

## 14. S3 / BullMQ / Redis

- **No S3 changes.**
- **BullMQ/Redis:** required for worker dispatch (already F29). Add queue-backed job names:
  - `due-date-reminder-dispatch` on maintenance/scheduler queue (periodic enqueue every 60s, idempotent jobId by minute window).
  - `notification-email-send` on email queue (jobId = outbox event id / dedupe key).
- Email send jobs carry IDs/minimal template data only; no secrets.
- Worker startup registers handlers; graceful shutdown as existing.

## 15. Security / privacy / performance / observability

- Self-only preference endpoints; no IDOR.
- No mass assignment: Zod-parse then explicit field map.
- Reminder/notification email payloads exclude description/comment/attachment URL/token/password/reset token.
- Do not log full email bodies with private content; log safe metadata (job type, dedupe key, recipient userId, taskId) only.
- Rate limiting: existing API limiter applies; preference update is low-risk authenticated endpoint.
- Bounded reminder dispatch batch; indexes on reminder due scan and task cancellation.
- Idempotency keys: reminder row unique `dedupe_key`; notification dedupe key `task-due-reminder:v1:${taskId}:${recipientUserId}:${kind}:${dueDate}`; email outbox/job dedupe key channel-specific.
- Time-zone conversion uses standard `Intl`/date library already available? Node 24 supports `Intl.DateTimeFormat` timeZone; implementation must handle invalid stored timezone defensively (fallback UTC + log). Do not add heavy deps without approval.

## 16. Test matrix

| Area | Happy path | Negative / edge | Notes |
|---|---|---|---|
| Preferences API | GET defaults when no row; PUT/PATCH updates; profile returns prefs | unauthenticated 401; invalid boolean/type 400; cross-user not possible (self route); unknown fields rejected | integration tests |
| Reminder scheduling | create task with dueDate+assignee schedules 2 occurrences; watcher included | past due date creates no past occurrences; no dueDate creates none; duplicate create idempotent | DB assertions |
| Reschedule/cancel | dueDate change cancels old pending, creates new; dueDate removed cancels; archive cancels; DONE cancels; restore/non-DONE reschedules | stale/rolled-back tx creates no rows; completed task no send | transaction/rollback test |
| Dispatch idempotency | due reminder sends once; duplicate job rerun no duplicate notification/email | worker retry after partial failure safe; claim race only one processor | worker/service tests |
| Recipient/access | assignee+watcher both eligible; revoked workspace/project access skipped; deactivated/unverified-email email skipped | cross-tenant user never receives; inaccessible watcher excluded | integration |
| Email channels | assignment email sent when enabled+verified; mention email sent; reminder email sent; console provider logs safe output | disabled pref skips; MAIL_PROVIDER=disabled skips send but does not fail task update; SMTP failure retries/outbox failure observable | mock mailer/queue |
| In-app reminder | TASK_DUE_REMINDER notification created/read/deep-link works | pref disabled skips in-app; dedupe prevents duplicates | existing notification tests extended |
| UI | preference toggles save/load; due badges show Overdue/Due today/Upcoming in user TZ | invalid server error shown; loading/empty states | web component tests where practical |
| Date/time zone | date-only dueDate not shifted; recipient TZ used for schedule; viewer TZ used for display | DST boundary sanity case (documented); invalid TZ fallback | unit tests |

Critical E2E (Playwright, when practical): sign in, set preferences, create assigned task due tomorrow/today in test-controlled clock or seeded data, verify reminder indicator and notification center entry.

## 17. Implementation sequence

1. **Spec approval** (this document) - STOP.
2. Prisma schema: `UserNotificationPreference`, `TaskDueDateReminder`, enum additions; migration + generate + test DB deploy.
3. Zod/env schemas: preferences, reminder/email job payloads, env defaults.
4. Services: notification preferences get/upsert; reminder schedule/cancel/dispatch; mailer templates; notification type/email enqueue.
5. Integrate task hooks: create/update/move/archive/restore transaction points call reminder scheduler; assignment/mention flows enqueue notification email when allowed.
6. Worker/dispatcher: add queue-backed outbox types, handlers, periodic reminder dispatch enqueue.
7. API routes/controllers/DTOs: profile/preferences endpoints + response mapping.
8. Web: profile preferences UI, task due-status display in detail/list/board cards, types/API client/query invalidation.
9. Tests: unit/service/integration/worker; run relevant checks then broader suite.
10. Manual verification: run API+worker+Redis; verify preference save, assignment/mention email console output, reminder dispatch with controlled data/clock, UI badges.

## 18. Risks / rollout / compatibility

- **Time-zone/DST correctness risk:** local 09:00 may be ambiguous on DST transitions. Mitigation: use deterministic conversion rule (prefer first occurrence / standard offset fallback) and document; test boundary.
- **Reminder noise:** limited to 2 occurrences and access/permission checks; preferences default on but user can disable.
- **Email deliverability:** SMTP optional; console/disabled providers supported for local/dev. No rollback of business action on mail failure.
- **Migration risk:** additive only; enum additions compatible.
- **Worker dependency:** reminder delivery requires Redis+worker running (same as F29). API still serves normal requests without worker; reminders/outbox will backlog until worker runs.
- **F29 verification gap:** since F29 E2E not fully manually verified, F30 should include smoke verification of worker/outbox path before closing.

## 19. Actual verification commands (repository)

- `pnpm --filter @taskforge/api exec prisma generate`
- `pnpm --filter @taskforge/api db:migrate:test`
- `pnpm --filter @taskforge/api db:deploy` (local dev DB only when intended)
- `pnpm --filter @taskforge/api typecheck`
- `pnpm --filter @taskforge/web typecheck`
- `pnpm --filter @taskforge/api test -- tests/<feature>.test.ts` (targeted)
- `pnpm --filter @taskforge/api test`
- `pnpm lint`
- `pnpm format` / `pnpm format:check`
- `pnpm build`
- `pnpm typecheck`
- `pnpm test`
- Manual/local runtime: `pnpm dev` (starts Docker Redis + API + web + worker via `scripts/dev-all.mjs`); `pnpm --filter @taskforge/api jobs:inspect`; `pnpm --filter @taskforge/api jobs:retry-failed`
