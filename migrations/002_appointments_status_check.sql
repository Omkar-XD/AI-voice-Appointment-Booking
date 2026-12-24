ALTER TABLE appointments
  ADD CONSTRAINT appointments_chk_status
  CHECK (status IN ('booked', 'confirmed', 'cancelled', 'completed'));
