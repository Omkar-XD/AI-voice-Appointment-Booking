"use strict";

const assert = require("assert");
const smsProvider = require("../src/services/smsProvider.service");
const notificationService = require("../src/services/notification.service");
const voicePrompts = require("../src/voice/voicePrompts");

function createMockDb(initialRows = []) {
  const rows = initialRows.map((r) => ({ ...r }));
  let nextId = rows.length > 0 ? Math.max(...rows.map((r) => r.id)) + 1 : 1;

  return {
    rows,
    async execute(sql, params = []) {
      const s = sql.replace(/\s+/g, " ").trim();

      if (s.startsWith("INSERT IGNORE INTO appointment_notifications")) {
        const [appointment_id, patient_id, notification_type, recipient_phone, booking_code, message_body, template_id, idempotency_key, provider] = params;
        if (rows.some((r) => r.idempotency_key === idempotency_key)) {
          return [{ insertId: 0, affectedRows: 0 }];
        }
        const row = {
          id: nextId++,
          appointment_id,
          patient_id,
          notification_type,
          recipient_phone,
          booking_code,
          message_body,
          template_id,
          idempotency_key,
          provider,
          provider_message_id: null,
          delivery_status: "pending",
          attempt_count: 0,
          next_retry_at: null,
          last_error: null,
          created_at: new Date(),
          sent_at: null,
          delivered_at: null,
          updated_at: new Date(),
        };
        rows.push(row);
        return [{ insertId: row.id, affectedRows: 1 }];
      }

      if (s.startsWith("UPDATE appointment_notifications SET delivery_status = 'processing'")) {
        const id = Number(params[0]);
        const row = rows.find((r) => r.id === id);
        if (!row || !["pending", "failed"].includes(row.delivery_status)) {
          return [{ affectedRows: 0 }];
        }
        const hasAttemptLimit = s.includes("attempt_count < ?");
        if (hasAttemptLimit && row.attempt_count >= Number(params[1])) {
          return [{ affectedRows: 0 }];
        }
        row.delivery_status = "processing";
        row.attempt_count += 1;
        return [{ affectedRows: 1 }];
      }

      if (s.startsWith("SELECT * FROM appointment_notifications WHERE id = ?")) {
        const row = rows.find((r) => r.id === Number(params[0]));
        return [[row ? { ...row } : undefined].filter(Boolean)];
      }

      if (s.startsWith("SELECT id, delivery_status FROM appointment_notifications WHERE provider_message_id = ?")) {
        const row = rows.find((r) => r.provider_message_id === params[0]);
        return [[row ? { id: row.id, delivery_status: row.delivery_status } : undefined].filter(Boolean)];
      }

      if (s.startsWith("UPDATE appointment_notifications SET delivery_status = 'submitted'")) {
        const [provider, msgId, id] = params.length === 3 ? params : [null, null, params[0]];
        const row = rows.find((r) => r.id === Number(id));
        if (row) {
          row.delivery_status = "submitted";
          if (provider !== null) row.provider = provider;
          if (msgId !== null) row.provider_message_id = msgId;
          row.sent_at = row.sent_at || new Date();
          row.last_error = null;
        }
        return [{ affectedRows: row ? 1 : 0 }];
      }

      if (s.startsWith("UPDATE appointment_notifications SET delivery_status = 'delivered'")) {
        const [deliveredAt, id] = params;
        const row = rows.find((r) => r.id === Number(id));
        if (row) {
          row.delivery_status = "delivered";
          row.delivered_at = row.delivered_at || deliveredAt || new Date();
          row.last_error = null;
        }
        return [{ affectedRows: row ? 1 : 0 }];
      }

      if (s.startsWith("UPDATE appointment_notifications SET delivery_status = 'failed'")) {
        if (params.length === 4) {
          const [provider, err, backoffSec, id] = params;
          const row = rows.find((r) => r.id === Number(id));
          if (row) {
            row.delivery_status = "failed";
            row.provider = provider;
            row.last_error = err;
            row.next_retry_at = new Date(Date.now() + Number(backoffSec) * 1000);
          }
          return [{ affectedRows: row ? 1 : 0 }];
        }
        const [provider, err, id] = params.length === 3 ? params : [null, params[0], params[1]];
        const row = rows.find((r) => r.id === Number(id));
        if (row) {
          row.delivery_status = "failed";
          if (provider !== null) row.provider = provider;
          row.last_error = err;
          row.next_retry_at = null;
        }
        return [{ affectedRows: row ? 1 : 0 }];
      }

      if (s.startsWith("SELECT id FROM appointment_notifications")) {
        const maxAttempts = Number(params[0]);
        const eligible = rows
          .filter((r) => ["pending", "failed"].includes(r.delivery_status) && r.attempt_count < maxAttempts)
          .map((r) => ({ id: r.id }));
        return [eligible];
      }

      throw new Error(`Unhandled SQL in mock DB: ${s}`);
    },
  };
}

async function runTests() {
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed++;
    console.log(`PASS ${passed}: ${name}`);
  };

  // 1. Booking SMS template & outbox enqueue
  await check("Booking confirmation SMS contains exact booking_code and doctor/date/time", async () => {
    const db = createMockDb();
    const msg = notificationService.buildBookingConfirmationSms({
      bookingCode: "A7K92M",
      doctorName: "Dr. Sumed Madan",
      date: "2026-12-23",
      startTime: "10:55:00",
    });
    assert.ok(msg.includes("Booking Reference: A7K92M"));
    assert.ok(msg.includes("Doctor: Dr. Sumed Madan"));
    assert.ok(msg.includes("10:55 AM"));
    const id = await notificationService.enqueueAppointmentNotification(db, {
      appointmentId: 101,
      patientId: 12,
      notificationType: notificationService.NOTIFICATION_TYPES.BOOKING_CONFIRMATION,
      recipientPhone: "9876543210",
      bookingCode: "A7K92M",
      messageBody: msg,
      idempotencyKey: "booking_confirmation:101:A7K92M:v1",
    });
    assert.strictEqual(id, 1);
    assert.strictEqual(db.rows[0].delivery_status, "pending");
    assert.strictEqual(db.rows[0].recipient_phone, "9876543210");
  });

  // 2. Reschedule SMS keeps original booking_code & shows old + new details
  await check("Reschedule SMS preserves booking_code and shows old/new details", async () => {
    const msg = notificationService.buildRescheduleConfirmationSms({
      bookingCode: "A7K92M",
      oldDate: "2026-12-23",
      oldTime: "10:55:00",
      newDate: "2026-12-24",
      newTime: "11:50:00",
      doctorName: "Dr. Aamer Shaikh",
    });
    assert.ok(msg.includes("Booking Reference: A7K92M"));
    assert.ok(msg.includes("Previous Appointment: 23 Dec 2026 at 10:55 AM"));
    assert.ok(msg.includes("New Appointment: 24 Dec 2026 at 11:50 AM"));
    assert.ok(msg.includes("Doctor: Dr. Aamer Shaikh"));
  });

  // 3. Cancellation SMS preserves booking_code
  await check("Cancellation SMS preserves booking_code and cancelled slot", async () => {
    const msg = notificationService.buildCancellationConfirmationSms({
      bookingCode: "A7K92M",
      doctorName: "Dr. Sumed Madan",
      date: "2026-12-24",
      startTime: "11:50:00",
    });
    assert.ok(msg.includes("Booking Reference: A7K92M"));
    assert.ok(msg.includes("Cancelled Appointment: 24 Dec 2026 at 11:50 AM"));
  });

  // 4-6. Duplicate idempotency_key prevents duplicate rows; unconfigured provider does not fabricate success
  await check("Duplicate idempotency_key does not create second notification", async () => {
    const db = createMockDb();
    const id1 = await notificationService.enqueueAppointmentNotification(db, {
      appointmentId: 201,
      patientId: 5,
      notificationType: "booking_confirmation",
      recipientPhone: "9876543210",
      bookingCode: "P4X81B",
      messageBody: "msg",
      idempotencyKey: "booking_confirmation:201:P4X81B:v1",
    });
    const id2 = await notificationService.enqueueAppointmentNotification(db, {
      appointmentId: 201,
      patientId: 5,
      notificationType: "booking_confirmation",
      recipientPhone: "9876543210",
      bookingCode: "P4X81B",
      messageBody: "msg",
      idempotencyKey: "booking_confirmation:201:P4X81B:v1",
    });
    assert.strictEqual(id1, 1);
    assert.strictEqual(id2, null);
    assert.strictEqual(db.rows.length, 1);
  });

  // 7. Unconfigured provider returns honest failure without throwing or fabricating success
  await check("Unconfigured SMS provider fails cleanly without fabricating success", async () => {
    const saved = { p: process.env.SMS_PROVIDER, k: process.env.SMS_API_KEY };
    delete process.env.SMS_PROVIDER;
    delete process.env.SMS_API_KEY;
    const res = await smsProvider.sendSms({
      to: "9876543210",
      messageBody: "Test message",
      notificationType: "booking_confirmation",
    });
    process.env.SMS_PROVIDER = saved.p || "";
    process.env.SMS_API_KEY = saved.k || "";
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.code, "PROVIDER_NOT_CONFIGURED");
  });

  // 8. Provider failure marks failed with retry backoff, never corrupts appointment
  await check("Transient provider failure schedules retry backoff", async () => {
    const db = createMockDb();
    const id = await notificationService.enqueueAppointmentNotification(db, {
      appointmentId: 301,
      patientId: 8,
      notificationType: "booking_confirmation",
      recipientPhone: "9876543210",
      bookingCode: "R9D52L",
      messageBody: "msg",
      idempotencyKey: "booking_confirmation:301:R9D52L:v1",
    });
    const failProvider = {
      sendSms: async () => ({
        ok: false,
        provider: "mock",
        retryable: true,
        ambiguous: false,
        code: "HTTP_503",
        error: "Service unavailable",
      }),
    };
    const r = await notificationService.processNotificationById(id, { db, provider: failProvider });
    assert.strictEqual(r.status, "failed");
    assert.strictEqual(r.willAutoRetry, true);
    assert.ok(db.rows[0].next_retry_at instanceof Date);
  });

  // 9. Timeout is flagged ambiguous and MUST NOT auto-retry blindly
  await check("Provider timeout does not auto-retry blindly (prevents duplicates)", async () => {
    const db = createMockDb();
    const id = await notificationService.enqueueAppointmentNotification(db, {
      appointmentId: 302,
      patientId: 8,
      notificationType: "booking_confirmation",
      recipientPhone: "9876543210",
      bookingCode: "T4M11K",
      messageBody: "msg",
      idempotencyKey: "booking_confirmation:302:T4M11K:v1",
    });
    const timeoutProvider = {
      sendSms: async () => ({
        ok: false,
        provider: "mock",
        retryable: false,
        ambiguous: true,
        code: "PROVIDER_TIMEOUT",
        error: "Timed out",
      }),
    };
    const r = await notificationService.processNotificationById(id, { db, provider: timeoutProvider });
    assert.strictEqual(r.status, "failed");
    assert.strictEqual(r.ambiguous, true);
    assert.strictEqual(r.willAutoRetry, false);
    assert.strictEqual(db.rows[0].next_retry_at, null);
  });

  // 10. Repeated worker execution does not re-send submitted/delivered notifications
  await check("Worker never re-sends submitted or delivered notification", async () => {
    const db = createMockDb();
    const id = await notificationService.enqueueAppointmentNotification(db, {
      appointmentId: 303,
      patientId: 9,
      notificationType: "booking_confirmation",
      recipientPhone: "9876543210",
      bookingCode: "S1B2C3",
      messageBody: "msg",
      idempotencyKey: "booking_confirmation:303:S1B2C3:v1",
    });
    let calls = 0;
    const okProvider = {
      sendSms: async () => {
        calls++;
        return { ok: true, provider: "mock", providerMessageId: "MSG-123", status: "submitted" };
      },
    };
    await notificationService.processNotificationById(id, { db, provider: okProvider });
    const second = await notificationService.processNotificationById(id, { db, provider: okProvider });
    assert.strictEqual(calls, 1);
    assert.strictEqual(second.processed, false);
    assert.strictEqual(db.rows[0].delivery_status, "submitted");
  });

  // 11-12. Webhook updates delivered and duplicate/out-of-order callbacks are harmless
  await check("Webhook updates delivery_status and ignores duplicate/out-of-order callbacks", async () => {
    const db = createMockDb([
      {
        id: 10,
        appointment_id: 400,
        patient_id: 1,
        notification_type: "booking_confirmation",
        recipient_phone: "9876543210",
        booking_code: "W1E2R3",
        message_body: "msg",
        idempotency_key: "k10",
        provider: "mock",
        provider_message_id: "MSG-WH-1",
        delivery_status: "submitted",
        attempt_count: 1,
        delivered_at: null,
      },
    ]);
    const r1 = await notificationService.handleDeliveryWebhook(
      { providerMessageId: "MSG-WH-1", status: "delivered" },
      { db }
    );
    assert.strictEqual(r1.updated, true);
    assert.strictEqual(db.rows[0].delivery_status, "delivered");
    const r2 = await notificationService.handleDeliveryWebhook(
      { providerMessageId: "MSG-WH-1", status: "delivered" },
      { db }
    );
    assert.strictEqual(r2.updated, false);
    assert.strictEqual(r2.duplicate, true);
    const r3 = await notificationService.handleDeliveryWebhook(
      { providerMessageId: "MSG-WH-1", status: "submitted" },
      { db }
    );
    assert.strictEqual(r3.updated, false);
    assert.strictEqual(db.rows[0].delivery_status, "delivered");
  });

  // 13. Phone masking & normalization
  await check("Indian phone validation and masking work properly", async () => {
    assert.strictEqual(smsProvider.normalizeIndianSmsPhone("+91 98765 43210").e164, "+919876543210");
    assert.strictEqual(smsProvider.normalizeIndianSmsPhone("12345").valid, false);
    assert.strictEqual(smsProvider.maskPhone("9876543210"), "******3210");
  });

  // 14. Patient isolation (non-admin cannot access another patient's notification)
  await check("Different patients cannot access each other's notifications", async () => {
    const db = createMockDb([
      {
        id: 20,
        appointment_id: 500,
        patient_id: 11,
        notification_type: "booking_confirmation",
        recipient_phone: "9876543210",
        booking_code: "X1Y2Z3",
        message_body: "msg",
        delivery_status: "submitted",
        attempt_count: 1,
      },
    ]);
    await assert.rejects(
      () => notificationService.getNotificationById(20, { requestingPatientId: 99, isAdmin: false, db }),
      (err) => err.statusCode === 403
    );
    const own = await notificationService.getNotificationById(20, { requestingPatientId: 11, isAdmin: false, db });
    assert.strictEqual(own.recipient_phone_masked, "******3210");
  });

  // 15. Multilingual booking success prompts mention SMS will be sent (never claim already delivered)
  await check("en/hi/mr bookingSuccessWithCode mention SMS will be sent", async () => {
    const en = voicePrompts.getLocalizedPrompt("bookingSuccessWithCode", "en-IN", { bookingCode: "A7K92M" });
    const hi = voicePrompts.getLocalizedPrompt("bookingSuccessWithCode", "hi-IN", { bookingCode: "A7K92M" });
    const mr = voicePrompts.getLocalizedPrompt("bookingSuccessWithCode", "mr-IN", { bookingCode: "A7K92M" });
    assert.ok(en.includes("SMS confirmation will be sent"));
    assert.ok(hi.includes("एसएमएस कन्फर्मेशन भेजा जाएगा"));
    assert.ok(mr.includes("एसएमएस पाठवला जाईल"));
  });

  console.log(`\nTOTAL_PASSED=${passed}/12`);
}

runTests().catch((err) => {
  console.error("TEST_FAILED:", err);
  process.exit(1);
});
