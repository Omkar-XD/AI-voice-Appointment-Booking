-- Migration 009: TEMPORARY DEMO / TEST weekly availability for Dr. Priya Deshmukh
-- IMPORTANT: These are FAKE testing schedules ONLY (bounded effective_to = 2027-01-31).
-- They do NOT represent confirmed real clinic timings.
-- Replace/delete these rows once Happy Morning Piles Clinic confirms Dr. Priya's real schedule.
--
-- To remove demo rows later:
--   DELETE da FROM doctor_availability da
--   INNER JOIN doctors d ON d.id = da.doctor_id
--   WHERE LOWER(TRIM(d.name)) = 'dr. priya deshmukh'
--     AND da.effective_from = '2026-12-23'
--     AND da.effective_to = '2027-01-31';

-- Monday (1) to Friday (5), 10:00 AM - 01:00 PM, 30-min slots (6 demo slots/day)
INSERT INTO doctor_availability (
  doctor_id,
  day_of_week,
  start_time,
  end_time,
  slot_duration_minutes,
  effective_from,
  effective_to,
  is_available
)
SELECT
  d.id,
  wd.day_of_week,
  '10:00:00',
  '13:00:00',
  30,
  '2026-12-23',
  '2027-01-31',
  1
FROM doctors d
JOIN (
  SELECT 1 AS day_of_week
  UNION ALL SELECT 2
  UNION ALL SELECT 3
  UNION ALL SELECT 4
  UNION ALL SELECT 5
) wd
WHERE LOWER(TRIM(d.name)) = 'dr. priya deshmukh'
  AND d.is_active = 1
  AND NOT EXISTS (
    SELECT 1
    FROM doctor_availability existing
    WHERE existing.doctor_id = d.id
      AND existing.day_of_week = wd.day_of_week
      AND existing.start_time = '10:00:00'
      AND existing.end_time = '13:00:00'
  );
