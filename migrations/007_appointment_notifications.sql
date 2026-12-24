-- Migration 007: Centralized transactional SMS notification outbox table
-- Safe to run once on existing MySQL 8 database `appointfy`.

CREATE TABLE IF NOT EXISTS `appointment_notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `appointment_id` BIGINT UNSIGNED NOT NULL,
  `patient_id` BIGINT UNSIGNED NOT NULL,
  `notification_type` VARCHAR(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recipient_phone` VARCHAR(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `booking_code` CHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `message_body` TEXT COLLATE utf8mb4_unicode_ci NOT NULL,
  `template_id` VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `idempotency_key` VARCHAR(120) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `provider` VARCHAR(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `provider_message_id` VARCHAR(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `delivery_status` VARCHAR(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `attempt_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `next_retry_at` DATETIME DEFAULT NULL,
  `last_error` TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sent_at` DATETIME DEFAULT NULL,
  `delivered_at` DATETIME DEFAULT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_notifications_idempotency_key` (`idempotency_key`),
  KEY `idx_notifications_appointment_id` (`appointment_id`),
  KEY `idx_notifications_patient_id` (`patient_id`),
  KEY `idx_notifications_delivery_status` (`delivery_status`),
  KEY `idx_notifications_status_retry` (`delivery_status`, `next_retry_at`),
  KEY `idx_notifications_provider_msg_id` (`provider_message_id`),
  KEY `idx_notifications_created_at` (`created_at`),
  CONSTRAINT `fk_notifications_appointment`
    FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`),
  CONSTRAINT `fk_notifications_patient`
    FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`),
  CONSTRAINT `chk_notifications_type`
    CHECK (`notification_type` IN ('booking_confirmation', 'reschedule_confirmation', 'cancellation_confirmation')),
  CONSTRAINT `chk_notifications_status`
    CHECK (`delivery_status` IN ('pending', 'processing', 'submitted', 'delivered', 'failed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
