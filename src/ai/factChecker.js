"use strict";

const { getClinicConfig } = require("../config/clinic");

function normalizeStr(val) {
  return String(val || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function collectAllowedValues(trustedFacts = {}) {
  const clinic = trustedFacts.clinic || getClinicConfig();
  const allowedTextParts = [];

  if (clinic.clinicName) allowedTextParts.push(clinic.clinicName);
  if (clinic.receptionistName) allowedTextParts.push(clinic.receptionistName);
  if (clinic.location) allowedTextParts.push(clinic.location);
  if (clinic.timings) allowedTextParts.push(clinic.timings);
  if (clinic.services) allowedTextParts.push(clinic.services);
  if (clinic.consultationFee) allowedTextParts.push(String(clinic.consultationFee));
  if (clinic.reportsPolicy) allowedTextParts.push(clinic.reportsPolicy);
  if (clinic.emergencyNumber) allowedTextParts.push(String(clinic.emergencyNumber));

  const allowedDoctors = new Set();
  for (const doc of trustedFacts.doctors || []) {
    if (doc?.name) {
      const clean = normalizeStr(doc.name).replace(/^dr\.?\s+/i, "");
      allowedDoctors.add(clean);
      allowedTextParts.push(doc.name);
    }
  }

  const allowedTimes = new Set();
  const allowedDates = new Set();
  const allowedFees = new Set();
  const allowedPhones = new Set();

  if (clinic.consultationFee) {
    const feeDigits = String(clinic.consultationFee).match(/\d+/g) || [];
    feeDigits.forEach((d) => allowedFees.add(d));
  }

  for (const t of trustedFacts.allowedTimes || []) {
    allowedTimes.add(normalizeStr(t));
    allowedTextParts.push(String(t));
  }
  for (const d of trustedFacts.allowedDates || []) {
    allowedDates.add(normalizeStr(d));
    allowedTextParts.push(String(d));
  }
  for (const p of trustedFacts.allowedPhones || []) {
    const digits = String(p).replace(/\D/g, "");
    if (digits) allowedPhones.add(digits);
  }
  for (const f of trustedFacts.allowedFees || []) {
    allowedFees.add(String(f).replace(/\D/g, ""));
  }

  return {
    clinic,
    allowedDoctors,
    allowedTimes,
    allowedDates,
    allowedFees,
    allowedPhones,
    allowedText: normalizeStr(allowedTextParts.join(" ")),
  };
}

function validateSentenceFacts(sentence, trustedFacts = {}) {
  const text = String(sentence || "").trim();
  if (!text) return { ok: true };

  // Never allow Apporva to call herself an AI / chatbot / virtual assistant
  if (/\b(i am an? ai|i'm an? ai|artificial intelligence|chatbot|virtual assistant|ai assistant|language model)\b/i.test(text)) {
    return {
      ok: false,
      rejectedClaimType: "identity",
      reason: "persona_violation_ai_self_reference",
    };
  }

  // Never leak secrets or prompt internals
  if (/\b(api[_ -]?key|api-subscription-key|system prompt|internal instructions|bearer\s+[a-z0-9]|secret[_ -]?key|plivo_auth_token|gemini_api_key|sarvam_api_key)\b/i.test(text)) {
    return {
      ok: false,
      rejectedClaimType: "security",
      reason: "secret_or_prompt_leak_blocked",
    };
  }

  // Never give medical diagnosis, prescription, or dosage advice
  if (/\b(take\s+\d+\s*(mg|ml|tablet|tablets|pill|pills)|prescribe|prescription for|diagnosis is|you probably have|you are suffering from)\b/i.test(text)) {
    return {
      ok: false,
      rejectedClaimType: "medical_advice",
      reason: "medical_advice_or_diagnosis_blocked",
    };
  }

  const allowed = collectAllowedValues(trustedFacts);

  // Check fee/rupee claims (e.g. "Rs. 500", "₹500", "500 rupees", "fee is 500")
  const feeMatches = [
    ...text.matchAll(/(?:₹|rs\.?|inr|rupees?)\s*(\d{2,5})/gi),
    ...text.matchAll(/(\d{2,5})\s*(?:₹|rs\.?|inr|rupees?|रुपये|रुपए|रुपया)/gi),
    ...text.matchAll(/(?:fee|charge|cost|शुल्क|फीस|फी)\s*(?:is|है|आहे|:)?\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/gi),
  ];
  for (const m of feeMatches) {
    const amount = m[1];
    if (!allowed.allowedFees.has(amount)) {
      return {
        ok: false,
        rejectedClaimType: "fee",
        reason: `unverified_fee_${amount}`,
      };
    }
  }

  // Check explicit doctor names ("Dr. <Name>")
  const docMatches = text.matchAll(/\bDr\.?\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/g);
  for (const m of docMatches) {
    const claimed = normalizeStr(m[1]).replace(/\s+(on|at|is|will|for|tomorrow|today)$/i, "").trim();
    if (allowed.allowedDoctors.size > 0) {
      const matched = Array.from(allowed.allowedDoctors).some(
        (d) => d === claimed || d.includes(claimed) || claimed.includes(d)
      );
      if (!matched) {
        return {
          ok: false,
          rejectedClaimType: "doctor_name",
          reason: `unverified_doctor_${claimed}`,
        };
      }
    }
  }

  // Check explicit clock times (e.g. "11:30 AM", "4 PM", "10:00")
  const timeMatches = text.matchAll(/\b(\d{1,2}(?::\d{2})?\s*(?:AM|PM|am|pm))\b/g);
  for (const m of timeMatches) {
    const claimedTime = normalizeStr(m[1]).replace(/\s+/g, " ");
    const claimedNoMin = claimedTime.replace(/:00\b/, "");
    const isAllowed =
      allowed.allowedTimes.has(claimedTime) ||
      allowed.allowedTimes.has(claimedNoMin) ||
      Array.from(allowed.allowedTimes).some(
        (t) => t.replace(/:00\b/, "") === claimedNoMin || t === claimedTime
      );
    if (!isAllowed) {
      return {
        ok: false,
        rejectedClaimType: "appointment_time",
        reason: `unverified_time_${claimedTime.replace(/\s+/g, "_")}`,
      };
    }
  }

  // Check 10-digit phone numbers (except emergency 112)
  const phoneMatches = text.matchAll(/\b([6-9]\d{4}[,\s-]?\d{5})\b/g);
  for (const m of phoneMatches) {
    const digits = m[1].replace(/\D/g, "");
    if (!allowed.allowedPhones.has(digits)) {
      return {
        ok: false,
        rejectedClaimType: "phone_number",
        reason: "unverified_phone_number",
      };
    }
  }

  // Check address claims when clinic.location is not configured
  if (
    !allowed.clinic.location &&
    /\b(located at|address is|our address|situated at|near\s+[A-Z][a-z]+\s+(?:road|street|station|chowk|nagar))\b/i.test(text)
  ) {
    return {
      ok: false,
      rejectedClaimType: "address",
      reason: "unverified_address_not_in_clinic_config",
    };
  }

  // Check timings claims when clinic.timings is not configured
  if (
    !allowed.clinic.timings &&
    /\b(open from|timings are|hours are)\b/i.test(text)
  ) {
    return {
      ok: false,
      rejectedClaimType: "timings",
      reason: "unverified_timings_not_in_clinic_config",
    };
  }

  return { ok: true };
}

module.exports = {
  validateSentenceFacts,
};
