-- CreateTable
CREATE TABLE `outbox_events` (
    `id` VARCHAR(191) NOT NULL,
    `type` ENUM('NOTIFICATION_REALTIME_FANOUT', 'INVITATION_EMAIL_SEND', 'ATTACHMENT_PENDING_CLEANUP') NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DEAD') NOT NULL DEFAULT 'PENDING',
    `dedupe_key` VARCHAR(255) NULL,
    `payload` JSON NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `max_attempts` INTEGER NOT NULL DEFAULT 5,
    `available_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `locked_at` DATETIME(3) NULL,
    `locked_by` VARCHAR(100) NULL,
    `processed_at` DATETIME(3) NULL,
    `failed_at` DATETIME(3) NULL,
    `last_error_code` VARCHAR(100) NULL,
    `last_error_safe` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `outbox_events_status_available_at_created_at_idx`(`status`, `available_at`, `created_at`),
    INDEX `outbox_events_status_locked_at_idx`(`status`, `locked_at`),
    INDEX `outbox_events_type_created_at_idx`(`type`, `created_at`),
    UNIQUE INDEX `outbox_events_type_dedupe_key_key`(`type`, `dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;