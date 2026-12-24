-- Migration 008: Add Dr. Priya Deshmukh as active General Physician
-- Idempotent: avoids duplicates if run more than once.
-- Does NOT invent qualifications, experience, fees, or working schedules.

INSERT INTO doctors (name, specialization, phone, is_active)
SELECT 'Dr. Priya Deshmukh', 'General Physician', NULL, 1
WHERE NOT EXISTS (
  SELECT 1 FROM doctors WHERE LOWER(TRIM(name)) = 'dr. priya deshmukh'
);

INSERT INTO doctor_profiles (
  doctor_id,
  qualifications,
  secondary_specialization,
  certifications,
  professional_bio,
  clinical_expertise
)
SELECT
  d.id,
  NULL,
  'General Medicine',
  NULL,
  NULL,
  JSON_ARRAY(
    'Cough',
    'Fever',
    'Cold',
    'Headache',
    'Weakness',
    'Common infections',
    'Routine general health concerns'
  )
FROM doctors d
WHERE LOWER(TRIM(d.name)) = 'dr. priya deshmukh'
  AND NOT EXISTS (
    SELECT 1 FROM doctor_profiles dp WHERE dp.doctor_id = d.id
  );
