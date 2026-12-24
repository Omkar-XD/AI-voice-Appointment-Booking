
const express = require("express");
const router = express.Router();
const pool = require("../config/database");

// Convert Indian phone formats into canonical 10-digit format.
// Supported: 9876543210, +919876543210, 919876543210, 09876543210.
function normalizeIndianPhone(value) {
  if (typeof value !== "string") return null;

  const cleaned = value.trim().replace(/[()\s-]/g, "");

  if (!/^\+?\d+$/.test(cleaned)) return null;

  const digits = cleaned.replace(/^\+/, "");

  let normalized;

  if (/^[6-9]\d{9}$/.test(digits)) {
    normalized = digits;
  } else if (/^0[6-9]\d{9}$/.test(digits)) {
    normalized = digits.slice(1);
  } else if (/^91[6-9]\d{9}$/.test(digits)) {
    normalized = digits.slice(2);
  } else {
    return null;
  }

  return normalized;
}

// ============================================
// POST /api/patients/verify-caller
// Match incoming Plivo caller number with a patient
// ============================================

router.post("/verify-caller", async (req, res) => {
  try {
    const { callerNumber } = req.body;

    const normalizedPhone = normalizeIndianPhone(callerNumber);

    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "A valid Indian caller number is required",
      });
    }

    const [patients] = await pool.execute(
      `SELECT id
       FROM patients
       WHERE phone = ?
       LIMIT 1`,
      [normalizedPhone]
    );

    if (patients.length === 0) {
      return res.status(200).json({
        success: true,
        matchFound: false,
        verificationStatus: "unverified",
        message: "No registered patient matches this caller number",
      });
    }

    return res.status(200).json({
      success: true,
      matchFound: true,
      verificationStatus: "pending_name_confirmation",
      patientId: patients[0].id,
      message:
        "Registered caller number matched. Patient confirmation is still required.",
    });
  } catch (error) {
    console.error("Caller verification error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify caller number",
    });
  }
});

// ============================================
// GET /api/patients?phone=9876543210
// Find an existing patient using phone number
// ============================================

router.get("/", async (req, res) => {
  try {
    const normalizedPhone = normalizeIndianPhone(req.query.phone);

    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "A valid Indian phone number is required",
      });
    }

    const [patients] = await pool.execute(
      `SELECT id, name, phone, age, gender
       FROM patients
       WHERE phone = ?
       LIMIT 1`,
      [normalizedPhone]
    );

    if (patients.length === 0) {
      return res.status(200).json({
        success: true,
        exists: false,
        patient: null,
      });
    }

    return res.status(200).json({
      success: true,
      exists: true,
      patient: patients[0],
    });
  } catch (error) {
    console.error("Patient lookup error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve patient details",
    });
  }
});

// ============================================
// POST /api/patients
// Register a new patient
// ============================================

router.post("/", async (req, res) => {
  try {
    const { name, phone, age, gender } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid patient name is required (maximum 150 characters)",
      });
    }

    const normalizedPhone = normalizeIndianPhone(phone);

    if (!normalizedPhone) {
      return res.status(400).json({
        success: false,
        message: "Valid Indian phone number is required",
      });
    }

    if (
      age !== undefined &&
      (!Number.isInteger(age) || age < 0 || age > 120)
    ) {
      return res.status(400).json({
        success: false,
        message: "Age must be between 0 and 120",
      });
    }

    const allowedGenders = ["male", "female", "other"];

    if (
      gender !== undefined &&
      (
        typeof gender !== "string" ||
        !allowedGenders.includes(gender.toLowerCase())
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Gender must be male, female, or other",
      });
    }

    const normalizedGender = gender?.toLowerCase() ?? null;

    const [result] = await pool.execute(
      `INSERT INTO patients (name, phone, age, gender)
       VALUES (?, ?, ?, ?)`,
      [
        name.trim(),
        normalizedPhone,
        age ?? null,
        normalizedGender,
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Patient registered successfully",
      patient: {
        id: result.insertId,
        name: name.trim(),
        phone: normalizedPhone,
        age: age ?? null,
        gender: normalizedGender,
      },
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "A patient with this phone number already exists",
      });
    }

    console.error("Patient registration error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to register patient",
    });
  }
});

module.exports = router;
