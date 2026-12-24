"use strict";

const { getClinicConfig } = require("../config/clinic");
const appointmentService = require("../services/appointment.service");
const callSessionService = require("../services/callSession.service");
const clinicKnowledge = require("../services/clinicKnowledge.service");
const doctorProfileService = require("../services/doctorProfile.service");
const bookingNlu = require("../voice/bookingNlu");

const TOOL_DEFINITIONS = Object.freeze([
  {
    type: "function",
    function: {
      name: "check_availability",
      description: "Check real available appointment slots for a doctor on a given date (YYYY-MM-DD).",
      parameters: {
        type: "object",
        properties: {
          doctor_id: { type: "integer", description: "Optional active doctor ID." },
          doctor_name: { type: "string", description: "Optional doctor name if ID is unknown." },
          date: { type: "string", description: "Date in YYYY-MM-DD format." },
        },
        required: ["date"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_clinic_info",
      description: "Retrieve ONLY the requested verified clinic information or active doctor profile (qualifications, specialization, certifications, expertise). Never invent missing data.",
      parameters: {
        type: "object",
        properties: {
          topic: {
            type: "string",
            enum: [
              "timings",
              "location",
              "fee",
              "contact",
              "services",
              "reports_policy",
              "booking_for_others",
              "doctors",
              "emergency",
              "general",
            ],
          },
          doctor_name: {
            type: "string",
            description: "Optional doctor name to retrieve that specific active doctor's full profile.",
          },
          health_concern: {
            type: "string",
            description: "Optional health concern (e.g. piles, fistula, back pain) to retrieve matching specialty doctors without diagnosing.",
          },
        },
        required: ["topic"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_health_knowledge",
      description: "Retrieve concise informational summaries from approved clinic health guides (piles, fissure, fistula, pilonidal sinus, symptoms, causes, diet, Ayurvedic injection therapy, blood in stool, first visit). Informational only, never diagnostic.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Caller's health topic or question." },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "lookup_appointment",
      description: "Look up upcoming appointments for the currently verified patient only.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "verify_patient",
      description: "Verify patient identity using registered name and/or alternate phone number.",
      parameters: {
        type: "object",
        properties: {
          patient_name: { type: "string", description: "Full name stated by caller." },
          alternate_phone: { type: "string", description: "Optional 10-digit alternate registered mobile number." },
        },
        required: ["patient_name"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "request_booking_confirmation",
      description: "Prepare and ask the backend to read back full booking details for explicit confirmation before booking.",
      parameters: {
        type: "object",
        properties: {
          doctor_id: { type: "integer" },
          date: { type: "string", description: "YYYY-MM-DD" },
          start_time: { type: "string", description: "HH:MM or HH:MM:SS" },
          patient_name: { type: "string" },
          patient_age: { type: "integer" },
          reason_for_visit: { type: "string" },
          contact_phone: { type: "string" },
        },
        required: ["doctor_id", "date", "start_time"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "book_appointment",
      description: "Book the confirmed appointment. Only succeeds after backend confirms full playback and explicit caller YES.",
      parameters: {
        type: "object",
        properties: {
          doctor_id: { type: "integer" },
          date: { type: "string", description: "YYYY-MM-DD" },
          start_time: { type: "string", description: "HH:MM or HH:MM:SS" },
          reason_for_visit: { type: "string" },
        },
        required: ["doctor_id", "date", "start_time"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reschedule_appointment",
      description: "Reschedule an existing appointment for the verified patient after explicit confirmation.",
      parameters: {
        type: "object",
        properties: {
          appointment_id: { type: "integer" },
          doctor_id: { type: "integer" },
          date: { type: "string", description: "New date YYYY-MM-DD" },
          start_time: { type: "string", description: "New start time HH:MM or HH:MM:SS" },
        },
        required: ["appointment_id", "doctor_id", "date", "start_time"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cancel_appointment",
      description: "Cancel an existing appointment belonging to the verified patient after explicit confirmation.",
      parameters: {
        type: "object",
        properties: {
          appointment_id: { type: "integer" },
        },
        required: ["appointment_id"],
        additionalProperties: false,
      },
    },
  },
]);

function normalizeTimeToHhMmSs(raw) {
  const s = String(raw || "").trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{2}:\d{2}$/.test(s)) return `${s}:00`;
  const parsed = bookingNlu.parseSpokenTimeToHhMm(s);
  return parsed ? `${parsed}:00` : null;
}

function isValidYmd(date) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(date || "").trim());
}

function maskPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  return d.length >= 4 ? `******${d.slice(-4)}` : "";
}

function recordTrustedFactsFromResult(trustedFacts, toolName, result) {
  if (!trustedFacts || !result || !result.ok) return;
  trustedFacts.allowedTimes = trustedFacts.allowedTimes || [];
  trustedFacts.allowedDates = trustedFacts.allowedDates || [];
  trustedFacts.allowedFees = trustedFacts.allowedFees || [];
  trustedFacts.allowedPhones = trustedFacts.allowedPhones || [];
  trustedFacts.doctors = trustedFacts.doctors || [];

  if (toolName === "check_availability" && Array.isArray(result.slots)) {
    if (result.date) {
      trustedFacts.allowedDates.push(result.date, bookingNlu.formatDateForSpeech(result.date));
    }
    for (const s of result.slots) {
      if (s.startTime) {
        trustedFacts.allowedTimes.push(s.startTime, bookingNlu.formatTimeForSpeech(s.startTime));
      }
    }
    if (result.doctor?.name) {
      trustedFacts.doctors.push({ name: result.doctor.name });
    }
  }

  if (toolName === "get_clinic_info" && result.data) {
    if (Array.isArray(result.data.doctors)) {
      for (const d of result.data.doctors) {
        if (d?.name) trustedFacts.doctors.push({ name: d.name });
      }
    }
    if (result.data.consultationFee) {
      const m = String(result.data.consultationFee).match(/\d+/g) || [];
      trustedFacts.allowedFees.push(...m);
    }
  }

  if (toolName === "lookup_appointment" && Array.isArray(result.appointments)) {
    for (const appt of result.appointments) {
      if (appt.doctor_name) trustedFacts.doctors.push({ name: appt.doctor_name });
      if (appt.date) {
        trustedFacts.allowedDates.push(appt.date, bookingNlu.formatDateForSpeech(appt.date));
      }
      if (appt.startTime) {
        trustedFacts.allowedTimes.push(appt.startTime, bookingNlu.formatTimeForSpeech(appt.startTime));
      }
    }
  }

  if (toolName === "request_booking_confirmation" && result.confirmation) {
    const c = result.confirmation;
    if (c.doctorName) trustedFacts.doctors.push({ name: c.doctorName });
    if (c.date) trustedFacts.allowedDates.push(c.date, bookingNlu.formatDateForSpeech(c.date));
    if (c.startTime) {
      trustedFacts.allowedTimes.push(c.startTime, bookingNlu.formatTimeForSpeech(c.startTime));
    }
  }
}

async function executeControlledTool(toolName, rawArgs, ctx, deps = {}) {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  const svc = {
    listActiveDoctors: deps.listActiveDoctors || appointmentService.listActiveDoctors,
    getAvailableSlots: deps.getAvailableSlots || appointmentService.getAvailableSlots,
    bookAppointment: deps.bookAppointment || appointmentService.bookAppointment,
    persistProfileAndBookAppointment:
      deps.persistProfileAndBookAppointment || appointmentService.persistProfileAndBookAppointment,
    rescheduleAppointment: deps.rescheduleAppointment || appointmentService.rescheduleAppointment,
    cancelAppointment: deps.cancelAppointment || appointmentService.cancelAppointment,
    getPatientUpcomingAppointments:
      deps.getPatientUpcomingAppointments || appointmentService.getPatientUpcomingAppointments,
    verifyPatientByCallerName:
      deps.verifyPatientByCallerName || callSessionService.verifyPatientByCallerName,
    verifyPatientByAlternateNumber:
      deps.verifyPatientByAlternateNumber || callSessionService.verifyPatientByAlternateNumber,
    normalizeIndianPhone: deps.normalizeIndianPhone || callSessionService.normalizeIndianPhone,
    getClinicConfig: deps.getClinicConfig || getClinicConfig,
  };

  // Per-turn idempotency guard for mutation tools
  const mutationTools = new Set(["book_appointment", "reschedule_appointment", "cancel_appointment"]);
  const executedMutations = ctx.executedMutations || (ctx.executedMutations = new Map());
  if (mutationTools.has(toolName)) {
    const key = `${toolName}:${JSON.stringify(args)}`;
    if (executedMutations.has(key)) {
      return {
        ok: false,
        code: "DUPLICATE_TOOL_CALL",
        message: "This appointment operation was already attempted in this turn.",
        previousResult: executedMutations.get(key),
      };
    }
  }

  let result;
  try {
    switch (toolName) {
      case "search_health_knowledge": {
        const articles = clinicKnowledge.searchHealthKnowledge(args.query);
        result = {
          ok: true,
          query: args.query,
          informationalOnly: true,
          articles: articles.map((a) => ({
            topic: a.topic,
            title: a.title,
            summary: a.summary,
            specialty: a.specialty,
          })),
        };
        break;
      }

      case "get_clinic_info": {
        const clinicData = clinicKnowledge.getClinicInformation(args.topic || "general");
        if (args.topic === "doctors" || args.doctor_name || args.health_concern) {
          let matchedDoctors = [];
          if (args.doctor_name) {
            const match = await doctorProfileService.getDoctorByName(args.doctor_name);
            if (match.status === "matched" && match.doctor) {
              matchedDoctors = [match.doctor];
            } else if (match.status === "ambiguous") {
              matchedDoctors = match.candidates || [];
            }
          } else if (args.health_concern) {
            const concern = await doctorProfileService.findDoctorsForHealthConcern(args.health_concern);
            matchedDoctors = concern.doctors || [];
          } else {
            matchedDoctors = await doctorProfileService.getAllActiveDoctors();
          }

          result = {
            ok: true,
            topic: args.topic || "doctors",
            data: {
              clinicName: clinicData.clinicName,
              doctors: matchedDoctors.map((d) => ({
                id: d.id,
                name: d.name,
                specialization: d.specialization,
                secondary_specialization: d.secondary_specialization || null,
                qualifications: d.qualifications || null,
                certifications: d.certifications || null,
                clinical_expertise: d.clinical_expertise || [],
              })),
            },
          };
          break;
        }
        result = {
          ok: true,
          topic: args.topic || "general",
          data: clinicData,
        };
        break;
      }

      case "check_availability": {
        if (!isValidYmd(args.date)) {
          result = { ok: false, code: "INVALID_DATE", message: "Date must be YYYY-MM-DD." };
          break;
        }
        const doctors = await svc.listActiveDoctors();
        let doctor = null;
        if (Number.isInteger(args.doctor_id)) {
          doctor = doctors.find((d) => d.id === args.doctor_id) || null;
        } else if (args.doctor_name) {
          doctor = bookingNlu.matchDoctorFromList(args.doctor_name, doctors, { allowOrdinal: false }).doctor || null;
        } else if (ctx.activeDoctorRef?.id) {
          doctor = doctors.find((d) => d.id === ctx.activeDoctorRef.id) || null;
        } else if (ctx.selectedDoctor?.id) {
          doctor = doctors.find((d) => d.id === ctx.selectedDoctor.id) || null;
        }
        if (!doctor) {
          result = { ok: false, code: "DOCTOR_NOT_FOUND", message: "No matching active doctor found. Ask the caller which doctor they prefer." };
          break;
        }
        const avail = await svc.getAvailableSlots({ doctorId: doctor.id, date: args.date });
        const slots = (avail?.slots || []).slice(0, 3);
        result = {
          ok: true,
          doctor: { id: doctor.id, name: doctor.name },
          date: args.date,
          dateSpoken: bookingNlu.formatDateForSpeech(args.date),
          slots: slots.map((s) => ({
            startTime: s.startTime,
            spoken: bookingNlu.formatTimeForSpeech(s.startTime),
          })),
        };
        break;
      }

      case "lookup_appointment": {
        if (!ctx.identityVerified || !ctx.verifiedPatient?.id) {
          result = {
            ok: false,
            code: "VERIFICATION_REQUIRED",
            message: "Patient identity must be verified before looking up appointments.",
          };
          break;
        }
        const appointments = await svc.getPatientUpcomingAppointments(ctx.verifiedPatient.id);
        result = {
          ok: true,
          appointments: (appointments || []).map((a) => ({
            id: a.id,
            doctor_id: a.doctor_id,
            doctor_name: a.doctor_name,
            date: a.date,
            startTime: a.startTime,
          })),
        };
        break;
      }

      case "verify_patient": {
        if (!args.patient_name || !bookingNlu.isPlausiblePatientName(args.patient_name)) {
          result = { ok: false, code: "INVALID_NAME", message: "A valid full patient name is required." };
          break;
        }
        if (args.alternate_phone) {
          const normalized = svc.normalizeIndianPhone(args.alternate_phone);
          if (!normalized) {
            result = { ok: false, code: "INVALID_PHONE", message: "Invalid Indian mobile number." };
            break;
          }
          const verified = await svc.verifyPatientByAlternateNumber({
            callId: ctx.callId,
            alternatePhone: normalized,
            patientName: args.patient_name,
          });
          result = {
            ok: true,
            verified: true,
            patientId: verified.patientId,
            phoneMasked: maskPhone(normalized),
          };
        } else {
          const verified = await svc.verifyPatientByCallerName({
            callId: ctx.callId,
            patientName: args.patient_name,
          });
          result = {
            ok: true,
            verified: true,
            patientId: verified.patientId,
          };
        }
        break;
      }

      case "request_booking_confirmation": {
        if (!Number.isInteger(args.doctor_id) || !isValidYmd(args.date)) {
          result = { ok: false, code: "INVALID_ARGUMENTS", message: "doctor_id and valid date are required." };
          break;
        }
        const startTime = normalizeTimeToHhMmSs(args.start_time);
        if (!startTime) {
          result = { ok: false, code: "INVALID_TIME", message: "Invalid appointment time." };
          break;
        }
        const doctors = await svc.listActiveDoctors();
        const doctor = doctors.find((d) => d.id === args.doctor_id);
        if (!doctor) {
          result = { ok: false, code: "DOCTOR_NOT_FOUND", message: "Doctor not found." };
          break;
        }
        const avail = await svc.getAvailableSlots({ doctorId: doctor.id, date: args.date });
        const slot = (avail?.slots || []).find((s) => s.startTime === startTime);
        if (!slot) {
          result = {
            ok: false,
            code: "SLOT_UNAVAILABLE",
            message: "Requested slot is not available.",
            availableSlots: (avail?.slots || []).slice(0, 3).map((s) => ({
              startTime: s.startTime,
              spoken: bookingNlu.formatTimeForSpeech(s.startTime),
            })),
          };
          break;
        }
        result = {
          ok: true,
          requiresBackendConfirmationPlayback: true,
          confirmation: {
            doctorId: doctor.id,
            doctorName: doctor.name,
            date: args.date,
            startTime,
          },
        };
        break;
      }

      case "book_appointment": {
        // Strict backend authority: LLM can NEVER bypass full confirmation playback + explicit caller YES
        if (!ctx.confirmationFullyPlayed || !ctx.explicitCallerYes) {
          result = {
            ok: false,
            code: "CONFIRMATION_REQUIRED",
            message: "Cannot book before full confirmation read-back was played and caller explicitly confirmed YES.",
          };
          break;
        }
        if (!Number.isInteger(args.doctor_id) || !isValidYmd(args.date)) {
          result = { ok: false, code: "INVALID_ARGUMENTS", message: "doctor_id and valid date are required." };
          break;
        }
        const startTime = normalizeTimeToHhMmSs(args.start_time);
        if (!startTime) {
          result = { ok: false, code: "INVALID_TIME", message: "Invalid appointment time." };
          break;
        }
        if (ctx.expectedBooking && (
          ctx.expectedBooking.doctorId !== args.doctor_id ||
          ctx.expectedBooking.date !== args.date ||
          ctx.expectedBooking.startTime !== startTime
        )) {
          result = {
            ok: false,
            code: "CONFIRMATION_MISMATCH",
            message: "Booking payload does not match the slot confirmed by the caller.",
          };
          break;
        }
        const avail = await svc.getAvailableSlots({ doctorId: args.doctor_id, date: args.date });
        if (!(avail?.slots || []).some((s) => s.startTime === startTime)) {
          result = { ok: false, code: "SLOT_UNAVAILABLE", message: "Slot is no longer available." };
          break;
        }
        const booking = await svc.bookAppointment({
          patientId: ctx.verifiedPatient?.id,
          doctorId: args.doctor_id,
          date: args.date,
          startTime,
          bookingSource: "voice",
          reasonForVisit: args.reason_for_visit || ctx.patientComplaint || null,
          contactPhone: ctx.contactPhone || ctx.callerPhone || null,
          callerPhone: ctx.callerPhone || null,
        });
        result = { ok: true, appointment: booking };
        break;
      }

      case "reschedule_appointment": {
        if (!ctx.identityVerified || !ctx.verifiedPatient?.id) {
          result = { ok: false, code: "VERIFICATION_REQUIRED", message: "Patient identity verification required." };
          break;
        }
        if (!ctx.confirmationFullyPlayed || !ctx.explicitCallerYes) {
          result = {
            ok: false,
            code: "CONFIRMATION_REQUIRED",
            message: "Explicit confirmation after full read-back is required before rescheduling.",
          };
          break;
        }
        const startTime = normalizeTimeToHhMmSs(args.start_time);
        if (!Number.isInteger(args.appointment_id) || !Number.isInteger(args.doctor_id) || !isValidYmd(args.date) || !startTime) {
          result = { ok: false, code: "INVALID_ARGUMENTS", message: "Invalid reschedule arguments." };
          break;
        }
        const updated = await svc.rescheduleAppointment({
          appointmentId: args.appointment_id,
          doctorId: args.doctor_id,
          date: args.date,
          startTime,
          expectedPatientId: ctx.verifiedPatient.id,
        });
        result = { ok: true, appointment: updated };
        break;
      }

      case "cancel_appointment": {
        if (!ctx.identityVerified || !ctx.verifiedPatient?.id) {
          result = { ok: false, code: "VERIFICATION_REQUIRED", message: "Patient identity verification required." };
          break;
        }
        if (!ctx.confirmationFullyPlayed || !ctx.explicitCallerYes) {
          result = {
            ok: false,
            code: "CONFIRMATION_REQUIRED",
            message: "Explicit confirmation after full read-back is required before cancelling.",
          };
          break;
        }
        if (!Number.isInteger(args.appointment_id)) {
          result = { ok: false, code: "INVALID_ARGUMENTS", message: "appointment_id is required." };
          break;
        }
        const cancelled = await svc.cancelAppointment({
          appointmentId: args.appointment_id,
          expectedPatientId: ctx.verifiedPatient.id,
        });
        result = { ok: true, appointment: cancelled };
        break;
      }

      default:
        result = { ok: false, code: "UNKNOWN_TOOL", message: `Unknown tool: ${toolName}` };
    }
  } catch (err) {
    result = {
      ok: false,
      code: "TOOL_EXECUTION_ERROR",
      message: err?.message || "Tool execution failed",
    };
  }

  if (mutationTools.has(toolName)) {
    const key = `${toolName}:${JSON.stringify(args)}`;
    executedMutations.set(key, result);
  }
  recordTrustedFactsFromResult(ctx.trustedFacts, toolName, result);
  return result;
}

module.exports = {
  TOOL_DEFINITIONS,
  executeControlledTool,
};
