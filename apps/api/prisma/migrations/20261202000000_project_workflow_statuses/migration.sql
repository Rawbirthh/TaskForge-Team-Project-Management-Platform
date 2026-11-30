-- CreateTable
CREATE TABLE `project_workflow_statuses` (
    `id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(32) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `category` ENUM('TODO', 'IN_PROGRESS', 'DONE') NOT NULL,
    `color` VARCHAR(32) NULL,
    `position` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `project_workflow_statuses_project_id_position_idx`(`project_id`, `position`),
    INDEX `project_workflow_statuses_project_id_is_active_idx`(`project_id`, `is_active`),
    UNIQUE INDEX `project_workflow_statuses_project_id_key_key`(`project_id`, `key`),
    UNIQUE INDEX `project_workflow_statuses_project_id_name_key`(`project_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `project_workflow_statuses` ADD CONSTRAINT `project_workflow_statuses_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
