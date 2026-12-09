-- AlterTable
ALTER TABLE `notifications` MODIFY `type` ENUM('TASK_ASSIGNED', 'TASK_MENTION', 'WORKSPACE_INVITATION', 'TASK_WATCHED_UPDATE', 'ACCESS_CHANGED', 'TASK_DUE_REMINDER') NOT NULL,
    MODIFY `payload` JSON NOT NULL;

-- AlterTable
ALTER TABLE `outbox_events` MODIFY `type` ENUM('NOTIFICATION_REALTIME_FANOUT', 'INVITATION_EMAIL_SEND', 'ATTACHMENT_PENDING_CLEANUP', 'TASK_DUE_REMINDER_DISPATCH', 'NOTIFICATION_EMAIL_SEND') NOT NULL,
    MODIFY `payload` JSON NOT NULL;

-- AlterTable
ALTER TABLE `task_activities` MODIFY `metadata` JSON NULL;

-- CreateTable
CREATE TABLE `user_notification_preferences` (
    `user_id` VARCHAR(191) NOT NULL,
    `email_task_assigned` BOOLEAN NOT NULL DEFAULT true,
    `email_task_mention` BOOLEAN NOT NULL DEFAULT true,
    `email_due_date_reminders` BOOLEAN NOT NULL DEFAULT true,
    `in_app_due_date_reminders` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_due_date_reminders` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `task_id` VARCHAR(191) NOT NULL,
    `recipient_user_id` VARCHAR(191) NOT NULL,
    `kind` ENUM('DUE_TOMORROW', 'DUE_TODAY') NOT NULL,
    `due_date` DATE NOT NULL,
    `scheduled_for` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SENT', 'CANCELLED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
    `claimed_at` DATETIME(3) NULL,
    `claimed_by` VARCHAR(100) NULL,
    `sent_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `skip_reason` VARCHAR(100) NULL,
    `dedupe_key` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `task_due_date_reminders_status_scheduled_for_idx`(`status`, `scheduled_for`),
    INDEX `task_due_date_reminders_task_id_status_idx`(`task_id`, `status`),
    INDEX `task_due_date_reminders_recipient_user_id_scheduled_for_idx`(`recipient_user_id`, `scheduled_for`),
    INDEX `task_due_date_reminders_workspace_id_project_id_idx`(`workspace_id`, `project_id`),
    UNIQUE INDEX `task_due_date_reminders_dedupe_key_key`(`dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_notification_preferences` ADD CONSTRAINT `user_notification_preferences_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_due_date_reminders` ADD CONSTRAINT `task_due_date_reminders_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_due_date_reminders` ADD CONSTRAINT `task_due_date_reminders_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_due_date_reminders` ADD CONSTRAINT `task_due_date_reminders_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_due_date_reminders` ADD CONSTRAINT `task_due_date_reminders_recipient_user_id_fkey` FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

