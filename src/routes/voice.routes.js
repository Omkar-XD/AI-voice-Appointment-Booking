
const express = require("express");
const plivo = require("plivo");

const {
  createCallSession,
} = require("../services/callSession.service");

const router = express.Router();

function getPublicWebhookUrl(req) {
  const baseUrl = process.env.PUBLIC_BASE_URL;

  if (!baseUrl) {
    throw new Error("PUBLIC_BASE_URL is not configured");
  }

  return `${baseUrl.replace(/\/$/, "")}${req.originalUrl}`;
}

function validatePlivoWebhook(req) {
  const authToken = process.env.PLIVO_AUTH_TOKEN;

  if (!authToken) {
    throw new Error("PLIVO_AUTH_TOKEN is not configured");
  }

  const signature = req.get("X-Plivo-Signature-V3");
  const nonce = req.get("X-Plivo-Signature-V3-Nonce");

  if (!signature || !nonce) return false;

  return plivo.validateV3Signature(
    req.method,
    getPublicWebhookUrl(req),
    nonce,
    authToken,
    signature,
    req.body
  );
}

router.post("/incoming", async (req, res) => {
  try {
    if (!validatePlivoWebhook(req)) {
      return res.status(403).send("Invalid Plivo webhook signature");
    }

    const { CallUUID, From, Direction } = req.body;

    if (
      typeof CallUUID !== "string" ||
      !CallUUID.trim() ||
      typeof From !== "string" ||
      Direction !== "inbound"
    ) {
      return res.status(400).send("Invalid incoming call payload");
    }

    await createCallSession({
      providerCallId: CallUUID,
      callerPhone: From,
    });

    const baseUrl = process.env.PUBLIC_BASE_URL;

    if (!baseUrl) {
      throw new Error("PUBLIC_BASE_URL is not configured");
    }

    const streamUrl =
      baseUrl.replace(/^https:/, "wss:").replace(/\/$/, "") +
      "/api/voice/stream";

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Stream
    bidirectional="true"
    keepCallAlive="true"
    contentType="audio/x-l16;rate=8000"
    streamTimeout="3600"
  >${streamUrl}</Stream>
</Response>`;

    console.log("Returning Plivo stream XML:", streamUrl);

    res.type("application/xml");
    return res.status(200).send(xml);
  } catch (error) {
    console.error("Incoming Plivo call error:", error.stack || error.message);

    return res.status(500).send("Unable to process incoming call");
  }
});

module.exports = router;
