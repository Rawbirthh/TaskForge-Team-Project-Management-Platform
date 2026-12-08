-- CreateTable
CREATE TABLE `task_watchers` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `task_id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `watched_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `task_watchers_user_id_watched_at_idx`(`user_id`, `watched_at`),
    INDEX `task_watchers_task_id_watched_at_idx`(`task_id`, `watched_at`),
    INDEX `task_watchers_project_id_task_id_idx`(`project_id`, `task_id`),
    UNIQUE INDEX `task_watchers_task_user_unique`(`task_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `task_watchers` ADD CONSTRAINT `task_watchers_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_watchers` ADD CONSTRAINT `task_watchers_project_id_workspace_id_fkey` FOREIGN KEY (`project_id`, `workspace_id`) REFERENCES `projects`(`id`, `workspace_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_watchers` ADD CONSTRAINT `task_watchers_task_id_project_id_fkey` FOREIGN KEY (`task_id`, `project_id`) REFERENCES `tasks`(`id`, `project_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_watchers` ADD CONSTRAINT `task_watchers_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
