"use strict";

const pool = require("../config/database");
const appointmentService = require("./appointment.service");
const { resolveDoctorFromList } = require("./doctorResolver.service");

const SPECIALTY_KEYWORDS = [
  {
    specialty: "EMERGENCY",
    regex: /\b(chest pain|difficulty breathing|can'?t breathe|unconscious|uncontrolled bleeding|heart attack|stroke|severe bleeding|severe pain|unbearable pain|urgent medical|emergency|critical care|sudden severe)\b|छातीत दुख|श्वास घेण्यास त्रास|सीने में दर्द|सांस लेने में तकलीफ|अतिशय वेदना|तेज दर्द/iu,
  },
  {
    specialty: "PROCTOLOGY",
    regex: /\b(piles|hemorrhoids?|haemorrhoids?|fissures?|fistulas?|rectal bleeding|anal pain|anorectal|colorectal|pain (?:while|during) sitting|stool pain|bawasir|mulvyadh|bhagandar)\b|मूळव्याध|बवासीर|भगंदर|गुदद्वार|पाइल्स|फिशर|फिस्टुला|gudadwar/iu,
  },
  {
    specialty: "PHYSIOTHERAPY",
    regex: /\b(physio(?:therapy)?|back pain|neck pain|joint pain|joint movement|muscle stiffness|sports injur\w*|post[- ]?surg\w* rehab\w*|rehabilitation|mobility|musculoskeletal|biomechanic\w*|shoulder pain|knee pain)\b|पाठदुखी|कंबरदुखी|मानदुखी|सांधेदुखी|कमर दर्द|गर्दन दर्द|जोड़ों का दर्द|फिजिओथेरपी/iu,
  },
  {
    specialty: "GENERAL_MEDICINE",
    regex: /\b(general physician|general medicine|general doctor|cough|fever|cold|flu|viral|headache|weakness|body ache|sore throat|common infection|infection|fatigue|routine checkup|general health|bukhar|khansi|sardi)\b|बुखार|खांसी|खाँसी|सर्दी|सिरदर्द|कमजोरी|ताप|खोकला|डोकेदुखी|अशक्तपणा/iu,
  },
];

function classifyHealthConcernSpecialty(healthConcern) {
  const text = String(healthConcern || "").normalize("NFC").trim();
  if (!text) {
    return { specialty: null, emergencyConcern: false, confidence: "low" };
  }

  for (const entry of SPECIALTY_KEYWORDS) {
    if (entry.regex.test(text)) {
      return {
        specialty: entry.specialty,
        emergencyConcern: entry.specialty === "EMERGENCY",
        confidence: "high",
      };
    }
  }

  return { specialty: null, emergencyConcern: false, confidence: "low" };
}

function normalizeExpertise(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [raw];
    } catch {
      return raw.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

function mapDoctorRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    specialization: row.specialization || null,
    secondary_specialization: row.secondary_specialization || null,
    qualifications: row.qualifications || null,
    certifications: row.certifications || null,
    professional_bio: row.professional_bio || null,
    clinical_expertise: normalizeExpertise(row.clinical_expertise),
    is_active: Boolean(row.is_active),
  };
}

async function queryDoctorsWithOptionalProfiles(whereSql = "WHERE d.is_active = 1", params = []) {
  try {
    const [rows] = await pool.query(
      `SELECT
         d.id,
         d.name,
         d.specialization,
         d.is_active,
         dp.qualifications,
         dp.secondary_specialization,
         dp.certifications,
         dp.professional_bio,
         dp.clinical_expertise
       FROM doctors d
       LEFT JOIN doctor_profiles dp ON dp.doctor_id = d.id
       ${whereSql}
       ORDER BY d.id ASC`,
      params
    );
    return rows.map(mapDoctorRow);
  } catch (err) {
    // Graceful fallback if doctor_profiles migration has not yet been executed
    if (err?.code === "ER_NO_SUCH_TABLE") {
      const [rows] = await pool.query(
        `SELECT d.id, d.name, d.specialization, d.is_active
         FROM doctors d
         ${whereSql}
         ORDER BY d.id ASC`,
        params
      );
      return rows.map(mapDoctorRow);
    }
    throw err;
  }
}

async function getAllActiveDoctors() {
  return queryDoctorsWithOptionalProfiles("WHERE d.is_active = 1");
}

async function getDoctorById(doctorId) {
  const id = Number(doctorId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const rows = await queryDoctorsWithOptionalProfiles("WHERE d.id = ?", [id]);
  return rows[0] || null;
}

async function getDoctorProfile(doctorId) {
  return getDoctorById(doctorId);
}

async function getDoctorByName(name) {
  const doctors = await getAllActiveDoctors();
  return resolveDoctorFromList(name, doctors, { allowOrdinal: false });
}

async function getDoctorsBySpecialization(specialization) {
  const spec = String(specialization || "").trim().toLowerCase();
  if (!spec) return [];
  const doctors = await getAllActiveDoctors();
  return doctors.filter((d) => {
    const primary = String(d.specialization || "").toLowerCase();
    const secondary = String(d.secondary_specialization || "").toLowerCase();
    const expertiseText = d.clinical_expertise.join(" ").toLowerCase();
    return primary.includes(spec) || secondary.includes(spec) || expertiseText.includes(spec);
  });
}

async function findDoctorsForHealthConcern(healthConcern) {
  const classification = classifyHealthConcernSpecialty(healthConcern);
  if (classification.emergencyConcern) {
    return {
      specialty: "EMERGENCY",
      emergencyConcern: true,
      doctors: [],
    };
  }
  if (!classification.specialty) {
    return {
      specialty: null,
      emergencyConcern: false,
      doctors: [],
    };
  }
  const specTerm =
    classification.specialty === "PROCTOLOGY"
      ? "proctolog"
      : classification.specialty === "PHYSIOTHERAPY"
        ? "physiotherap"
        : classification.specialty === "GENERAL_MEDICINE"
          ? "general"
          : classification.specialty.toLowerCase();
  const matched = await getDoctorsBySpecialization(specTerm);
  return {
    specialty: classification.specialty,
    emergencyConcern: false,
    doctors: matched,
  };
}

async function getDoctorAvailability(doctorId, date) {
  return appointmentService.getAvailableSlots({ doctorId, date });
}

function formatDoctorProfileForSpeech(profile, options = {}) {
  if (!profile) return "";
  const parts = [];
  const name = String(profile.name || "").replace(/^dr\.?\s*/i, "").trim();
  const spec = profile.secondary_specialization
    ? `${profile.specialization} and ${profile.secondary_specialization}`
    : profile.specialization;
  if (spec) {
    parts.push(`Dr. ${name} specializes in ${spec}.`);
  } else {
    parts.push(`Dr. ${name} is one of our doctors.`);
  }
  if (profile.qualifications) {
    parts.push(`Qualifications: ${profile.qualifications}.`);
  }
  if (profile.certifications && options.includeCertifications !== false) {
    parts.push(`Certifications: ${profile.certifications}.`);
  }
  if (Array.isArray(profile.clinical_expertise) && profile.clinical_expertise.length > 0 && options.includeExpertise !== false) {
    parts.push(`Clinical expertise includes ${profile.clinical_expertise.slice(0, 4).join(", ")}.`);
  }
  return parts.join(" ");
}

module.exports = {
  classifyHealthConcernSpecialty,
  getAllActiveDoctors,
  getDoctorById,
  getDoctorProfile,
  getDoctorByName,
  getDoctorsBySpecialization,
  findDoctorsForHealthConcern,
  getDoctorAvailability,
  formatDoctorProfileForSpeech,
};
