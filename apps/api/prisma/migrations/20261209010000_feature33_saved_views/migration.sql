-- CreateTable
CREATE TABLE `saved_views` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `owner_user_id` VARCHAR(191) NOT NULL,
    `surface` ENUM('TASK_LIST', 'WORKSPACE_SEARCH') NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `normalized_name` VARCHAR(60) NOT NULL,
    `config` JSON NOT NULL,
    `position` INTEGER NOT NULL DEFAULT 0,
    `schema_version` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `saved_views_owner_surface_order_idx`(`workspace_id`, `owner_user_id`, `surface`, `position`, `created_at`),
    INDEX `saved_views_owner_idx`(`owner_user_id`),
    UNIQUE INDEX `saved_views_owner_surface_name_uq`(`workspace_id`, `owner_user_id`, `surface`, `normalized_name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `saved_views` ADD CONSTRAINT `saved_views_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saved_views` ADD CONSTRAINT `saved_views_owner_user_id_fkey` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
