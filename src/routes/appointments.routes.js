const express = require("express");
const pool = require("../config/database");
const {
  getAvailableSlots,
  bookAppointment,
  rescheduleAppointment,
  cancelAppointment,
} = require("../services/appointment.service");

const router = express.Router();

// -----------------------------------------------------------------------------
// GET /api/appointments/available-slots?doctorId=1&date=YYYY-MM-DD
// -----------------------------------------------------------------------------

router.get("/available-slots", async (req, res) => {
  try {
    const result = await getAvailableSlots({
      doctorId: req.query.doctorId,
      date: req.query.date,
    });

    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Available slots error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch available slots",
    });
  }
});

// -----------------------------------------------------------------------------
// POST /api/appointments/book
// -----------------------------------------------------------------------------

router.post("/book", async (req, res) => {
  try {
    const { patientId, doctorId, date, startTime, contactPhone, callerPhone } = req.body;
    const appointment = await bookAppointment({
      patientId,
      doctorId,
      date,
      startTime,
      bookingSource: "voice",
      contactPhone: contactPhone || req.body.contact_phone || null,
      callerPhone: callerPhone || req.body.caller_phone || null,
    });

    return res.status(201).json({
      success: true,
      message: "Appointment booked successfully",
      appointment,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Appointment booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to book appointment",
    });
  }
});

// -----------------------------------------------------------------------------
// PATCH /api/appointments/:id/reschedule
// -----------------------------------------------------------------------------

router.patch("/:id/reschedule", async (req, res) => {
  try {
    const { doctorId, date, startTime } = req.body;
    const appointment = await rescheduleAppointment({
      appointmentId: req.params.id,
      doctorId,
      date,
      startTime,
    });

    return res.json({
      success: true,
      message: "Appointment rescheduled successfully",
      appointment,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Appointment reschedule error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reschedule appointment",
    });
  }
});

// -----------------------------------------------------------------------------
// PATCH /api/appointments/:id/cancel
// -----------------------------------------------------------------------------

router.patch("/:id/cancel", async (req, res) => {
  try {
    const appointment = await cancelAppointment({
      appointmentId: req.params.id,
    });

    return res.json({
      success: true,
      message: "Appointment cancelled successfully",
      appointment,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Appointment cancellation error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to cancel appointment",
    });
  }
});

// -----------------------------------------------------------------------------
// GET /api/appointments/patient/:patientId/history
// -----------------------------------------------------------------------------

router.get("/patient/:patientId/history", async (req, res) => {
  const patientId = Number(req.params.patientId);

  if (!Number.isSafeInteger(patientId) || patientId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Valid patient ID is required",
    });
  }

  try {
    const [patients] = await pool.execute(
      `SELECT id, name, phone
       FROM patients
       WHERE id = ?`,
      [patientId]
    );

    if (patients.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Patient not found",
      });
    }

    const [appointments] = await pool.execute(
      `SELECT
         a.id,
         a.doctor_id,
         d.name AS doctor_name,
         d.specialization,
         DATE_FORMAT(a.start_at, '%Y-%m-%d') AS appointment_date,
         TIME_FORMAT(a.start_at, '%H:%i:%s') AS start_time,
         TIME_FORMAT(a.end_at, '%H:%i:%s') AS end_time,
         a.status,
         a.booking_source,
         a.created_at
       FROM appointments a
       INNER JOIN doctors d ON d.id = a.doctor_id
       WHERE a.patient_id = ?
       ORDER BY a.start_at DESC`,
      [patientId]
    );

    return res.json({
      success: true,
      patient: patients[0],
      totalAppointments: appointments.length,
      appointments,
    });
  } catch (error) {
    console.error("Patient appointment history error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch appointment history",
    });
  }
});

module.exports = router;
