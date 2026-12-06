-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `parent_task_id` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `tasks_project_parent_archived_created_id_idx` ON `tasks`(`project_id`, `parent_task_id`, `archived_at`, `created_at`, `id`);

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_parent_task_id_fkey` FOREIGN KEY (`parent_task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
