"use strict";

const { getClinicConfig } = require("../config/clinic");
const doctorProfileService = require("./doctorProfile.service");

// Domain 1: Clinic information (verified public website + env config; never invents schedules)
function buildClinicDomain() {
  const cfg = getClinicConfig();
  return {
    clinicName: cfg.clinicName || "Happy Morning Piles Clinic",
    receptionistName: cfg.receptionistName || "Apporva Gupta",
    location: cfg.location,
    phone: cfg.phone || "+91 70667 47811",
    landmark: cfg.landmark,
    googleMapsUrl: cfg.googleMapsUrl,
    timings: cfg.timings || null, // Not exposed publicly as fixed hours; configured via env/DB
    consultationFee: cfg.consultationFee || "₹500",
    treatmentApproach:
      "Ayurvedic injection therapy center offering OPD-based treatment for piles, fissure, fistula, and pilonidal sinus with no cuts and no hospital admission.",
    bookingInstructions:
      "Doctor selection is optional. Available dates are based on the doctor's visiting days from tomorrow onwards. Consultation fee is ₹500.",
    reportsPolicy: cfg.reportsPolicy || null,
    bookingForOthersAllowed: cfg.bookingForOthersAllowed !== false,
    paymentMethods: process.env.CLINIC_PAYMENT_METHODS || "Online payment (Razorpay) / clinic desk",
    onlineConsultation: process.env.CLINIC_ONLINE_CONSULTATION || null,
    emergencyNumber: cfg.emergencyNumber || "112",
    timezone: cfg.timezone || "Asia/Kolkata",
  };
}

// Domain 3: Informational health knowledge (10 website topics; NEVER injected in full into system prompt)
const HEALTH_KNOWLEDGE_ARTICLES = Object.freeze({
  piles: {
    topic: "piles",
    title: "Piles (Hemorrhoids)",
    keywords: ["piles", "hemorrhoid", "haemorrhoid", "bawasir", "mulvyadh", "मूळव्याध", "बवासीर"],
    summary:
      "Piles are swollen blood vessels around the lower rectum or anus. Common concerns include discomfort while sitting, bleeding during bowel movements, or swelling. A clinical examination is needed for accurate assessment.",
    specialty: "PROCTOLOGY",
  },
  fissure: {
    topic: "fissure",
    title: "Anal Fissure",
    keywords: ["fissure", "tear", "cut", "sharp pain", "फिशर"],
    summary:
      "An anal fissure is a small tear in the lining of the anal canal, often associated with sharp pain during or after passing stool and sometimes small amounts of bright red blood. Please consult a doctor for proper examination.",
    specialty: "PROCTOLOGY",
  },
  fistula: {
    topic: "fistula",
    title: "Anal Fistula",
    keywords: ["fistula", "bhagandar", "discharge", "भगंदर", "फिस्टुला"],
    summary:
      "A fistula is a small tunnel that can form near the anus, sometimes causing recurring swelling or discharge. Proper clinical evaluation is recommended to determine appropriate care.",
    specialty: "PROCTOLOGY",
  },
  pilonidal_sinus: {
    topic: "pilonidal_sinus",
    title: "Pilonidal Sinus",
    keywords: ["pilonidal", "sinus", "tailbone", "cyst"],
    summary:
      "Pilonidal sinus is a small tract or cyst near the tailbone area that may cause pain, swelling, or discharge. A specialist consultation is advised for assessment.",
    specialty: "PROCTOLOGY",
  },
  symptoms: {
    topic: "symptoms",
    title: "Common Anorectal Symptoms",
    keywords: ["symptom", "pain", "swelling", "itching", "burning", "लक्षण", "वेदना", "दर्द"],
    summary:
      "Common reasons people visit include pain while sitting, bleeding during bowel movements, itching, swelling, or recurring discharge. Because similar symptoms can have different causes, a clinical examination is required.",
    specialty: "PROCTOLOGY",
  },
  causes: {
    topic: "causes",
    title: "Common Contributing Factors",
    keywords: ["cause", "why", "constipation", "reason", "कारण"],
    summary:
      "Factors commonly linked with anorectal discomfort include chronic constipation, straining, low-fiber diet, prolonged sitting, and inadequate hydration. A doctor can review your specific history during consultation.",
    specialty: "PROCTOLOGY",
  },
  diet_lifestyle: {
    topic: "diet_lifestyle",
    title: "Diet and Lifestyle Guidance",
    keywords: ["diet", "food", "lifestyle", "water", "fiber", "exercise", "आहार"],
    summary:
      "General supportive habits include eating fiber-rich foods, drinking adequate water, avoiding straining, and taking breaks from prolonged sitting. Personalized dietary guidance is provided by the doctor after examination.",
    specialty: "PROCTOLOGY",
  },
  ayurvedic_injection_therapy: {
    topic: "ayurvedic_injection_therapy",
    title: "Ayurvedic Injection Therapy (OPD)",
    keywords: ["injection", "therapy", "treatment", "operation", "surgery", "ayurvedic", "उपचार", "इंजेक्शन"],
    summary:
      "Happy Morning Piles Clinic offers OPD-based Ayurvedic injection therapy combining traditional principles with modern evaluation, without cuts or hospital admission. Suitability is confirmed only after clinical assessment.",
    specialty: "PROCTOLOGY",
  },
  blood_in_stool: {
    topic: "blood_in_stool",
    title: "Blood in Stool",
    keywords: ["blood", "bleeding", "stool", "रक्त", "खून"],
    summary:
      "Blood in stool should always be evaluated by a doctor. For severe or uncontrolled bleeding, dizziness, or fainting, seek immediate emergency medical care or call 112 in India.",
    specialty: "PROCTOLOGY",
  },
  first_visit: {
    topic: "first_visit",
    title: "What to Expect on Your First Visit",
    keywords: ["first visit", "first time", "bring", "report", "expect", "prepare", "रिपोर्ट"],
    summary:
      "Your first visit includes a private consultation and clinical assessment. Bring any previous medical reports or prescriptions if you have them, though they are not mandatory.",
    specialty: null,
  },
});

// Lightweight in-memory cache (invalidated explicitly when clinic/doctor data changes)
const CACHE_TTL_MS = 5 * 60 * 1000;
let clinicCache = null;
let clinicCacheAt = 0;
let doctorsCache = null;
let doctorsCacheAt = 0;

function invalidateKnowledgeCache() {
  clinicCache = null;
  clinicCacheAt = 0;
  doctorsCache = null;
  doctorsCacheAt = 0;
}

function getClinicDataCached() {
  if (!clinicCache || Date.now() - clinicCacheAt > CACHE_TTL_MS) {
    clinicCache = buildClinicDomain();
    clinicCacheAt = Date.now();
  }
  return clinicCache;
}

function getClinicInformation(topic = "general") {
  const c = getClinicDataCached();
  switch (String(topic || "general").toLowerCase()) {
    case "address":
    case "location":
      return {
        clinicName: c.clinicName,
        location: c.location,
        landmark: c.landmark,
        googleMapsUrl: c.googleMapsUrl,
      };
    case "phone":
    case "contact":
      return { clinicName: c.clinicName, phone: c.phone, emergencyNumber: c.emergencyNumber };
    case "fee":
    case "consultation_fee":
      return { clinicName: c.clinicName, consultationFee: c.consultationFee };
    case "timings":
      return { clinicName: c.clinicName, timings: c.timings, timezone: c.timezone };
    case "treatment":
    case "services":
      return { clinicName: c.clinicName, treatmentApproach: c.treatmentApproach };
    case "booking":
      return { clinicName: c.clinicName, bookingInstructions: c.bookingInstructions, consultationFee: c.consultationFee };
    case "reports":
    case "reports_policy":
      return { reportsPolicy: c.reportsPolicy };
    case "payment":
      return { paymentMethods: c.paymentMethods };
    default:
      return { ...c };
  }
}

function getClinicContactInformation() {
  return getClinicInformation("contact");
}

function getClinicBookingInformation() {
  return getClinicInformation("booking");
}

async function getDoctorInformation(doctorId) {
  return doctorProfileService.getDoctorProfile(doctorId);
}

async function searchDoctorsBySpecialization(specialization) {
  if (!doctorsCache || Date.now() - doctorsCacheAt > CACHE_TTL_MS) {
    doctorsCache = await doctorProfileService.getAllActiveDoctors();
    doctorsCacheAt = Date.now();
  }
  const spec = String(specialization || "").trim().toLowerCase();
  if (!spec) return doctorsCache;
  return doctorsCache.filter((d) => {
    const p = String(d.specialization || "").toLowerCase();
    const s = String(d.secondary_specialization || "").toLowerCase();
    const e = (d.clinical_expertise || []).join(" ").toLowerCase();
    return p.includes(spec) || s.includes(spec) || e.includes(spec);
  });
}

function searchHealthKnowledge(query) {
  const norm = String(query || "").toLowerCase().trim();
  if (!norm) return [];
  const matches = [];
  for (const article of Object.values(HEALTH_KNOWLEDGE_ARTICLES)) {
    if (article.keywords.some((kw) => norm.includes(kw.toLowerCase()))) {
      matches.push(article);
    }
  }
  return matches.slice(0, 2); // Token-efficient cap: at most 2 relevant articles
}

function getTreatmentInformation(treatmentType) {
  const hits = searchHealthKnowledge(treatmentType || "ayurvedic injection");
  return hits.length > 0 ? hits[0] : HEALTH_KNOWLEDGE_ARTICLES.ayurvedic_injection_therapy;
}

module.exports = {
  HEALTH_KNOWLEDGE_ARTICLES,
  invalidateKnowledgeCache,
  getClinicInformation,
  getClinicContactInformation,
  getClinicBookingInformation,
  getDoctorInformation,
  searchDoctorsBySpecialization,
  searchHealthKnowledge,
  getTreatmentInformation,
};
