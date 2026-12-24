"use strict";

const crypto = require("crypto");
const express = require("express");
const notificationService = require("../services/notification.service");
const smsProvider = require("../services/smsProvider.service");

const router = express.Router();

function requireAdminAuth(req, res, next) {
  const configuredKey = String(process.env.ADMIN_API_KEY || "").trim();
  if (!configuredKey) {
    return res.status(503).json({
      success: false,
      message: "Admin API authentication is not configured (set ADMIN_API_KEY).",
    });
  }

  const headerKey =
    req.get("x-admin-api-key") ||
    (req.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();

  if (!headerKey) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized: admin API key is required.",
    });
  }

  const a = Buffer.from(configuredKey, "utf8");
  const b = Buffer.from(headerKey, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized: invalid admin API key.",
    });
  }

  return next();
}

// Provider delivery-status webhook (signature-verified via SMS_WEBHOOK_SECRET)
router.post("/webhook/delivery", async (req, res) => {
  try {
    const rawBody = JSON.stringify(req.body || {});
    const auth = smsProvider.verifyWebhookSignature({
      rawBody,
      signatureHeader: req.get("x-sms-signature") || req.get("x-webhook-signature"),
      secretHeader: req.get("x-webhook-secret"),
    });

    if (!auth.valid) {
      return res.status(401).json({
        success: false,
        message: "Webhook signature verification failed.",
      });
    }

    const body = req.body || {};
    const providerMessageId =
      body.providerMessageId || body.request_id || body.message_id || body.messageId;
    const status = body.status || body.delivery_status || body.event;
    const deliveredAt = body.deliveredAt || body.delivered_at || null;
    const errorMessage = body.error || body.reason || null;

    const result = await notificationService.handleDeliveryWebhook({
      providerMessageId,
      status,
      deliveredAt,
      errorMessage,
    });

    return res.json({ success: true, ...result });
  } catch (error) {
    console.error("Notification webhook error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to process delivery webhook.",
    });
  }
});

// Admin list endpoint with pagination & filtering (masked phone numbers)
router.get("/", requireAdminAuth, async (req, res) => {
  try {
    const { page, limit, type, status, fromDate, toDate } = req.query;
    const data = await notificationService.listNotifications({
      page,
      limit,
      type,
      status,
      fromDate,
      toDate,
    });
    return res.json({ success: true, ...data });
  } catch (error) {
    console.error("List notifications error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to list notifications.",
    });
  }
});

// Admin detail endpoint
router.get("/:id", requireAdminAuth, async (req, res) => {
  try {
    const item = await notificationService.getNotificationById(req.params.id, {
      isAdmin: true,
    });
    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }
    return res.json({ success: true, notification: item });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Failed to fetch notification.",
    });
  }
});

// Admin manual retry using existing notification record & original message
router.post("/:id/retry", requireAdminAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Valid notification id is required.",
      });
    }

    const result = await notificationService.processNotificationById(id, {
      isManualRetry: true,
    });

    if (!result.processed) {
      return res.status(409).json({
        success: false,
        message: "Notification is already delivered, submitted, or currently processing.",
        reason: result.reason,
      });
    }

    return res.json({ success: true, result });
  } catch (error) {
    console.error("Retry notification error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to retry notification.",
    });
  }
});

module.exports = router;
