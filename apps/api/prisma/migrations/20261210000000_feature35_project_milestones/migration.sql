-- CreateTable
CREATE TABLE `project_milestones` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` TEXT NULL,
    `target_date` DATE NULL,
    `status` ENUM('OPEN', 'COMPLETED', 'ARCHIVED') NOT NULL DEFAULT 'OPEN',
    `completed_at` DATETIME(3) NULL,
    `archived_at` DATETIME(3) NULL,
    `created_by_user_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `project_milestones_workspace_project_status_target_created_idx`(`workspace_id`, `project_id`, `status`, `target_date`, `created_at`),
    INDEX `project_milestones_project_target_idx`(`project_id`, `target_date`),
    UNIQUE INDEX `project_milestones_project_name_key`(`project_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `milestone_id` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `tasks_project_milestone_archived_idx` ON `tasks`(`project_id`, `milestone_id`, `archived_at`);

-- CreateIndex
CREATE INDEX `tasks_milestone_id_idx` ON `tasks`(`milestone_id`);

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `project_milestones` ADD CONSTRAINT `project_milestones_created_by_user_id_fkey` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_milestone_id_fkey` FOREIGN KEY (`milestone_id`) REFERENCES `project_milestones`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
