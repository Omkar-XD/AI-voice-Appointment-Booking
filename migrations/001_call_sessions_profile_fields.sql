ALTER TABLE call_sessions
  ADD COLUMN phone_mode ENUM('existing', 'new') NULL,
  ADD COLUMN collected_name VARCHAR(150) NULL,
  ADD COLUMN collected_age TINYINT UNSIGNED NULL,
  ADD COLUMN registered_phone VARCHAR(20) NULL,
  ADD COLUMN health_issue TEXT NULL,
  ADD COLUMN conversation_state VARCHAR(64) NULL;
