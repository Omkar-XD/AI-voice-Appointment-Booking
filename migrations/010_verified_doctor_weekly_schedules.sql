-- Migration 010: Verified recurring weekly schedules extracted from Akurdi Clinic screenshots (Dec 2026)
-- ISO weekday convention: 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat, 7=Sun
-- Idempotent: safe to run more than once (uses WHERE NOT EXISTS).
-- Preserves all existing doctor IDs, appointments, and Dr. Priya Deshmukh's demo schedule.

-- 1. Dr. Rushikesh Gaikwad Patil, Dr. Sumed Madan, Dr. Aamer Shaikh:
--    Mon–Sun (1..7), 10:00 AM – 09:00 PM, 55-minute slots (12 slots/day: 10:00 AM … 8:05 PM)
INSERT INTO doctor_availability (
  doctor_id, day_of_week, start_time, end_time, slot_duration_minutes, effective_from, effective_to, is_available
)
SELECT d.id, wd.day_of_week, '10:00:00', '21:00:00', 55, '2026-12-23', NULL, 1
FROM doctors d
JOIN (
  SELECT 1 AS day_of_week UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
  UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
) wd
WHERE d.name IN (
  'Dr. Rushikesh Gaikwad Patil',
  'Dr. Sumed Madan',
  'Dr. Aamer Shaikh'
)
  AND d.is_active = 1
  AND NOT EXISTS (
    SELECT 1 FROM doctor_availability existing
    WHERE existing.doctor_id = d.id AND existing.day_of_week = wd.day_of_week
  );

-- 2. Dr. Shubham Pisal:
--    Mon–Sat (1..6), Sunday OFF (leave shown on Dec 6, 13, 20, 27)
--    10:00 AM – 09:00 PM, 55-minute slots (12 slots/day: 10:00 AM … 8:05 PM)
INSERT INTO doctor_availability (
  doctor_id, day_of_week, start_time, end_time, slot_duration_minutes, effective_from, effective_to, is_available
)
SELECT d.id, wd.day_of_week, '10:00:00', '21:00:00', 55, '2026-12-23', NULL, 1
FROM doctors d
JOIN (
  SELECT 1 AS day_of_week UNION ALL SELECT 2 UNION ALL SELECT 3
  UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6
) wd
WHERE d.name = 'Dr. Shubham Pisal'
  AND d.is_active = 1
  AND NOT EXISTS (
    SELECT 1 FROM doctor_availability existing
    WHERE existing.doctor_id = d.id AND existing.day_of_week = wd.day_of_week
  );

-- 3. Dr. Saanchi Karanjikar:
--    Tue–Sun (2..7), Monday OFF (leave shown on Dec 7, 14, 21, 28)
--    10:00 AM – 08:30 PM, 45-minute slots (14 slots/day: 10:00 AM … 7:45 PM)
INSERT INTO doctor_availability (
  doctor_id, day_of_week, start_time, end_time, slot_duration_minutes, effective_from, effective_to, is_available
)
SELECT d.id, wd.day_of_week, '10:00:00', '20:30:00', 45, '2026-12-23', NULL, 1
FROM doctors d
JOIN (
  SELECT 2 AS day_of_week UNION ALL SELECT 3 UNION ALL SELECT 4
  UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
) wd
WHERE d.name = 'Dr. Saanchi Karanjikar'
  AND d.is_active = 1
  AND NOT EXISTS (
    SELECT 1 FROM doctor_availability existing
    WHERE existing.doctor_id = d.id AND existing.day_of_week = wd.day_of_week
  );
