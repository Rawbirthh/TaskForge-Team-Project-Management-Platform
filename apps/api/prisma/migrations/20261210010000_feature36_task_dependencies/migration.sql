-- AlterTable
ALTER TABLE `task_activities`
  MODIFY `event_type` ENUM(
    'TASK_CREATED',
    'TASK_TITLE_CHANGED',
    'TASK_DESCRIPTION_CHANGED',
    'TASK_STATUS_CHANGED',
    'TASK_ASSIGNEE_CHANGED',
    'TASK_PRIORITY_CHANGED',
    'TASK_START_DATE_CHANGED',
    'TASK_DUE_DATE_CHANGED',
    'TASK_ESTIMATE_CHANGED',
    'TASK_LABELS_CHANGED',
    'TASK_ARCHIVED',
    'TASK_RESTORED',
    'TASK_COMMENT_CREATED',
    'TASK_ATTACHMENT_ADDED',
    'TASK_ATTACHMENT_REMOVED',
    'TASK_DEPENDENCY_ADDED',
    'TASK_DEPENDENCY_REMOVED',
    'PROJECT_MEMBER_ADDED',
    'PROJECT_MEMBER_ROLE_CHANGED',
    'PROJECT_MEMBER_REMOVED'
  ) NOT NULL;

-- CreateTable
CREATE TABLE `task_dependencies` (
    `id` VARCHAR(191) NOT NULL,
    `workspace_id` VARCHAR(191) NOT NULL,
    `project_id` VARCHAR(191) NOT NULL,
    `blocker_task_id` VARCHAR(191) NOT NULL,
    `blocked_task_id` VARCHAR(191) NOT NULL,
    `type` ENUM('BLOCKS') NOT NULL DEFAULT 'BLOCKS',
    `created_by_user_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `task_dependencies_project_blocker_idx`(`project_id`, `blocker_task_id`),
    INDEX `task_dependencies_project_blocked_idx`(`project_id`, `blocked_task_id`),
    INDEX `task_dependencies_workspace_project_idx`(`workspace_id`, `project_id`),
    UNIQUE INDEX `task_dependencies_blocker_blocked_unique`(`blocker_task_id`, `blocked_task_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `task_dependencies` ADD CONSTRAINT `task_dependencies_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_dependencies` ADD CONSTRAINT `task_dependencies_project_id_fkey` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_dependencies` ADD CONSTRAINT `task_dependencies_blocker_task_id_fkey` FOREIGN KEY (`blocker_task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_dependencies` ADD CONSTRAINT `task_dependencies_blocked_task_id_fkey` FOREIGN KEY (`blocked_task_id`) REFERENCES `tasks`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `task_dependencies` ADD CONSTRAINT `task_dependencies_created_by_user_id_fkey` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;