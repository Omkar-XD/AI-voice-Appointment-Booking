ALTER TABLE call_sessions
  ADD COLUMN preferred_language VARCHAR(16) DEFAULT NULL AFTER conversation_state,
  ADD COLUMN original_name_transcript VARCHAR(255) DEFAULT NULL AFTER preferred_language,
  ADD COLUMN original_issue_transcript TEXT DEFAULT NULL AFTER original_name_transcript;
