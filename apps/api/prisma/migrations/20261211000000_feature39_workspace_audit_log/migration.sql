-- CreateTable
CREATE TABLE `workspace_audit_logs` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `actor_user_id` VARCHAR(191) NULL,
    `actor_display_name` VARCHAR(120) NULL,
    `action` ENUM('WORKSPACE_SETTINGS_UPDATED', 'WORKSPACE_OWNERSHIP_TRANSFERRED', 'WORKSPACE_MEMBER_ROLE_CHANGED', 'WORKSPACE_MEMBER_SUSPENDED', 'WORKSPACE_MEMBER_REACTIVATED', 'WORKSPACE_MEMBER_REMOVED', 'WORKSPACE_INVITATION_CREATED', 'WORKSPACE_INVITATION_RESENT', 'WORKSPACE_INVITATION_REVOKED', 'PROJECT_ACCESS_ADDED', 'PROJECT_ACCESS_ROLE_CHANGED', 'PROJECT_ACCESS_REMOVED', 'WORKSPACE_EXPORT_REQUESTED', 'WORKSPACE_ARCHIVE_REQUESTED', 'WORKSPACE_DELETION_REQUESTED', 'AUDIT_LOG_VIEWED') NOT NULL,
    `target_type` ENUM('WORKSPACE', 'WORKSPACE_MEMBERSHIP', 'WORKSPACE_INVITATION', 'PROJECT_MEMBERSHIP', 'USER', 'WORKSPACE_EXPORT', 'WORKSPACE_AUDIT_LOG') NOT NULL,
    `target_id` VARCHAR(64) NULL,
    `request_id` VARCHAR(128) NULL,
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `wal_workspace_created_id_idx`(`workspace_id`, `created_at`, `id`),
    INDEX `wal_workspace_action_created_id_idx`(`workspace_id`, `action`, `created_at`, `id`),
    INDEX `wal_workspace_actor_created_id_idx`(`workspace_id`, `actor_user_id`, `created_at`, `id`),
    INDEX `wal_workspace_target_created_id_idx`(`workspace_id`, `target_type`, `target_id`, `created_at`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `workspace_audit_logs` ADD CONSTRAINT `workspace_audit_logs_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `workspace_audit_logs` ADD CONSTRAINT `workspace_audit_logs_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
