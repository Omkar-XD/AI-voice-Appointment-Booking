const crypto = require("crypto");
const pool = require("../config/database");
const notificationService = require("./notification.service");

const BOOKING_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const BOOKING_CODE_LENGTH = 6;
const MAX_BOOKING_CODE_ATTEMPTS = 8;

function generateBookingCode() {
  let code = "";
  for (let i = 0; i < BOOKING_CODE_LENGTH; i++) {
    code += BOOKING_CODE_ALPHABET[crypto.randomInt(0, BOOKING_CODE_ALPHABET.length)];
  }
  return code;
}

function normalizeBookingCode(raw) {
  const cleaned = String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
  return /^[A-Z0-9]{6}$/.test(cleaned) ? cleaned : null;
}

async function insertAppointmentWithUniqueBookingCode(connection, sql, buildParams) {
  for (let attempt = 1; attempt <= MAX_BOOKING_CODE_ATTEMPTS; attempt++) {
    const bookingCode = generateBookingCode();
    try {
      const [result] = await connection.execute(sql, buildParams(bookingCode));
      return { result, bookingCode };
    } catch (err) {
      const isCodeCollision =
        err?.code === "ER_DUP_ENTRY" &&
        /booking_code|uq_appointments_booking_code/i.test(err?.sqlMessage || err?.message || "");
      if (isCodeCollision && attempt < MAX_BOOKING_CODE_ATTEMPTS) {
        continue;
      }
      throw err;
    }
  }
  throw createServiceError(500, "Failed to generate unique booking reference", "BOOKING_CODE_COLLISION");
}

const APPOINTMENT_DURATION = Number(
  process.env.DEFAULT_APPOINTMENT_DURATION_MINUTES || 15
);

const ACTIVE_STATUSES = ["booked", "confirmed"];
const CLINIC_TIME_ZONE = "Asia/Kolkata";

function isValidDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

function isValidTime(time) {
  return (
    typeof time === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time)
  );
}

function normalizeTime(time) {
  return time.length === 5 ? `${time}:00` : time;
}

function getDayOfWeek(date) {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function toMinutes(time) {
  const [hours, minutes] = String(time).split(":").map(Number);
  return hours * 60 + minutes;
}

function formatTimeFromMinutes(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return (
    `${String(hours).padStart(2, "0")}:` +
    `${String(minutes).padStart(2, "0")}:00`
  );
}

function getClinicCurrentDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}:00`,
  };
}

function isValidAppointmentDuration() {
  return (
    Number.isInteger(APPOINTMENT_DURATION) &&
    APPOINTMENT_DURATION > 0 &&
    APPOINTMENT_DURATION <= 240
  );
}

function isInPast(date, time) {
  const now = getClinicCurrentDateTime();

  return date < now.date || (date === now.date && time <= now.time);
}

function buildLockKeys(keys) {
  const unique = new Map();

  for (const key of keys) {
    unique.set(`${key.doctorId}:${key.date}`, {
      doctorId: Number(key.doctorId),
      date: key.date,
    });
  }

  return [...unique.values()].sort((a, b) => {
    if (a.doctorId !== b.doctorId) {
      return a.doctorId - b.doctorId;
    }

    return a.date.localeCompare(b.date);
  });
}

/**
 * All appointment mutations acquire doctor/date locks in the same order.
 * This serializes booking, rescheduling and cancellation for a doctor/date.
 */
async function acquireDoctorDateLocks(connection, keys) {
  const sortedKeys = buildLockKeys(keys);

  for (const key of sortedKeys) {
    await connection.execute(
      `INSERT INTO doctor_booking_locks
         (doctor_id, appointment_date)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE id = id`,
      [key.doctorId, key.date]
    );

    await connection.execute(
      `SELECT id
       FROM doctor_booking_locks
       WHERE doctor_id = ?
         AND appointment_date = ?
       FOR UPDATE`,
      [key.doctorId, key.date]
    );
  }
}

async function rollbackIfNeeded(connection, transactionStarted) {
  if (connection && transactionStarted) {
    await connection.rollback();
  }
}

function validateAppointmentTime(startTime, durationMinutes = APPOINTMENT_DURATION) {
  if (!isValidTime(startTime)) {
    return {
      valid: false,
      message: "Valid startTime is required in HH:mm or HH:mm:ss format",
    };
  }

  const step = Number(durationMinutes) > 0 ? Number(durationMinutes) : APPOINTMENT_DURATION;
  const normalizedTime = normalizeTime(startTime);
  const startMinutes = toMinutes(normalizedTime);
  const endMinutes = startMinutes + step;

  if (endMinutes > 1440) {
    return {
      valid: false,
      message: "Appointment cannot extend beyond midnight",
    };
  }

  return {
    valid: true,
    normalizedTime,
    startMinutes,
    endMinutes,
    endTime: formatTimeFromMinutes(endMinutes),
    durationMinutes: step,
  };
}

function resolveDurationForStartTime(sessions, startMinutes) {
  for (const session of sessions || []) {
    const sessionStart = toMinutes(session.start_time);
    const sessionEnd = toMinutes(session.end_time);
    if (startMinutes >= sessionStart && startMinutes < sessionEnd) {
      const dur = Number(session.slot_duration_minutes);
      if (Number.isInteger(dur) && dur > 0 && dur <= 240) {
        return dur;
      }
    }
  }
  return APPOINTMENT_DURATION;
}

async function getDoctorSessions(connection, doctorId, date) {
  const dayOfWeek = getDayOfWeek(date);

  // Check date-specific overrides & clinic-wide holidays first
  let blockedSlotSet = new Set();
  try {
    const [overrides] = await connection.execute(
      `SELECT doctor_id, override_type, start_time, end_time, slot_duration_minutes, blocked_slots
       FROM doctor_schedule_overrides
       WHERE override_date = ?
         AND (doctor_id = ? OR doctor_id IS NULL)
       ORDER BY (doctor_id IS NULL) ASC, id DESC`,
      [date, doctorId]
    );

    if (overrides.length > 0) {
      const fullDay = overrides.find((o) => o.override_type === "full_day");
      if (fullDay) {
        return [];
      }

      const customHours = overrides.filter((o) => o.override_type === "custom_hours" && o.start_time && o.end_time);
      for (const o of overrides) {
        if (o.override_type === "specific_slots" && o.blocked_slots) {
          try {
            const arr = Array.isArray(o.blocked_slots) ? o.blocked_slots : JSON.parse(o.blocked_slots);
            for (const s of arr) {
              if (typeof s === "string" && s.trim()) blockedSlotSet.add(s.trim().slice(0, 5));
            }
          } catch {}
        }
      }

      if (customHours.length > 0) {
        return customHours.map((o) => ({
          start_time: o.start_time,
          end_time: o.end_time,
          slot_duration_minutes: o.slot_duration_minutes || null,
          blocked_slots: blockedSlotSet,
        }));
      }
    }
  } catch (err) {
    if (err?.code !== "ER_NO_SUCH_TABLE") throw err;
  }

  const [sessions] = await connection.execute(
    `SELECT start_time, end_time, slot_duration_minutes
     FROM doctor_availability
     WHERE doctor_id = ?
       AND day_of_week = ?
       AND is_available = TRUE
       AND (effective_from IS NULL OR effective_from <= ?)
       AND (effective_to IS NULL OR effective_to >= ?)
     ORDER BY start_time`,
    [doctorId, dayOfWeek, date, date]
  );

  return sessions.map((s) => ({ ...s, blocked_slots: blockedSlotSet }));
}

function isWithinWorkingSession(sessions, startMinutes, endMinutes) {
  return sessions.some((session) => {
    const sessionStart = toMinutes(session.start_time);
    const sessionEnd = toMinutes(session.end_time);
    const step = Number(session.slot_duration_minutes) || APPOINTMENT_DURATION;
    const blocked = session.blocked_slots instanceof Set ? session.blocked_slots : new Set();
    const startHhMm = formatTimeFromMinutes(startMinutes).slice(0, 5);

    if (blocked.has(startHhMm)) {
      return false;
    }

    const withinSession =
      startMinutes >= sessionStart && endMinutes <= sessionEnd;

    const alignedToAppointmentGrid =
      (startMinutes - sessionStart) % step === 0;

    return withinSession && alignedToAppointmentGrid;
  });
}

async function findAppointmentConflicts(
  connection,
  { doctorId, date, endTime, startTime, excludeAppointmentId }
) {
  const values = [doctorId, date, date];

  let excludeSql = "";

  if (excludeAppointmentId !== undefined) {
    excludeSql = "AND id <> ?";
    values.push(excludeAppointmentId);
  }

  values.push(
    ...ACTIVE_STATUSES,
    `${date} ${endTime}`,
    `${date} ${startTime}`
  );

  const [rows] = await connection.execute(
    `SELECT id, patient_id
     FROM appointments
     WHERE doctor_id = ?
       AND start_at >= CONCAT(?, ' 00:00:00')
       AND start_at < DATE_ADD(CONCAT(?, ' 00:00:00'), INTERVAL 1 DAY)
       ${excludeSql}
       AND status IN (?, ?)
       AND start_at < ?
       AND end_at > ?
     LIMIT 1
     FOR UPDATE`,
    values
  );

  return rows;
}

async function getActiveDoctor(connection, doctorId) {
  const [doctors] = await connection.execute(
    `SELECT id, name, specialization
     FROM doctors
     WHERE id = ?
       AND is_active = TRUE`,
    [doctorId]
  );

  return doctors[0] || null;
}

async function listActiveDoctors() {
  try {
    const [doctors] = await pool.query(
      `SELECT
         d.id,
         d.name,
         d.specialization,
         dp.qualifications,
         dp.secondary_specialization,
         dp.certifications,
         dp.professional_bio,
         dp.clinical_expertise
       FROM doctors d
       LEFT JOIN doctor_profiles dp ON dp.doctor_id = d.id
       WHERE d.is_active = TRUE
       ORDER BY d.name ASC`
    );

    return doctors;
  } catch (err) {
    if (err?.code === "ER_NO_SUCH_TABLE") {
      const [doctors] = await pool.query(
        `SELECT id, name, specialization
         FROM doctors
         WHERE is_active = TRUE
         ORDER BY name ASC`
      );

      return doctors;
    }
    throw err;
  }
}

async function getDoctorAvailabilityDays(doctorId) {
  const [rows] = await pool.query(
    `SELECT DISTINCT day_of_week
     FROM doctor_availability
     WHERE doctor_id = ?
       AND is_available = TRUE
     ORDER BY day_of_week ASC`,
    [Number(doctorId)]
  );

  return rows.map((row) => Number(row.day_of_week));
}

function createServiceError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

async function getAvailableSlots({ doctorId, date }) {
  const doctor = Number(doctorId);

  if (!Number.isSafeInteger(doctor) || doctor <= 0) {
    throw createServiceError(400, "Valid doctorId is required", "INVALID_DOCTOR");
  }

  if (!isValidDate(date)) {
    throw createServiceError(
      400,
      "Valid date is required in YYYY-MM-DD format",
      "INVALID_DATE"
    );
  }

  if (!isValidAppointmentDuration()) {
    throw createServiceError(
      500,
      "Invalid appointment duration configuration",
      "INVALID_DURATION"
    );
  }

  const doctorRecord = await getActiveDoctor(pool, doctor);
  if (!doctorRecord) {
    throw createServiceError(404, "Doctor not found or inactive", "DOCTOR_NOT_FOUND");
  }

  const sessions = await getDoctorSessions(pool, doctor, date);

  const [appointments] = await pool.execute(
    `SELECT
       TIME_FORMAT(start_at, '%H:%i:%s') AS start_time,
       TIME_FORMAT(end_at, '%H:%i:%s') AS end_time
     FROM appointments
     WHERE doctor_id = ?
       AND start_at >= CONCAT(?, ' 00:00:00')
       AND start_at < DATE_ADD(CONCAT(?, ' 00:00:00'), INTERVAL 1 DAY)
       AND status IN (?, ?)`,
    [doctor, date, date, ...ACTIVE_STATUSES]
  );

  const now = getClinicCurrentDateTime();
  const slots = [];
  let effectiveDuration = APPOINTMENT_DURATION;
  let generatedCount = 0;
  let occupiedCount = 0;
  let blockedCount = 0;
  let pastSkippedCount = 0;

  for (const session of sessions) {
    const sessionStart = toMinutes(session.start_time);
    const sessionEnd = toMinutes(session.end_time);
    const step = Number(session.slot_duration_minutes) || APPOINTMENT_DURATION;
    effectiveDuration = step;
    const blocked = session.blocked_slots instanceof Set ? session.blocked_slots : new Set();

    for (
      let start = sessionStart;
      start + step <= sessionEnd;
      start += step
    ) {
      generatedCount++;
      const end = start + step;
      const startTime = formatTimeFromMinutes(start);
      const endTime = formatTimeFromMinutes(end);

      if (blocked.has(startTime.slice(0, 5))) {
        blockedCount++;
        continue;
      }

      if (
        date < now.date ||
        (date === now.date && startTime <= now.time)
      ) {
        pastSkippedCount++;
        continue;
      }

      const overlaps = appointments.some(
        (appointment) =>
          startTime < appointment.end_time &&
          endTime > appointment.start_time
      );

      if (overlaps) {
        occupiedCount++;
        continue;
      }

      slots.push({ startTime, endTime });
    }
  }

  let zeroSlotReason = null;
  if (slots.length === 0) {
    if (sessions.length === 0) zeroSlotReason = "no_schedule_for_date";
    else if (generatedCount === 0) zeroSlotReason = "duration_exceeds_session";
    else if (pastSkippedCount === generatedCount) zeroSlotReason = "all_slots_in_past";
    else if (occupiedCount + blockedCount + pastSkippedCount >= generatedCount) zeroSlotReason = "all_slots_booked_or_blocked";
    else zeroSlotReason = "no_bookable_slots";
  }

  console.log(
    JSON.stringify({
      event: "availability_evaluated",
      doctorId: doctor,
      date,
      timezone: CLINIC_TIME_ZONE,
      scheduleRuleCount: sessions.length,
      slotDurationMinutes: effectiveDuration,
      generatedCount,
      occupiedCount,
      blockedCount,
      pastSkippedCount,
      availableCount: slots.length,
      zeroSlotReason,
    })
  );

  return {
    doctor: doctorRecord,
    date,
    timezone: CLINIC_TIME_ZONE,
    appointmentDurationMinutes: effectiveDuration,
    totalSlots: slots.length,
    slots,
    meta: {
      scheduleRuleCount: sessions.length,
      generatedCount,
      occupiedCount,
      blockedCount,
      pastSkippedCount,
      availableCount: slots.length,
      zeroSlotReason,
    },
  };
}

async function bookAppointment({
  patientId,
  doctorId,
  date,
  startTime,
  bookingSource = "voice",
  reasonForVisit = null,
  contactPhone = null,
  callerPhone = null,
}) {
  const patient = Number(patientId);
  const doctor = Number(doctorId);

  if (
    !Number.isSafeInteger(patient) ||
    patient <= 0 ||
    !Number.isSafeInteger(doctor) ||
    doctor <= 0
  ) {
    throw createServiceError(
      400,
      "Valid patientId and doctorId are required",
      "INVALID_IDS"
    );
  }

  if (!isValidDate(date)) {
    throw createServiceError(
      400,
      "Valid date is required in YYYY-MM-DD format",
      "INVALID_DATE"
    );
  }

  if (!isValidAppointmentDuration()) {
    throw createServiceError(
      500,
      "Invalid appointment duration configuration",
      "INVALID_DURATION"
    );
  }

  const time = validateAppointmentTime(startTime);
  if (!time.valid || time.endTime <= time.normalizedTime) {
    throw createServiceError(400, time.message || "Invalid appointment time range", "INVALID_TIME");
  }

  if (isInPast(date, time.normalizedTime)) {
    throw createServiceError(
      409,
      "Cannot book an appointment in the past",
      "PAST_TIME"
    );
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [patients] = await connection.execute(
      `SELECT id, name, phone
       FROM patients
       WHERE id = ?`,
      [patient]
    );

    if (patients.length === 0) {
      throw createServiceError(404, "Patient not found", "PATIENT_NOT_FOUND");
    }

    const doctorRecord = await getActiveDoctor(connection, doctor);
    if (!doctorRecord) {
      throw createServiceError(
        404,
        "Doctor not found or inactive",
        "DOCTOR_NOT_FOUND"
      );
    }

    // Acquire the doctor/date lock before checking or inserting appointments.
    await acquireDoctorDateLocks(connection, [{ doctorId: doctor, date }]);

    const sessions = await getDoctorSessions(connection, doctor, date);
    const effectiveDuration = resolveDurationForStartTime(sessions, time.startMinutes);
    const effectiveTime = validateAppointmentTime(startTime, effectiveDuration);
    if (
      !effectiveTime.valid ||
      !isWithinWorkingSession(
        sessions,
        effectiveTime.startMinutes,
        effectiveTime.endMinutes
      )
    ) {
      throw createServiceError(
        409,
        "Selected time is outside doctor's working hours or does not match the appointment interval",
        "OUTSIDE_HOURS"
      );
    }

    const conflicts = await findAppointmentConflicts(connection, {
      doctorId: doctor,
      date,
      startTime: effectiveTime.normalizedTime,
      endTime: effectiveTime.endTime,
    });

    if (conflicts.length > 0) {
      throw createServiceError(
        409,
        "This appointment slot is already booked",
        "SLOT_CONFLICT"
      );
    }

    const source = bookingSource === "web" ? "web" : "voice";
    const normalizedReason =
      typeof reasonForVisit === "string" && reasonForVisit.trim()
        ? reasonForVisit.trim().slice(0, 500)
        : null;
    const normalizedContactPhone =
      typeof contactPhone === "string" && contactPhone.trim()
        ? contactPhone.trim().slice(0, 20)
        : patients[0]?.phone || null;
    const normalizedCallerPhone =
      typeof callerPhone === "string" && callerPhone.trim()
        ? callerPhone.trim().slice(0, 20)
        : null;
    const { result, bookingCode } = await insertAppointmentWithUniqueBookingCode(
      connection,
      `INSERT INTO appointments
         (booking_code, patient_id, doctor_id, start_at, end_at, status, booking_source, reason_for_visit, contact_phone, caller_phone)
       VALUES (?, ?, ?, ?, ?, 'booked', ?, ?, ?, ?)`,
      (code) => [
        code,
        patient,
        doctor,
        `${date} ${effectiveTime.normalizedTime}`,
        `${date} ${effectiveTime.endTime}`,
        source,
        normalizedReason,
        normalizedContactPhone,
        normalizedCallerPhone,
      ]
    );

    const notificationId = await notificationService.enqueueAppointmentNotification(
      connection,
      {
        appointmentId: result.insertId,
        patientId: patient,
        notificationType: notificationService.NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
        recipientPhone: patients[0].phone,
        bookingCode,
        messageBody: notificationService.buildBookingConfirmationSms({
          bookingCode,
          doctorName: doctorRecord.name,
          date,
          startTime: effectiveTime.normalizedTime,
        }),
        idempotencyKey: notificationService.buildIdempotencyKey({
          notificationType: notificationService.NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
          appointmentId: result.insertId,
          bookingCode,
        }),
      }
    );

    await connection.commit();
    transactionStarted = false;
    notificationService.triggerAsyncNotificationDispatch(notificationId);

    return {
      id: result.insertId,
      bookingCode,
      notificationId,
      patient: patients[0],
      doctor: doctorRecord,
      date,
      startTime: effectiveTime.normalizedTime,
      endTime: effectiveTime.endTime,
      appointmentDurationMinutes: effectiveTime.durationMinutes,
      status: "booked",
      reasonForVisit: normalizedReason,
    };
  } catch (error) {
    try {
      await rollbackIfNeeded(connection, transactionStarted);
    } catch (rollbackError) {
      console.error("Booking rollback error:", rollbackError);
    }
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function rescheduleAppointment({
  appointmentId,
  doctorId,
  date,
  startTime,
  expectedPatientId,
}) {
  const apptId = Number(appointmentId);
  if (!Number.isSafeInteger(apptId) || apptId <= 0) {
    throw createServiceError(400, "Valid appointment ID is required", "INVALID_APPT");
  }

  if (
    expectedPatientId !== undefined &&
    (!Number.isSafeInteger(Number(expectedPatientId)) || Number(expectedPatientId) <= 0)
  ) {
    throw createServiceError(400, "Valid expectedPatientId is required", "INVALID_PATIENT");
  }

  if (
    doctorId !== undefined &&
    (!Number.isSafeInteger(Number(doctorId)) || Number(doctorId) <= 0)
  ) {
    throw createServiceError(400, "Invalid doctor ID", "INVALID_DOCTOR");
  }

  if (!isValidDate(date)) {
    throw createServiceError(
      400,
      "Valid date is required in YYYY-MM-DD format",
      "INVALID_DATE"
    );
  }

  if (!isValidAppointmentDuration()) {
    throw createServiceError(
      500,
      "Invalid appointment duration configuration",
      "INVALID_DURATION"
    );
  }

  const time = validateAppointmentTime(startTime);
  if (!time.valid || time.endTime <= time.normalizedTime) {
    throw createServiceError(400, time.message || "Invalid appointment time range", "INVALID_TIME");
  }

  if (isInPast(date, time.normalizedTime)) {
    throw createServiceError(
      409,
      "Cannot reschedule to a past time",
      "PAST_TIME"
    );
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [initialRows] = await connection.execute(
      `SELECT
         id,
         patient_id,
         doctor_id,
         DATE_FORMAT(start_at, '%Y-%m-%d') AS current_date_only
       FROM appointments
       WHERE id = ?`,
      [apptId]
    );

    if (initialRows.length === 0) {
      throw createServiceError(404, "Appointment not found", "NOT_FOUND");
    }

    const initial = initialRows[0];
    if (
      expectedPatientId !== undefined &&
      Number(initial.patient_id) !== Number(expectedPatientId)
    ) {
      throw createServiceError(
        403,
        "Appointment does not belong to verified patient",
        "FORBIDDEN"
      );
    }

    const targetDoctorId =
      doctorId !== undefined ? Number(doctorId) : Number(initial.doctor_id);

    await acquireDoctorDateLocks(connection, [
      { doctorId: Number(initial.doctor_id), date: initial.current_date_only },
      { doctorId: targetDoctorId, date },
    ]);

    const [lockedRows] = await connection.execute(
      `SELECT
         id,
         booking_code,
         patient_id,
         doctor_id,
         status,
         start_at,
         end_at,
         DATE_FORMAT(start_at, '%Y-%m-%d') AS current_date_only,
         TIME_FORMAT(start_at, '%H:%i:%s') AS current_start_time
       FROM appointments
       WHERE id = ?
       FOR UPDATE`,
      [apptId]
    );

    const appointment = lockedRows[0];
    if (!appointment) {
      throw createServiceError(404, "Appointment not found", "NOT_FOUND");
    }

    if (
      expectedPatientId !== undefined &&
      Number(appointment.patient_id) !== Number(expectedPatientId)
    ) {
      throw createServiceError(
        403,
        "Appointment does not belong to verified patient",
        "FORBIDDEN"
      );
    }

    if (!ACTIVE_STATUSES.includes(appointment.status)) {
      throw createServiceError(
        409,
        `Cannot reschedule an appointment with status '${appointment.status}'`,
        "INVALID_STATUS"
      );
    }

    const doctorRecord = await getActiveDoctor(connection, targetDoctorId);
    if (!doctorRecord) {
      throw createServiceError(
        404,
        "Doctor not found or inactive",
        "DOCTOR_NOT_FOUND"
      );
    }

    const sessions = await getDoctorSessions(connection, targetDoctorId, date);
    const effectiveDuration = resolveDurationForStartTime(sessions, time.startMinutes);
    const effectiveTime = validateAppointmentTime(startTime, effectiveDuration);
    if (
      !effectiveTime.valid ||
      !isWithinWorkingSession(
        sessions,
        effectiveTime.startMinutes,
        effectiveTime.endMinutes
      )
    ) {
      throw createServiceError(
        409,
        "Selected time is outside doctor's working hours or does not match the appointment interval",
        "OUTSIDE_HOURS"
      );
    }

    const conflicts = await findAppointmentConflicts(connection, {
      doctorId: targetDoctorId,
      date,
      startTime: effectiveTime.normalizedTime,
      endTime: effectiveTime.endTime,
      excludeAppointmentId: apptId,
    });

    if (conflicts.length > 0) {
      throw createServiceError(
        409,
        "Selected new slot is already booked",
        "SLOT_CONFLICT"
      );
    }

    await connection.execute(
      `UPDATE appointments
       SET doctor_id = ?,
           start_at = ?,
           end_at = ?,
           status = 'booked'
       WHERE id = ?`,
      [
        targetDoctorId,
        `${date} ${effectiveTime.normalizedTime}`,
        `${date} ${effectiveTime.endTime}`,
        apptId,
      ]
    );

    const [auditMeta] = await connection.execute(
      `SELECT booking_code, start_at, end_at
       FROM appointments
       WHERE id = ?`,
      [apptId]
    );
    const apptBookingCode = appointment.booking_code || auditMeta[0]?.booking_code || null;
    if (apptBookingCode && appointment.start_at && appointment.end_at) {
      await connection.execute(
        `INSERT INTO appointment_reschedule_history
           (appointment_id, patient_id, booking_code, previous_doctor_id, new_doctor_id,
            previous_start_at, previous_end_at, new_start_at, new_end_at, reschedule_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'voice')`,
        [
          apptId,
          appointment.patient_id,
          apptBookingCode,
          appointment.doctor_id,
          targetDoctorId,
          appointment.start_at,
          appointment.end_at,
          `${date} ${effectiveTime.normalizedTime}`,
          `${date} ${effectiveTime.endTime}`,
        ]
      );
    }

    let notificationId = null;
    if (apptBookingCode) {
      const [ptRows] = await connection.execute(
        `SELECT phone FROM patients WHERE id = ? LIMIT 1`,
        [appointment.patient_id]
      );
      const patientPhone = ptRows[0]?.phone || null;
      const oldStartStr = appointment.start_at instanceof Date
        ? appointment.start_at.toISOString().slice(0, 19).replace("T", " ")
        : String(appointment.start_at || "");
      const oldDate = oldStartStr.slice(0, 10);
      const oldTime = oldStartStr.slice(11, 19);

      if (patientPhone) {
        notificationId = await notificationService.enqueueAppointmentNotification(
          connection,
          {
            appointmentId: apptId,
            patientId: appointment.patient_id,
            notificationType: notificationService.NOTIFICATION_TYPES.RESCHEDULE_CONFIRMATION,
            recipientPhone: patientPhone,
            bookingCode: apptBookingCode,
            messageBody: notificationService.buildRescheduleConfirmationSms({
              bookingCode: apptBookingCode,
              oldDate,
              oldTime,
              newDate: date,
              newTime: effectiveTime.normalizedTime,
              doctorName: doctorRecord.name,
            }),
            idempotencyKey: notificationService.buildIdempotencyKey({
              notificationType: notificationService.NOTIFICATION_TYPES.RESCHEDULE_CONFIRMATION,
              appointmentId: apptId,
              bookingCode: apptBookingCode,
              version: `${date}_${effectiveTime.normalizedTime}_${targetDoctorId}`,
            }),
          }
        );
      }
    }

    await connection.commit();
    transactionStarted = false;
    notificationService.triggerAsyncNotificationDispatch(notificationId);

    return {
      id: apptId,
      bookingCode: apptBookingCode,
      notificationId,
      patientId: appointment.patient_id,
      doctor: doctorRecord,
      date,
      startTime: effectiveTime.normalizedTime,
      endTime: effectiveTime.endTime,
      appointmentDurationMinutes: effectiveTime.durationMinutes,
      status: "booked",
    };
  } catch (error) {
    try {
      await rollbackIfNeeded(connection, transactionStarted);
    } catch (rollbackError) {
      console.error("Reschedule rollback error:", rollbackError);
    }
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function cancelAppointment({
  appointmentId,
  expectedPatientId,
  cancellationReason = null,
  cancellationSource = "voice",
}) {
  const apptId = Number(appointmentId);
  if (!Number.isSafeInteger(apptId) || apptId <= 0) {
    throw createServiceError(400, "Valid appointment ID is required", "INVALID_APPT");
  }

  if (
    expectedPatientId !== undefined &&
    (!Number.isSafeInteger(Number(expectedPatientId)) || Number(expectedPatientId) <= 0)
  ) {
    throw createServiceError(400, "Valid expectedPatientId is required", "INVALID_PATIENT");
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    if (
      expectedPatientId !== undefined &&
      (!Number.isSafeInteger(Number(expectedPatientId)) || Number(expectedPatientId) <= 0)
    ) {
      throw createServiceError(400, "Valid expectedPatientId is required", "INVALID_PATIENT");
    }

    const [initialRows] = await connection.execute(
      `SELECT
         id,
         patient_id,
         doctor_id,
         DATE_FORMAT(start_at, '%Y-%m-%d') AS appointment_date
       FROM appointments
       WHERE id = ?`,
      [apptId]
    );

    if (initialRows.length === 0) {
      throw createServiceError(404, "Appointment not found", "NOT_FOUND");
    }

    const initial = initialRows[0];
    if (
      expectedPatientId !== undefined &&
      Number(initial.patient_id) !== Number(expectedPatientId)
    ) {
      throw createServiceError(
        403,
        "Appointment does not belong to verified patient",
        "FORBIDDEN"
      );
    }

    await acquireDoctorDateLocks(connection, [
      {
        doctorId: Number(initial.doctor_id),
        date: initial.appointment_date,
      },
    ]);

    const [rows] = await connection.execute(
      `SELECT id, booking_code, patient_id, doctor_id, status
       FROM appointments
       WHERE id = ?
       FOR UPDATE`,
      [apptId]
    );

    const appointment = rows[0];
    if (!appointment) {
      throw createServiceError(404, "Appointment not found", "NOT_FOUND");
    }

    if (
      expectedPatientId !== undefined &&
      Number(appointment.patient_id) !== Number(expectedPatientId)
    ) {
      throw createServiceError(
        403,
        "Appointment does not belong to verified patient",
        "FORBIDDEN"
      );
    }

    if (!ACTIVE_STATUSES.includes(appointment.status)) {
      throw createServiceError(
        409,
        `Cannot cancel an appointment with status '${appointment.status}'`,
        "INVALID_STATUS"
      );
    }

    await connection.execute(
      `UPDATE appointments
       SET status = 'cancelled'
       WHERE id = ?`,
      [apptId]
    );

    const normalizedReason =
      typeof cancellationReason === "string" && cancellationReason.trim()
        ? cancellationReason.trim().slice(0, 500)
        : null;
    await connection.execute(
      `INSERT IGNORE INTO appointment_cancellations
         (appointment_id, patient_id, booking_code, cancellation_reason, cancellation_source)
       VALUES (?, ?, ?, ?, ?)`,
      [
        apptId,
        appointment.patient_id,
        appointment.booking_code,
        normalizedReason,
        cancellationSource || "voice",
      ]
    );

    let notificationId = null;
    if (appointment.booking_code) {
      const [metaRows] = await connection.execute(
        `SELECT p.phone AS patient_phone, d.name AS doctor_name
         FROM appointments a
         INNER JOIN patients p ON p.id = a.patient_id
         INNER JOIN doctors d ON d.id = a.doctor_id
         WHERE a.id = ?
         LIMIT 1`,
        [apptId]
      );
      const patientPhone = metaRows[0]?.patient_phone || null;
      const doctorName = metaRows[0]?.doctor_name || "";
      const startStr = appointment.start_at instanceof Date
        ? appointment.start_at.toISOString().slice(0, 19).replace("T", " ")
        : String(appointment.start_at || "");
      const cancelDate = startStr.slice(0, 10);
      const cancelTime = startStr.slice(11, 19);

      if (patientPhone) {
        notificationId = await notificationService.enqueueAppointmentNotification(
          connection,
          {
            appointmentId: apptId,
            patientId: appointment.patient_id,
            notificationType: notificationService.NOTIFICATION_TYPES.CANCELLATION_CONFIRMATION,
            recipientPhone: patientPhone,
            bookingCode: appointment.booking_code,
            messageBody: notificationService.buildCancellationConfirmationSms({
              bookingCode: appointment.booking_code,
              doctorName,
              date: cancelDate,
              startTime: cancelTime,
            }),
            idempotencyKey: notificationService.buildIdempotencyKey({
              notificationType: notificationService.NOTIFICATION_TYPES.CANCELLATION_CONFIRMATION,
              appointmentId: apptId,
              bookingCode: appointment.booking_code,
            }),
          }
        );
      }
    }

    await connection.commit();
    transactionStarted = false;
    notificationService.triggerAsyncNotificationDispatch(notificationId);

    return {
      id: apptId,
      bookingCode: appointment.booking_code,
      notificationId,
      patientId: appointment.patient_id,
      doctorId: appointment.doctor_id,
      status: "cancelled",
      cancellationReason: normalizedReason,
    };
  } catch (error) {
    try {
      await rollbackIfNeeded(connection, transactionStarted);
    } catch (rollbackError) {
      console.error("Cancel rollback error:", rollbackError);
    }
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function getPatientUpcomingAppointments(patientId) {
  const id = Number(patientId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw createServiceError(400, "Valid patientId is required", "INVALID_PATIENT");
  }

  const now = getClinicCurrentDateTime();

  const [rows] = await pool.execute(
    `SELECT
       a.id,
       a.doctor_id,
       d.name AS doctor_name,
       d.specialization,
       DATE_FORMAT(a.start_at, '%Y-%m-%d') AS date,
       TIME_FORMAT(a.start_at, '%H:%i:%s') AS startTime,
       TIME_FORMAT(a.end_at, '%H:%i:%s') AS endTime,
       a.status
     FROM appointments a
     JOIN doctors d ON d.id = a.doctor_id
     WHERE a.patient_id = ?
       AND a.status IN (?, ?)
       AND a.start_at >= ?
     ORDER BY a.start_at ASC`,
    [id, ...ACTIVE_STATUSES, `${now.date} ${now.time}`]
  );

  return rows;
}

async function findNextAvailableDate({
  doctorId,
  fromDate,
  maxDaysToCheck = 14,
}) {
  const start = isValidDate(fromDate)
    ? fromDate
    : getClinicCurrentDateTime().date;

  const base = new Date(`${start}T00:00:00.000Z`);

  for (let offset = 1; offset <= maxDaysToCheck; offset++) {
    const dt = new Date(base);
    dt.setUTCDate(dt.getUTCDate() + offset);
    const candidateDate = dt.toISOString().slice(0, 10);

    const result = await getAvailableSlots({
      doctorId,
      date: candidateDate,
    });

    if (result.slots && result.slots.length > 0) {
      return {
        date: candidateDate,
        slots: result.slots,
      };
    }
  }

  return null;
}

async function persistProfileAndBookAppointment({
  providerCallId,
  patientName,
  age,
  registeredPhone,
  callerPhone = null,
  phoneMode,
  doctorId,
  date,
  startTime,
  reasonForVisit,
}) {
  if (typeof providerCallId !== "string" || !providerCallId.trim()) {
    throw createServiceError(400, "Valid providerCallId is required", "INVALID_CALL");
  }

  const trimmedName =
    typeof patientName === "string"
      ? patientName.trim().replace(/\s+/g, " ")
      : "";
  if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 150) {
    throw createServiceError(400, "Valid patient name is required", "INVALID_NAME");
  }

  const parsedAge = Number(age);
  if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
    throw createServiceError(400, "Valid patient age is required", "INVALID_AGE");
  }

  const phoneDigits = String(registeredPhone || "").replace(/\D/g, "");
  const normalizedPhone = /^[6-9]\d{9}$/.test(phoneDigits)
    ? phoneDigits
    : /^91[6-9]\d{9}$/.test(phoneDigits)
      ? phoneDigits.slice(2)
      : /^0[6-9]\d{9}$/.test(phoneDigits)
        ? phoneDigits.slice(1)
        : null;

  if (!normalizedPhone) {
    throw createServiceError(400, "Valid 10-digit Indian phone is required", "INVALID_PHONE");
  }

  const doctor = Number(doctorId);
  if (!Number.isSafeInteger(doctor) || doctor <= 0) {
    throw createServiceError(400, "Valid doctorId is required", "INVALID_DOCTOR");
  }

  if (!isValidDate(date)) {
    throw createServiceError(400, "Valid date is required", "INVALID_DATE");
  }

  if (!isValidAppointmentDuration()) {
    throw createServiceError(500, "Invalid appointment duration", "INVALID_DURATION");
  }

  const time = validateAppointmentTime(startTime);
  if (!time.valid || time.endTime <= time.normalizedTime) {
    throw createServiceError(400, time.message || "Invalid appointment time range", "INVALID_TIME");
  }

  if (isInPast(date, time.normalizedTime)) {
    throw createServiceError(409, "Cannot book an appointment in the past", "PAST_TIME");
  }

  const normalizedReason =
    typeof reasonForVisit === "string" && reasonForVisit.trim()
      ? reasonForVisit.trim().slice(0, 500)
      : null;

  let connection;
  let transactionStarted = false;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [sessionRows] = await connection.execute(
      `SELECT id, caller_phone, call_status
       FROM call_sessions
       WHERE provider_call_id = ?
         AND call_status = 'active'
       LIMIT 1
       FOR UPDATE`,
      [providerCallId.trim()]
    );

    const session = sessionRows[0];
    if (!session) {
      throw createServiceError(404, "Active call session not found", "SESSION_NOT_FOUND");
    }

    const doctorRecord = await getActiveDoctor(connection, doctor);
    if (!doctorRecord) {
      throw createServiceError(404, "Doctor not found or inactive", "DOCTOR_NOT_FOUND");
    }

    // Find or create/update patient by registered phone (never create duplicate phone rows)
    const [existingPatients] = await connection.execute(
      `SELECT id, name, phone, age
       FROM patients
       WHERE phone = ?
       LIMIT 1
       FOR UPDATE`,
      [normalizedPhone]
    );

    let patientId;
    if (existingPatients.length > 0) {
      patientId = existingPatients[0].id;
      await connection.execute(
        `UPDATE patients
         SET name = ?,
             age = COALESCE(?, age)
         WHERE id = ?`,
        [trimmedName, parsedAge, patientId]
      );
    } else {
      try {
        const [insertedPatient] = await connection.execute(
          `INSERT INTO patients (name, phone, age)
           VALUES (?, ?, ?)`,
          [trimmedName, normalizedPhone, parsedAge]
        );
        patientId = insertedPatient.insertId;
      } catch (insertErr) {
        if (insertErr && insertErr.code === "ER_DUP_ENTRY") {
          const [dupRows] = await connection.execute(
            `SELECT id FROM patients WHERE phone = ? LIMIT 1 FOR UPDATE`,
            [normalizedPhone]
          );
          if (dupRows.length === 0) throw insertErr;
          patientId = dupRows[0].id;
          await connection.execute(
            `UPDATE patients SET name = ?, age = COALESCE(?, age) WHERE id = ?`,
            [trimmedName, parsedAge, patientId]
          );
        } else {
          throw insertErr;
        }
      }
    }

    const mode = phoneMode === "existing" ? "existing" : "new";
    const method =
      mode === "existing"
        ? "caller_number_and_name"
        : "alternate_number_and_name";

    await connection.execute(
      `UPDATE call_sessions
       SET patient_id = ?,
           verification_status = 'verified',
           verification_method = ?,
           phone_mode = ?,
           collected_name = ?,
           collected_age = ?,
           registered_phone = ?,
           health_issue = ?,
           conversation_state = 'BOOKING_SUCCESS'
       WHERE id = ?`,
      [
        patientId,
        method,
        mode,
        trimmedName,
        parsedAge,
        normalizedPhone,
        normalizedReason,
        session.id,
      ]
    );

    await acquireDoctorDateLocks(connection, [{ doctorId: doctor, date }]);

    const sessions = await getDoctorSessions(connection, doctor, date);
    const effectiveDuration = resolveDurationForStartTime(sessions, time.startMinutes);
    const effectiveTime = validateAppointmentTime(startTime, effectiveDuration);
    if (!effectiveTime.valid || !isWithinWorkingSession(sessions, effectiveTime.startMinutes, effectiveTime.endMinutes)) {
      throw createServiceError(
        409,
        "Selected time is outside doctor's working hours",
        "OUTSIDE_HOURS"
      );
    }

    const conflicts = await findAppointmentConflicts(connection, {
      doctorId: doctor,
      date,
      startTime: effectiveTime.normalizedTime,
      endTime: effectiveTime.endTime,
    });

    if (conflicts.length > 0) {
      throw createServiceError(
        409,
        "This appointment slot is already booked",
        "SLOT_CONFLICT"
      );
    }

    const normalizedCallerPhone =
      (typeof callerPhone === "string" && callerPhone.trim()
        ? callerPhone.trim().slice(0, 20)
        : null) || session.caller_phone || null;
    const { result: apptResult, bookingCode } = await insertAppointmentWithUniqueBookingCode(
      connection,
      `INSERT INTO appointments
         (booking_code, patient_id, doctor_id, start_at, end_at, status, booking_source, reason_for_visit, contact_phone, caller_phone)
       VALUES (?, ?, ?, ?, ?, 'booked', 'voice', ?, ?, ?)`,
      (code) => [
        code,
        patientId,
        doctor,
        `${date} ${effectiveTime.normalizedTime}`,
        `${date} ${effectiveTime.endTime}`,
        normalizedReason,
        normalizedPhone,
        normalizedCallerPhone,
      ]
    );

    const notificationId = await notificationService.enqueueAppointmentNotification(
      connection,
      {
        appointmentId: apptResult.insertId,
        patientId,
        notificationType: notificationService.NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
        recipientPhone: normalizedPhone,
        bookingCode,
        messageBody: notificationService.buildBookingConfirmationSms({
          bookingCode,
          doctorName: doctorRecord.name,
          date,
          startTime: effectiveTime.normalizedTime,
        }),
        idempotencyKey: notificationService.buildIdempotencyKey({
          notificationType: notificationService.NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
          appointmentId: apptResult.insertId,
          bookingCode,
        }),
      }
    );

    await connection.commit();
    transactionStarted = false;
    notificationService.triggerAsyncNotificationDispatch(notificationId);

    return {
      id: apptResult.insertId,
      bookingCode,
      notificationId,
      patient: {
        id: patientId,
        name: trimmedName,
        phone: normalizedPhone,
        age: parsedAge,
      },
      doctor: doctorRecord,
      date,
      startTime: effectiveTime.normalizedTime,
      endTime: effectiveTime.endTime,
      appointmentDurationMinutes: effectiveTime.durationMinutes,
      status: "booked",
      reasonForVisit: normalizedReason,
    };
  } catch (error) {
    try {
      await rollbackIfNeeded(connection, transactionStarted);
    } catch (rollbackError) {
      console.error("Atomic booking rollback error:", rollbackError);
    }
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

async function getAppointmentByBookingCode(rawCode) {
  const code = normalizeBookingCode(rawCode);
  if (!code) return null;

  const [rows] = await pool.query(
    `SELECT
       a.id,
       a.booking_code,
       a.patient_id,
       a.doctor_id,
       a.status,
       DATE_FORMAT(a.start_at, '%Y-%m-%d') AS date,
       DATE_FORMAT(a.start_at, '%H:%i:%s') AS startTime,
       DATE_FORMAT(a.end_at, '%H:%i:%s') AS endTime,
       d.name AS doctor_name,
       p.name AS patient_name,
       p.phone AS patient_phone
     FROM appointments a
     JOIN doctors d ON d.id = a.doctor_id
     JOIN patients p ON p.id = a.patient_id
     WHERE a.booking_code = ?
     LIMIT 1`,
    [code]
  );

  return rows[0] || null;
}

async function saveCancellationReason({ appointmentId, patientId, reason }) {
  const apptId = Number(appointmentId);
  const patId = Number(patientId);
  if (!Number.isSafeInteger(apptId) || apptId <= 0 || !Number.isSafeInteger(patId) || patId <= 0) {
    return false;
  }
  const normalizedReason =
    typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null;
  await pool.execute(
    `UPDATE appointment_cancellations
     SET cancellation_reason = ?
     WHERE appointment_id = ? AND patient_id = ?`,
    [normalizedReason, apptId, patId]
  );
  return true;
}

module.exports = {
  generateBookingCode,
  normalizeBookingCode,
  getAppointmentByBookingCode,
  saveCancellationReason,
  APPOINTMENT_DURATION,
  ACTIVE_STATUSES,
  CLINIC_TIME_ZONE,
  isValidDate,
  isValidTime,
  normalizeTime,
  getDayOfWeek,
  toMinutes,
  formatTimeFromMinutes,
  getClinicCurrentDateTime,
  isValidAppointmentDuration,
  isInPast,
  acquireDoctorDateLocks,
  validateAppointmentTime,
  getDoctorSessions,
  isWithinWorkingSession,
  findAppointmentConflicts,
  getActiveDoctor,
  listActiveDoctors,
  getDoctorAvailabilityDays,
  getAvailableSlots,
  findNextAvailableDate,
  bookAppointment,
  persistProfileAndBookAppointment,
  rescheduleAppointment,
  cancelAppointment,
  getPatientUpcomingAppointments,
};
