
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const http = require("http");

const pool = require("./config/database");

const doctorsRoutes = require("./routes/doctors.routes");
const availabilityRoutes = require("./routes/availability.routes");
const patientsRoutes = require("./routes/patients.routes");
const appointmentsRoutes = require("./routes/appointments.routes");
const notificationsRoutes = require("./routes/notifications.routes");
const voiceRoutes = require("./routes/voice.routes");
const attachPlivoWebSocket = require("./voice/plivoStream");

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use("/api/doctors", doctorsRoutes);
app.use("/api/availability", availabilityRoutes);
app.use("/api/patients", patientsRoutes);
app.use("/api/appointments", appointmentsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/voice", voiceRoutes);

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Appointfy AI Voice Receptionist API is running",
  });
});

app.get("/health", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT 1 AS databaseConnected");

    res.json({
      success: true,
      server: "running",
      database:
        rows[0].databaseConnected === 1 ? "connected" : "disconnected",
    });
  } catch (error) {
    console.error("Health check error:", error.message);

    res.status(500).json({
      success: false,
      server: "running",
      database: "disconnected",
    });
  }
});

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

// Attach Plivo WebSocket to the same HTTP server.
attachPlivoWebSocket(server);

server.listen(PORT, () => {
  console.log(`Appointfy API running on port ${PORT}`);
});
