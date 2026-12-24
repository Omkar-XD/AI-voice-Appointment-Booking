-- Reference migration matching the live `appointfy` MySQL 8 schema.
-- Verified via SHOW CREATE TABLE: appointments.booking_code,
-- appointment_cancellations, and appointment_reschedule_history
-- already exist in the current live database.

CREATE TABLE IF NOT EXISTS `appointment_cancellations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `appointment_id` bigint unsigned NOT NULL,
  `patient_id` bigint unsigned NOT NULL,
  `booking_code` char(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `cancellation_reason` text COLLATE utf8mb4_unicode_ci,
  `cancellation_source` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'voice',
  `cancelled_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cancellation_appointment` (`appointment_id`),
  KEY `idx_cancellation_patient` (`patient_id`),
  KEY `idx_cancellation_booking_code` (`booking_code`),
  CONSTRAINT `fk_cancellation_appointment` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`),
  CONSTRAINT `fk_cancellation_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `appointment_reschedule_history` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `appointment_id` bigint unsigned NOT NULL,
  `patient_id` bigint unsigned NOT NULL,
  `booking_code` char(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `previous_doctor_id` bigint unsigned NOT NULL,
  `new_doctor_id` bigint unsigned NOT NULL,
  `previous_start_at` datetime NOT NULL,
  `previous_end_at` datetime NOT NULL,
  `new_start_at` datetime NOT NULL,
  `new_end_at` datetime NOT NULL,
  `reschedule_source` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'voice',
  `rescheduled_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_reschedule_appointment` (`appointment_id`),
  KEY `idx_reschedule_patient` (`patient_id`),
  KEY `idx_reschedule_booking_code` (`booking_code`),
  KEY `fk_reschedule_previous_doctor` (`previous_doctor_id`),
  KEY `fk_reschedule_new_doctor` (`new_doctor_id`),
  CONSTRAINT `fk_reschedule_appointment` FOREIGN KEY (`appointment_id`) REFERENCES `appointments` (`id`),
  CONSTRAINT `fk_reschedule_new_doctor` FOREIGN KEY (`new_doctor_id`) REFERENCES `doctors` (`id`),
  CONSTRAINT `fk_reschedule_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`),
  CONSTRAINT `fk_reschedule_previous_doctor` FOREIGN KEY (`previous_doctor_id`) REFERENCES `doctors` (`id`),
  CONSTRAINT `chk_reschedule_new_time` CHECK ((`new_end_at` > `new_start_at`)),
  CONSTRAINT `chk_reschedule_previous_time` CHECK ((`previous_end_at` > `previous_start_at`))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Safe reference DDL for environments where booking_code is not yet added:
-- ALTER TABLE `appointments`
--   ADD COLUMN `booking_code` char(6) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER `id`,
--   ADD UNIQUE KEY `uq_appointments_booking_code` (`booking_code`);
-- (Backfill any NULL rows using unique 6-char codes, then MODIFY NOT NULL.)
