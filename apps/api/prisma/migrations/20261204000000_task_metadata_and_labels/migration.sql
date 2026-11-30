-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `assignee_id` VARCHAR(191) NULL,
    ADD COLUMN `due_date` DATE NULL,
    ADD COLUMN `estimate` INTEGER NULL,
    ADD COLUMN `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    ADD COLUMN `start_date` DATE NULL;

-- CreateTable
CREATE TABLE `project_labels` (
    `id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `color` VARCHAR(32) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `project_labels_project_id_idx`(`project_id`),
    UNIQUE INDEX `project_labels_id_project_id_key`(`id`, `project_id`),
    UNIQUE INDEX `project_labels_project_id_name_key`(`project_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_labels` (
    `task_id` VARCHAR(191) NOT NULL,
    `label_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `task_labels_project_id_label_id_idx`(`project_id`, `label_id`),
    PRIMARY KEY (`task_id`, `label_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `tasks_project_id_assignee_id_idx` ON `tasks`(`project_id`, `assignee_id`);

-- CreateIndex
CREATE INDEX `tasks_project_id_priority_idx` ON `tasks`(`project_id`, `priority`);

-- CreateIndex
CREATE INDEX `tasks_project_id_due_date_idx` ON `tasks`(`project_id`, `due_date`);

-- CreateIndex
CREATE UNIQUE INDEX `tasks_id_project_id_key` ON `tasks`(`id`, `project_id`);

-- AddForeignKey
ALTER TABLE `project_labels` ADD CONSTRAINT `project_labels_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_labels` ADD CONSTRAINT `task_labels_task_id_project_id_fkey` FOREIGN KEY (`task_id`, `project_id`) REFERENCES `tasks`(`id`, `project_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_labels` ADD CONSTRAINT `task_labels_label_id_project_id_fkey` FOREIGN KEY (`label_id`, `project_id`) REFERENCES `project_labels`(`id`, `project_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_assignee_id_fkey` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
