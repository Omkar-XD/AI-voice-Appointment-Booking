-- Idempotent migration for doctor-specific slot durations, effective dates,
-- and date-specific schedule overrides / clinic holidays.
-- Reuses existing `doctors`, `doctor_availability`, `appointments`, and `doctor_booking_locks`.
-- Preserves all existing doctor IDs (1-2 inactive, 3-7 active) and historical appointments.
-- Does NOT invent recurring weekly visiting days.

CREATE TABLE IF NOT EXISTS `doctor_schedule_overrides` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `doctor_id` bigint unsigned DEFAULT NULL COMMENT 'NULL means clinic-wide holiday/closure',
  `override_date` date NOT NULL,
  `override_type` enum('full_day','specific_slots','custom_hours') COLLATE utf8mb4_unicode_ci NOT NULL,
  `blocked_slots` json DEFAULT NULL COMMENT 'Array of HH:MM slot start times when type=specific_slots',
  `start_time` time DEFAULT NULL COMMENT 'Session start when type=custom_hours',
  `end_time` time DEFAULT NULL COMMENT 'Session end when type=custom_hours',
  `slot_duration_minutes` tinyint unsigned DEFAULT NULL COMMENT 'Doctor-specific slot duration override in minutes',
  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_override_date` (`override_date`),
  KEY `idx_override_doctor_date` (`doctor_id`,`override_date`),
  CONSTRAINT `fk_override_doctor` FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Verified reference slot patterns for Wednesday, 23 December 2026 ONLY
-- (Does NOT assume these doctors work every weekday or every month.)
-- Proctology doctors (55-minute duration, 10:00 AM - 09:00 PM -> 12 slots ending 08:05 PM start)
INSERT INTO `doctor_schedule_overrides`
  (`doctor_id`, `override_date`, `override_type`, `start_time`, `end_time`, `slot_duration_minutes`, `reason`)
SELECT d.`id`, '2026-12-23', 'custom_hours', '10:00:00', '21:00:00', 55,
       'Verified reference slot pattern (screenshot, 2026-12-23)'
FROM `doctors` d
WHERE d.`name` IN (
  'Dr. Rushikesh Gaikwad Patil',
  'Dr. Sumed Madan',
  'Dr. Aamer Shaikh',
  'Dr. Shubham Pisal'
)
  AND NOT EXISTS (
    SELECT 1 FROM `doctor_schedule_overrides` o
    WHERE o.`doctor_id` = d.`id`
      AND o.`override_date` = '2026-12-23'
      AND o.`override_type` = 'custom_hours'
  );

-- Dr. Saanchi Karanjikar (45-minute duration, 10:00 AM - 08:30 PM -> 14 slots ending 07:45 PM start)
INSERT INTO `doctor_schedule_overrides`
  (`doctor_id`, `override_date`, `override_type`, `start_time`, `end_time`, `slot_duration_minutes`, `reason`)
SELECT d.`id`, '2026-12-23', 'custom_hours', '10:00:00', '20:30:00', 45,
       'Verified reference slot pattern (screenshot, 2026-12-23)'
FROM `doctors` d
WHERE d.`name` = 'Dr. Saanchi Karanjikar'
  AND NOT EXISTS (
    SELECT 1 FROM `doctor_schedule_overrides` o
    WHERE o.`doctor_id` = d.`id`
      AND o.`override_date` = '2026-12-23'
      AND o.`override_type` = 'custom_hours'
  );
