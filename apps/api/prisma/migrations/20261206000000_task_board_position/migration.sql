-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `board_position` INTEGER NOT NULL DEFAULT 0;

-- Backfill: preserve the previous board visual order (updated_at DESC, id DESC)
-- within each project/status column. Step 1024 leaves gaps for future inserts.
UPDATE `tasks` AS t
INNER JOIN (
  SELECT
    `id`,
    ROW_NUMBER() OVER (
      PARTITION BY `project_id`, `status_id`
      ORDER BY `updated_at` DESC, `id` DESC
    ) * 1024 AS `pos`
  FROM `tasks`
) AS ranked ON ranked.`id` = t.`id`
SET t.`board_position` = ranked.`pos`;

-- CreateIndex
CREATE INDEX `tasks_project_id_status_id_archived_at_board_position_id_idx` ON `tasks`(`project_id`, `status_id`, `archived_at`, `board_position`, `id`);
