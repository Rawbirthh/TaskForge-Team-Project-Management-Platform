-- CreateIndex
CREATE INDEX `tasks_project_id_archived_at_updated_at_id_idx` ON `tasks`(`project_id`, `archived_at`, `updated_at`, `id`);
