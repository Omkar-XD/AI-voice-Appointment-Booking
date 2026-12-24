
const pool = require("../config/database");

const SESSION_DURATION_MINUTES = 30;

// ==================================================
// PHONE NORMALIZATION
// ==================================================

function normalizeIndianPhone(value) {
  if (typeof value !== "string") return null;

  const digits = value.trim().replace(/[()\s+-]/g, "");

  if (/^[6-9]\d{9}$/.test(digits)) return digits;
  if (/^0[6-9]\d{9}$/.test(digits)) return digits.slice(1);
  if (/^91[6-9]\d{9}$/.test(digits)) return digits.slice(2);

  return null;
}

function redactPhone(phone) {
  if (typeof phone !== "string" || phone.length < 4) return "unknown";
  return `${"*".repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}`;
}

// ==================================================
// PATIENT NAME NORMALIZATION & COMPARISON
// ==================================================

function normalizePatientName(value) {
  if (typeof value !== "string") return null;

  const normalized = value
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-IN");

  if (!normalized || normalized.length > 150) {
    return null;
  }

  return normalized;
}

function levenshteinDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

// NOTE: fuzzyMatch is ONLY used to trigger spelling clarification,
// NEVER to authorize patient verification.
function comparePatientNames(storedName, spokenName) {
  const normalizedStored = normalizePatientName(storedName);
  const normalizedSpoken = normalizePatientName(spokenName);
  if (!normalizedStored || !normalizedSpoken) {
    return {
      exactMatch: false,
      fuzzyMatch: false,
      normalizedStored,
      normalizedSpoken,
      similarity: 0,
    };
  }

  if (normalizedStored === normalizedSpoken) {
    return {
      exactMatch: true,
      fuzzyMatch: true,
      normalizedStored,
      normalizedSpoken,
      similarity: 1,
    };
  }

  const collapsedStored = normalizedStored.replace(/\s+/g, "");
  const collapsedSpoken = normalizedSpoken.replace(/\s+/g, "");
  if (collapsedStored.length >= 4 && collapsedStored === collapsedSpoken) {
    return {
      exactMatch: true,
      fuzzyMatch: true,
      normalizedStored,
      normalizedSpoken,
      similarity: 1,
    };
  }

  const maxLen = Math.max(normalizedStored.length, normalizedSpoken.length);
  const dist = levenshteinDistance(normalizedStored, normalizedSpoken);
  const similarity = maxLen > 0 ? Number(((maxLen - dist) / maxLen).toFixed(2)) : 0;

  return {
    exactMatch: false,
    fuzzyMatch: similarity >= 0.45,
    normalizedStored,
    normalizedSpoken,
    similarity,
  };
}

// ==================================================
// CREATE CALL SESSION
// ==================================================

async function createCallSession({ providerCallId, callerPhone }) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim() ||
    providerCallId.length > 100
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const normalizedCallId = providerCallId.trim();
  const normalizedPhone = normalizeIndianPhone(callerPhone);

  if (!normalizedPhone) {
    throw new Error("Valid Indian caller number is required");
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    // Look up the caller's registered patient record.
    const [patients] = await connection.execute(
      `SELECT id
       FROM patients
       WHERE phone = ?
       LIMIT 1`,
      [normalizedPhone]
    );

    const patient = patients[0] || null;

    console.log(
      `[CALL_SESSION] caller_lookup providerCallId=${normalizedCallId} phone=${redactPhone(normalizedPhone)} matched=${Boolean(patient)} candidatePatientId=${patient ? patient.id : "null"}`
    );

    const initialVerificationStatus = patient
      ? "pending_name_confirmation"
      : "unmatched";

    // Idempotent insert.
    // Repeated webhooks reuse the existing session.
    // Existing verification state is never overwritten.
    await connection.execute(
      `INSERT INTO call_sessions (
         provider_call_id,
         caller_phone,
         patient_id,
         verification_status,
         call_status,
         expires_at
       )
       VALUES (
         ?, ?, ?, ?, 'active',
         DATE_ADD(NOW(), INTERVAL ? MINUTE)
       )
       ON DUPLICATE KEY UPDATE
         id = LAST_INSERT_ID(id)`,
      [
        normalizedCallId,
        normalizedPhone,
        patient ? patient.id : null,
        initialVerificationStatus,
        SESSION_DURATION_MINUTES,
      ]
    );

    // Lock and retrieve the actual persisted session.
    const [sessions] = await connection.execute(
      `SELECT
         id,
         provider_call_id,
         caller_phone,
         patient_id,
         verification_status,
         verification_method,
         call_status,
         expires_at,
         (expires_at > NOW()) AS session_not_expired
       FROM call_sessions
       WHERE provider_call_id = ?
       LIMIT 1
       FOR UPDATE`,
      [normalizedCallId]
    );

    const session = sessions[0];

    if (!session) {
      throw new Error("Unable to create or retrieve call session");
    }

    // Prevent CallUUID reuse with another caller.
    if (session.caller_phone !== normalizedPhone) {
      throw new Error(
        "Call ID is already associated with another caller"
      );
    }

    if (session.call_status !== "active") {
      throw new Error("This call session is no longer active");
    }

    if (Number(session.session_not_expired) !== 1) {
      throw new Error("This call session has expired");
    }

    await connection.commit();
    transactionStarted = false;

    return {
      sessionId: session.id,
      providerCallId: session.provider_call_id,
      callerPhone: session.caller_phone,
      patientId: session.patient_id,
      verificationStatus: session.verification_status,
      verificationMethod: session.verification_method,
      callStatus: session.call_status,
      expiresAt: session.expires_at,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Call session rollback failed:",
          rollbackError.message
        );
      }
    }

    throw error;
  } finally {
    connection.release();
  }
}

// ==================================================
// GET ACTIVE CALL SESSION
// ==================================================

async function getActiveCallSession(providerCallId) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const [rows] = await pool.execute(
    `SELECT
       id,
       provider_call_id,
       caller_phone,
       patient_id,
       verification_status,
       verification_method,
       call_status,
       expires_at
     FROM call_sessions
     WHERE provider_call_id = ?
       AND call_status = 'active'
       AND expires_at > NOW()
     LIMIT 1`,
    [providerCallId.trim()]
  );

  return rows[0] || null;
}

// ==================================================
// LOCK AND VALIDATE ACTIVE SESSION
// ==================================================

async function lockActiveSession(connection, providerCallId) {
  const [sessions] = await connection.execute(
    `SELECT
       id,
       provider_call_id,
       caller_phone,
       patient_id,
       verification_status,
       verification_method,
       call_status,
       expires_at
     FROM call_sessions
     WHERE provider_call_id = ?
       AND call_status = 'active'
       AND expires_at > NOW()
     LIMIT 1
     FOR UPDATE`,
    [providerCallId]
  );

  const session = sessions[0];

  if (!session) {
    throw new Error(
      "Active call session not found or session has expired"
    );
  }

  return session;
}

// ==================================================
// VERIFY: REGISTERED CALLER NUMBER + NAME
// ==================================================

async function verifyPatientByCallerName({
  providerCallId,
  patientName,
}) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const normalizedCallId = providerCallId.trim();
  const normalizedName = normalizePatientName(patientName);

  if (!normalizedName) {
    throw new Error("Valid patient name is required");
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const session = await lockActiveSession(
      connection,
      normalizedCallId
    );

    if (session.verification_status === "verified") {
      throw new Error("Patient is already verified");
    }

    if (
      session.verification_status !== "pending_name_confirmation" ||
      !session.patient_id
    ) {
      throw new Error(
        "Caller-number name verification is not available"
      );
    }

    // Check the name against ALL patients sharing this caller phone number.
    const [patients] = await connection.execute(
      `SELECT id, name, phone
       FROM patients
       WHERE phone = ?`,
      [session.caller_phone]
    );

    let matchedPatient = null;
    let bestComparison = { exactMatch: false, fuzzyMatch: false, similarity: 0 };
    let bestCandidateId = session.patient_id;

    for (const row of patients) {
      const cmp = comparePatientNames(row.name, patientName);
      if (cmp.exactMatch) {
        matchedPatient = row;
        bestComparison = cmp;
        bestCandidateId = row.id;
        break;
      }
      if (cmp.similarity > bestComparison.similarity || (cmp.fuzzyMatch && !bestComparison.fuzzyMatch)) {
        bestComparison = cmp;
        bestCandidateId = row.id;
      }
    }

    console.log(
      `[CALL_SESSION] name_compare providerCallId=${normalizedCallId} candidatePatientId=${bestCandidateId} candidatesChecked=${patients.length} method=caller_number_and_name exactMatch=${bestComparison.exactMatch} fuzzyMatch=${bestComparison.fuzzyMatch} similarity=${bestComparison.similarity}`
    );

    if (!matchedPatient || !bestComparison.exactMatch) {
      const err = new Error(
        "Patient name does not match the registered record"
      );
      err.fuzzyMatch = bestComparison.fuzzyMatch;
      throw err;
    }

    await connection.execute(
      `UPDATE call_sessions
       SET patient_id = ?,
           verification_status = 'verified',
           verification_method = 'caller_number_and_name'
       WHERE id = ?
         AND verification_status = 'pending_name_confirmation'`,
      [matchedPatient.id, session.id]
    );

    await connection.commit();
    transactionStarted = false;

    return {
      verified: true,
      patientId: matchedPatient.id,
      patientName: matchedPatient.name,
      verificationMethod: "caller_number_and_name",
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Caller verification rollback failed:",
          rollbackError.message
        );
      }
    }

    throw error;
  } finally {
    connection.release();
  }
}

// ==================================================
// VERIFY: ALTERNATE NUMBER + REGISTERED NAME
// ==================================================

async function verifyPatientByAlternateNumber({
  providerCallId,
  registeredPhone,
  patientName,
}) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const normalizedCallId = providerCallId.trim();
  const normalizedPhone = normalizeIndianPhone(registeredPhone);
  const normalizedName = normalizePatientName(patientName);

  if (!normalizedPhone) {
    throw new Error(
      "Valid registered Indian mobile number is required"
    );
  }

  if (!normalizedName) {
    throw new Error("Valid patient name is required");
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const session = await lockActiveSession(
      connection,
      normalizedCallId
    );

    if (session.verification_status === "verified") {
      throw new Error("Patient is already verified");
    }

    if (
      session.verification_status !== "unmatched" &&
      session.verification_status !== "pending_name_confirmation"
    ) {
      throw new Error(
        "Alternate-number verification is not available"
      );
    }

    if (normalizedPhone === session.caller_phone) {
      throw new Error(
        "This is the caller number. Use caller-number verification instead"
      );
    }

    // Match registered number and check the name against ALL patients sharing it.
    const [patients] = await connection.execute(
      `SELECT id, name, phone
       FROM patients
       WHERE phone = ?`,
      [normalizedPhone]
    );

    let matchedPatient = null;
    let bestComparison = { exactMatch: false, fuzzyMatch: false, similarity: 0 };
    let bestCandidateId = null;

    for (const row of patients) {
      const cmp = comparePatientNames(row.name, patientName);
      if (cmp.exactMatch) {
        matchedPatient = row;
        bestComparison = cmp;
        bestCandidateId = row.id;
        break;
      }
      if (cmp.similarity > bestComparison.similarity || (cmp.fuzzyMatch && !bestComparison.fuzzyMatch)) {
        bestComparison = cmp;
        bestCandidateId = row.id;
      }
    }

    console.log(
      `[CALL_SESSION] name_compare providerCallId=${normalizedCallId} candidatePatientId=${bestCandidateId ?? "null"} candidatesChecked=${patients.length} method=alternate_number_and_name exactMatch=${bestComparison.exactMatch} fuzzyMatch=${bestComparison.fuzzyMatch} similarity=${bestComparison.similarity}`
    );

    if (!matchedPatient || !bestComparison.exactMatch) {
      const err = new Error(
        "Registered mobile number and patient name do not match"
      );
      err.fuzzyMatch = bestComparison.fuzzyMatch;
      throw err;
    }

    await connection.execute(
      `UPDATE call_sessions
       SET patient_id = ?,
           verification_status = 'verified',
           verification_method = 'alternate_number_and_name'
       WHERE id = ?
         AND verification_status IN ('unmatched', 'pending_name_confirmation')`,
      [matchedPatient.id, session.id]
    );

    await connection.commit();
    transactionStarted = false;

    return {
      verified: true,
      patientId: matchedPatient.id,
      patientName: matchedPatient.name,
      verificationMethod: "alternate_number_and_name",
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Alternate verification rollback failed:",
          rollbackError.message
        );
      }
    }

    throw error;
  } finally {
    connection.release();
  }
}

// ==================================================
// REGISTER NEW CALLER PATIENT + VERIFY SESSION
// ==================================================

async function registerAndVerifyCallerPatient({
  providerCallId,
  patientName,
  age = null,
}) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const normalizedCallId = providerCallId.trim();
  const trimmedName =
    typeof patientName === "string"
      ? patientName.trim().replace(/\s+/g, " ")
      : "";

  if (
    !trimmedName ||
    trimmedName.length < 2 ||
    trimmedName.length > 150 ||
    /^\d+$/.test(trimmedName)
  ) {
    throw new Error("Valid patient full name is required");
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const session = await lockActiveSession(
      connection,
      normalizedCallId
    );

    if (session.verification_status === "verified") {
      throw new Error("Patient is already verified");
    }

    if (session.verification_status !== "unmatched") {
      throw new Error(
        "Self-registration is only available for unmatched caller numbers"
      );
    }

    const [existing] = await connection.execute(
      `SELECT id
       FROM patients
       WHERE phone = ?
       LIMIT 1`,
      [session.caller_phone]
    );

    if (existing.length > 0) {
      throw new Error(
        "A patient with this phone number already exists"
      );
    }

    const validAge =
      Number.isInteger(Number(age)) && Number(age) >= 0 && Number(age) <= 120
        ? Number(age)
        : null;

    const [insertResult] = await connection.execute(
      `INSERT INTO patients (name, phone, age)
       VALUES (?, ?, ?)`,
      [trimmedName, session.caller_phone, validAge]
    );

    await connection.execute(
      `UPDATE call_sessions
       SET patient_id = ?,
           verification_status = 'verified',
           verification_method = 'caller_number_and_name'
       WHERE id = ?
         AND verification_status = 'unmatched'`,
      [insertResult.insertId, session.id]
    );

    await connection.commit();
    transactionStarted = false;

    return {
      verified: true,
      registered: true,
      patientId: insertResult.insertId,
      patientName: trimmedName,
      verificationMethod: "caller_number_and_name",
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Caller registration rollback failed:",
          rollbackError.message
        );
      }
    }

    throw error;
  } finally {
    connection.release();
  }
}

// ==================================================
// BOOKING: FIND EXISTING OR REGISTER NEW PATIENT
// ==================================================

async function resolveOrRegisterBookingPatient({
  providerCallId,
  phone,
  patientName,
  age = null,
}) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const normalizedCallId = providerCallId.trim();
  const normalizedPhone = normalizeIndianPhone(phone);
  const trimmedName =
    typeof patientName === "string"
      ? patientName.trim().replace(/\s+/g, " ")
      : "";

  if (!normalizedPhone) {
    throw new Error("Valid Indian mobile number is required");
  }

  if (
    !trimmedName ||
    trimmedName.length < 2 ||
    trimmedName.length > 150 ||
    /^\d+$/.test(trimmedName)
  ) {
    throw new Error("Valid patient full name is required");
  }

  const connection = await pool.getConnection();
  let transactionStarted = false;

  try {
    await connection.beginTransaction();
    transactionStarted = true;

    const session = await lockActiveSession(
      connection,
      normalizedCallId
    );

    if (session.verification_status === "verified") {
      throw new Error("Patient is already verified");
    }

    if (session.verification_status !== "unmatched") {
      throw new Error(
        "Booking registration is only available for unmatched caller numbers"
      );
    }

    const [existing] = await connection.execute(
      `SELECT id, name
       FROM patients
       WHERE phone = ?
       LIMIT 1`,
      [normalizedPhone]
    );

    let patientId;
    let finalName;
    let registered = false;

    if (existing.length > 0) {
      if (
        normalizePatientName(existing[0].name) !==
        normalizePatientName(trimmedName)
      ) {
        throw new Error(
          "A patient is already registered with this number under a different name"
        );
      }
      patientId = existing[0].id;
      finalName = existing[0].name;
    } else {
      const validAge =
        Number.isInteger(Number(age)) && Number(age) >= 0 && Number(age) <= 120
          ? Number(age)
          : null;

      const [insertResult] = await connection.execute(
        `INSERT INTO patients (name, phone, age)
         VALUES (?, ?, ?)`,
        [trimmedName, normalizedPhone, validAge]
      );
      patientId = insertResult.insertId;
      finalName = trimmedName;
      registered = true;
    }

    const method =
      normalizedPhone === session.caller_phone
        ? "caller_number_and_name"
        : "alternate_number_and_name";

    await connection.execute(
      `UPDATE call_sessions
       SET patient_id = ?,
           verification_status = 'verified',
           verification_method = ?
       WHERE id = ?
         AND verification_status = 'unmatched'`,
      [patientId, method, session.id]
    );

    await connection.commit();
    transactionStarted = false;

    return {
      verified: true,
      registered,
      patientId,
      patientName: finalName,
      verificationMethod: method,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error(
          "Booking patient resolution rollback failed:",
          rollbackError.message
        );
      }
    }

    throw error;
  } finally {
    connection.release();
  }
}

// ==================================================
// UPDATE CALL SESSION PROGRESS
// ==================================================

async function updateCallSessionProgress(providerCallId, fields = {}) {
  if (typeof providerCallId !== "string" || !providerCallId.trim()) {
    return false;
  }

  const allowed = {
    phone_mode: fields.phoneMode,
    collected_name: fields.collectedName,
    collected_age: fields.collectedAge,
    registered_phone: fields.registeredPhone,
    health_issue: fields.healthIssue,
    conversation_state: fields.conversationState,
    preferred_language: fields.preferredLanguage,
    original_name_transcript: fields.originalNameTranscript,
    original_issue_transcript: fields.originalIssueTranscript,
  };

  const setClauses = [];
  const values = [];

  for (const [col, val] of Object.entries(allowed)) {
    if (val !== undefined) {
      const sanitized = typeof val === "string" ? (val.trim() || null) : val;
      setClauses.push(`${col} = ?`);
      values.push(sanitized);
    }
  }

  if (setClauses.length === 0) return false;

  values.push(providerCallId.trim());
  const [result] = await pool.execute(
    `UPDATE call_sessions
     SET ${setClauses.join(", ")}
     WHERE provider_call_id = ?
       AND call_status = 'active'`,
    values
  );

  return result.affectedRows === 1;
}

// ==================================================
// COMPLETE CALL SESSION
// ==================================================

async function completeCallSession(providerCallId) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const [result] = await pool.execute(
    `UPDATE call_sessions
     SET call_status = 'completed'
     WHERE provider_call_id = ?
       AND call_status = 'active'`,
    [providerCallId.trim()]
  );

  return result.affectedRows === 1;
}

// ==================================================
// FAIL CALL SESSION
// ==================================================

async function failCallSession(providerCallId) {
  if (
    typeof providerCallId !== "string" ||
    !providerCallId.trim()
  ) {
    throw new Error("Valid provider call ID is required");
  }

  const [result] = await pool.execute(
    `UPDATE call_sessions
     SET call_status = 'failed'
     WHERE provider_call_id = ?
       AND call_status = 'active'`,
    [providerCallId.trim()]
  );

  return result.affectedRows === 1;
}

async function lookupPatientByPhone(phone) {
  const normalizedPhone = normalizeIndianPhone(phone);
  if (!normalizedPhone) return null;

  const [rows] = await pool.execute(
    `SELECT id, name, phone, age
     FROM patients
     WHERE phone = ?
     LIMIT 1`,
    [normalizedPhone]
  );

  return rows[0] || null;
}

// ==================================================
// EXPORTS
// ==================================================

module.exports = {
  normalizeIndianPhone,
  normalizePatientName,
  comparePatientNames,
  redactPhone,

  createCallSession,
  getActiveCallSession,
  lookupPatientByPhone,

  verifyPatientByCallerName,
  verifyPatientByAlternateNumber,
  registerAndVerifyCallerPatient,
  resolveOrRegisterBookingPatient,
  updateCallSessionProgress,

  completeCallSession,
  failCallSession,
};
