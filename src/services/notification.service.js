"use strict";

const pool = require("../config/database");
const smsProvider = require("./smsProvider.service");

const NOTIFICATION_TYPES = Object.freeze({
  BOOKING_CONFIRMATION: "booking_confirmation",
  RESCHEDULE_CONFIRMATION: "reschedule_confirmation",
  CANCELLATION_CONFIRMATION: "cancellation_confirmation",
});

const DELIVERY_STATUSES = Object.freeze({
  PENDING: "pending",
  PROCESSING: "processing",
  SUBMITTED: "submitted",
  DELIVERED: "delivered",
  FAILED: "failed",
});

// Monotonic ranking so duplicate or out-of-order callbacks never downgrade terminal states.
const STATUS_RANK = Object.freeze({
  pending: 1,
  processing: 2,
  failed: 2,
  submitted: 3,
  delivered: 4,
});

const MAX_AUTO_ATTEMPTS = 3;
const RETRY_BACKOFF_SECONDS = [30, 120, 600];

function formatDateForSms(ymd) {
  const s = String(ymd || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function formatTimeForSms(hhmmss) {
  if (!hhmmss) return "";
  const [hStr, mStr] = String(hhmmss).split(":");
  let h = Number(hStr);
  const m = Number(mStr || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return String(hhmmss);
  const suffix = h >= 12 ? "PM" : "AM";
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatDoctorDisplay(name) {
  const clean = String(name || "").replace(/^dr\.?\s*/i, "").trim();
  return clean ? `Dr. ${clean}` : "Doctor";
}

function buildBookingConfirmationSms({ bookingCode, doctorName, date, startTime }) {
  return [
    "Happy Morning Clinic: Your appointment has been successfully booked.",
    "",
    `Booking Reference: ${bookingCode}`,
    `Doctor: ${formatDoctorDisplay(doctorName)}`,
    `Date: ${formatDateForSms(date)}`,
    `Time: ${formatTimeForSms(startTime)}`,
    "",
    "Keep this booking reference safe. Do not share it with anyone. It is required for future appointment rescheduling or cancellation.",
    "",
    "Thank you for choosing Happy Morning Clinic.",
  ].join("\n");
}

function buildRescheduleConfirmationSms({
  bookingCode,
  oldDate,
  oldTime,
  newDate,
  newTime,
  doctorName,
}) {
  return [
    "Happy Morning Clinic: Your appointment has been successfully rescheduled.",
    "",
    `Booking Reference: ${bookingCode}`,
    `Previous Appointment: ${formatDateForSms(oldDate)} at ${formatTimeForSms(oldTime)}`,
    `New Appointment: ${formatDateForSms(newDate)} at ${formatTimeForSms(newTime)}`,
    `Doctor: ${formatDoctorDisplay(doctorName)}`,
    "",
    "Please keep your booking reference safe.",
  ].join("\n");
}

function buildCancellationConfirmationSms({ bookingCode, doctorName, date, startTime }) {
  return [
    "Happy Morning Clinic: Your appointment has been successfully cancelled.",
    "",
    `Booking Reference: ${bookingCode}`,
    `Doctor: ${formatDoctorDisplay(doctorName)}`,
    `Cancelled Appointment: ${formatDateForSms(date)} at ${formatTimeForSms(startTime)}`,
    "",
    "If you need another appointment, please contact Happy Morning Clinic.",
  ].join("\n");
}

function buildIdempotencyKey({ notificationType, appointmentId, bookingCode, version = "v1" }) {
  return `${notificationType}:${appointmentId}:${bookingCode}:${version}`.slice(0, 120);
}

/**
 * Inserts a pending SMS notification record INSIDE an active MySQL transaction.
 * Never calls an external SMS API while the transaction is open.
 */
async function enqueueAppointmentNotification(
  connection,
  {
    appointmentId,
    patientId,
    notificationType,
    recipientPhone,
    bookingCode,
    messageBody,
    idempotencyKey,
  }
) {
  if (!connection || typeof connection.execute !== "function") {
    throw new Error("A valid MySQL transaction connection is required");
  }
  const templateId = smsProvider.getTemplateIdForType(notificationType);
  const key =
    idempotencyKey ||
    buildIdempotencyKey({
      notificationType,
      appointmentId,
      bookingCode,
      version: String(Date.now()),
    });

  const [result] = await connection.execute(
    `INSERT IGNORE INTO appointment_notifications
       (appointment_id, patient_id, notification_type, recipient_phone, booking_code,
        message_body, template_id, idempotency_key, provider, delivery_status, attempt_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0)`,
    [
      appointmentId,
      patientId,
      notificationType,
      String(recipientPhone || "").trim().slice(0, 20),
      String(bookingCode || "").trim().slice(0, 6),
      messageBody,
      templateId,
      key,
      smsProvider.getSmsConfig().provider || null,
    ]
  );

  return result.insertId || null;
}

/**
 * Atomically claims and dispatches a single pending/failed notification record.
 * Protects against concurrent workers, duplicate sends, and already-delivered records.
 */
async function processNotificationById(
  notificationId,
  { db = pool, provider = smsProvider, isManualRetry = false } = {}
) {
  const id = Number(notificationId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return { processed: false, reason: "INVALID_ID" };
  }

  // Atomically claim the row so simultaneous workers or retries cannot send twice.
  const claimWhere = isManualRetry
    ? `WHERE id = ? AND delivery_status IN ('pending', 'failed')`
    : `WHERE id = ? AND delivery_status IN ('pending', 'failed')
       AND attempt_count < ?
       AND (next_retry_at IS NULL OR next_retry_at <= NOW())`;
  const claimParams = isManualRetry ? [id] : [id, MAX_AUTO_ATTEMPTS];

  const [claimResult] = await db.execute(
    `UPDATE appointment_notifications
     SET delivery_status = 'processing',
         attempt_count = attempt_count + 1
     ${claimWhere}`,
    claimParams
  );

  if (!claimResult || claimResult.affectedRows !== 1) {
    return { processed: false, reason: "ALREADY_CLAIMED_OR_FINAL" };
  }

  const [[row]] = await db.execute(
    `SELECT * FROM appointment_notifications WHERE id = ?`,
    [id]
  );
  if (!row) {
    return { processed: false, reason: "NOT_FOUND" };
  }

  const sendResult = await provider.sendSms({
    to: row.recipient_phone,
    messageBody: row.message_body,
    notificationType: row.notification_type,
    templateId: row.template_id,
    idempotencyKey: row.idempotency_key,
  });

  if (sendResult.ok) {
    await db.execute(
      `UPDATE appointment_notifications
       SET delivery_status = 'submitted',
           provider = ?,
           provider_message_id = ?,
           sent_at = COALESCE(sent_at, NOW()),
           next_retry_at = NULL,
           last_error = NULL
       WHERE id = ?`,
      [sendResult.provider || row.provider, sendResult.providerMessageId || null, id]
    );
    console.log(
      JSON.stringify({
        event: "sms_notification_submitted",
        notificationId: id,
        appointmentId: row.appointment_id,
        notificationType: row.notification_type,
        recipientMasked: smsProvider.maskPhone(row.recipient_phone),
        provider: sendResult.provider,
        providerMessageId: sendResult.providerMessageId || null,
      })
    );
    return { processed: true, status: "submitted", providerMessageId: sendResult.providerMessageId };
  }

  const attempts = Number(row.attempt_count || 1);
  // Ambiguous timeout outcomes MUST NOT auto-retry blindly to avoid duplicate SMS to the patient.
  const canAutoRetry =
    Boolean(sendResult.retryable) &&
    !sendResult.ambiguous &&
    attempts < MAX_AUTO_ATTEMPTS;

  const backoffSec =
    RETRY_BACKOFF_SECONDS[Math.min(attempts - 1, RETRY_BACKOFF_SECONDS.length - 1)];

  await db.execute(
    `UPDATE appointment_notifications
     SET delivery_status = 'failed',
         provider = ?,
         last_error = ?,
         next_retry_at = ${canAutoRetry ? "DATE_ADD(NOW(), INTERVAL ? SECOND)" : "NULL"}
     WHERE id = ?`,
    canAutoRetry
      ? [sendResult.provider || row.provider, String(sendResult.error || sendResult.code || "Send failed").slice(0, 1000), backoffSec, id]
      : [sendResult.provider || row.provider, String(sendResult.error || sendResult.code || "Send failed").slice(0, 1000), id]
  );

  console.log(
    JSON.stringify({
      event: "sms_notification_failed",
      notificationId: id,
      appointmentId: row.appointment_id,
      notificationType: row.notification_type,
      recipientMasked: smsProvider.maskPhone(row.recipient_phone),
      code: sendResult.code || "SEND_ERROR",
      ambiguous: Boolean(sendResult.ambiguous),
      willAutoRetry: canAutoRetry,
    })
  );

  return {
    processed: true,
    status: "failed",
    code: sendResult.code,
    ambiguous: Boolean(sendResult.ambiguous),
    willAutoRetry: canAutoRetry,
  };
}

async function processPendingNotifications({ limit = 10, db = pool, provider = smsProvider } = {}) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 10, 100));
  const [rows] = await db.execute(
    `SELECT id FROM appointment_notifications
     WHERE delivery_status IN ('pending', 'failed')
       AND attempt_count < ?
       AND (next_retry_at IS NULL OR next_retry_at <= NOW())
     ORDER BY id ASC
     LIMIT ?`,
    [MAX_AUTO_ATTEMPTS, safeLimit]
  );

  const results = [];
  for (const r of rows) {
    results.push(await processNotificationById(r.id, { db, provider }));
  }
  return results;
}

function triggerAsyncNotificationDispatch(notificationId) {
  if (!notificationId) return;
  setImmediate(() => {
    processNotificationById(notificationId).catch((err) => {
      console.error(
        JSON.stringify({
          event: "sms_async_dispatch_error",
          notificationId,
          error: err.message,
        })
      );
    });
  });
}

function mapProviderStatus(rawStatus) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (["delivered", "delivrd", "dlvrd", "success"].includes(s)) return "delivered";
  if (["failed", "undelivered", "undeliv", "rejected", "error", "dnd"].includes(s)) return "failed";
  if (["submitted", "sent", "queued", "accepted"].includes(s)) return "submitted";
  return null;
}

async function handleDeliveryWebhook(
  { providerMessageId, status, deliveredAt = null, errorMessage = null },
  { db = pool } = {}
) {
  const msgId = String(providerMessageId || "").trim();
  const mappedStatus = mapProviderStatus(status);
  if (!msgId || !mappedStatus) {
    return { updated: false, reason: "INVALID_PAYLOAD" };
  }

  const [[row]] = await db.execute(
    `SELECT id, delivery_status FROM appointment_notifications WHERE provider_message_id = ? LIMIT 1`,
    [msgId]
  );
  if (!row) {
    return { updated: false, reason: "NOT_FOUND" };
  }

  const currentRank = STATUS_RANK[row.delivery_status] || 0;
  const nextRank = STATUS_RANK[mappedStatus] || 0;

  // Duplicate or out-of-order callback must never downgrade a delivered notification.
  if (row.delivery_status === "delivered" || nextRank < currentRank || row.delivery_status === mappedStatus) {
    return { updated: false, duplicate: true, currentStatus: row.delivery_status };
  }

  if (mappedStatus === "delivered") {
    await db.execute(
      `UPDATE appointment_notifications
       SET delivery_status = 'delivered',
           delivered_at = COALESCE(delivered_at, ?, NOW()),
           last_error = NULL
       WHERE id = ?`,
      [deliveredAt || null, row.id]
    );
  } else if (mappedStatus === "failed") {
    await db.execute(
      `UPDATE appointment_notifications
       SET delivery_status = 'failed',
           last_error = ?
       WHERE id = ?`,
      [String(errorMessage || "Delivery failed").slice(0, 1000), row.id]
    );
  } else {
    await db.execute(
      `UPDATE appointment_notifications
       SET delivery_status = 'submitted'
       WHERE id = ?`,
      [row.id]
    );
  }

  return { updated: true, notificationId: row.id, status: mappedStatus };
}

function sanitizeNotificationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    appointment_id: row.appointment_id,
    patient_id: row.patient_id,
    notification_type: row.notification_type,
    recipient_phone_masked: smsProvider.maskPhone(row.recipient_phone),
    booking_code: row.booking_code,
    message_body: row.message_body,
    provider: row.provider,
    provider_message_id: row.provider_message_id,
    delivery_status: row.delivery_status,
    attempt_count: row.attempt_count,
    last_error: row.last_error,
    created_at: row.created_at,
    sent_at: row.sent_at,
    delivered_at: row.delivered_at,
    updated_at: row.updated_at,
  };
}

async function listNotifications(
  { page = 1, limit = 20, type = null, status = null, fromDate = null, toDate = null, patientId = null } = {},
  { db = pool } = {}
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Math.min(Number(limit) || 20, 100));
  const offset = (safePage - 1) * safeLimit;

  const where = [];
  const params = [];

  if (type) {
    where.push("notification_type = ?");
    params.push(String(type));
  }
  if (status) {
    where.push("delivery_status = ?");
    params.push(String(status));
  }
  if (fromDate) {
    where.push("created_at >= ?");
    params.push(`${fromDate} 00:00:00`);
  }
  if (toDate) {
    where.push("created_at <= ?");
    params.push(`${toDate} 23:59:59`);
  }
  if (patientId !== null && patientId !== undefined) {
    where.push("patient_id = ?");
    params.push(Number(patientId));
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const [[countRow]] = await db.execute(
    `SELECT COUNT(*) AS total FROM appointment_notifications ${whereSql}`,
    params
  );
  const [rows] = await db.execute(
    `SELECT * FROM appointment_notifications ${whereSql}
     ORDER BY created_at DESC, id DESC
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, offset]
  );

  return {
    items: rows.map(sanitizeNotificationRow),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: Number(countRow?.total || 0),
    },
  };
}

async function getNotificationById(
  id,
  { requestingPatientId = null, isAdmin = false, db = pool } = {}
) {
  const notifId = Number(id);
  if (!Number.isSafeInteger(notifId) || notifId <= 0) return null;

  const [[row]] = await db.execute(
    `SELECT * FROM appointment_notifications WHERE id = ?`,
    [notifId]
  );
  if (!row) return null;

  if (!isAdmin && Number(row.patient_id) !== Number(requestingPatientId)) {
    const err = new Error("Forbidden: cannot access another patient's notification");
    err.statusCode = 403;
    throw err;
  }

  return sanitizeNotificationRow(row);
}

module.exports = {
  NOTIFICATION_TYPES,
  DELIVERY_STATUSES,
  MAX_AUTO_ATTEMPTS,
  formatDateForSms,
  formatTimeForSms,
  buildBookingConfirmationSms,
  buildRescheduleConfirmationSms,
  buildCancellationConfirmationSms,
  buildIdempotencyKey,
  enqueueAppointmentNotification,
  processNotificationById,
  processPendingNotifications,
  triggerAsyncNotificationDispatch,
  handleDeliveryWebhook,
  sanitizeNotificationRow,
  listNotifications,
  getNotificationById,
};
