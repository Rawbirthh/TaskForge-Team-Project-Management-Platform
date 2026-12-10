-- AlterTable
ALTER TABLE `outbox_events` MODIFY `type` ENUM('NOTIFICATION_REALTIME_FANOUT', 'INVITATION_EMAIL_SEND', 'ATTACHMENT_PENDING_CLEANUP', 'TASK_DUE_REMINDER_DISPATCH', 'NOTIFICATION_EMAIL_SEND', 'TASK_RECURRENCE_DISPATCH') NOT NULL;

-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `recurrence_id` VARCHAR(191) NULL,
    ADD COLUMN `recurrence_occurrence_date` DATE NULL;

-- CreateTable
CREATE TABLE `task_recurrences` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `created_by_user_id` VARCHAR(191) NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` VARCHAR(5000) NULL,
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `estimate` INTEGER NULL,
    `assignee_id` VARCHAR(191) NULL,
    `due_offset_days` INTEGER NOT NULL DEFAULT 0,
    `frequency` ENUM('DAILY', 'WEEKLY', 'MONTHLY') NOT NULL,
    `interval` INTEGER NOT NULL DEFAULT 1,
    `days_of_week` JSON NULL,
    `day_of_month` INTEGER NULL,
    `time_zone` VARCHAR(64) NOT NULL DEFAULT 'UTC',
    `start_date` DATE NOT NULL,
    `end_type` ENUM('NEVER', 'ON_DATE', 'AFTER_OCCURRENCES') NOT NULL DEFAULT 'NEVER',
    `end_date` DATE NULL,
    `max_occurrences` INTEGER NULL,
    `status` ENUM('ACTIVE', 'PAUSED', 'ENDED') NOT NULL DEFAULT 'ACTIVE',
    `paused_reason` VARCHAR(100) NULL,
    `next_occurrence_at` DATETIME(3) NULL,
    `last_generated_at` DATETIME(3) NULL,
    `occurrence_count` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `ended_at` DATETIME(3) NULL,

    INDEX `task_recurrences_project_status_next_idx`(`project_id`, `status`, `next_occurrence_at`),
    INDEX `task_recurrences_workspace_project_created_idx`(`workspace_id`, `project_id`, `created_at`, `id`),
    INDEX `task_recurrences_created_by_idx`(`created_by_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_recurrence_labels` (
    `recurrence_id` VARCHAR(191) NOT NULL,
    `label_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `task_recurrence_labels_label_id_idx`(`label_id`),
    INDEX `task_recurrence_labels_project_id_idx`(`project_id`),
    PRIMARY KEY (`recurrence_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_recurrence_instances` (
    `id` VARCHAR(191) NOT NULL,
    `recurrence_id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `occurrence_date` DATE NOT NULL,
    `scheduled_for` DATETIME(3) NOT NULL,
    `task_id` VARCHAR(191) NULL,
    `status` ENUM('GENERATED', 'SKIPPED') NOT NULL DEFAULT 'GENERATED',
    `skip_reason` VARCHAR(100) NULL,
    `warnings` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `task_recurrence_instances_project_created_idx`(`project_id`, `created_at`),
    INDEX `task_recurrence_instances_task_id_idx`(`task_id`),
    UNIQUE INDEX `task_recurrence_instances_recurrence_occurrence_key`(`recurrence_id`, `occurrence_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `tasks_recurrence_id_created_at_idx` ON `tasks`(`recurrence_id`, `created_at`);

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_recurrence_id_fkey` FOREIGN KEY (`recurrence_id`) REFERENCES `task_recurrences`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrences` ADD CONSTRAINT `task_recurrences_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrences` ADD CONSTRAINT `task_recurrences_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrences` ADD CONSTRAINT `task_recurrences_created_by_user_id_fkey` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrences` ADD CONSTRAINT `task_recurrences_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrence_labels` ADD CONSTRAINT `task_recurrence_labels_recurrence_id_fkey` FOREIGN KEY (`recurrence_id`) REFERENCES `task_recurrences`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrence_labels` ADD CONSTRAINT `task_recurrence_labels_label_id_fkey` FOREIGN KEY (`label_id`) REFERENCES `project_labels`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrence_instances` ADD CONSTRAINT `task_recurrence_instances_recurrence_id_fkey` FOREIGN KEY (`recurrence_id`) REFERENCES `task_recurrences`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrence_instances` ADD CONSTRAINT `task_recurrence_instances_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrence_instances` ADD CONSTRAINT `task_recurrence_instances_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_recurrence_instances` ADD CONSTRAINT `task_recurrence_instances_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


