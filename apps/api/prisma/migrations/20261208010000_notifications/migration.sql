-- CreateTable
CREATE TABLE `notifications` (
    `id` VARCHAR(191) NOT NULL,
    `recipient_user_id` VARCHAR(191) NOT NULL,
    `actor_user_id` VARCHAR(191) NULL,
    `type` ENUM('TASK_ASSIGNED', 'TASK_MENTION', 'WORKSPACE_INVITATION', 'TASK_WATCHED_UPDATE', 'ACCESS_CHANGED') NOT NULL,
    `workspace_id` VARCHAR(191) NULL,
    `project_id` VARCHAR(191) NULL,
    `task_id` VARCHAR(191) NULL,
    `comment_id` VARCHAR(191) NULL,
    `invitation_id` VARCHAR(191) NULL,
    `dedupe_key` VARCHAR(255) NULL,
    `payload` JSON NOT NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_recipient_user_id_created_at_id_idx`(`recipient_user_id`, `created_at`, `id`),
    INDEX `notifications_recipient_user_id_read_at_created_at_id_idx`(`recipient_user_id`, `read_at`, `created_at`, `id`),
    INDEX `notifications_workspace_id_idx`(`workspace_id`),
    INDEX `notifications_project_id_idx`(`project_id`),
    INDEX `notifications_task_id_idx`(`task_id`),
    UNIQUE INDEX `notifications_recipient_user_id_dedupe_key_key`(`recipient_user_id`, `dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_recipient_user_id_fkey` FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `task_comments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_invitation_id_fkey` FOREIGN KEY (`invitation_id`) REFERENCES `workspace_invitations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
