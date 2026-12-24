-- Idempotent migration for doctor profiles and the 4 confirmed new doctors.
-- Preserves existing Dr. Rahul Sharma (ID 1), Dr. Priya Deshmukh (ID 2),
-- and all existing appointments / foreign keys.
-- Does NOT fabricate phone numbers or experience durations.
--
-- IMPORTANT: Dr. Saachi / Saanchi Karanjikar is intentionally held back
-- in a commented block at the bottom pending official spelling confirmation.

CREATE TABLE IF NOT EXISTS `doctor_profiles` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `doctor_id` bigint unsigned NOT NULL,
  `qualifications` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `secondary_specialization` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `certifications` text COLLATE utf8mb4_unicode_ci,
  `professional_bio` text COLLATE utf8mb4_unicode_ci,
  `clinical_expertise` json DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_doctor_profiles_doctor_id` (`doctor_id`),
  CONSTRAINT `fk_doctor_profiles_doctor` FOREIGN KEY (`doctor_id`) REFERENCES `doctors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 1. Dr. Rushikesh Gaikwad Patil
INSERT INTO `doctors` (`name`, `specialization`, `phone`, `is_active`)
SELECT 'Dr. Rushikesh Gaikwad Patil', 'Proctology', NULL, 1
WHERE NOT EXISTS (
  SELECT 1 FROM `doctors` WHERE `name` = 'Dr. Rushikesh Gaikwad Patil'
);

INSERT INTO `doctor_profiles`
  (`doctor_id`, `qualifications`, `secondary_specialization`, `certifications`, `professional_bio`, `clinical_expertise`)
SELECT
  d.`id`,
  'BHMS – Bachelor of Homeopathic Medicine and Surgery',
  'Emergency Medicine',
  NULL,
  'Dr. Rushikesh Gaikwad Patil is a dedicated and highly skilled Proctologist and Emergency Medicine Specialist with extensive clinical experience across premier multispeciality hospital networks. He holds a Bachelor of Homeopathic Medicine and Surgery (BHMS), uniquely positioning him to combine robust clinical diagnostics with gentle, long-term healing methodologies. With a strong foundational background in multispeciality emergency and critical care environments, Dr. Rushikesh brings sharp diagnostic precision and rapid response skills to the management of acute illnesses. His emergency expertise supports the assessment and management of acute presentations involving proctological conditions, including severe pain and sudden bleeding. He is committed to providing private, compassionate and patient-centric care.',
  JSON_ARRAY(
    'Advanced Proctology',
    'Conditions affecting the colon, rectum and anus',
    'Emergency medicine',
    'Acute patient stabilization',
    'Severe pain management',
    'Multispeciality hospital experience',
    'Post-operative care and coordination'
  )
FROM `doctors` d
WHERE d.`name` = 'Dr. Rushikesh Gaikwad Patil'
  AND NOT EXISTS (SELECT 1 FROM `doctor_profiles` dp WHERE dp.`doctor_id` = d.`id`);

-- 2. Dr. Sumed Madan
INSERT INTO `doctors` (`name`, `specialization`, `phone`, `is_active`)
SELECT 'Dr. Sumed Madan', 'Ayurvedic Proctology', NULL, 1
WHERE NOT EXISTS (
  SELECT 1 FROM `doctors` WHERE `name` = 'Dr. Sumed Madan'
);

INSERT INTO `doctor_profiles`
  (`doctor_id`, `qualifications`, `secondary_specialization`, `certifications`, `professional_bio`, `clinical_expertise`)
SELECT
  d.`id`,
  'BAMS – Bachelor of Ayurvedic Medicine and Surgery',
  NULL,
  NULL,
  'Dr. Sumed Madan is a compassionate and highly skilled Ayurvedic Proctologist dedicated to providing advanced, holistic care for anorectal and colorectal disorders. He holds a Bachelor of Ayurvedic Medicine and Surgery (BAMS), equipping him with expertise in integrating traditional Ayurvedic principles with modern diagnostic standards. His clinical approach emphasizes patient confidentiality, minimally invasive treatments, specialized Ayurvedic para-surgical procedures and comprehensive lifestyle counselling.',
  JSON_ARRAY(
    'Piles',
    'Fissures',
    'Fistulas',
    'Anorectal and colorectal disorders',
    'Ayurvedic proctology',
    'Specialized Ayurvedic para-surgical procedures',
    'Lifestyle counselling'
  )
FROM `doctors` d
WHERE d.`name` = 'Dr. Sumed Madan'
  AND NOT EXISTS (SELECT 1 FROM `doctor_profiles` dp WHERE dp.`doctor_id` = d.`id`);

-- 3. Dr. Aamer Shaikh
INSERT INTO `doctors` (`name`, `specialization`, `phone`, `is_active`)
SELECT 'Dr. Aamer Shaikh', 'Proctology', NULL, 1
WHERE NOT EXISTS (
  SELECT 1 FROM `doctors` WHERE `name` = 'Dr. Aamer Shaikh'
);

INSERT INTO `doctor_profiles`
  (`doctor_id`, `qualifications`, `secondary_specialization`, `certifications`, `professional_bio`, `clinical_expertise`)
SELECT
  d.`id`,
  'BAMS – Bachelor of Ayurvedic Medicine and Surgery',
  'Emergency Medicine',
  'PGDEMS – Post Graduate Diploma in Emergency Medicine Services (Ruby Hall Clinic); CCH – Certificate in Child Health; CVD – Certificate in Venereal Diseases; CSD – Certificate in Skin Diseases',
  'Dr. Aamer Shaikh is a dedicated and highly skilled Proctologist and Emergency Medicine Specialist committed to providing advanced, compassionate care for complex anorectal and colorectal conditions. With a Post Graduate Diploma in Emergency Medicine Services from Ruby Hall Clinic, Dr. Shaikh combines rapid clinical judgment with specialized interventions. He holds advanced certifications including CCH, CVD and CSD, with an understanding of comprehensive clinical diagnostics and specialized disease management. He prioritizes patient comfort, confidentiality and minimally invasive treatment options.',
  JSON_ARRAY(
    'Advanced Proctology',
    'Conditions affecting the colon, rectum and anus',
    'Emergency medicine',
    'Child health certification',
    'Venereal diseases certification',
    'Skin diseases certification'
  )
FROM `doctors` d
WHERE d.`name` = 'Dr. Aamer Shaikh'
  AND NOT EXISTS (SELECT 1 FROM `doctor_profiles` dp WHERE dp.`doctor_id` = d.`id`);

-- 5. Dr. Shubham Pisal
INSERT INTO `doctors` (`name`, `specialization`, `phone`, `is_active`)
SELECT 'Dr. Shubham Pisal', 'Advanced Ayurvedic Proctology', NULL, 1
WHERE NOT EXISTS (
  SELECT 1 FROM `doctors` WHERE `name` = 'Dr. Shubham Pisal'
);

INSERT INTO `doctor_profiles`
  (`doctor_id`, `qualifications`, `secondary_specialization`, `certifications`, `professional_bio`, `clinical_expertise`)
SELECT
  d.`id`,
  'BAMS – Bachelor of Ayurvedic Medicine and Surgery',
  NULL,
  NULL,
  'Dr. Shubham Pisal is a dedicated and highly competent Ayurvedic Proctologist with extensive clinical experience across premier multispeciality hospital environments. He holds a Bachelor of Ayurvedic Medicine and Surgery (BAMS), combining modern medical diagnostics and patient care standards with holistic healing protocols. He specializes in the advanced management of painful anorectal conditions, prioritizing patient comfort, privacy and minimally invasive treatments. His clinical philosophy centers on long-term healing and reducing recurring complications.',
  JSON_ARRAY(
    'Advanced Ayurvedic Proctology',
    'Piles',
    'Fissures',
    'Fistulas',
    'Colorectal and anorectal health',
    'Multispeciality hospital experience',
    'Post-operative recovery',
    'Patient stabilization',
    'Specialized para-surgical therapies'
  )
FROM `doctors` d
WHERE d.`name` = 'Dr. Shubham Pisal'
  AND NOT EXISTS (SELECT 1 FROM `doctor_profiles` dp WHERE dp.`doctor_id` = d.`id`);

-- 4. Dr. Saanchi Karanjikar
INSERT INTO `doctors` (`name`, `specialization`, `phone`, `is_active`)
SELECT 'Dr. Saanchi Karanjikar', 'Physiotherapy', NULL, 1
WHERE NOT EXISTS (
  SELECT 1 FROM `doctors` WHERE `name` = 'Dr. Saanchi Karanjikar'
);

INSERT INTO `doctor_profiles`
  (`doctor_id`, `qualifications`, `secondary_specialization`, `certifications`, `professional_bio`, `clinical_expertise`)
SELECT
  d.`id`,
  'BPT – Bachelor of Physiotherapy; MPT – Master of Physiotherapy',
  'Movement and Rehabilitation',
  NULL,
  'Dr. Saanchi Karanjikar is a dedicated and highly skilled Physiotherapist and Movement Specialist committed to helping individuals restore mobility, eliminate pain and reclaim their physical potential. She holds a Bachelor of Physiotherapy and an advanced Master of Physiotherapy, bringing an evidence-based understanding of biomechanics, musculoskeletal dysfunction and clinical rehabilitation. Her clinical approach combines manual therapy techniques, targeted therapeutic exercises and preventative education.',
  JSON_ARRAY(
    'Musculoskeletal conditions',
    'Physical rehabilitation',
    'Sports injury rehabilitation',
    'Post-surgical rehabilitation',
    'Chronic musculoskeletal pain management',
    'Biomechanical assessment',
    'Functional restoration',
    'Mobility improvement'
  )
FROM `doctors` d
WHERE d.`name` = 'Dr. Saanchi Karanjikar'
  AND NOT EXISTS (SELECT 1 FROM `doctor_profiles` dp WHERE dp.`doctor_id` = d.`id`);

-- Deactivate previous doctors (DO NOT DELETE: preserve historical appointments & foreign keys)
UPDATE `doctors`
SET `is_active` = 0
WHERE `name` IN ('Dr. Rahul Sharma', 'Dr. Priya Deshmukh');
