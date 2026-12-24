"use strict";

const crypto = require("crypto");

const DEFAULT_TIMEOUT_MS = Number(process.env.SMS_TIMEOUT_MS || 8000);

function normalizeIndianSmsPhone(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return { valid: true, e164: `+91${digits}`, local10: digits, national: `91${digits}` };
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    const local10 = digits.slice(2);
    return { valid: true, e164: `+91${local10}`, local10, national: digits };
  }
  return { valid: false, e164: null, local10: null, national: null };
}

function maskPhone(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `******${digits.slice(-4)}`;
}

function getTemplateIdForType(notificationType) {
  if (notificationType === "booking_confirmation") {
    return process.env.SMS_BOOKING_TEMPLATE_ID || null;
  }
  if (notificationType === "reschedule_confirmation") {
    return process.env.SMS_RESCHEDULE_TEMPLATE_ID || null;
  }
  if (notificationType === "cancellation_confirmation") {
    return process.env.SMS_CANCELLATION_TEMPLATE_ID || null;
  }
  return null;
}

function getSmsConfig() {
  const provider = String(process.env.SMS_PROVIDER || "").trim().toLowerCase();
  const apiKey = String(process.env.SMS_API_KEY || "").trim();
  const apiSecret = String(process.env.SMS_API_SECRET || "").trim();
  const senderId = String(process.env.SMS_SENDER_ID || "").trim();
  const baseUrl = String(process.env.SMS_BASE_URL || "").trim();

  return {
    provider: provider || null,
    apiKey: apiKey || null,
    apiSecret: apiSecret || null,
    senderId: senderId || null,
    baseUrl: baseUrl || null,
    configured: Boolean(provider && apiKey),
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}

/**
 * Sends a single transactional DLT-compliant Indian SMS via the configured provider.
 * Never fabricates success when credentials are missing.
 */
async function sendSms({
  to,
  messageBody,
  notificationType,
  templateId = null,
  idempotencyKey = null,
  fetchImpl = global.fetch,
}) {
  const config = getSmsConfig();
  const resolvedTemplateId = templateId || getTemplateIdForType(notificationType);

  if (!config.configured) {
    return {
      ok: false,
      provider: config.provider || "unconfigured",
      providerMessageId: null,
      retryable: false,
      ambiguous: false,
      code: "PROVIDER_NOT_CONFIGURED",
      error: "SMS provider credentials are not configured (set SMS_PROVIDER and SMS_API_KEY).",
    };
  }

  const normalizedPhone = normalizeIndianSmsPhone(to);
  if (!normalizedPhone.valid) {
    return {
      ok: false,
      provider: config.provider,
      providerMessageId: null,
      retryable: false,
      ambiguous: false,
      code: "INVALID_RECIPIENT_PHONE",
      error: "Recipient phone number is not a valid Indian mobile number.",
    };
  }

  if (typeof messageBody !== "string" || !messageBody.trim()) {
    return {
      ok: false,
      provider: config.provider,
      providerMessageId: null,
      retryable: false,
      ambiguous: false,
      code: "EMPTY_MESSAGE_BODY",
      error: "SMS message body is empty.",
    };
  }

  let url;
  let headers;
  let payload;

  if (config.provider === "msg91") {
    url = config.baseUrl || "https://control.msg91.com/api/v5/flow/";
    headers = {
      "Content-Type": "application/json",
      authkey: config.apiKey,
    };
    payload = {
      template_id: resolvedTemplateId || undefined,
      sender: config.senderId || undefined,
      short_url: "0",
      recipients: [
        {
          mobiles: normalizedPhone.national,
          message: messageBody,
          client_reference_id: idempotencyKey || undefined,
        },
      ],
    };
  } else if (config.provider === "fast2sms") {
    url = config.baseUrl || "https://www.fast2sms.com/dev/bulkV2";
    headers = {
      "Content-Type": "application/json",
      authorization: config.apiKey,
    };
    payload = {
      route: "dlt",
      sender_id: config.senderId || undefined,
      message: resolvedTemplateId || messageBody,
      numbers: normalizedPhone.local10,
      flash: 0,
    };
  } else {
    // Generic REST provider using SMS_BASE_URL
    if (!config.baseUrl) {
      return {
        ok: false,
        provider: config.provider,
        providerMessageId: null,
        retryable: false,
        ambiguous: false,
        code: "MISSING_BASE_URL",
        error: `SMS_BASE_URL is required for custom SMS provider '${config.provider}'.`,
      };
    }
    url = config.baseUrl;
    headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    };
    if (config.apiSecret) {
      headers["X-API-Secret"] = config.apiSecret;
    }
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
    payload = {
      to: normalizedPhone.e164,
      senderId: config.senderId || undefined,
      templateId: resolvedTemplateId || undefined,
      message: messageBody,
      idempotencyKey: idempotencyKey || undefined,
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const rawText = await response.text().catch(() => "");
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      return {
        ok: false,
        provider: config.provider,
        providerMessageId: null,
        retryable,
        ambiguous: false,
        code: `HTTP_${response.status}`,
        error: (data && (data.message || data.error)) || `SMS provider returned HTTP ${response.status}`,
      };
    }

    const providerMessageId =
      (data &&
        (data.request_id ||
          data.message_id ||
          data.messageId ||
          data.id ||
          (Array.isArray(data.request_ids) && data.request_ids[0]))) ||
      null;

    // Provider accepted the request for dispatch ("submitted"), NOT yet confirmed delivered.
    return {
      ok: true,
      provider: config.provider,
      providerMessageId: providerMessageId ? String(providerMessageId) : null,
      status: "submitted",
      retryable: false,
      ambiguous: false,
      error: null,
    };
  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err?.name === "AbortError" || /timeout|aborted/i.test(err?.message || "");
    return {
      ok: false,
      provider: config.provider,
      providerMessageId: null,
      // On timeout, provider may have already accepted the message — flag as ambiguous!
      retryable: !isTimeout,
      ambiguous: isTimeout,
      code: isTimeout ? "PROVIDER_TIMEOUT" : "NETWORK_ERROR",
      error: isTimeout
        ? "SMS provider request timed out; delivery outcome is ambiguous and requires verification before resending."
        : err?.message || "SMS network error",
    };
  }
}

function verifyWebhookSignature({ rawBody, signatureHeader, secretHeader }) {
  const secret = String(process.env.SMS_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    return { valid: false, reason: "WEBHOOK_SECRET_NOT_CONFIGURED" };
  }

  if (signatureHeader && typeof rawBody === "string") {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");
    const provided = String(signatureHeader).trim().replace(/^sha256=/i, "");
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(provided, "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { valid: true, reason: null };
    }
  }

  if (secretHeader) {
    const a = Buffer.from(secret, "utf8");
    const b = Buffer.from(String(secretHeader).trim(), "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { valid: true, reason: null };
    }
  }

  return { valid: false, reason: "INVALID_SIGNATURE" };
}

module.exports = {
  normalizeIndianSmsPhone,
  maskPhone,
  getTemplateIdForType,
  getSmsConfig,
  sendSms,
  verifyWebhookSignature,
};
