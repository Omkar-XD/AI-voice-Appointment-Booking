
const express = require("express");
const router = express.Router();
const pool = require("../config/database");

// GET /api/doctors
router.get("/", async (req, res) => {
  try {
    const [doctors] = await pool.query(
      `SELECT id, name, specialization
       FROM doctors
       WHERE is_active = TRUE
       ORDER BY name ASC`
    );

    res.status(200).json({
      success: true,
      count: doctors.length,
      doctors,
    });
  } catch (error) {
    console.error("Doctors API error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve doctors",
    });
  }
});

// GET /api/doctors/:id/schedule
router.get("/:id/schedule", async (req, res) => {
  try {
    const doctorId = Number(req.params.id);
    if (!Number.isSafeInteger(doctorId) || doctorId <= 0) {
      return res.status(400).json({ success: false, message: "Invalid doctor ID" });
    }

    const [doctors] = await pool.query(
      `SELECT id, name, specialization, is_active
       FROM doctors
       WHERE id = ?`,
      [doctorId]
    );
    if (doctors.length === 0) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }

    const [weeklySchedule] = await pool.query(
      `SELECT day_of_week, start_time, end_time, slot_duration_minutes, effective_from, effective_to, is_available
       FROM doctor_availability
       WHERE doctor_id = ?
       ORDER BY day_of_week ASC, start_time ASC`,
      [doctorId]
    );

    let overrides = [];
    try {
      const [ovRows] = await pool.query(
        `SELECT DATE_FORMAT(override_date, '%Y-%m-%d') AS override_date, override_type, start_time, end_time, slot_duration_minutes, blocked_slots, reason
         FROM doctor_schedule_overrides
         WHERE (doctor_id = ? OR doctor_id IS NULL)
           AND override_date >= CURDATE()
         ORDER BY override_date ASC`,
        [doctorId]
      );
      overrides = ovRows;
    } catch (err) {
      if (err?.code !== "ER_NO_SUCH_TABLE") throw err;
    }

    return res.json({
      success: true,
      doctor: doctors[0],
      timezone: "Asia/Kolkata",
      weeklySchedule,
      overrides,
    });
  } catch (error) {
    console.error("Doctor schedule API error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to retrieve doctor schedule" });
  }
});

module.exports = router;
