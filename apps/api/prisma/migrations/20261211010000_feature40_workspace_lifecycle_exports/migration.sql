-- Feature 40: workspace lifecycle + exports (additive) and audit-log FK detachment for deletion survival.

ALTER TABLE `workspaces`
  ADD COLUMN `archived_at` DATETIME(3) NULL,
  ADD COLUMN `archived_by_user_id` VARCHAR(191) NULL,
  ADD COLUMN `deletion_requested_at` DATETIME(3) NULL,
  ADD COLUMN `deletion_requested_by_user_id` VARCHAR(191) NULL,
  ADD COLUMN `deletion_confirmed_at` DATETIME(3) NULL,
  ADD COLUMN `deletion_scheduled_for` DATETIME(3) NULL,
  ADD COLUMN `deletion_cancelled_at` DATETIME(3) NULL;

CREATE INDEX `workspaces_deletion_scheduled_for_idx` ON `workspaces`(`deletion_scheduled_for`);

CREATE TABLE `workspace_exports` (
  `id` VARCHAR(191) NOT NULL,
  `workspace_id` VARCHAR(191) NOT NULL,
  `requested_by_user_id` VARCHAR(191) NULL,
  `status` ENUM('PENDING', 'PROCESSING', 'READY', 'FAILED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
  `format` VARCHAR(16) NOT NULL DEFAULT 'JSON',
  `storage_provider` VARCHAR(20) NOT NULL DEFAULT 'local',
  `object_key` VARCHAR(512) NULL,
  `file_name` VARCHAR(255) NULL,
  `content_type` VARCHAR(100) NULL,
  `size_bytes` INTEGER NULL,
  `error_code` VARCHAR(100) NULL,
  `requested_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `started_at` DATETIME(3) NULL,
  `completed_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NULL,
  `failed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  INDEX `workspace_exports_workspace_id_requested_at_id_idx`(`workspace_id`, `requested_at`, `id`),
  INDEX `workspace_exports_workspace_id_status_requested_at_idx`(`workspace_id`, `status`, `requested_at`),
  INDEX `workspace_exports_status_expires_at_idx`(`status`, `expires_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `workspace_exports`
  ADD CONSTRAINT `workspace_exports_workspace_id_fkey`
  FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `workspace_exports`
  ADD CONSTRAINT `workspace_exports_requested_by_user_id_fkey`
  FOREIGN KEY (`requested_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve audit rows after workspace hard-delete (workspace_id remains snapshot value).
ALTER TABLE `workspace_audit_logs` DROP FOREIGN KEY `workspace_audit_logs_workspace_id_fkey`;

-- Extend outbox enum for F40 jobs.
ALTER TABLE `outbox_events`
  MODIFY `type` ENUM(
    'NOTIFICATION_REALTIME_FANOUT',
    'INVITATION_EMAIL_SEND',
    'ATTACHMENT_PENDING_CLEANUP',
    'TASK_DUE_REMINDER_DISPATCH',
    'NOTIFICATION_EMAIL_SEND',
    'TASK_RECURRENCE_DISPATCH',
    'WORKSPACE_EXPORT_GENERATE',
    'WORKSPACE_DELETION_FINALIZE'
  ) NOT NULL;

-- Extend workspace audit action enum for lifecycle/download/cancel/finalize.
ALTER TABLE `workspace_audit_logs`
  MODIFY `action` ENUM(
    'WORKSPACE_SETTINGS_UPDATED',
    'WORKSPACE_OWNERSHIP_TRANSFERRED',
    'WORKSPACE_MEMBER_ROLE_CHANGED',
    'WORKSPACE_MEMBER_SUSPENDED',
    'WORKSPACE_MEMBER_REACTIVATED',
    'WORKSPACE_MEMBER_REMOVED',
    'WORKSPACE_INVITATION_CREATED',
    'WORKSPACE_INVITATION_RESENT',
    'WORKSPACE_INVITATION_REVOKED',
    'PROJECT_ACCESS_ADDED',
    'PROJECT_ACCESS_ROLE_CHANGED',
    'PROJECT_ACCESS_REMOVED',
    'WORKSPACE_EXPORT_REQUESTED',
    'WORKSPACE_EXPORT_DOWNLOADED',
    'WORKSPACE_ARCHIVE_REQUESTED',
    'WORKSPACE_UNARCHIVED',
    'WORKSPACE_DELETION_REQUESTED',
    'WORKSPACE_DELETION_CANCELLED',
    'WORKSPACE_DELETION_FINALIZED',
    'AUDIT_LOG_VIEWED'
  ) NOT NULL;
