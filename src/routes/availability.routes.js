
const express = require("express");
const router = express.Router();
const pool = require("../config/database");
const appointmentService = require("../services/appointment.service");
const clinicKnowledge = require("../services/clinicKnowledge.service");
const { getTodayInKolkata, isValidYmd } = require("../utils/dateParser");

// GET /api/availability/locations
router.get("/locations", async (req, res) => {
  const info = clinicKnowledge.getClinicInformation("location");
  return res.json({
    success: true,
    locations: [
      {
        id: "primary",
        name: info.clinicName,
        address: info.location,
        landmark: info.landmark || null,
        timezone: "Asia/Kolkata",
      },
    ],
  });
});

// GET /api/availability/doctors
router.get("/doctors", async (req, res) => {
  try {
    const doctors = await appointmentService.listActiveDoctors();
    return res.json({ success: true, count: doctors.length, doctors });
  } catch (error) {
    console.error("Availability doctors API error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to retrieve available doctors" });
  }
});

// GET /api/availability/dates?doctorId=3&month=12&year=2026
router.get("/dates", async (req, res) => {
  try {
    const doctorId = Number(req.query.doctorId);
    const month = Number(req.query.month);
    const year = Number(req.query.year);
    if (!Number.isSafeInteger(doctorId) || doctorId <= 0 || month < 1 || month > 12 || year < 2020) {
      return res.status(400).json({ success: false, message: "Valid doctorId, month, and year are required" });
    }

    const today = getTodayInKolkata();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dates = [];
    const calendar = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (ymd < today) {
        calendar.push({ date: ymd, status: "past_date", availableSlots: 0 });
        continue;
      }
      const avail = await appointmentService.getAvailableSlots({ doctorId, date: ymd });
      const count = avail.slots ? avail.slots.length : 0;
      if (count > 0) {
        dates.push(ymd);
        calendar.push({ date: ymd, status: "available", availableSlots: count });
      } else {
        const zr = avail.meta?.zeroSlotReason;
        let status = "not_scheduled";
        if (zr === "all_slots_booked_or_blocked") {
          status = avail.meta?.occupiedCount > 0 ? "fully_booked" : "blocked";
        }
        calendar.push({ date: ymd, status, availableSlots: 0 });
      }
    }

    return res.json({
      success: true,
      doctorId,
      month,
      year,
      timezone: "Asia/Kolkata",
      dates,
      calendar,
    });
  } catch (error) {
    console.error("Availability dates API error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to retrieve available dates" });
  }
});

// GET /api/availability/slots?doctorId=3&date=2026-12-23
router.get("/slots", async (req, res) => {
  try {
    const doctorId = Number(req.query.doctorId);
    const date = String(req.query.date || "").trim();
    if (!Number.isSafeInteger(doctorId) || doctorId <= 0 || !isValidYmd(date)) {
      return res.status(400).json({ success: false, message: "Valid doctorId and date (YYYY-MM-DD) are required" });
    }

    const result = await appointmentService.getAvailableSlots({ doctorId, date });
    return res.json({
      success: true,
      doctorId,
      date,
      timezone: "Asia/Kolkata",
      appointmentDurationMinutes: result.appointmentDurationMinutes,
      totalSlots: result.totalSlots,
      slots: (result.slots || []).map((s) => ({ ...s, available: true })),
    });
  } catch (error) {
    console.error("Availability slots API error:", error.message);
    return res.status(error.statusCode || 500).json({ success: false, message: error.message || "Unable to retrieve slots" });
  }
});

// GET /api/availability/:doctorId
router.get("/:doctorId", async (req, res) => {
  try {
    const doctorId = Number(req.params.doctorId);

    if (!Number.isSafeInteger(doctorId) || doctorId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid doctor ID",
      });
    }

    const [doctors] = await pool.query(
      "SELECT id, name FROM doctors WHERE id = ? AND is_active = TRUE",
      [doctorId]
    );

    if (doctors.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Doctor not found",
      });
    }

    const [availability] = await pool.query(
      `SELECT day_of_week, start_time, end_time
       FROM doctor_availability
       WHERE doctor_id = ? AND is_available = TRUE
       ORDER BY day_of_week, start_time`,
      [doctorId]
    );

    res.json({
      success: true,
      doctor: doctors[0],
      availability,
    });
  } catch (error) {
    console.error("Availability API error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve doctor availability",
    });
  }
});

module.exports = router;
