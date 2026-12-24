
const WebSocket = require("ws");
const plivo = require("plivo");
const SarvamTtsService = require("../speech/sarvamTts.service");

const callSessionService = require("../services/callSession.service");
const appointmentService = require("../services/appointment.service");
const geminiService = require("../ai/gemini.service");
const bookingNlu = require("./bookingNlu");
const { normalizeNumbersForEnglishSpeech } = require("./numericSpeechNormalizer");
const numberNormalizer = require("./numberNormalizer");
const {
  extractSpokenNameCandidate,
  reconstructSpokenSpelling,
  formatSpellingForReadback,
} = require("./nameSpelling");
const {
  UTTERANCE_INTENTS,
  classifyUtterance,
  extractCorrectionValue,
  detectPhoneSelectionIntent,
} = require("./utteranceClassifier");
const {
  normalizeNameToEnglish,
  normalizeMedicalTextToEnglish,
} = require("./englishNormalizer");
const { getLocalizedPrompt, resolveLocalizedPrompt, pickDidntCatchPhrase } = require("./voicePrompts");
const {
  SUPPORTED_VOICE_LANGUAGE_SET,
  SUPPORTED_VOICE_LANGUAGES,
  normalizeLanguageCode: normalizeVoiceLanguageCode,
  getLanguageCapability,
} = require("../config/languages");
const {
  getClinicConfig,
  getClinicKnowledgeAnswer,
  detectDoctorDataMismatches,
} = require("../config/clinic");
const { VAD_STATES, createAudioPreprocessor } = require("./audioProcessor");
const waitPhrases = require("./waitPhrases");
const conversationService = require("../ai/conversation.service");
const doctorProfileService = require("./../services/doctorProfile.service");

const SUPPORTED_LANGUAGES = SUPPORTED_VOICE_LANGUAGE_SET;

const CALL_STATES = Object.freeze({
  INITIALIZING: "INITIALIZING",
  GREETING: "GREETING",
  WAITING_FOR_PATIENT_NAME: "WAITING_FOR_PATIENT_NAME",
  WAITING_FOR_PATIENT_AGE: "WAITING_FOR_PATIENT_AGE",
  WAITING_FOR_PHONE_SELECTION: "WAITING_FOR_PHONE_SELECTION",
  WAITING_FOR_NEW_PHONE_NUMBER: "WAITING_FOR_NEW_PHONE_NUMBER",
  CONFIRMING_NEW_PHONE_NUMBER: "CONFIRMING_NEW_PHONE_NUMBER",
  WAITING_FOR_PATIENT_RESPONSE: "WAITING_FOR_PATIENT_RESPONSE",
  CLARIFYING_INTENT: "CLARIFYING_INTENT",
  GENERAL_ENQUIRY: "GENERAL_ENQUIRY",
  WAITING_FOR_CALLER_NAME: "WAITING_FOR_CALLER_NAME",
  WAITING_FOR_SPELLING_CLARIFICATION: "WAITING_FOR_SPELLING_CLARIFICATION",
  CONFIRMING_SPELLED_NAME: "CONFIRMING_SPELLED_NAME",
  SPELLING_ACCEPTED: "SPELLING_ACCEPTED",
  VERIFYING_PATIENT_IDENTITY: "VERIFYING_PATIENT_IDENTITY",
  IDENTITY_VERIFIED: "IDENTITY_VERIFIED",
  IDENTITY_VERIFICATION_FAILED: "IDENTITY_VERIFICATION_FAILED",
  WAITING_FOR_UNMATCHED_NAME: "WAITING_FOR_UNMATCHED_NAME",
  WAITING_FOR_UNMATCHED_AGE: "WAITING_FOR_UNMATCHED_AGE",
  WAITING_FOR_ALTERNATE_PHONE: "WAITING_FOR_ALTERNATE_PHONE",
  WAITING_FOR_PHONE_CONFIRMATION: "WAITING_FOR_PHONE_CONFIRMATION",
  WAITING_FOR_ALTERNATE_NAME: "WAITING_FOR_ALTERNATE_NAME",
  WAITING_FOR_NEW_PATIENT_NAME: "WAITING_FOR_NEW_PATIENT_NAME",
  APPOINTMENT_INTENT: "APPOINTMENT_INTENT",
  HEALTH_ISSUE_INTAKE: "HEALTH_ISSUE_INTAKE",
  DOCTOR_RECOMMENDATION_CONFIRMATION: "DOCTOR_RECOMMENDATION_CONFIRMATION",
  DOCTOR_SELECTION: "DOCTOR_SELECTION",
  DATE_SELECTION: "DATE_SELECTION",
  AVAILABILITY_CHECK: "AVAILABILITY_CHECK",
  TIME_SELECTION: "TIME_SELECTION",
  BOOKING_CONFIRMATION: "BOOKING_CONFIRMATION",
  BOOKING_IN_PROGRESS: "BOOKING_IN_PROGRESS",
  BOOKING_SUCCESS: "BOOKING_SUCCESS",
  CANCEL_SUCCESS: "CANCEL_SUCCESS",
  RESCHEDULE_SUCCESS: "RESCHEDULE_SUCCESS",
  POST_ACTION_ASSISTANCE: "POST_ACTION_ASSISTANCE",
  BOOKING_FAILED: "BOOKING_FAILED",
  RESCHEDULE_FLOW: "RESCHEDULE_FLOW",
  CANCEL_FLOW: "CANCEL_FLOW",
  EMERGENCY_HANDLING: "EMERGENCY_HANDLING",
  VERIFIED: "VERIFIED",
  ENDING: "ENDING",
  FAILED: "FAILED",
  COMPLETED: "COMPLETED",
  DISCONNECTED: "DISCONNECTED",
});

const WAITING_STATES = Object.freeze([
  CALL_STATES.WAITING_FOR_PATIENT_NAME,
  CALL_STATES.WAITING_FOR_PATIENT_AGE,
  CALL_STATES.WAITING_FOR_PHONE_SELECTION,
  CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER,
  CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER,
  CALL_STATES.WAITING_FOR_PATIENT_RESPONSE,
  CALL_STATES.CLARIFYING_INTENT,
  CALL_STATES.GENERAL_ENQUIRY,
  CALL_STATES.WAITING_FOR_CALLER_NAME,
  CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION,
  CALL_STATES.CONFIRMING_SPELLED_NAME,
  CALL_STATES.WAITING_FOR_UNMATCHED_NAME,
  CALL_STATES.WAITING_FOR_UNMATCHED_AGE,
  CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
  CALL_STATES.WAITING_FOR_PHONE_CONFIRMATION,
  CALL_STATES.WAITING_FOR_ALTERNATE_NAME,
  CALL_STATES.WAITING_FOR_NEW_PATIENT_NAME,
  CALL_STATES.APPOINTMENT_INTENT,
  CALL_STATES.HEALTH_ISSUE_INTAKE,
  CALL_STATES.DOCTOR_RECOMMENDATION_CONFIRMATION,
  CALL_STATES.DOCTOR_SELECTION,
  CALL_STATES.DATE_SELECTION,
  CALL_STATES.TIME_SELECTION,
  CALL_STATES.BOOKING_CONFIRMATION,
  CALL_STATES.RESCHEDULE_FLOW,
  CALL_STATES.CANCEL_FLOW,
  CALL_STATES.EMERGENCY_HANDLING,
  CALL_STATES.POST_ACTION_ASSISTANCE,
]);

const WAITING_STATE_SET = new Set(WAITING_STATES);

const CONFIRMATION_STATES = Object.freeze([
  CALL_STATES.BOOKING_CONFIRMATION,
  CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER,
  CALL_STATES.CONFIRMING_SPELLED_NAME,
  CALL_STATES.WAITING_FOR_PHONE_CONFIRMATION,
]);

const CONFIRMATION_STATE_SET = new Set(CONFIRMATION_STATES);

const STATE_SAFETY_POLICY = Object.freeze(
  Object.fromEntries(
    WAITING_STATES.map((state) => [
      state,
      Object.freeze({
        silenceTimeout: true,
        cutoffRecovery: true,
        fullyHeardCheck: true,
        confirmationProtected:
          CONFIRMATION_STATE_SET.has(state) ||
          state === CALL_STATES.RESCHEDULE_FLOW ||
          state === CALL_STATES.CANCEL_FLOW,
      }),
    ])
  )
);

const CLOSING_PROMPT_IDS = new Set([
  "bookingSuccess",
  "rescheduleSuccess",
  "cancelSuccess",
  "bookingRejected",
  "silenceGoodbye",
  "closingHandoff",
  "rescheduleFailed",
  "cancelFailed",
  "verificationFallback",
  "emergencyAdvice",
]);

const NON_QUESTION_PROMPT_IDS = new Set([
  "turnTimeoutApology",
  "didntCatch",
  "silenceGoodbye",
  "waitPhrase",
]);

const LANGUAGE_CONFIDENCE_THRESHOLD = 0.75;
const BARGE_IN_RMS_THRESHOLD = Number(process.env.BARGE_IN_RMS_THRESHOLD || 900);
const BARGE_IN_CONSECUTIVE_FRAMES = Number(process.env.BARGE_IN_CONSECUTIVE_FRAMES || 5);
const MAX_PENDING_AUDIO = 100;
const MAX_PENDING_TRANSCRIPTS = 5;
const MAX_VERIFICATION_ATTEMPTS = 3;
const MAX_PHONE_SELECTION_ATTEMPTS = 3;
const DUPLICATE_TRANSCRIPT_WINDOW_MS = 2000;
const MAX_SEEN_TRANSCRIPT_IDS = 100;
const PLAYBACK_TIMEOUT_BASE_MS = 10000;
const PLAYBACK_TIMEOUT_PER_CHAR_MS = 120;
const PHONE_CHUNK_TIMEOUT_MS = 1500;
const MAX_SPOKEN_SLOTS = 3;

const CALL_INTENTS = Object.freeze({
  BOOK: "book",
  RESCHEDULE: "reschedule",
  CANCEL: "cancel",
  GENERAL: "general",
});

const GREETING =
  "Hello! Welcome to Happy Morning Clinic. I am Apporva Gupta. How may I help you today?";

function normalizeLanguageCode(code) {
  return normalizeVoiceLanguageCode(code);
}

function getLanguageGroup(language) {
  if (language.startsWith("hi")) return "hi";
  if (language.startsWith("mr")) return "mr";
  return "en";
}

function detectCallIntent(text) {
  if (typeof text !== "string") return CALL_INTENTS.GENERAL;

  const normalized = text.trim().toLowerCase();
  if (!normalized) return CALL_INTENTS.GENERAL;

  // Check cancel and reschedule before book because phrases like
  // "cancel my appointment" also contain the word "appointment".
  if (
    /\b(cancel|cancelling|canceling|cancellation)\b/.test(normalized) ||
    /(रद्द|कॅन्सल|कैंसल)/.test(normalized)
  ) {
    return CALL_INTENTS.CANCEL;
  }

  if (
    /\b(reschedule|rescheduling|postpone|change|shift|move)\b/.test(normalized) ||
    /(रीशेड्यूल|बदल|बदला|पुढे)/.test(normalized)
  ) {
    return CALL_INTENTS.RESCHEDULE;
  }

  if (
    /\b(book|booking|schedule|appointment|consult|consultation)\b/.test(normalized) ||
    /(बुक|बुकिंग|अपॉइंटमेंट|नोंदणी|भेट)/.test(normalized)
  ) {
    return CALL_INTENTS.BOOK;
  }

  return CALL_INTENTS.GENERAL;
}

function getIntentPrefix(intent, language) {
  const group = getLanguageGroup(language);

  const prefixes = {
    en: {
      [CALL_INTENTS.BOOK]: "Sure, I can help you book an appointment.",
      [CALL_INTENTS.RESCHEDULE]: "Sure, I can help you reschedule your appointment.",
      [CALL_INTENTS.CANCEL]: "Sure, I can help you cancel your appointment.",
      [CALL_INTENTS.GENERAL]: "",
    },
    hi: {
      [CALL_INTENTS.BOOK]: "जी बिल्कुल, मैं अपॉइंटमेंट बुक करने में आपकी मदद कर सकती हूँ।",
      [CALL_INTENTS.RESCHEDULE]: "जी बिल्कुल, मैं आपका अपॉइंटमेंट रीशेड्यूल करने में मदद कर सकती हूँ।",
      [CALL_INTENTS.CANCEL]: "जी बिल्कुल, मैं आपका अपॉइंटमेंट कैंसल करने में मदद कर सकती हूँ।",
      [CALL_INTENTS.GENERAL]: "",
    },
    mr: {
      [CALL_INTENTS.BOOK]: "हो नक्कीच, मी अपॉइंटमेंट बुक करण्यात तुमची मदत करू शकते.",
      [CALL_INTENTS.RESCHEDULE]: "हो नक्कीच, मी तुमची अपॉइंटमेंट रीशेड्यूल करण्यात मदत करू शकते.",
      [CALL_INTENTS.CANCEL]: "हो नक्कीच, मी तुमची अपॉइंटमेंट कॅन्सल करण्यात मदत करू शकते.",
      [CALL_INTENTS.GENERAL]: "",
    },
  };

  return prefixes[group][intent] || "";
}

function getPrompt(step, language, intent = CALL_INTENTS.GENERAL) {
  const prompts = {
    en: {
      callerName:
        "Thank you. Before we continue, please tell me the patient's full name as registered with the clinic.",

      unmatchedName:
        "Thank you. May I know the patient's full name?",

      unmatchedAge:
        "Thank you. May I know the patient's age?",

      unclearAge:
        "I'm sorry, I couldn't catch the age. Could you please repeat the patient's age?",

      alternatePhone:
        "Thank you. Would you like to continue with this mobile number you are calling from, or tell me another registered 10 digit mobile number?",

      askAlternateDigits:
        "Please tell me the 10 digit registered mobile number.",

      alternateName:
        "Thank you. Now please tell me the patient's full name as registered with the clinic.",

      newPatientName:
        "Sure, I can register you with this mobile number. Please tell me your full name.",

      registeredAndVerified:
        "Thank you. You are now registered with this mobile number and your details are verified.",

      verified:
        "Thank you. Your details have been verified.",

      appointmentIntent:
        "Your identity has been verified. Would you like to book a new appointment, reschedule an existing appointment, or cancel an appointment?",

      askInitialIntent:
        "Please tell me if you would like to book a new appointment, reschedule an existing appointment, or cancel an appointment.",

      retry:
        "I could not verify those details. Please try again.",

      retryPhone:
        "I did not understand that phone number properly. Please repeat the patient's 10 digit registered mobile number.",

      sameCallerPhone:
        "That is the number you are calling from, which is not registered. Please tell me a different 10 digit mobile number registered with the clinic.",

      failed:
        "I am unable to verify your details on this call. Please contact the clinic directly for assistance.",
    },

    hi: {
      callerName:
        "धन्यवाद। आगे बढ़ने से पहले कृपया मरीज का क्लिनिक में रजिस्टर किया हुआ पूरा नाम बताइए।",

      unmatchedName:
        "धन्यवाद। कृपया मरीज का पूरा नाम बताइए।",

      unmatchedAge:
        "धन्यवाद। कृपया मरीज की उम्र बताइए।",

      unclearAge:
        "माफ़ कीजिए, मैं उम्र नहीं समझ पाई। कृपया मरीज की उम्र दोबारा बताइए।",

      alternatePhone:
        "धन्यवाद। क्या आप इसी मोबाइल नंबर से आगे बढ़ना चाहते हैं, या कोई दूसरा रजिस्टर किया हुआ 10 अंकों का मोबाइल नंबर बताना चाहते हैं?",

      askAlternateDigits:
        "कृपया रजिस्टर किया हुआ 10 अंकों का मोबाइल नंबर बताइए।",

      alternateName:
        "धन्यवाद। अब कृपया मरीज का रजिस्टर किया हुआ पूरा नाम बताइए।",

      newPatientName:
        "जी बिल्कुल, मैं आपका रजिस्ट्रेशन इसी मोबाइल नंबर से कर देती हूँ। कृपया अपना पूरा नाम बताइए।",

      registeredAndVerified:
        "धन्यवाद। आपका इस मोबाइल नंबर से रजिस्ट्रेशन हो गया है और आपकी जानकारी सत्यापित हो गई है।",

      verified:
        "धन्यवाद। आपकी जानकारी सत्यापित हो गई है।",

      appointmentIntent:
        "आपकी पहचान सत्यापित हो गई है। क्या आप नया अपॉइंटमेंट बुक करना चाहते हैं, मौजूदा अपॉइंटमेंट रीशेड्यूल करना चाहते हैं, या अपॉइंटमेंट कैंसल करना चाहते हैं?",

      askInitialIntent:
        "कृपया बताइए कि आप नया अपॉइंटमेंट बुक करना चाहते हैं, रीशेड्यूल करना चाहते हैं, या अपॉइंटमेंट कैंसल करना चाहते हैं?",

      retry:
        "दी गई जानकारी सत्यापित नहीं हो सकी। कृपया दोबारा कोशिश करें।",

      retryPhone:
        "मुझे वह मोबाइल नंबर ठीक से समझ नहीं आया। कृपया मरीज का रजिस्टर किया हुआ 10 अंकों का मोबाइल नंबर फिर से बताइए।",

      sameCallerPhone:
        "यह वही नंबर है जिससे आप कॉल कर रहे हैं और यह रजिस्टर नहीं है। कृपया क्लिनिक में रजिस्टर कोई दूसरा 10 अंकों का मोबाइल नंबर बताइए।",

      failed:
        "इस कॉल पर आपकी जानकारी सत्यापित नहीं हो सकी। कृपया सहायता के लिए सीधे क्लिनिक से संपर्क करें।",
    },

    mr: {
      callerName:
        "धन्यवाद. पुढे जाण्यापूर्वी कृपया क्लिनिकमध्ये नोंदणी केलेले रुग्णाचे पूर्ण नाव सांगा.",

      unmatchedName:
        "धन्यवाद. कृपया रुग्णाचे पूर्ण नाव सांगा.",

      unmatchedAge:
        "धन्यवाद. कृपया रुग्णाचे वय सांगा.",

      unclearAge:
        "माफ करा, मला वय नीट समजले नाही. कृपया रुग्णाचे वय पुन्हा सांगा.",

      alternatePhone:
        "धन्यवाद. तुम्हाला याच मोबाइल नंबरवरून पुढे जायचे आहे, की दुसरा नोंदणीकृत १० अंकी मोबाइल नंबर सांगायचा आहे?",

      askAlternateDigits:
        "कृपया नोंदणीकृत १० अंकी मोबाइल नंबर सांगा.",

      alternateName:
        "धन्यवाद. आता कृपया क्लिनिकमध्ये नोंदणी केलेले रुग्णाचे पूर्ण नाव सांगा.",

      newPatientName:
        "हो नक्कीच, मी तुमची नोंदणी याच मोबाइल नंबरवरून करते. कृपया तुमचे पूर्ण नाव सांगा.",

      registeredAndVerified:
        "धन्यवाद. तुमची या मोबाइल नंबरवरून नोंदणी झाली आहे आणि माहिती पडताळली गेली आहे.",

      verified:
        "धन्यवाद. तुमची माहिती पडताळली गेली आहे.",

      appointmentIntent:
        "तुमची ओळख पटली आहे. तुम्हाला नवीन अपॉइंटमेंट बुक करायची आहे, सध्याची अपॉइंटमेंट रीशेड्यूल करायची आहे, की अपॉइंटमेंट कॅन्सल करायची आहे?",

      askInitialIntent:
        "कृपया सांगा की तुम्हाला नवीन अपॉइंटमेंट बुक करायची आहे, रीशेड्यूल करायची आहे, की कॅन्सल करायची आहे?",

      retry:
        "दिलेली माहिती पडताळता आली नाही. कृपया पुन्हा प्रयत्न करा.",

      retryPhone:
        "मला तो मोबाइल नंबर नीट समजला नाही. कृपया रुग्णाचा नोंदणीकृत १० अंकी मोबाइल नंबर पुन्हा सांगा.",

      sameCallerPhone:
        "हा तुम्ही कॉल करत असलेलाच नंबर आहे आणि तो नोंदणीकृत नाही. कृपया क्लिनिकमध्ये नोंदणी केलेला दुसरा १० अंकी मोबाइल नंबर सांगा.",

      failed:
        "या कॉलवर तुमची माहिती पडताळता आली नाही. कृपया मदतीसाठी थेट क्लिनिकशी संपर्क साधा.",
    },
  };

  const group = prompts[getLanguageGroup(language)];
  const basePrompt = group[step];

  if (
    (step === "callerName" || step === "unmatchedName") &&
    intent !== CALL_INTENTS.GENERAL
  ) {
    const prefix = getIntentPrefix(intent, language);
    if (prefix) {
      const cleanedBase = basePrompt.replace(/^(Thank you\.|धन्यवाद।|धन्यवाद\.)\s*/u, "");
      return `${prefix} ${cleanedBase}`;
    }
  }

  return basePrompt;
}

const SPOKEN_DIGIT_WORDS = {
  "0": "0",
  zero: "0",
  oh: "0",
  o: "0",
  "शून्य": "0",
  "जीरो": "0",
  "1": "1",
  one: "1",
  won: "1",
  "एक": "1",
  "2": "2",
  two: "2",
  to: "2",
  too: "2",
  "दो": "2",
  "दोन": "2",
  "3": "3",
  three: "3",
  "तीन": "3",
  "4": "4",
  four: "4",
  for: "4",
  "चार": "4",
  "5": "5",
  five: "5",
  "पांच": "5",
  "पाँच": "5",
  "पाच": "5",
  "6": "6",
  six: "6",
  "छह": "6",
  "छः": "6",
  "सहा": "6",
  "7": "7",
  seven: "7",
  "सात": "7",
  "8": "8",
  eight: "8",
  ate: "8",
  "आठ": "8",
  "9": "9",
  nine: "9",
  "नौ": "9",
  "नऊ": "9",
  shunya: "0",
  ek: "1",
  do: "2",
  don: "2",
  teen: "3",
  char: "4",
  chaar: "4",
  paanch: "5",
  paach: "5",
  pach: "5",
  chhah: "6",
  che: "6",
  saha: "6",
  saat: "7",
  sat: "7",
  aath: "8",
  ath: "8",
  nau: "9",
  nav: "9",
  naau: "9",
};

const TENS_WORDS = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

function convertDevanagariNumerals(text) {
  return text.replace(/[\u0966-\u096F]/g, (ch) =>
    String(ch.charCodeAt(0) - 0x0966)
  );
}

function normalizePhoneTranscript(text) {
  if (typeof text !== "string") return "";

  return convertDevanagariNumerals(text.normalize("NFC"))
    .toLowerCase()
    // Preserve Unicode letters (\p{L}), combining marks/vowel signs (\p{M}), and digits (\p{N}).
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchIndianPhoneDigits(digits) {
  if (typeof digits !== "string") return null;
  if (/^[6-9]\d{9}$/.test(digits)) return digits;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits.slice(2);
  if (/^0[6-9]\d{9}$/.test(digits)) return digits.slice(1);
  return null;
}

function extractPhoneDigits(text) {
  if (typeof text !== "string") return "";

  const normalized = normalizePhoneTranscript(text);
  if (!normalized) return "";

  const directDigits = normalized.replace(/[^0-9]/g, "");
  if (matchIndianPhoneDigits(directDigits)) {
    return directDigits;
  }

  const tokens = normalized.split(" ").filter(Boolean);

  let digits = "";
  let repeatCount = 1;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    if (token === "double") {
      repeatCount = 2;
      continue;
    }
    if (token === "triple") {
      repeatCount = 3;
      continue;
    }

    if (/^[0-9]+$/.test(token)) {
      // Only apply double/triple unambiguously to a single digit token.
      if (repeatCount > 1 && token.length === 1) {
        digits += token.repeat(repeatCount);
      } else {
        digits += token;
      }
      repeatCount = 1;
      continue;
    }

    if (TENS_WORDS[token] !== undefined) {
      let value = TENS_WORDS[token];
      if (value >= 20 && i + 1 < tokens.length) {
        const nextDigit = SPOKEN_DIGIT_WORDS[tokens[i + 1]];
        if (nextDigit !== undefined && Number(nextDigit) >= 1 && Number(nextDigit) <= 9) {
          value += Number(nextDigit);
          i++;
        }
      }
      digits += String(value);
      repeatCount = 1;
      continue;
    }

    const mapped = SPOKEN_DIGIT_WORDS[token];
    if (mapped !== undefined) {
      digits += mapped.repeat(repeatCount);
      repeatCount = 1;
      continue;
    }

    repeatCount = 1;
  }

  return digits || directDigits;
}

function mergePhoneDigitChunk(existingBuffer, newDigits) {
  if (!existingBuffer) return newDigits;
  if (!newDigits) return existingBuffer;

  // Cumulative STT final transcript (contains all previously buffered digits + new ones).
  if (newDigits.startsWith(existingBuffer)) {
    return newDigits;
  }

  // Exact trailing duplicate.
  if (existingBuffer.endsWith(newDigits)) {
    return existingBuffer;
  }

  // Overlap-aware deduplication for >= 3-digit overlaps.
  const maxOverlap = Math.min(existingBuffer.length, newDigits.length);
  for (let overlap = maxOverlap; overlap >= 3; overlap--) {
    if (existingBuffer.endsWith(newDigits.slice(0, overlap))) {
      return existingBuffer + newDigits.slice(overlap);
    }
  }

  return existingBuffer + newDigits;
}

function extractIndianPhone(text) {
  return matchIndianPhoneDigits(extractPhoneDigits(text));
}

function createDefaultSarvamSttWs() {
  const sarvamUrl = new URL(
    "wss://api.sarvam.ai/speech-to-text-realtime/ws"
  );

  sarvamUrl.searchParams.set("language_code", "auto");
  sarvamUrl.searchParams.set("model", "saaras:v4");
  sarvamUrl.searchParams.set("stream_type", "fast");
  sarvamUrl.searchParams.set("encoding", "linear16");
  sarvamUrl.searchParams.set("sample_rate", "8000");
  sarvamUrl.searchParams.set("endpointing", "vad");

  return new WebSocket(sarvamUrl, {
    headers: {
      "Api-Subscription-Key": process.env.SARVAM_API_KEY,
    },
  });
}

function normalizeTranscriptText(text) {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

const WEAK_TRANSCRIPT_FILLERS = new Set([
  "o", "a", "i", "uh", "um", "hmm", "hm", "ah", "oh", "eh", "er", "mm", "mhm",
  "हं", "हम्", "हम्म", "हम", "अं", "अह", "आ", "आह", "उं", "ओ", "ओह", "ए", "ह",
]);

function isWeakFillerOrNoiseTranscript(text) {
  if (typeof text !== "string") return true;
  const clean = text
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!clean) return true;
  if (clean.length <= 1 && !/^\d$/.test(clean)) return true;
  const words = clean.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => WEAK_TRANSCRIPT_FILLERS.has(w));
}

function getSarvamTranscriptId(message) {
  return (
    message?.utterance_id ||
    message?.transcript_id ||
    message?.id ||
    null
  );
}

function wantsToRegisterWithCallerNumber(text) {
  return detectPhoneSelectionIntent(text) === "USE_INCOMING_CALLER_NUMBER";
}

function wantsToProvideAnotherNumber(text) {
  return detectPhoneSelectionIntent(text) === "USE_ALTERNATE_PHONE_NUMBER";
}

function computeLinear16Rms(base64Audio) {
  if (typeof base64Audio !== "string" || !base64Audio) return 0;
  try {
    const buf = Buffer.from(base64Audio, "base64");
    const sampleCount = Math.floor(buf.length / 2);
    if (sampleCount === 0) return 0;
    let sumSquares = 0;
    for (let i = 0; i < sampleCount; i++) {
      const sample = buf.readInt16LE(i * 2);
      sumSquares += sample * sample;
    }
    return Math.sqrt(sumSquares / sampleCount);
  } catch {
    return 0;
  }
}

async function defaultHangupPlivoCall(
  callUuid,
  clientFactory = (authId, authToken) => new plivo.Client(authId, authToken)
) {
  if (!callUuid || !process.env.PLIVO_AUTH_ID || !process.env.PLIVO_AUTH_TOKEN) {
    return { attempted: false, reason: "plivo_credentials_not_configured" };
  }
  const client = clientFactory(
    process.env.PLIVO_AUTH_ID,
    process.env.PLIVO_AUTH_TOKEN
  );
  await client.calls.hangup(callUuid);
  return { attempted: true, reason: "plivo_call_hung_up" };
}

function attachPlivoWebSocket(server, deps = {}) {
  const {
    getActiveCallSession = callSessionService.getActiveCallSession,
    lookupPatientByPhone = callSessionService.lookupPatientByPhone,
    verifyPatientByCallerName = callSessionService.verifyPatientByCallerName,
    verifyPatientByAlternateNumber = callSessionService.verifyPatientByAlternateNumber,
    registerAndVerifyCallerPatient = callSessionService.registerAndVerifyCallerPatient,
    resolveOrRegisterBookingPatient = callSessionService.resolveOrRegisterBookingPatient,
    updateCallSessionProgress = callSessionService.updateCallSessionProgress,
    completeCallSession = callSessionService.completeCallSession,
    failCallSession = callSessionService.failCallSession,
    normalizeIndianPhone = callSessionService.normalizeIndianPhone,
    listActiveDoctors = appointmentService.listActiveDoctors,
    getDoctorAvailabilityDays = appointmentService.getDoctorAvailabilityDays,
    getAvailableSlots = appointmentService.getAvailableSlots,
    findNextAvailableDate = appointmentService.findNextAvailableDate,
    bookAppointment = appointmentService.bookAppointment,
    persistProfileAndBookAppointment = appointmentService.persistProfileAndBookAppointment,
    rescheduleAppointment = appointmentService.rescheduleAppointment,
    cancelAppointment = appointmentService.cancelAppointment,
    getAppointmentByBookingCode = appointmentService.getAppointmentByBookingCode,
    saveCancellationReason = appointmentService.saveCancellationReason,
    getPatientUpcomingAppointments = appointmentService.getPatientUpcomingAppointments,
    getClinicCurrentDateTime = appointmentService.getClinicCurrentDateTime,
    interpretAppointmentTurn = null,
    localizeSpeechText = geminiService.localizeSpeechText,
    transliterateNameToEnglish = geminiService.transliterateNameToEnglish,
    translateMedicalTextToEnglish = geminiService.translateMedicalTextToEnglish,
    interpretDateWithSarvam = conversationService.interpretDateWithSarvam,
    interpretTurnWithSarvam = conversationService.interpretTurnWithSarvam,
    geminiFallbackEnabled = process.env.GEMINI_FALLBACK_ENABLED === "true",
    TtsService = SarvamTtsService,
    createSarvamSttWs = createDefaultSarvamSttWs,
    hangupPlivoCall = defaultHangupPlivoCall,
    waitPhraseDelayMs = 1500,
    turnTimeoutMs = 8000,
    cutoffRecoveryMs = 2000,
    cutoffSilentWaitMs = 1000,
    emptyTranscriptTimeoutMs = 1500,
    silenceTimeoutMs = 8000,
    maxSilenceReprompts = 1,
    llmConversationEnabled = process.env.LLM_CONVERSATION_ENABLED === "true",
    runConversationTurn = conversationService.runConversationTurn,
    llmFetchImpl = globalThis.fetch,
    llmFirstTokenTimeoutMs = 3000,
  } = deps;

  if (!deps.TtsService && process.env.SARVAM_API_KEY) {
    waitPhrases.preloadWaitPhrases({ TtsService }).catch(() => { });
  }

  const wss = new WebSocket.Server({
    server,
    path: "/api/voice/stream",
  });

  wss.on("connection", (plivoWs) => {
    console.log("[VOICE] Plivo WebSocket connected");

    if (!process.env.SARVAM_API_KEY && !deps.createSarvamSttWs) {
      console.error("[VOICE] SARVAM_API_KEY is missing");
      plivoWs.close(1011, "Speech service unavailable");
      return;
    }

    let isCallActive = true;
    let hasStarted = false;
    let isProcessingTurn = false;
    let isAiSpeaking = false;
    let greetingStarted = false;

    let callId = null;
    let streamId = null;
    let session = null;

    let ttsService = null;
    let ttsReadyPromise = null;

    let currentLanguage = "en-IN";
    let detectedLanguage = "en-IN";
    let utteranceLanguage = "en-IN";
    let detectedLanguageConfidence = null;
    let preferredConversationLanguage = "en-IN";
    let lastConfirmedConversationLanguage = "en-IN";
    let currentUtteranceLanguage = "en-IN";
    let sttDetectedLanguage = null;
    let sttLanguage = "auto";
    let ttsPlaybackLanguage = "en-IN";
    let ttsLanguage = "en-IN";
    let pendingLanguageSwitchCandidate = null;
    let pendingUnsupportedLanguage = null;
    let lastQuestionAsked = null;
    let callIntent = CALL_INTENTS.GENERAL;
    let conversationState = CALL_STATES.INITIALIZING;
    let verificationAttempts = 0;
    let recognizedName = null;
    let nameExtractionConfidence = null;
    let nameUnderstandingStatus = "none";
    let spellingConfirmed = false;
    let confirmedSpelling = null;
    let identityVerified = false;
    let verificationStatus = null;
    let candidatePatientId = null;
    let phoneSelectionAttempts = 0;
    const comparedNameCandidates = new Set();
    let pendingSpelledName = null;
    let spellingOriginState = null;
    let spellingAttempts = 0;
    let alternatePhone = null;
    let phoneMode = null; // "existing" | "new"
    let registeredPhone = null;
    let pendingPatientName = null;
    let originalPatientNameTranscript = null;
    let pendingPatientAge = null;
    let pendingPhoneCandidate = null;
    let patientComplaint = null;
    let originalComplaintTranscript = null;
    let pendingDateCandidate = null;
    let pendingTimeCandidate = null;
    let verifiedPatientPhone = null;
    let suggestedNextDate = null;
    let phoneDigitBuffer = "";
    let phoneChunkTimer = null;
    let checkpointCounter = 0;
    let outOfScopeCount = 0;
    const fieldStatus = {
      name: "missing",
      age: "missing",
      phone: "missing",
      complaint: "missing",
      doctor: "missing",
      date: "missing",
      time: "missing",
    };

    // Post-verification appointment state (strictly per-call)
    let verifiedPatient = null;
    let matchedPatientByPhone = null;
    let activeDoctors = [];
    let selectedDoctor = null;
    let pendingRecommendedDoctor = null;
    let pendingAlternativeDoctors = [];
    let recentClinicTopics = [];
    let doctorMismatchLogged = false;
    let activeDoctorRef = null;
    let lastMentionedDoctors = [];
    let selectedDate = null;
    let availableSlots = [];
    let lastAnnouncedSlots = [];
    let slotBatchOffset = 0;
    let selectedSlot = null;
    let bookingCommitted = false;
    let bookedAppointment = null;
    let lastBookedCode = null;
    let pendingRepeatBookingCode = false;
    let patientAppointments = [];
    let rescheduleState = null;
    let cancelState = null;

    const pendingAudio = [];
    const pendingTranscripts = [];
    const seenTranscriptIds = new Set();
    const pendingCheckpoints = new Map();
    let lastAcceptedTranscript = null;
    let transcriptSeq = 0;
    let latestTranscriptSeq = 0;
    let playbackGenerationId = 0;
    let activePlaybackGeneration = 0;
    let lastInterruptedGenerationId = 0;
    let lastSpokenPrompt = null;
    let vadConsecutiveSpeechFrames = 0;
    let lastAudioFrameAtMs = 0;
    let lastVadSpeechEndAtMs = 0;
    let activeTurnTiming = null;
    let isCallEnding = false;
    let callTerminationPromise = null;
    let lastWaitPhrase = null;
    let lastWaitPhraseNormalized = null;
    let isPlayingWaitPhrase = false;
    let waitPhraseTimer = null;
    let turnTimeoutTimer = null;
    let waitPhrasePlayedForTurn = false;
    let turnReplyStarted = false;
    let turnTimedOut = false;
    let lastQuestionRecord = null;
    let cutoffRecoveryTimer = null;
    let emptyTranscriptTimer = null;
    let silenceTimeoutTimer = null;
    let silenceRepromptCount = 0;
    let lastUsableTranscriptAtMs = 0;
    let lastSpeechEndDurationMs = 0;
    let lastDidntCatchPhrase = null;
    const conversationHistory = [];
    let dateRetryCount = 0;
    const callExecutedMutations = new Map();
    const audioProcessor = createAudioPreprocessor();

    const callStartedAt = Date.now();

    function logVoice(event, details = {}) {
      const parts = [
        `[VOICE]`,
        `callId=${callId || "pending"}`,
        `streamId=${streamId || "pending"}`,
        `state=${conversationState}`,
        `lock=${isProcessingTurn}`,
        `queueLength=${pendingTranscripts.length}`,
        `event=${event}`,
      ];

      for (const [key, value] of Object.entries(details)) {
        if (value === undefined || value === null) continue;
        const formatted =
          typeof value === "string"
            ? JSON.stringify(value)
            : String(value);
        parts.push(`${key}=${formatted}`);
      }

      console.log(parts.join(" "));
    }

    function transitionState(nextState, reason) {
      const prevState = conversationState;
      if (prevState === nextState) return true;

      if (
        prevState === CALL_STATES.COMPLETED ||
        prevState === CALL_STATES.FAILED ||
        prevState === CALL_STATES.DISCONNECTED
      ) {
        logVoice("state_transition_rejected", {
          prevState,
          attemptedState: nextState,
          reason,
        });
        return false;
      }

      conversationState = nextState;
      logVoice("CALL_STATE_CHANGED", {
        prevState,
        newState: nextState,
        transition: `${prevState} -> ${nextState}`,
        reason,
      });
      return true;
    }

    function isPlivoOpen() {
      return (
        isCallActive &&
        plivoWs.readyState === WebSocket.OPEN
      );
    }

    function resolveAllCheckpoints() {
      for (const [name, entry] of pendingCheckpoints.entries()) {
        clearTimeout(entry.timer);
        pendingCheckpoints.delete(name);
        entry.resolve(false);
      }
    }

    function clearPhoneBuffer() {
      phoneDigitBuffer = "";
      if (phoneChunkTimer) {
        clearTimeout(phoneChunkTimer);
        phoneChunkTimer = null;
      }
    }

    function cancelTurnWaitTimers() {
      if (waitPhraseTimer) {
        clearTimeout(waitPhraseTimer);
        waitPhraseTimer = null;
      }
      if (turnTimeoutTimer) {
        clearTimeout(turnTimeoutTimer);
        turnTimeoutTimer = null;
      }
    }

    function getWaitPhraseStep() {
      if (
        conversationState === CALL_STATES.AVAILABILITY_CHECK ||
        conversationState === CALL_STATES.DOCTOR_SELECTION ||
        conversationState === CALL_STATES.DATE_SELECTION ||
        conversationState === CALL_STATES.TIME_SELECTION
      ) {
        return "availability";
      }
      if (conversationState === CALL_STATES.BOOKING_IN_PROGRESS) {
        return "booking_save";
      }
      if (
        conversationState === CALL_STATES.RESCHEDULE_FLOW ||
        conversationState === CALL_STATES.CANCEL_FLOW ||
        conversationState === CALL_STATES.VERIFYING_PATIENT_IDENTITY
      ) {
        return "appointment_lookup";
      }
      return "default";
    }

    function isWaitingState(state = conversationState) {
      return WAITING_STATE_SET.has(state);
    }

    function isClosingMessageActive() {
      if (
        conversationState === CALL_STATES.BOOKING_SUCCESS ||
        (conversationState === CALL_STATES.CANCEL_SUCCESS && cancelState?.step !== "ask_reason") ||
        conversationState === CALL_STATES.RESCHEDULE_SUCCESS ||
        conversationState === CALL_STATES.ENDING
      ) {
        return true;
      }
      return Boolean(lastQuestionRecord && CLOSING_PROMPT_IDS.has(lastQuestionRecord.promptId));
    }

    function isProtectedPlaybackActive() {
      return isConfirmationActive() || isClosingMessageActive();
    }

    function isConfirmationActive() {
      if (CONFIRMATION_STATE_SET.has(conversationState)) return true;
      if (conversationState === CALL_STATES.RESCHEDULE_FLOW && rescheduleState?.step === "confirm") {
        return true;
      }
      if (conversationState === CALL_STATES.CANCEL_FLOW && cancelState?.step === "confirm") {
        return true;
      }
      return false;
    }

    function clearCutoffRecoveryTimer() {
      if (cutoffRecoveryTimer) {
        clearTimeout(cutoffRecoveryTimer);
        cutoffRecoveryTimer = null;
      }
    }

    function clearEmptyTranscriptTimer() {
      if (emptyTranscriptTimer) {
        clearTimeout(emptyTranscriptTimer);
        emptyTranscriptTimer = null;
      }
    }

    function clearSilenceTimeoutTimer() {
      if (silenceTimeoutTimer) {
        clearTimeout(silenceTimeoutTimer);
        silenceTimeoutTimer = null;
      }
    }

    function clearConversationSafetyTimers() {
      clearCutoffRecoveryTimer();
      clearEmptyTranscriptTimer();
      clearSilenceTimeoutTimer();
    }

    async function repeatLastQuestion(promptIdOverride = null, prefix = "") {
      if (!isPlivoOpen() || isCallEnding) return;
      const record = lastQuestionRecord;
      if (!record || !record.text) {
        const fallback = getLocalizedPrompt("silenceReprompt", currentLanguage);
        const text = prefix ? `${prefix} ${fallback}` : fallback;
        await speak(text, promptIdOverride || "silenceReprompt", {
          localized: true,
          isRepeat: true,
        });
        return;
      }
      const text = prefix ? `${prefix} ${record.text}` : record.text;
      await speak(text, promptIdOverride || record.promptId || "repeatPrompt", {
        ...(record.options || {}),
        localized: true,
        isRepeat: true,
      });
    }

    function scheduleCutoffRecovery(delayOverrideMs = null) {
      clearCutoffRecoveryTimer();
      if (!cutoffRecoveryMs || cutoffRecoveryMs <= 0) return;
      const snapshot = lastQuestionRecord;
      if (!snapshot || !snapshot.cutOff) return;
      const interruptedAtMs = snapshot.interruptedAtMs || Date.now();
      const waitMs = delayOverrideMs !== null ? delayOverrideMs : cutoffRecoveryMs;

      cutoffRecoveryTimer = setTimeout(() => {
        cutoffRecoveryTimer = null;
        if (!isPlivoOpen() || isCallEnding || isProcessingTurn || isAiSpeaking) return;
        if (lastUsableTranscriptAtMs >= interruptedAtMs) return;
        if (!lastQuestionRecord || !lastQuestionRecord.cutOff || lastQuestionRecord.fullyPlayed) return;

        // Wait until the caller finishes speaking AND has been silent for ~1 s
        const vadDiag = audioProcessor.getDiagnostics();
        const isCallerStillSpeaking =
          vadDiag.vadState === VAD_STATES.SPEECH_DETECTED ||
          vadDiag.vadState === VAD_STATES.SPEECH_PROCESSING;
        const msSinceSpeech = vadDiag.lastSpeechAtMs > 0 ? Date.now() - vadDiag.lastSpeechAtMs : Infinity;

        if (isCallerStillSpeaking || msSinceSpeech < cutoffSilentWaitMs) {
          scheduleCutoffRecovery(Math.max(250, cutoffSilentWaitMs - Math.min(cutoffSilentWaitMs, msSinceSpeech)));
          return;
        }

        logVoice("cutoff_repeat_triggered", {
          promptId: lastQuestionRecord.promptId,
          state: conversationState,
          elapsedMs: Date.now() - interruptedAtMs,
        });
        repeatLastQuestion(lastQuestionRecord.promptId).catch(() => { });
      }, waitMs);
      cutoffRecoveryTimer.unref?.();
    }

    function speakDidntCatchAndRepeat() {
      const prefix = pickDidntCatchPhrase(currentLanguage, lastDidntCatchPhrase);
      lastDidntCatchPhrase = prefix;
      return repeatLastQuestion("didntCatch", prefix);
    }

    function scheduleEmptyTranscriptCheck(speechDurationMs = 0) {
      clearEmptyTranscriptTimer();
      if (!emptyTranscriptTimeoutMs || emptyTranscriptTimeoutMs <= 0) return;
      if (!isPlivoOpen() || isCallEnding || isAiSpeaking || isProcessingTurn) return;
      if (!isWaitingState()) return;

      const speechEndedAtMs = Date.now();
      lastSpeechEndDurationMs = speechDurationMs || 0;

      emptyTranscriptTimer = setTimeout(() => {
        emptyTranscriptTimer = null;
        if (!isPlivoOpen() || isCallEnding || isAiSpeaking || isProcessingTurn) return;
        if (!isWaitingState()) return;
        if (lastUsableTranscriptAtMs >= speechEndedAtMs) return;

        logVoice("empty_transcript_after_speech", {
          state: conversationState,
          speechDurationMs: lastSpeechEndDurationMs,
          silenceMs: Date.now() - speechEndedAtMs,
        });

        speakDidntCatchAndRepeat().catch(() => { });
      }, emptyTranscriptTimeoutMs);
      emptyTranscriptTimer.unref?.();
    }

    function scheduleSilenceTimeout() {
      clearSilenceTimeoutTimer();
      if (!silenceTimeoutMs || silenceTimeoutMs <= 0) return;
      if (!isPlivoOpen() || isCallEnding || !isWaitingState()) return;

      const scheduledAtMs = Date.now();
      silenceTimeoutTimer = setTimeout(() => {
        silenceTimeoutTimer = null;
        if (!isPlivoOpen() || isCallEnding || isAiSpeaking || isProcessingTurn) return;
        if (!isWaitingState()) return;

        if (silenceRepromptCount < maxSilenceReprompts) {
          silenceRepromptCount += 1;
          logVoice("silence_reprompt", {
            state: conversationState,
            attempt: silenceRepromptCount,
            maxAttempts: maxSilenceReprompts,
            silenceMs: Date.now() - scheduledAtMs,
          });
          const silencePrefix = getLocalizedPrompt("silenceReprompt", currentLanguage);
          repeatLastQuestion("silenceReprompt", silencePrefix).catch(() => { });
        } else {
          logVoice("silence_goodbye", {
            state: conversationState,
            attempts: silenceRepromptCount,
            silenceMs: Date.now() - scheduledAtMs,
          });
          terminateCallAfterHandoff({
            promptKey: "silenceGoodbye",
            reason: "silence_timeout_goodbye",
            sessionStatus: "completed",
          }).catch(() => { });
        }
      }, silenceTimeoutMs);
      silenceTimeoutTimer.unref?.();
    }

    function canPlayWaitPhraseNow() {
      if (!isPlivoOpen() || isCallEnding || isAiSpeaking || turnReplyStarted || turnTimedOut) {
        return false;
      }
      if (isProtectedPlaybackActive()) {
        return false;
      }
      const vadDiag = audioProcessor.getDiagnostics();
      if (
        vadDiag.vadState === VAD_STATES.SPEECH_DETECTED ||
        vadDiag.vadState === VAD_STATES.SPEECH_PROCESSING
      ) {
        return false;
      }
      if (
        conversationState === CALL_STATES.INITIALIZING ||
        conversationState === CALL_STATES.GREETING ||
        conversationState === CALL_STATES.ENDING
      ) {
        return false;
      }
      return true;
    }

    function playWaitPhraseFromCache(step, elapsedMs) {
      if (waitPhrasePlayedForTurn || !canPlayWaitPhraseNow()) return;

      const phrase = waitPhrases.pickWaitPhrase(currentLanguage, step, lastWaitPhrase);
      if (!phrase) return;

      const chunks = waitPhrases.getCachedWaitPhraseAudio(currentLanguage, phrase);
      if (!chunks || chunks.length === 0) return;

      waitPhrasePlayedForTurn = true;
      lastWaitPhrase = phrase;
      lastWaitPhraseNormalized = normalizeTranscriptText(phrase);
      isPlayingWaitPhrase = true;
      isAiSpeaking = true;

      const myGeneration = ++playbackGenerationId;
      activePlaybackGeneration = myGeneration;

      logVoice("wait_phrase_played", {
        step,
        elapsedMs,
        language: normalizeLanguageCode(currentLanguage),
        cachedChunks: chunks.length,
        playbackGenerationId: myGeneration,
      });

      for (const chunk of chunks) {
        if (!isPlivoOpen() || myGeneration !== playbackGenerationId) break;
        sendAudioToPlivo(chunk, myGeneration);
      }

      if (isPlivoOpen() && myGeneration === playbackGenerationId) {
        const checkpointName = `cp-${++checkpointCounter}-waitPhrase`;
        waitForPlaybackCheckpoint(checkpointName, phrase.length).finally(() => {
          if (myGeneration === playbackGenerationId) {
            isPlayingWaitPhrase = false;
            isAiSpeaking = false;
          }
        });
      }
    }

    function startTurnWaitTimers(turnStartedAtMs) {
      cancelTurnWaitTimers();
      waitPhrasePlayedForTurn = false;
      turnReplyStarted = false;
      turnTimedOut = false;

      if (waitPhraseDelayMs > 0) {
        waitPhraseTimer = setTimeout(() => {
          waitPhraseTimer = null;
          playWaitPhraseFromCache(getWaitPhraseStep(), Date.now() - turnStartedAtMs);
        }, waitPhraseDelayMs);
      }

      if (turnTimeoutMs > 0) {
        turnTimeoutTimer = setTimeout(() => {
          turnTimeoutTimer = null;
          if (!isPlivoOpen() || isCallEnding || turnReplyStarted || turnTimedOut) return;
          turnTimedOut = true;
          logVoice("turn_processing_timeout", {
            step: getWaitPhraseStep(),
            elapsedMs: Date.now() - turnStartedAtMs,
            language: normalizeLanguageCode(currentLanguage),
          });
          const apology = waitPhrases.getTimeoutApology(currentLanguage);
          speak(apology, "turnTimeoutApology", { localized: true, isRepeat: true }).catch(() => { });
        }, turnTimeoutMs);
      }
    }

    function cleanup() {
      if (!isCallActive) return;

      isCallActive = false;
      isAiSpeaking = false;
      isPlayingWaitPhrase = false;
      cancelTurnWaitTimers();
      clearConversationSafetyTimers();
      clearPhoneBuffer();
      resolveAllCheckpoints();

      if (
        conversationState === CALL_STATES.BOOKING_SUCCESS ||
        conversationState === CALL_STATES.CANCEL_SUCCESS ||
        conversationState === CALL_STATES.RESCHEDULE_SUCCESS
      ) {
        transitionState(CALL_STATES.COMPLETED, "call_cleanup");
      } else if (
        conversationState !== CALL_STATES.FAILED &&
        conversationState !== CALL_STATES.COMPLETED &&
        conversationState !== CALL_STATES.DISCONNECTED
      ) {
        transitionState(CALL_STATES.DISCONNECTED, "call_disconnected");
        if (callId && !bookingCommitted && session?.verification_status !== "verified") {
          failCallSession(callId).catch(() => { });
        }
      }

      playbackGenerationId++;
      isAiSpeaking = false;
      vadConsecutiveSpeechFrames = 0;
      pendingAudio.length = 0;
      pendingTranscripts.length = 0;

      logVoice("audio_capture_terminated", {
        reason: "call_cleanup",
        ...audioProcessor.getDiagnostics(),
      });
      if (ttsService) {
        ttsService.interrupt?.();
        ttsService.close();
        ttsService = null;
      }

      if (
        sarvamWs &&
        (
          sarvamWs.readyState === WebSocket.OPEN ||
          sarvamWs.readyState === WebSocket.CONNECTING
        )
      ) {
        sarvamWs.close();
      }
    }

    function sendAudioToPlivo(audio, chunkGeneration = activePlaybackGeneration) {
      if (
        !isPlivoOpen() ||
        typeof audio !== "string" ||
        !audio ||
        chunkGeneration !== playbackGenerationId
      ) {
        return false;
      }

      if (
        !isPlayingWaitPhrase &&
        activeTurnTiming &&
        activeTurnTiming.ttsRequestAtMs !== null &&
        activeTurnTiming.firstTtsChunkAtMs === null
      ) {
        const nowChunkMs = Date.now();
        if (nowChunkMs >= activeTurnTiming.ttsRequestAtMs) {
          activeTurnTiming.firstTtsChunkAtMs = nowChunkMs;
          activeTurnTiming.playbackStartedAtMs = nowChunkMs;
        }
      }

      plivoWs.send(
        JSON.stringify({
          event: "playAudio",
          media: {
            contentType: "audio/x-l16",
            sampleRate: 8000,
            payload: audio,
          },
        }),
        (error) => {
          if (error) {
            logVoice("plivo_audio_send_failed", {
              error: error.message,
            });
          }
        }
      );

      return true;
    }

    function interruptPlayback(reason = "barge_in") {
      if (!isAiSpeaking && pendingCheckpoints.size === 0) {
        return false;
      }
      if (lastInterruptedGenerationId === playbackGenerationId && !isAiSpeaking) {
        return false;
      }

      const wasPlayingWaitPhrase = isPlayingWaitPhrase;
      const interruptedGen = playbackGenerationId;
      lastInterruptedGenerationId = playbackGenerationId;
      playbackGenerationId++;
      vadConsecutiveSpeechFrames = 0;
      isAiSpeaking = false;
      isPlayingWaitPhrase = false;
      clearSilenceTimeoutTimer();

      if (
        !wasPlayingWaitPhrase &&
        reason !== "real_reply_ready" &&
        !isCallEnding &&
        lastQuestionRecord &&
        lastQuestionRecord.generationId === interruptedGen &&
        !lastQuestionRecord.fullyPlayed
      ) {
        lastQuestionRecord.cutOff = true;
        lastQuestionRecord.keyDetailsSpoken = false;
        lastQuestionRecord.interruptedAtMs = Date.now();
        logVoice("question_cut_off", {
          promptId: lastQuestionRecord.promptId,
          state: conversationState,
          reason,
          isConfirmation: lastQuestionRecord.isConfirmation,
          playbackGenerationId: interruptedGen,
        });
        scheduleCutoffRecovery();
      }

      if (isPlivoOpen()) {
        const clearPayload = { event: "clearAudio" };
        if (streamId) {
          clearPayload.streamId = streamId;
        }
        plivoWs.send(JSON.stringify(clearPayload), (error) => {
          if (error) {
            logVoice("plivo_clear_audio_failed", { error: error.message });
          }
        });
      }

      for (const [cpName, entry] of pendingCheckpoints.entries()) {
        clearTimeout(entry.timer);
        pendingCheckpoints.delete(cpName);
        entry.resolve(false);
      }

      ttsService?.interrupt?.();

      logVoice("tts_interrupted", {
        playbackGenerationId,
        reason,
      });
      logVoice("tts_playback_cancelled", {
        playbackGenerationId,
        reason,
      });

      return true;
    }

    // Start TTS connection immediately.
    ttsService = new TtsService({
      languageCode: "en-IN",
      onAudioChunk: (audio) => sendAudioToPlivo(audio, activePlaybackGeneration),
    });

    const ttsStartedAt = Date.now();

    ttsReadyPromise = ttsService.connect()
      .then(() => {
        logVoice("tts_preconnected", {
          durationMs: Date.now() - ttsStartedAt,
          ttsStatus: "connected",
        });
        return true;
      })
      .catch((error) => {
        logVoice("tts_preconnect_failed", {
          ttsStatus: "failed",
          error: error.message,
        });
        return false;
      });

    function waitForPlaybackCheckpoint(checkpointName, estimatedTextLength) {
      if (!isPlivoOpen()) {
        return Promise.resolve(false);
      }

      const timeoutMs = Math.max(
        PLAYBACK_TIMEOUT_BASE_MS,
        estimatedTextLength * PLAYBACK_TIMEOUT_PER_CHAR_MS
      );

      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingCheckpoints.delete(checkpointName);
          logVoice("playback_checkpoint_timeout", {
            checkpoint: checkpointName,
            timeoutMs,
          });
          resolve(false);
        }, timeoutMs);

        pendingCheckpoints.set(checkpointName, { resolve, timer });

        const payload = {
          event: "checkpoint",
          name: checkpointName,
        };
        if (streamId) {
          payload.streamId = streamId;
        }

        plivoWs.send(JSON.stringify(payload), (error) => {
          if (error) {
            clearTimeout(timer);
            pendingCheckpoints.delete(checkpointName);
            logVoice("playback_checkpoint_send_failed", {
              checkpoint: checkpointName,
              error: error.message,
            });
            resolve(false);
          }
        });
      });
    }

    async function speak(text, promptId, options = {}) {
      if (!isPlivoOpen() || !ttsService) return;

      if (promptId !== "turnTimeoutApology") {
        turnReplyStarted = true;
        cancelTurnWaitTimers();
        if (isPlayingWaitPhrase) {
          interruptPlayback("real_reply_ready");
        }
      }

      clearSilenceTimeoutTimer();
      clearCutoffRecoveryTimer();
      clearEmptyTranscriptTimer();

      const targetLanguage = normalizeLanguageCode(currentLanguage);
      const startedAt = Date.now();
      const checkpointName = `cp-${++checkpointCounter}-${promptId}`;
      const myGeneration = ++playbackGenerationId;
      activePlaybackGeneration = myGeneration;

      const isQuestionPrompt = !NON_QUESTION_PROMPT_IDS.has(promptId);
      if (isQuestionPrompt && !options.isRepeat) {
        lastSpokenPrompt = {
          text,
          promptId,
          options: { ...options },
        };
        lastQuestionRecord = {
          promptId,
          text,
          options: { ...options },
          state: conversationState,
          fullyPlayed: false,
          keyDetailsSpoken: false,
          cutOff: false,
          interruptedAtMs: null,
          generationId: myGeneration,
          isConfirmation: isConfirmationActive(),
        };
      } else if (options.isRepeat && lastQuestionRecord) {
        lastQuestionRecord.generationId = myGeneration;
        lastQuestionRecord.cutOff = false;
        lastQuestionRecord.fullyPlayed = false;
        lastQuestionRecord.keyDetailsSpoken = false;
      }

      isAiSpeaking = true;

      let spokenText = text;
      const alreadyHasIndicScript = /[\u0900-\u0D7F]/.test(String(text || ""));
      if (
        !options.localized &&
        targetLanguage !== "en-IN" &&
        !alreadyHasIndicScript &&
        geminiFallbackEnabled &&
        typeof localizeSpeechText === "function"
      ) {
        spokenText = await localizeSpeechText(text, targetLanguage);
      }

      if (!isPlivoOpen() || myGeneration !== playbackGenerationId) {
        return;
      }

      logVoice("tts_request", {
        promptId,
        playbackGenerationId: myGeneration,
        language: targetLanguage,
        ttsStatus: "starting",
      });

      if (activeTurnTiming) {
        activeTurnTiming.ttsRequestAtMs = Date.now();
        activeTurnTiming.responseGeneratedAtMs = activeTurnTiming.ttsRequestAtMs;
        activeTurnTiming.firstTtsChunkAtMs = null;
      }

      const normalizedSpokenText = normalizeNumbersForEnglishSpeech(spokenText);
      if (normalizedSpokenText !== spokenText) {
        logVoice("numeric_speech_normalized", {
          promptId,
          language: targetLanguage,
          changed: true,
        });
        spokenText = normalizedSpokenText;
      }

      try {
        if (ttsService.languageCode !== targetLanguage) {
          await ttsService.setLanguage(targetLanguage);
        } else {
          await ttsService.connect();
        }

        if (!isPlivoOpen() || myGeneration !== playbackGenerationId) {
          return;
        }

        const result = await ttsService.speak(spokenText, {
          pace: options.pace,
        });

        if (myGeneration !== playbackGenerationId || result?.interrupted) {
          return;
        }

        if (activeTurnTiming) {
          const nowMs = Date.now();
          const t = activeTurnTiming;
          logVoice("turn_latency_breakdown", {
            seq: t.seq,
            promptId,
            sttFinalizationLatencyMs:
              t.vadSpeechEndAtMs &&
                t.sttFinalAtMs >= t.vadSpeechEndAtMs &&
                t.sttFinalAtMs - t.vadSpeechEndAtMs <= 10000
                ? t.sttFinalAtMs - t.vadSpeechEndAtMs
                : null,
            queueWaitMs:
              t.processingStartedAtMs && t.queuedAtMs
                ? t.processingStartedAtMs - t.queuedAtMs
                : null,
            intentProcessingMs:
              t.responseGeneratedAtMs && t.processingStartedAtMs
                ? t.responseGeneratedAtMs - t.processingStartedAtMs
                : null,
            ttsGenerationMs: t.ttsRequestAtMs ? nowMs - t.ttsRequestAtMs : null,
            timeToFirstAudioMs:
              t.firstTtsChunkAtMs && t.ttsRequestAtMs
                ? t.firstTtsChunkAtMs - t.ttsRequestAtMs
                : null,
            totalResponseLatencyMs: t.sttFinalAtMs ? nowMs - t.sttFinalAtMs : null,
          });
          activeTurnTiming = null;
        }

        logVoice("tts_generated", {
          promptId,
          playbackGenerationId: myGeneration,
          language: targetLanguage,
          ttsStatus: "generated",
          durationMs: Date.now() - startedAt,
          audioChunks: result?.audioChunks ?? 0,
        });
        if (isConfirmationActive()) {
          logVoice("confirmation_audio_generated", {
            promptId,
            playbackGenerationId: myGeneration,
            durationMs: Date.now() - startedAt,
            audioChunks: result?.audioChunks ?? 0,
          });
        }

        if (isPlivoOpen() && myGeneration === playbackGenerationId && (result?.audioChunks ?? 0) > 0) {
          const playedFully = await waitForPlaybackCheckpoint(checkpointName, spokenText.length);
          if (playedFully && myGeneration === playbackGenerationId) {
            if (lastQuestionRecord && lastQuestionRecord.generationId === myGeneration) {
              lastQuestionRecord.fullyPlayed = true;
              lastQuestionRecord.keyDetailsSpoken = true;
              lastQuestionRecord.cutOff = false;
              logVoice("question_fully_played", {
                promptId: lastQuestionRecord.promptId,
                state: conversationState,
                isConfirmation: lastQuestionRecord.isConfirmation,
                playbackGenerationId: myGeneration,
              });
              if (lastQuestionRecord.isConfirmation) {
                logVoice("confirmation_audio_playback_completed", {
                  promptId: lastQuestionRecord.promptId,
                  playbackGenerationId: myGeneration,
                });
                logVoice("confirmation_listening_started", {
                  state: conversationState,
                  playbackGenerationId: myGeneration,
                });
              }
              if (promptId === "postActionGoodbye" || promptId === "silenceGoodbye") {
                logVoice("goodbye_playback_completed", {
                  promptId,
                  playbackGenerationId: myGeneration,
                });
              }
            }
            if (isWaitingState() && !isCallEnding && promptId !== "silenceGoodbye" && promptId !== "postActionGoodbye") {
              scheduleSilenceTimeout();
            }
          }
        } else if (isPlivoOpen() && myGeneration === playbackGenerationId && (result?.audioChunks ?? 0) === 0) {
          logVoice("tts_incomplete_audio", {
            promptId,
            playbackGenerationId: myGeneration,
            language: targetLanguage,
            audioChunks: 0,
            state: conversationState,
          });
          if (lastQuestionRecord && lastQuestionRecord.generationId === myGeneration) {
            lastQuestionRecord.fullyPlayed = false;
            lastQuestionRecord.keyDetailsSpoken = false;
            lastQuestionRecord.cutOff = true;
          }
          if (isWaitingState() && !isCallEnding && promptId !== "silenceGoodbye" && promptId !== "postActionGoodbye") {
            scheduleSilenceTimeout();
          }
        }
      } catch (error) {
        logVoice("tts_error", {
          promptId,
          playbackGenerationId: myGeneration,
          language: targetLanguage,
          ttsStatus: "failed",
          error: error.message,
        });
      } finally {
        if (myGeneration === playbackGenerationId) {
          isAiSpeaking = false;
        }
      }
    }

    async function speakPrompt(key, params = {}, promptId = key) {
      const text = await resolveLocalizedPrompt(
        key,
        currentLanguage,
        params,
        localizeSpeechText
      );
      lastQuestionAsked = key;
      await speak(text, promptId, { localized: true });
    }

    function updateLanguage(message, transcript = "") {
      const rawMetaLang = message?.language ?? message?.language_code ?? null;
      if (rawMetaLang) {
        sttDetectedLanguage = normalizeLanguageCode(rawMetaLang);
        sttLanguage = sttDetectedLanguage;
      }

      const result = numberNormalizer.detectLanguageFromTranscript(
        transcript,
        message,
        preferredConversationLanguage
      );
      detectedLanguage = result.language || preferredConversationLanguage;
      utteranceLanguage = result.utteranceLanguage || detectedLanguage;
      detectedLanguageConfidence = result.confidence ?? null;
      currentUtteranceLanguage = detectedLanguage;
      const previousPreferredLanguage = preferredConversationLanguage;
      const isNumberDominated = Boolean(result.isNumberDominated);
      const transcriptLength = result.transcriptLength ?? String(transcript || "").trim().length;

      if (result.unsupportedLanguage) {
        pendingUnsupportedLanguage = result.unsupportedLanguage;
        logVoice("language_evaluation", {
          previousPreferredLanguage,
          preferredConversationLanguage,
          lastConfirmedConversationLanguage,
          utteranceLanguage,
          sttReportedLanguage: rawMetaLang,
          detectedLanguage: result.unsupportedLanguage,
          detectedLanguageConfidence,
          isNumberDominated,
          transcriptLength,
          decision: "unsupported",
          reason: result.reason || result.source,
          finalTtsLanguage: ttsLanguage,
          state: conversationState,
        });
        logVoice("language_unsupported", {
          requestedLanguage: result.unsupportedLanguage,
          activeLanguage: currentLanguage,
          source: result.source,
        });
        return currentLanguage;
      }

      if (
        result.source === "low_confidence_ignored" ||
        result.source === "weak_short_utterance_ignored" ||
        result.source === "number_neutral_preserved"
      ) {
        const logDetails = {
          previousPreferredLanguage,
          preferredConversationLanguage,
          lastConfirmedConversationLanguage,
          utteranceLanguage,
          sttReportedLanguage: rawMetaLang,
          detectedLanguage,
          detectedLanguageConfidence,
          isNumberDominated,
          transcriptLength,
          decision: result.source === "number_neutral_preserved" ? "kept" : "rejected",
          reason: result.reason || result.source,
          finalTtsLanguage: ttsLanguage,
          state: conversationState,
        };
        if (result.confidence !== null) {
          logDetails.confidence = result.confidence;
        }
        logVoice("language_evaluation", logDetails);
        if (result.source !== "number_neutral_preserved") {
          logVoice("language_uncertain", {
            detected: rawMetaLang,
            transcriptLanguage: currentLanguage,
            ttsLanguage,
            reason: result.reason || result.source,
          });
        }
        return currentLanguage;
      }

      if (result.switched && result.language !== currentLanguage) {
        const isPrimaryConversationLang =
          currentLanguage === "hi-IN" ||
          currentLanguage === "mr-IN" ||
          currentLanguage === "en-IN";
        const isNonPrimaryTarget =
          result.language !== "hi-IN" &&
          result.language !== "mr-IN" &&
          result.language !== "en-IN";
        const isStrongIndicScript =
          result.source === "devanagari_markers" ||
          result.source === "romanized_hindi_markers" ||
          result.source === "romanized_marathi_markers";

        // Require sustained 2-utterance evidence before switching away from hi-IN/mr-IN/en-IN
        // to an unexpected Indic script (e.g. gu-IN / od-IN STT glitches) or weak metadata.
        const isLeavingNonEnglishViaMetadata =
          (lastConfirmedConversationLanguage !== "en-IN" && !isStrongIndicScript) ||
          (isPrimaryConversationLang && isNonPrimaryTarget);

        let allowSwitch = true;
        let switchReason = result.reason || result.source;

        if (isLeavingNonEnglishViaMetadata) {
          const cleanWordCount = String(transcript || "")
            .trim()
            .split(/\s+/)
            .filter((w) => /[\p{L}]{2,}/u.test(w)).length;
          const highConf =
            result.confidence === null || result.confidence >= 0.85;

          if (cleanWordCount < 4 || !highConf || isNonPrimaryTarget) {
            if (
              pendingLanguageSwitchCandidate &&
              pendingLanguageSwitchCandidate.language === result.language &&
              cleanWordCount >= 2
            ) {
              pendingLanguageSwitchCandidate.count += 1;
            } else {
              pendingLanguageSwitchCandidate =
                cleanWordCount >= 2
                  ? { language: result.language, count: 1 }
                  : null;
            }

            if (
              !pendingLanguageSwitchCandidate ||
              pendingLanguageSwitchCandidate.count < 2
            ) {
              allowSwitch = false;
              switchReason = isNonPrimaryTarget
                ? "unexpected_non_primary_language_requires_confirmation"
                : "single_ambiguous_utterance_rejected";
            }
          }
        }

        if (!allowSwitch) {
          logVoice("language_evaluation", {
            preferredConversationLanguage,
            lastConfirmedConversationLanguage,
            sttReportedLanguage: rawMetaLang,
            detectedLanguage: result.language,
            transcriptLength,
            decision: "rejected",
            reason: switchReason,
            ttsLanguage,
            state: conversationState,
          });
          logVoice("language_switch_rejected", {
            fromLanguage: currentLanguage,
            proposedLanguage: result.language,
            transcriptLength,
            reason: switchReason,
          });
          return currentLanguage;
        }

        pendingLanguageSwitchCandidate = null;
        const prev = currentLanguage;
        currentLanguage = result.language;
        preferredConversationLanguage = currentLanguage;
        lastConfirmedConversationLanguage = currentLanguage;
        ttsPlaybackLanguage = currentLanguage;
        ttsLanguage = currentLanguage;
        if (callId) {
          updateCallSessionProgress(callId, {
            preferredLanguage: preferredConversationLanguage,
          }).catch(() => { });
        }
        const logDetails = {
          fromLanguage: prev,
          toLanguage: currentLanguage,
          detectedLanguage: result.language,
          preferredConversationLanguage,
          lastConfirmedConversationLanguage,
          sttLanguage,
          ttsLanguage,
          source: result.source,
          reason: switchReason,
        };
        if (result.confidence !== null) {
          logDetails.confidence = result.confidence;
        }
        logVoice("language_evaluation", {
          preferredConversationLanguage,
          lastConfirmedConversationLanguage,
          sttReportedLanguage: rawMetaLang,
          detectedLanguage: currentLanguage,
          transcriptLength,
          decision: "switched",
          reason: switchReason,
          ttsLanguage,
          state: conversationState,
        });
        logVoice("language_changed", logDetails);
      } else {
        pendingLanguageSwitchCandidate = null;
        lastConfirmedConversationLanguage = preferredConversationLanguage;
        logVoice("language_evaluation", {
          preferredConversationLanguage,
          lastConfirmedConversationLanguage,
          sttReportedLanguage: rawMetaLang,
          detectedLanguage,
          transcriptLength,
          decision: "kept",
          reason: result.reason || result.source,
          ttsLanguage,
          state: conversationState,
        });
      }

      return currentLanguage;
    }

    async function terminateCallAfterHandoff({
      promptKey = null,
      promptText = null,
      promptId = "closingHandoff",
      params = {},
      reason = "terminal_handoff",
      sessionStatus = "completed",
    } = {}) {
      if (callTerminationPromise) {
        return callTerminationPromise;
      }

      callTerminationPromise = (async () => {
        isCallEnding = true;
        clearPhoneBuffer();
        pendingTranscripts.length = 0;
        logVoice("ending_started", { reason, sessionStatus });
        transitionState(CALL_STATES.ENDING, reason);

        try {
          if (promptKey) {
            await speakPrompt(promptKey, params, promptKey);
          } else if (promptText) {
            await speak(promptText, promptId);
          }
        } catch (ttsErr) {
          logVoice("terminal_handoff_tts_error", {
            reason,
            error: ttsErr.message,
          });
        }

        if (callId) {
          try {
            if (sessionStatus === "failed") {
              await failCallSession(callId);
            } else {
              await completeCallSession(callId);
            }
          } catch (dbErr) {
            logVoice("terminal_session_db_error", {
              reason,
              sessionStatus,
              error: dbErr.message,
            });
          }
        }

        let hangupResult = { attempted: false, reason: "no_call_id" };
        if (callId && typeof hangupPlivoCall === "function") {
          logVoice("plivo_call_termination_requested", { reason, callId });
          try {
            hangupResult = (await hangupPlivoCall(callId)) || {
              attempted: true,
              reason: "plivo_hangup_invoked",
            };
          } catch (hangupErr) {
            logVoice("plivo_hangup_error", {
              reason,
              error: hangupErr.message,
            });
            hangupResult = { attempted: true, reason: "plivo_hangup_error" };
          }
        }

        logVoice("call_terminated", {
          reason,
          sessionStatus,
          plivoHangupAttempted: Boolean(hangupResult?.attempted),
          plivoHangupReason: hangupResult?.reason || null,
        });

        cleanup();

        if (plivoWs.readyState === WebSocket.OPEN) {
          plivoWs.close(1000, reason);
        }
      })();

      return callTerminationPromise;
    }

    async function failVerification(reason, customPromptKey = null) {
      await terminateCallAfterHandoff({
        promptKey: customPromptKey || null,
        promptText: customPromptKey ? null : getPrompt("failed", currentLanguage),
        promptId: customPromptKey || "failed",
        reason,
        sessionStatus: "failed",
      });
    }

    async function initializeCallSession() {
      if (!callId) {
        throw new Error("Plivo did not provide a CallUUID");
      }

      const dbStartedAt = Date.now();
      session = await getActiveCallSession(callId);

      logVoice("session_lookup", {
        durationMs: Date.now() - dbStartedAt,
        found: Boolean(session),
        verificationStatus: session?.verification_status,
      });

      if (!session) {
        throw new Error("No active database session found for this call");
      }

      if (session.call_status !== "active") {
        throw new Error("Call session is not active");
      }

      if (
        session.verification_status !== "pending_name_confirmation" &&
        session.verification_status !== "unmatched" &&
        session.verification_status !== "verified"
      ) {
        throw new Error(
          `Unsupported verification state: ${session.verification_status}`
        );
      }

      if (ttsReadyPromise) {
        await ttsReadyPromise;
      }

      if (!isPlivoOpen()) return;

      // Speak the initial greeting only once per call.
      if (!greetingStarted) {
        greetingStarted = true;
        transitionState(CALL_STATES.GREETING, "session_ready");

        // Send 300ms of silent linear16 PCM to prime the Plivo RTP audio path
        // so the opening words ("Good morning!") are not clipped on pickup.
        const silenceBase64 = Buffer.alloc(320 * 15).toString("base64");
        sendAudioToPlivo(silenceBase64);

        const dynamicGreeting = bookingNlu.getTimeBasedGreeting(
          currentLanguage,
          getClinicCurrentDateTime()
        );
        await speak(dynamicGreeting, "greeting");

        if (!isPlivoOpen() || conversationState !== CALL_STATES.GREETING) {
          return;
        }

        transitionState(
          CALL_STATES.WAITING_FOR_PATIENT_RESPONSE,
          "greeting_sent"
        );
        scheduleSilenceTimeout();
        updateCallSessionProgress(callId, {
          conversationState: CALL_STATES.WAITING_FOR_PATIENT_RESPONSE,
        }).catch(() => { });
      }

      processNextTranscript();
    }

    function cleanDoctorName(name) {
      return String(name || "")
        .replace(/^(?:dr\.?\s+|doctor\s+)+/i, "")
        .trim();
    }

    function formatDoctorListForSpeech(doctors) {
      return doctors
        .map((d, idx) => {
          const shortName = cleanDoctorName(d.name);
          return d.specialization
            ? `${idx + 1}. Dr. ${shortName} (${d.specialization})`
            : `${idx + 1}. Dr. ${shortName}`;
        })
        .join(", ");
    }

    function formatSlotsForSpeech(slots, offset = 0) {
      if (!Array.isArray(slots) || slots.length === 0) return "";
      const batch = slots.slice(offset, offset + MAX_SPOKEN_SLOTS);
      const formatted = batch.map((s) => bookingNlu.formatTimeForSpeech(s.startTime));
      if (formatted.length <= 1) return formatted[0] || "";
      if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
      return `${formatted.slice(0, -1).join(", ")} and ${formatted[formatted.length - 1]}`;
    }

    function presentSlotBatch(slots, offset = 0) {
      if (!Array.isArray(slots) || slots.length === 0) {
        lastAnnouncedSlots = [];
        return "";
      }
      const safeOffset = offset >= slots.length ? 0 : offset;
      slotBatchOffset = safeOffset;
      lastAnnouncedSlots = slots.slice(safeOffset, safeOffset + MAX_SPOKEN_SLOTS);
      return formatSlotsForSpeech(slots, safeOffset);
    }

    function formatAppointmentsForSpeech(appts) {
      return appts
        .slice(0, 3)
        .map(
          (a, idx) =>
            `${idx + 1}. Dr. ${cleanDoctorName(a.doctor_name)} on ${bookingNlu.formatDateForSpeech(a.date)} at ${bookingNlu.formatTimeForSpeech(a.startTime)}`
        )
        .join(", ");
    }

    async function interpretTurnSafe(transcript) {
      const clinicNow = getClinicCurrentDateTime();
      const payload = {
        transcript,
        state: conversationState,
        languageCode: currentLanguage,
        doctors: activeDoctors,
        availableSlots,
        currentDraft: {
          doctor: selectedDoctor?.name || null,
          date: selectedDate,
          time: selectedSlot?.startTime || null,
        },
        patientAppointments,
        clinicNow,
      };

      // If a test injected a custom interpretAppointmentTurn, honor it.
      if (typeof interpretAppointmentTurn === "function") {
        try {
          return await interpretAppointmentTurn(payload);
        } catch (error) {
          if (/timed?\s*out/i.test(error?.message || "") || error?.code === "LLM_TIMEOUT") {
            logVoice("llm_timeout", { provider: "injected", error: error.message });
          } else if (/empty/i.test(error?.message || "") || error?.code === "LLM_EMPTY_RESPONSE") {
            logVoice("llm_empty_response", { provider: "injected", error: error.message });
          }
          logVoice("GEMINI_FALLBACK", { error: error.message });
          return null;
        }
      }

      // Primary path: Sarvam AI (sarvam-105b-conversations)
      const llmStartedAt = Date.now();
      try {
        const res = await interpretTurnWithSarvam({
          ...payload,
          fetchImpl: llmFetchImpl,
        });
        logVoice("llm_turn", {
          provider: "sarvam",
          model: conversationService.DEFAULT_SARVAM_MODEL,
          latencyMs: Date.now() - llmStartedAt,
          outcome: res ? "ok" : "empty",
        });
        return res;
      } catch (error) {
        if (/timed?\s*out/i.test(error?.message || "") || error?.code === "LLM_TIMEOUT") {
          logVoice("llm_timeout", { provider: "sarvam", latencyMs: Date.now() - llmStartedAt, error: error.message });
        } else if (/empty/i.test(error?.message || "") || error?.code === "LLM_EMPTY_RESPONSE") {
          logVoice("llm_empty_response", { provider: "sarvam", latencyMs: Date.now() - llmStartedAt, error: error.message });
        } else {
          logVoice("llm_fallback", { reason: error.code || "sarvam_error", provider: "sarvam", latencyMs: Date.now() - llmStartedAt, error: error.message });
        }

        // Gemini fallback is disabled by default and only used if explicitly enabled
        if (geminiFallbackEnabled) {
          logVoice("gemini_fallback_used", { reason: error.code || "sarvam_error" });
          try {
            return await geminiService.interpretAppointmentTurn(payload);
          } catch (gErr) {
            logVoice("GEMINI_FALLBACK", { error: gErr.message });
          }
        }
        return null;
      }
    }

    async function transitionToAppointmentIntent(prefixText = "") {
      transitionState(CALL_STATES.APPOINTMENT_INTENT, "patient_verified");
      const intentPrompt = getPrompt("appointmentIntent", currentLanguage);
      const message = prefixText ? `${prefixText} ${intentPrompt}` : intentPrompt;
      await speak(message, "appointmentIntent");
    }

    async function endCallGracefully(reason = "call_completed") {
      return terminateCallAfterHandoff({
        reason,
        sessionStatus: "completed",
      });
    }

    async function handleEmergencyIfDetected(transcript, nlu) {
      if (
        nlu?.is_emergency === true ||
        nlu?.domain_classification === "emergency" ||
        bookingNlu.detectEmergency(transcript)
      ) {
        logVoice("EMERGENCY_DETECTED", {
          transcript,
          language: currentLanguage,
        });
        transitionState(CALL_STATES.EMERGENCY_HANDLING, "emergency_advised");
        await speak(
          getLocalizedPrompt("emergencyAdvice", currentLanguage),
          "emergencyAdvice"
        );
        await endCallGracefully();
        return true;
      }
      return false;
    }

    function getPendingQuestionPrompt() {
      switch (conversationState) {
        case CALL_STATES.WAITING_FOR_PATIENT_NAME:
        case CALL_STATES.WAITING_FOR_NEW_PATIENT_NAME:
          return getLocalizedPrompt("askPatientName", currentLanguage);
        case CALL_STATES.WAITING_FOR_PATIENT_AGE:
          return getLocalizedPrompt("askPatientAgePending", currentLanguage);
        case CALL_STATES.WAITING_FOR_PHONE_SELECTION:
          return getLocalizedPrompt("askPhoneSelection", currentLanguage);
        case CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER:
          return getLocalizedPrompt("askNewPhoneNumber", currentLanguage);
        case CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER:
          return getLocalizedPrompt("confirmNewPhoneDigits", currentLanguage, {
            digits: bookingNlu.formatDigitsForSpeech(pendingPhoneCandidate),
          });
        case CALL_STATES.WAITING_FOR_CALLER_NAME:
          return getPrompt("callerName", currentLanguage, callIntent);
        case CALL_STATES.WAITING_FOR_UNMATCHED_NAME:
          return getPrompt("unmatchedName", currentLanguage, callIntent);
        case CALL_STATES.WAITING_FOR_UNMATCHED_AGE:
          return getPrompt("unmatchedAge", currentLanguage);
        case CALL_STATES.WAITING_FOR_ALTERNATE_PHONE:
          return getPrompt("alternatePhone", currentLanguage);
        case CALL_STATES.APPOINTMENT_INTENT:
          return getPrompt("appointmentIntent", currentLanguage);
        case CALL_STATES.HEALTH_ISSUE_INTAKE:
          return getLocalizedPrompt("askHealthIssue", currentLanguage);
        case CALL_STATES.DOCTOR_SELECTION:
          return activeDoctors.length > 0
            ? `Our available doctors are ${formatDoctorListForSpeech(activeDoctors)}. Please tell me which doctor you prefer.`
            : getLocalizedPrompt("askHealthIssue", currentLanguage);
        case CALL_STATES.DATE_SELECTION:
          return getLocalizedPrompt("askDate", currentLanguage);
        case CALL_STATES.TIME_SELECTION:
          return availableSlots.length > 0
            ? getLocalizedPrompt("retryTimeSlot", currentLanguage, {
              slots: formatSlotsForSpeech(availableSlots),
            })
            : getLocalizedPrompt("askDate", currentLanguage);
        case CALL_STATES.BOOKING_CONFIRMATION:
          return getLocalizedPrompt("repeatBookingConfirm", currentLanguage);
        case CALL_STATES.RESCHEDULE_FLOW:
          return rescheduleState?.step === "select_time" && rescheduleState?.slots?.length > 0
            ? getLocalizedPrompt("rescheduleRetryTime", currentLanguage, {
              slots: formatSlotsForSpeech(rescheduleState.slots),
            })
            : getLocalizedPrompt("rescheduleAskDate", currentLanguage, {
              doctorName: rescheduleState?.target?.doctor_name || "",
            });
        case CALL_STATES.CANCEL_FLOW:
          return getLocalizedPrompt("cancelRepeatConfirm", currentLanguage);
        default:
          return "";
      }
    }

    async function handleOutOfScopeIfDetected(transcript, nlu) {
      if (
        nlu?.domain_classification === "out_of_scope" ||
        bookingNlu.isOutOfScopeQuestion(transcript)
      ) {
        outOfScopeCount += 1;
        logVoice("OUT_OF_SCOPE_BLOCKED", {
          state: conversationState,
          language: currentLanguage,
          count: outOfScopeCount,
        });
        const promptKey = outOfScopeCount > 1 ? "outOfScopeFollowUp" : "outOfScope";
        const msg = await resolveLocalizedPrompt(
          promptKey,
          currentLanguage,
          { pending: getPendingQuestionPrompt() },
          localizeSpeechText
        );
        await speak(msg, "outOfScopeGuardrail", { localized: true });
        return true;
      }
      return false;
    }

    async function answerClinicQuestionText(topic, transcript, nlu = null) {
      const clinic = getClinicConfig();
      if (activeDoctors.length === 0) {
        try {
          activeDoctors = await listActiveDoctors();
        } catch {
          activeDoctors = [];
        }
      }

      logVoice("clinic_question_detected", {
        topic,
        state: conversationState,
      });

      if (!doctorMismatchLogged && activeDoctors.length > 0) {
        doctorMismatchLogged = true;
        const mismatches = detectDoctorDataMismatches(activeDoctors);
        if (mismatches.length > 0) {
          logVoice("clinic_data_mismatch", { mismatches });
        }
      }

      // Repeat guard: do not repeat full address or fee already given in the last 3 turns
      if (
        (topic === "location" || topic === "consultation_fee") &&
        recentClinicTopics.includes(topic)
      ) {
        logVoice("clinic_answer_given", {
          topic,
          state: conversationState,
          repeatedOffer: true,
        });
        return getClinicKnowledgeAnswer("repeat_offer", currentLanguage);
      }

      let answer = "";

      const recordAndReturn = (text, opts = {}) => {
        recentClinicTopics.push(topic);
        if (recentClinicTopics.length > 3) {
          recentClinicTopics = recentClinicTopics.slice(-3);
        }
        if (opts.unknown) {
          logVoice("clinic_unknown_topic", {
            topic,
            state: conversationState,
          });
        }
        logVoice("clinic_answer_given", {
          topic,
          state: conversationState,
          language: currentLanguage,
        });
        logVoice("flow_resumed", {
          state: conversationState,
          prompt: getPendingQuestionPrompt() ? "pending_question" : "none",
        });
        return text;
      };

      // Check structured verified multilingual knowledge base first (<= 2 short sentences, exact en/hi/mr)
      if (topic === "unknown_clinic_info") {
        return recordAndReturn(
          getClinicKnowledgeAnswer("unknown_clinic_info", currentLanguage),
          { unknown: true }
        );
      }

      const kbAnswer = getClinicKnowledgeAnswer(topic, currentLanguage);
      if (kbAnswer) {
        return recordAndReturn(kbAnswer);
      }

      if (topic === "doctors") {
        const specificDoc = bookingNlu.matchDoctorFromList(
          nlu?.entities?.doctor_name || transcript,
          activeDoctors,
          { allowOrdinal: false }
        ).doctor;
        if (specificDoc) {
          activeDoctorRef = { id: specificDoc.id, name: specificDoc.name };
          lastMentionedDoctors = [activeDoctorRef];
          let profile = specificDoc;
          try {
            const loaded = await doctorProfileService.getDoctorProfile(specificDoc.id);
            if (loaded) profile = loaded;
          } catch {}
          const asksQuals = /\b(qualif\w*|degree|education|experience|years?|bio|background|certif\w*)\b/i.test(transcript);
          if (profile.qualifications || profile.certifications || (Array.isArray(profile.clinical_expertise) && profile.clinical_expertise.length > 0)) {
            answer = doctorProfileService.formatDoctorProfileForSpeech(profile);
          } else {
            const specText = profile.specialization
              ? `specialises in ${profile.specialization}`
              : "is one of our doctors";
            answer = asksQuals
              ? `Dr. ${cleanDoctorName(profile.name)} ${specText} at ${clinic.clinicName}. I do not have additional qualification or experience details on file right now.`
              : `Dr. ${cleanDoctorName(profile.name)} ${specText} at ${clinic.clinicName}.`;
          }
        } else {
          // Check if caller asked which doctor handles a health concern (e.g. piles / back pain)
          const concernMatch = await doctorProfileService.findDoctorsForHealthConcern(transcript).catch(() => null);
          if (concernMatch?.doctors?.length > 0) {
            lastMentionedDoctors = concernMatch.doctors.map((d) => ({ id: d.id, name: d.name }));
            activeDoctorRef = lastMentionedDoctors.length === 1 ? lastMentionedDoctors[0] : activeDoctorRef;
            const docNames = concernMatch.doctors.map((d) => `Dr. ${cleanDoctorName(d.name)}`).join(", ");
            answer = `For ${concernMatch.specialty.toLowerCase()} concerns, our relevant doctors are: ${docNames}. Would you like details about any of them or to check availability?`;
          } else {
            answer =
              activeDoctors.length > 0
                ? `At ${clinic.clinicName}, our available doctors are: ${formatDoctorListForSpeech(activeDoctors)}.`
                : `I could not confirm the doctor list for ${clinic.clinicName} right now.`;
          }
        }
      } else if (topic === "availability") {
        const clinicNow = getClinicCurrentDateTime();
        const dateCandidate =
          nlu?.entities?.appointment_date || pendingDateCandidate || transcript;
        const resolvedDate = bookingNlu.resolveAppointmentDate(
          dateCandidate,
          clinicNow.date
        );
        const docMatch = bookingNlu.matchDoctorFromList(
          nlu?.entities?.doctor_name || transcript,
          activeDoctors,
          { allowOrdinal: false }
        );
        const targetDoc = docMatch.doctor || selectedDoctor || activeDoctors[0] || null;

        if (targetDoc && resolvedDate.date) {
          try {
            const avail = await getAvailableSlots({
              doctorId: targetDoc.id,
              date: resolvedDate.date,
            });
            if (avail.slots && avail.slots.length > 0) {
              answer = `Dr. ${cleanDoctorName(targetDoc.name)} has available slots on ${bookingNlu.formatDateForSpeech(resolvedDate.date)} at ${formatSlotsForSpeech(avail.slots)}.`;
            } else {
              answer = `Dr. ${cleanDoctorName(targetDoc.name)} has no available slots on ${bookingNlu.formatDateForSpeech(resolvedDate.date)}.`;
            }
          } catch {
            answer = "I could not retrieve live slot availability right now.";
          }
        } else if (targetDoc) {
          try {
            const availDays = await getDoctorAvailabilityDays(targetDoc.id);
            if (!availDays || availDays.length === 0) {
              answer = `Dr. ${cleanDoctorName(targetDoc.name)}'s recurring weekly schedule is not configured yet. Please check a specific date or contact ${clinic.clinicName} at ${clinic.phone}.`;
            } else {
              const daysText = bookingNlu.formatAvailableDaysForSpeech(availDays);
              answer = `Dr. ${cleanDoctorName(targetDoc.name)} is available on ${daysText}. Which day would you prefer?`;
            }
          } catch {
            answer = `We have ${formatDoctorListForSpeech(activeDoctors)}. Which date would you like me to check availability for?`;
          }
        } else {
          answer = "I could not retrieve doctor availability right now.";
        }
      } else if (topic === "timings") {
        if (clinic.timings) {
          answer = `${clinic.clinicName} timings are ${clinic.timings}.`;
        } else if (activeDoctors.length > 0) {
          try {
            const firstDocDays = await getDoctorAvailabilityDays(activeDoctors[0].id);
            const daysText = bookingNlu.formatAvailableDaysForSpeech(firstDocDays);
            answer = `${clinic.clinicName} consultations are scheduled on ${daysText}.`;
          } catch {
            answer = `I cannot confirm the exact clinic timings right now, please contact ${clinic.clinicName} directly.`;
          }
        } else {
          answer = `I cannot confirm the exact clinic timings right now, please contact ${clinic.clinicName} directly.`;
        }
      } else if (topic === "location") {
        const asksMap = /\b(map|maps|google|link|bhejo|send|whatsapp|sms|directions)\b|नकाशा|मैप|मॅप|भेजो|पाठवा/iu.test(transcript);
        const baseLoc = `Our clinic, ${clinic.clinicName}, is located on the ${clinic.location}${clinic.landmark ? `, near ${clinic.landmark}` : ""}.`;
        answer = asksMap
          ? `${baseLoc} I can note your request for the Google Maps location link if messaging is configured, or you can search for Happy Morning Piles Clinic, Akurdi on Google Maps.`
          : baseLoc;
      } else if (topic === "consultation_fee") {
        if (clinic.consultationFee) {
          answer = `The consultation fee at ${clinic.clinicName} is ${clinic.consultationFee}.`;
        } else {
          return resolveLocalizedPrompt(
            "clinicFeeNotOnFile",
            currentLanguage,
            { clinicName: clinic.clinicName },
            localizeSpeechText
          );
        }
      } else if (topic === "reports_policy") {
        if (clinic.reportsPolicy) {
          answer = clinic.reportsPolicy;
        } else {
          return resolveLocalizedPrompt(
            "clinicReportsPolicy",
            currentLanguage,
            {},
            localizeSpeechText
          );
        }
      } else if (topic === "booking_for_others") {
        return resolveLocalizedPrompt(
          "clinicBookingForOthers",
          currentLanguage,
          {},
          localizeSpeechText
        );
      } else if (topic === "services") {
        if (clinic.services) {
          answer = `${clinic.clinicName} offers ${clinic.services}.`;
        } else if (activeDoctors.length > 0) {
          const specs = [
            ...new Set(
              activeDoctors.map((d) => d.specialization).filter(Boolean)
            ),
          ];
          answer =
            specs.length > 0
              ? `${clinic.clinicName} offers consultations in ${specs.join(", ")} with ${formatDoctorListForSpeech(activeDoctors)}.`
              : `${clinic.clinicName} offers doctor consultations with ${formatDoctorListForSpeech(activeDoctors)}.`;
        } else {
          answer = "I cannot confirm the full list of services right now.";
        }
      } else {
        answer = `I can help you with doctor information, clinic timings, appointment availability, or booking, rescheduling, and cancelling an appointment at ${clinic.clinicName}.`;
      }

      if (currentLanguage === "en-IN") {
        return recordAndReturn(answer);
      }
      const localized = await localizeSpeechText(answer, currentLanguage);
      return recordAndReturn(localized);
    }

    function absorbEntities(transcript, nlu, options = {}) {
      const clinicNow = getClinicCurrentDateTime();
      const allowCorrection = Boolean(options.allowCorrection);
      const correctedFields = new Set(
        Array.isArray(nlu?.corrected_fields) ? nlu.corrected_fields : []
      );
      const isGeneralCorrection =
        allowCorrection &&
        (nlu?.is_correction ||
          classifyUtterance(transcript) === UTTERANCE_INTENTS.CORRECTION);

      const fallbackEntities = bookingNlu.extractMultiFieldEntities(
        transcript,
        clinicNow.date,
        activeDoctors
      );
      let updatedAny = false;

      const candidateName =
        nlu?.entities?.patient_name || fallbackEntities.patientName;
      if (
        candidateName &&
        bookingNlu.isPlausiblePatientName(candidateName) &&
        (!pendingPatientName ||
          correctedFields.has("patient_name") ||
          (isGeneralCorrection && !correctedFields.size && options.currentField === "patient_name"))
      ) {
        pendingPatientName = candidateName.trim().replace(/\s+/g, " ");
        fieldStatus.name = "validated";
        updatedAny = true;
        updateCallSessionProgress(callId, {
          collectedName: pendingPatientName,
        }).catch(() => { });
      }

      const rawAge =
        nlu?.entities?.patient_age !== null &&
          nlu?.entities?.patient_age !== undefined
          ? nlu.entities.patient_age
          : fallbackEntities.patientAge;
      if (
        rawAge !== null &&
        rawAge !== undefined &&
        Number.isInteger(rawAge) &&
        rawAge >= 0 &&
        rawAge <= 120 &&
        (pendingPatientAge === null ||
          correctedFields.has("patient_age") ||
          (isGeneralCorrection && !correctedFields.size && options.currentField === "patient_age"))
      ) {
        pendingPatientAge = rawAge;
        fieldStatus.age = "validated";
        updatedAny = true;
        updateCallSessionProgress(callId, {
          collectedAge: pendingPatientAge,
        }).catch(() => { });
      }

      const rawPhone =
        nlu?.entities?.phone_number || fallbackEntities.phoneNumber;
      const validPhone = rawPhone ? normalizeIndianPhone(rawPhone) : null;
      if (
        validPhone &&
        ((!registeredPhone && !options.deferPhoneToState) ||
          correctedFields.has("phone_number") ||
          (isGeneralCorrection && !correctedFields.size && options.currentField === "phone_number"))
      ) {
        registeredPhone = validPhone;
        verifiedPatientPhone = validPhone;
        phoneMode = "new";
        fieldStatus.phone = "validated";
        updatedAny = true;
        updateCallSessionProgress(callId, {
          phoneMode: "new",
          registeredPhone: validPhone,
        }).catch(() => { });
      }

      const candidateComplaint =
        nlu?.entities?.complaint || fallbackEntities.complaint;
      if (
        typeof candidateComplaint === "string" &&
        candidateComplaint.trim().length >= 3 &&
        !bookingNlu.isBookingRequestPhrase(candidateComplaint) &&
        (!patientComplaint ||
          correctedFields.has("complaint") ||
          (isGeneralCorrection && !correctedFields.size && options.currentField === "complaint"))
      ) {
        patientComplaint = candidateComplaint.trim();
        fieldStatus.complaint = "validated";
        updatedAny = true;
        updateCallSessionProgress(callId, {
          healthIssue: patientComplaint,
        }).catch(() => { });
      }

      const candidateDoctor =
        nlu?.entities?.doctor_name || fallbackEntities.doctorName;
      if (
        candidateDoctor &&
        activeDoctors.length > 0 &&
        (!selectedDoctor || correctedFields.has("doctor_name"))
      ) {
        const docMatch = bookingNlu.matchDoctorFromList(
          candidateDoctor,
          activeDoctors,
          { allowOrdinal: false }
        );
        if (docMatch.doctor) {
          selectedDoctor = docMatch.doctor;
          fieldStatus.doctor = "validated";
          updatedAny = true;
        }
      }

      const rawDate =
        nlu?.entities?.appointment_date || fallbackEntities.appointmentDate;
      if (
        rawDate &&
        ((!pendingDateCandidate && !selectedDate) ||
          correctedFields.has("appointment_date"))
      ) {
        const resolved = bookingNlu.resolveAppointmentDate(
          rawDate,
          clinicNow.date
        );
        if (resolved.date && resolved.date >= clinicNow.date) {
          pendingDateCandidate = resolved.date;
          if (correctedFields.has("appointment_date")) {
            selectedDate = null;
          }
          fieldStatus.date = "validated";
          updatedAny = true;
        }
      }

      const rawTime =
        nlu?.entities?.appointment_time || fallbackEntities.appointmentTime;
      if (
        rawTime &&
        ((!pendingTimeCandidate && !selectedSlot) ||
          correctedFields.has("appointment_time"))
      ) {
        pendingTimeCandidate = rawTime;
        fieldStatus.time = "validated";
        updatedAny = true;
      }

      return updatedAny;
    }

    async function performBookingPhoneLookup(phone) {
      const normalized = normalizeIndianPhone(phone);
      if (!normalized || typeof lookupPatientByPhone !== "function") {
        return null;
      }
      if (matchedPatientByPhone && matchedPatientByPhone.phone === normalized) {
        return matchedPatientByPhone;
      }
      try {
        const found = await lookupPatientByPhone(normalized);
        matchedPatientByPhone = found ? { ...found, phone: normalized } : null;
        logVoice("PATIENT_PHONE_LOOKUP", {
          phone: callSessionService.redactPhone(normalized),
          found: Boolean(found),
          patientId: found?.id || null,
        });
        return matchedPatientByPhone;
      } catch (err) {
        logVoice("PATIENT_PHONE_LOOKUP_ERROR", {
          error: err.message,
        });
        return null;
      }
    }

    async function advanceToNextMissingBookingStep(prefixText = "", options = {}) {
      const cleanPrefix = typeof prefixText === "string" ? prefixText.trim() : "";

      if (!pendingPatientName) {
        transitionState(CALL_STATES.WAITING_FOR_PATIENT_NAME, "missing_patient_name");
        updateCallSessionProgress(callId, {
          conversationState: CALL_STATES.WAITING_FOR_PATIENT_NAME,
        }).catch(() => { });
        const promptKey = options.initialProfile ? "startProfileAskName" : "askPatientName";
        const q = getLocalizedPrompt(promptKey, currentLanguage);
        await speak(cleanPrefix ? `${cleanPrefix} ${q}` : q, promptKey);
        return;
      }

      if (pendingPatientAge === null) {
        transitionState(CALL_STATES.WAITING_FOR_PATIENT_AGE, "missing_patient_age");
        updateCallSessionProgress(callId, {
          collectedName: pendingPatientName,
          conversationState: CALL_STATES.WAITING_FOR_PATIENT_AGE,
        }).catch(() => { });
        const q = getLocalizedPrompt(
          cleanPrefix ? "askPatientAgePending" : "askPatientAge",
          currentLanguage
        );
        await speak(cleanPrefix ? `${cleanPrefix} ${q}` : q, "askPatientAge");
        return;
      }

      if (!registeredPhone) {
        transitionState(CALL_STATES.WAITING_FOR_PHONE_SELECTION, "missing_phone");
        updateCallSessionProgress(callId, {
          collectedName: pendingPatientName,
          collectedAge: pendingPatientAge,
          conversationState: CALL_STATES.WAITING_FOR_PHONE_SELECTION,
        }).catch(() => { });
        const q = getLocalizedPrompt("askPhoneSelection", currentLanguage);
        await speak(cleanPrefix ? `${cleanPrefix} ${q}` : q, "askPhoneSelection");
        return;
      }

      if (!patientComplaint) {
        await performBookingPhoneLookup(registeredPhone);
        transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "missing_health_issue");
        updateCallSessionProgress(callId, {
          collectedName: pendingPatientName,
          collectedAge: pendingPatientAge,
          registeredPhone,
          conversationState: CALL_STATES.HEALTH_ISSUE_INTAKE,
        }).catch(() => { });
        const q = getLocalizedPrompt("askHealthIssue", currentLanguage);
        await speak(cleanPrefix ? `${cleanPrefix} ${q}` : q, "askHealthIssue");
        return;
      }

      await performBookingPhoneLookup(registeredPhone);
      await recommendDoctorAndProceed(cleanPrefix);
    }

    async function recommendDoctorAndProceed(prefixText = "") {
      if (activeDoctors.length === 0) {
        activeDoctors = await listActiveDoctors();
      }
      if (!activeDoctors || activeDoctors.length === 0) {
        await speak(
          "Sorry, no doctors are currently available for booking. Please contact the clinic directly.",
          "noDoctors"
        );
        await endCallGracefully();
        return;
      }

      if (!selectedDoctor) {
        const rec = bookingNlu.recommendDoctorsForIssue(
          patientComplaint || "",
          activeDoctors
        );
        logVoice("doctor_recommendation", {
          concernCategory: rec.specialty || "unknown",
          matchedSpecialty: rec.specialty,
          eligibleDoctorIds: rec.doctors.map((d) => d.id),
          selectedDoctorId: rec.doctors.length === 1 ? rec.doctors[0].id : null,
          reason: rec.reason,
          ambiguous: rec.ambiguous,
          needsClarification: rec.needsClarification,
        });

        if (rec.emergencyConcern) {
          transitionState(CALL_STATES.EMERGENCY_HANDLING, "emergency_symptoms");
          await speakPrompt("emergencyGuidance", {}, "emergencyGuidance");
          return;
        }

        if (rec.reason === "specialty_not_offered" && rec.unsupportedSpecialty) {
          transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "unsupported_specialty");
          const clinic = getClinicConfig();
          const unsupMsg = currentLanguage.startsWith("hi")
            ? `माफ़ कीजिए, हमारे क्लिनिक में अभी ${rec.unsupportedSpecialty} की सेवा उपलब्ध नहीं है। हम प्रॉक्टोलॉजी, फिजियोथेरेपी और जनरल मेडिसिन की सेवाएँ देते हैं। अधिक जानकारी के लिए कृपया ${clinic.phone} पर संपर्क करें।`
            : currentLanguage.startsWith("mr")
              ? `माफ करा, आमच्या क्लिनिकमध्ये सध्या ${rec.unsupportedSpecialty} सेवा उपलब्ध नाही. आम्ही प्रॉक्टोलॉजी, फिजिओथेरपी आणि जनरल मेडिसिन सेवा देतो. अधिक माहितीसाठी कृपया ${clinic.phone} वर संपर्क साधा.`
              : `I'm sorry, we do not currently offer ${rec.unsupportedSpecialty} at ${clinic.clinicName}. We provide Proctology, Physiotherapy, and General Medicine consultations. Please call ${clinic.phone} if you need further assistance.`;
          await speak(unsupMsg, "specialtyNotOffered", { localized: true });
          return;
        }

        if (rec.needsClarification || rec.doctors.length === 0) {
          transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "concern_needs_clarification");
          let clarifyMsg;
          if (rec.clarificationType === "pain_location") {
            clarifyMsg = currentLanguage.startsWith("hi")
              ? "आपको दर्द शरीर के किस हिस्से में हो रहा है?"
              : currentLanguage.startsWith("mr")
                ? "तुम्हाला शरीराच्या कोणत्या भागात दुखत आहे?"
                : "Where are you experiencing the pain?";
          } else if (rec.clarificationType === "stomach_pain") {
            clarifyMsg = currentLanguage.startsWith("hi")
              ? "क्या आप बता सकते हैं कि यह सामान्य पेट दर्द है या मल त्याग से जुड़ी कोई समस्या है, ताकि मैं सही डॉक्टर सुझा सकूँ?"
              : currentLanguage.startsWith("mr")
                ? "हे सामान्य पोटदुखी आहे की शौचाशी संबंधित काही त्रास आहे, हे सांगू शकाल का? म्हणजे मी योग्य डॉक्टर सुचवू शकेन."
                : "Could you clarify whether this is a general stomach discomfort or related to bowel movements, so I can recommend the right specialist?";
          } else {
            clarifyMsg = currentLanguage.startsWith("hi")
              ? "कृपया अपनी समस्या के बारे में थोड़ा और बताइए, ताकि मैं आपको सही डॉक्टर सुझा सकूँ।"
              : currentLanguage.startsWith("mr")
                ? "कृपया तुमच्या त्रासाबद्दल थोडे अधिक सांगा, म्हणजे मी तुम्हाला योग्य डॉक्टर सुचवू शकेन."
                : "Could you share a little more about your concern so I can recommend the right specialist?";
          }
          await speak(clarifyMsg, "clarifyHealthIssue", { localized: true });
          return;
        }

        // Choose ONE best-matching doctor (prefer doctors with actual recurring availability first).
        let bestDoctor = rec.doctors[0];
        let alternatives = rec.doctors.slice(1);
        if (rec.doctors.length > 1) {
          const withAvail = await Promise.all(
            rec.doctors.map(async (d) => {
              try {
                const days = await getDoctorAvailabilityDays(d.id);
                return { doctor: d, hasSchedule: Array.isArray(days) && days.length > 0 };
              } catch {
                return { doctor: d, hasSchedule: false };
              }
            })
          );
          withAvail.sort((a, b) => Number(b.hasSchedule) - Number(a.hasSchedule));
          bestDoctor = withAvail[0].doctor;
          alternatives = withAvail.slice(1).map((x) => x.doctor);
        }

        selectedDoctor = bestDoctor;
        pendingAlternativeDoctors = alternatives;
        logVoice("doctor_recommendation_generated", {
          callId,
          doctorId: selectedDoctor.id,
          doctorName: selectedDoctor.name,
          specialty: selectedDoctor.specialization || null,
          alternativeCount: alternatives.length,
          reason: rec.reason,
          state: conversationState,
        });

        // Require explicit patient agreement before checking availability or entering DATE_SELECTION
        // whenever the doctor was recommended from symptoms (not explicitly requested by name).
        if (rec.reason !== "explicit_doctor_preference") {
          pendingRecommendedDoctor = selectedDoctor;
          const cleanName = cleanDoctorName(selectedDoctor.name);
          const specLabel = selectedDoctor.specialization || "specialist";
          transitionState(CALL_STATES.DOCTOR_RECOMMENDATION_CONFIRMATION, "awaiting_recommendation_agreement");
          logVoice("doctor_recommendation_announced", {
            callId,
            doctorId: selectedDoctor.id,
            doctorName: selectedDoctor.name,
            state: conversationState,
          });
          logVoice("doctor_recommendation_confirmation_requested", {
            callId,
            doctorId: selectedDoctor.id,
            state: conversationState,
          });
          const confirmRecMsg = currentLanguage.startsWith("hi")
            ? `आपकी समस्या के लिए डॉ. ${cleanName} सही रहेंगे। वे ${specLabel} विशेषज्ञ हैं। क्या मैं उनकी अपॉइंटमेंट उपलब्धता देखूँ?`
            : currentLanguage.startsWith("mr")
              ? `तुमच्या त्रासासाठी डॉ. ${cleanName} योग्य ठरतील. ते ${specLabel} तज्ज्ञ आहेत. मी त्यांची अपॉइंटमेंट उपलब्धता पाहू का?`
              : `Okay. For these concerns, I would recommend consulting Dr. ${cleanName}, our ${specLabel}. Would you like me to check their appointment availability?`;
          await speak(
            prefixText ? `${prefixText} ${confirmRecMsg}` : confirmRecMsg,
            "confirmDoctorRecommendation",
            { localized: true }
          );
          return;
        }
      }

      return presentDoctorWeeklyAvailability(selectedDoctor, prefixText);
    }

    async function presentDoctorWeeklyAvailability(doctor, prefixText = "") {
      if (!doctor) return;
      selectedDoctor = doctor;
      availableSlots = [];
      lastAnnouncedSlots = [];
      slotBatchOffset = 0;
      selectedSlot = null;

      const availDays = await getDoctorAvailabilityDays(doctor.id);
      const specText = doctor.specialization
        ? ` (${doctor.specialization})`
        : "";
      const cleanName = cleanDoctorName(doctor.name);

      logVoice("DOCTOR_SELECTED", {
        doctorId: doctor.id,
        doctorName: doctor.name,
        specialization: doctor.specialization || null,
        availabilityFetched: true,
        availableWeekdays: availDays,
        hasRecurringSchedule: availDays.length > 0,
        reason: "shared_weekly_availability_flow",
      });

      if (pendingDateCandidate) {
        const dateToUse = pendingDateCandidate;
        pendingDateCandidate = null;
        selectedDate = dateToUse;
        logVoice("APPOINTMENT_DATE_SELECTED", {
          doctorId: doctor.id,
          date: selectedDate,
        });
        await fetchAndPresentAvailability(
          `${prefixText ? `${prefixText} ` : ""}For your concern, I recommend Dr. ${cleanName}${specText}.`
        );
        return;
      }

      logVoice("doctor_weekly_schedule_fetched", {
        callId,
        doctorId: doctor.id,
        doctorName: doctor.name,
        availableWeekdays: availDays,
        hasRecurringSchedule: availDays.length > 0,
        state: conversationState,
      });

      // Truthful guard: never invent weekdays or skip to an arbitrary date prompt
      // when doctor_availability has zero recurring rows for this doctor.
      if (!Array.isArray(availDays) || availDays.length === 0) {
        logVoice("doctor_schedule_not_configured", {
          callId,
          doctorId: doctor.id,
          doctorName: doctor.name,
          specialization: doctor.specialization || null,
          state: conversationState,
        });
        const clinic = getClinicConfig();
        const notConfiguredMsg = currentLanguage.startsWith("hi")
          ? `डॉ. ${cleanName}${specText} का साप्ताहिक शेड्यूल अभी सिस्टम में कॉन्फ़िगर नहीं है। कृपया अपॉइंटमेंट के लिए क्लिनिक से ${clinic.phone} पर संपर्क करें या किसी अन्य उपयुक्त डॉक्टर को देखें।`
          : currentLanguage.startsWith("mr")
            ? `डॉ. ${cleanName}${specText} यांचे साप्ताहिक वेळापत्रक सध्या सिस्टीममध्ये सेट केलेले नाही. कृपया अपॉइंटमेंटसाठी क्लिनिकशी ${clinic.phone} वर संपर्क साधा किंवा इतर योग्य डॉक्टर निवडा.`
            : `Dr. ${cleanName}${specText}'s recurring weekly availability is not configured yet. Please contact ${clinic.clinicName} at ${clinic.phone} for their schedule, or let me know if you would like to check another suitable doctor.`;
        await speak(
          prefixText ? `${prefixText} ${notConfiguredMsg}` : notConfiguredMsg,
          "doctorScheduleNotConfigured",
          { localized: true }
        );
        return;
      }

      const daysText = bookingNlu.formatAvailableDaysForSpeech(availDays);
      transitionState(CALL_STATES.DATE_SELECTION, "doctor_weekly_availability_announced");
      const msg = getLocalizedPrompt("recommendDoctorAskDate", currentLanguage, {
        doctorName: cleanName,
        specText,
        daysText,
      });
      await speak(
        prefixText ? `${prefixText} ${msg}` : msg,
        "recommendDoctorAskDate"
      );
    }

    async function startDoctorSelection(prefixText = "") {
      activeDoctors = await listActiveDoctors();
      if (!activeDoctors || activeDoctors.length === 0) {
        await speak(
          getLocalizedPrompt("bookingFailed", currentLanguage),
          "noDoctors"
        );
        await endCallGracefully();
        return;
      }

      if (patientComplaint || selectedDoctor) {
        await recommendDoctorAndProceed(prefixText);
        return;
      }

      transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "ask_health_issue");
      const question = getLocalizedPrompt("askHealthIssue", currentLanguage);
      await speak(
        prefixText ? `${prefixText} ${question}` : question,
        "askHealthIssue"
      );
    }

    async function startRescheduleFlow(prefixText = "") {
      patientAppointments = await getPatientUpcomingAppointments(verifiedPatient.id);
      if (patientAppointments.length === 0) {
        transitionState(CALL_STATES.APPOINTMENT_INTENT, "no_appts_to_reschedule");
        const msg = await resolveLocalizedPrompt(
          "noApptsToReschedule",
          currentLanguage,
          {},
          localizeSpeechText
        );
        const localizedPrefix =
          prefixText && currentLanguage !== "en-IN"
            ? await localizeSpeechText(prefixText, currentLanguage)
            : prefixText;
        await speak(localizedPrefix ? `${localizedPrefix} ${msg}` : msg, "noApptsToReschedule");
        return;
      }

      rescheduleState = null;
      transitionState(CALL_STATES.RESCHEDULE_FLOW, "reschedule_requested");
      if (patientAppointments.length === 1) {
        const a = patientAppointments[0];
        rescheduleState = { step: "select_date", target: a, date: null, slot: null, slots: [] };

        if (pendingDateCandidate) {
          const clinicNow = getClinicCurrentDateTime();
          const resolved = bookingNlu.resolveAppointmentDate(pendingDateCandidate, clinicNow.date);
          pendingDateCandidate = null;
          if (resolved.date) {
            const avail = await getAvailableSlots({
              doctorId: a.doctor_id,
              date: resolved.date,
            });
            if (avail.slots && avail.slots.length > 0) {
              rescheduleState.date = resolved.date;
              rescheduleState.slots = avail.slots;
              rescheduleState.step = "select_time";
              await speakPrompt(
                "rescheduleAskTime",
                {
                  date: bookingNlu.formatDateForSpeech(resolved.date, { language: currentLanguage }),
                  slots: formatSlotsForSpeech(avail.slots),
                },
                "rescheduleAskTime"
              );
              return;
            }
          }
        }

        await speakPrompt(
          "rescheduleAskDate",
          { doctorName: a.doctor_name },
          "rescheduleAskDate"
        );
        return;
      }

      await speakPrompt(
        "reschedulePickAppt",
        { list: formatAppointmentsForSpeech(patientAppointments) },
        "reschedulePickAppt"
      );
    }

    async function startCancelFlow(prefixText = "") {
      patientAppointments = await getPatientUpcomingAppointments(verifiedPatient.id);
      if (patientAppointments.length === 0) {
        transitionState(CALL_STATES.APPOINTMENT_INTENT, "no_appts_to_cancel");
        const msg = await resolveLocalizedPrompt(
          "noApptsToCancel",
          currentLanguage,
          {},
          localizeSpeechText
        );
        const localizedPrefix =
          prefixText && currentLanguage !== "en-IN"
            ? await localizeSpeechText(prefixText, currentLanguage)
            : prefixText;
        await speak(localizedPrefix ? `${localizedPrefix} ${msg}` : msg, "noApptsToCancel");
        return;
      }

      cancelState = null;
      transitionState(CALL_STATES.CANCEL_FLOW, "cancel_requested");
      if (patientAppointments.length === 1) {
        const a = patientAppointments[0];
        cancelState = { step: "confirm", target: a };
        await speakPrompt(
          "cancelConfirm",
          {
            doctorName: a.doctor_name,
            date: bookingNlu.formatDateForSpeech(a.date),
            time: bookingNlu.formatTimeForSpeech(a.startTime),
          },
          "cancelConfirm"
        );
        return;
      }

      await speakPrompt(
        "cancelPickAppt",
        { list: formatAppointmentsForSpeech(patientAppointments) },
        "cancelPickAppt"
      );
    }

    async function onPatientVerified(verificationResult, reason, prefixPromptId = null, extraPrefix = "") {
      verifiedPatient = {
        id: verificationResult.patientId,
        name: verificationResult.patientName || pendingPatientName || null,
      };
      verifiedPatientPhone =
        alternatePhone || session?.caller_phone || verifiedPatientPhone;

      logVoice("PATIENT_VERIFIED", {
        patientId: verifiedPatient.id,
        reason,
        callIntent,
      });
      if (
        reason !== "new_patient_registered" &&
        reason !== "new_booking_patient_registered"
      ) {
        logVoice("existing_patient_verification_succeeded", {
          patientId: verifiedPatient.id,
          reason,
        });
        logVoice("patient_profile_reused", {
          patientId: verifiedPatient.id,
          callIntent,
        });
      }

      const basePrefix =
        prefixPromptId === "registeredAndVerified"
          ? getPrompt("registeredAndVerified", currentLanguage)
          : getPrompt("verified", currentLanguage);
      const prefix = extraPrefix
        ? `${extraPrefix} ${basePrefix}`.trim()
        : basePrefix;

      if (callIntent === CALL_INTENTS.BOOK) {
        await startDoctorSelection(prefix);
        return;
      }

      if (callIntent === CALL_INTENTS.RESCHEDULE) {
        await startRescheduleFlow(prefix);
        return;
      }

      if (callIntent === CALL_INTENTS.CANCEL) {
        await startCancelFlow(prefix);
        return;
      }

      await transitionToAppointmentIntent(
        prefixPromptId === "registeredAndVerified" ? prefix : ""
      );
    }

    async function fetchAndPresentAvailability(introPrefix = "") {
      transitionState(CALL_STATES.AVAILABILITY_CHECK, "checking_slots");

      const result = await getAvailableSlots({
        doctorId: selectedDoctor.id,
        date: selectedDate,
      });

      availableSlots = result.slots || [];
      slotBatchOffset = 0;
      lastAnnouncedSlots = [];

      logVoice("AVAILABILITY_FETCHED", {
        doctorId: selectedDoctor.id,
        date: selectedDate,
        totalSlots: availableSlots.length,
      });

      if (availableSlots.length === 0) {
        const requestedDate = selectedDate;
        const zeroReason = result.meta?.zeroSlotReason || null;
        if (zeroReason === "no_schedule_for_date") {
          selectedDate = null;
          transitionState(CALL_STATES.DATE_SELECTION, "no_schedule_configured");
          const missingScheduleMsg = currentLanguage.startsWith("hi")
            ? `डॉ. ${cleanDoctorName(selectedDoctor.name)} का इस तारीख का शेड्यूल अभी सिस्टम में कॉन्फ़िगर नहीं है। क्या आप कोई दूसरी तारीख या किसी अन्य उपयुक्त डॉक्टर को देखना चाहेंगे?`
            : currentLanguage.startsWith("mr")
              ? `डॉ. ${cleanDoctorName(selectedDoctor.name)} यांचे या तारखेचे वेळापत्रक सध्या सिस्टीममध्ये सेट केलेले नाही. तुम्हाला दुसरी तारीख किंवा इतर योग्य डॉक्टर पाहायचे आहेत का?`
              : `Dr. ${cleanDoctorName(selectedDoctor.name)}'s schedule is not configured for ${bookingNlu.formatDateForSpeech(requestedDate, { language: currentLanguage })} yet. Would you like me to check another date or another suitable doctor?`;
          await speak(missingScheduleMsg, "noScheduleConfigured", { localized: true });
          return;
        }
        const nextAvail = await findNextAvailableDate({
          doctorId: selectedDoctor.id,
          fromDate: requestedDate,
        });
        selectedDate = null;
        transitionState(CALL_STATES.DATE_SELECTION, "no_slots_on_date");

        if (nextAvail) {
          suggestedNextDate = nextAvail.date;
          await speak(
            getLocalizedPrompt("noSlotsWithNextDate", currentLanguage, {
              doctorName: cleanDoctorName(selectedDoctor.name),
              requestedDate: bookingNlu.formatDateForSpeech(requestedDate),
              nextDate: bookingNlu.formatDateForSpeech(nextAvail.date),
            }),
            "noSlotsWithNextDate"
          );
          return;
        }

        await speak(
          getLocalizedPrompt("noSlots", currentLanguage, {
            doctorName: cleanDoctorName(selectedDoctor.name),
            requestedDate: bookingNlu.formatDateForSpeech(requestedDate),
          }),
          "noSlots"
        );
        return;
      }

      suggestedNextDate = null;

      if (pendingTimeCandidate) {
        const preMatched = bookingNlu.matchAvailableSlot(
          pendingTimeCandidate,
          availableSlots
        );
        pendingTimeCandidate = null;
        if (preMatched) {
          selectedSlot = preMatched;
          logVoice("TIME_SLOT_SELECTED", {
            doctorId: selectedDoctor.id,
            date: selectedDate,
            startTime: selectedSlot.startTime,
          });
          await promptBookingConfirmation(introPrefix);
          return;
        }
      }

      transitionState(CALL_STATES.TIME_SELECTION, "slots_available");
      const slotMsg = getLocalizedPrompt("askTimeSlot", currentLanguage, {
        doctorName: cleanDoctorName(selectedDoctor.name),
        date: bookingNlu.formatDateForSpeech(selectedDate, { language: currentLanguage }),
        slots: presentSlotBatch(availableSlots, 0),
      });
      await speak(
        introPrefix ? `${introPrefix} ${slotMsg}` : slotMsg,
        "askTimeSlot"
      );
    }

    async function promptBookingConfirmation(introPrefix = "") {
      transitionState(CALL_STATES.BOOKING_CONFIRMATION, "slot_selected");
      logVoice("confirmation_prompt_started", {
        state: CALL_STATES.BOOKING_CONFIRMATION,
        doctorId: selectedDoctor?.id || null,
        date: selectedDate || null,
        startTime: selectedSlot?.startTime || null,
      });
      const dateStr = bookingNlu.formatDateForSpeech(selectedDate, { language: currentLanguage });
      const timeStr = bookingNlu.formatTimeForSpeech(selectedSlot.startTime);
      const patientName = pendingPatientName || verifiedPatient?.name || "the patient";
      const agePart =
        pendingPatientAge !== null && pendingPatientAge !== undefined
          ? `, age ${pendingPatientAge}`
          : "";
      const issuePart = patientComplaint
        ? currentLanguage.startsWith("en")
          ? `, for ${patientComplaint}`
          : ` ${patientComplaint}`
        : "";

      const msg =
        phoneMode === "new" && registeredPhone
          ? getLocalizedPrompt("confirmBookingNew", currentLanguage, {
            name: patientName,
            agePart,
            phone: registeredPhone,
            doctorName: cleanDoctorName(selectedDoctor.name),
            date: dateStr,
            time: timeStr,
            issuePart,
          })
          : getLocalizedPrompt("confirmBookingExisting", currentLanguage, {
            name: patientName,
            agePart,
            doctorName: cleanDoctorName(selectedDoctor.name),
            date: dateStr,
            time: timeStr,
            issuePart,
          });

      await speak(introPrefix ? `${introPrefix} ${msg}` : msg, "confirmBooking");
    }

    async function handleDateInput(rawDateCandidate, rawTranscript) {
      const clinicNow = getClinicCurrentDateTime();

      const capturedTurnSeq = latestTranscriptSeq;
      const parseStartedAt = Date.now();
      logVoice("date_parse_started", {
        state: conversationState,
        turnSeq: capturedTurnSeq,
        language: currentLanguage,
      });

      if (suggestedNextDate && bookingNlu.parseConfirmation(rawTranscript) === true) {
        selectedDate = suggestedNextDate;
        suggestedNextDate = null;
        dateRetryCount = 0;
        logVoice("date_parse_deterministic_success", {
          turnSeq: capturedTurnSeq,
          method: "deterministic",
          resolvedDate: selectedDate,
          durationMs: Date.now() - parseStartedAt,
        });
        logVoice("APPOINTMENT_DATE_SELECTED", {
          doctorId: selectedDoctor?.id,
          date: selectedDate,
        });
        await fetchAndPresentAvailability();
        return true;
      }
      suggestedNextDate = null;

      let resolved = bookingNlu.resolveAppointmentDate(
        rawTranscript,
        clinicNow.date
      );
      if (!resolved.date && rawDateCandidate && rawDateCandidate !== rawTranscript) {
        resolved = bookingNlu.resolveAppointmentDate(
          rawDateCandidate,
          clinicNow.date
        );
      }

      if (!resolved.date) {
        if (resolved.error === "WEEKDAY_DATE_CONTRADICTION") {
          dateRetryCount += 1;
          logVoice("date_interpretation", {
            detectedLanguage: currentLanguage,
            resolvedDate: null,
            spokenDate: null,
            weekdayValid: false,
            contradiction: true,
            statedWeekday: resolved.statedWeekdayName,
            actualWeekday: resolved.actualWeekdayName,
            candidateDate: resolved.candidateDate,
          });
          const clarifyMsg = currentLanguage.startsWith("hi")
            ? `माफ़ कीजिए, ${resolved.candidateDate} ${resolved.actualWeekdayName} है, ${resolved.statedWeekdayName} नहीं। क्या आप ${resolved.statedWeekdayName} चाहते हैं या ${resolved.candidateDate}?`
            : currentLanguage.startsWith("mr")
              ? `माफ करा, ${resolved.candidateDate} हा ${resolved.actualWeekdayName} आहे, ${resolved.statedWeekdayName} नाही. तुम्हाला ${resolved.statedWeekdayName} हवा आहे की ${resolved.candidateDate}?`
              : `Just to be sure, ${resolved.candidateDate} falls on ${resolved.actualWeekdayName}, not ${resolved.statedWeekdayName}. Did you mean ${resolved.statedWeekdayName} or ${resolved.candidateDate}?`;
          await speak(clarifyMsg, "dateContradictionClarify", { localized: true });
          return false;
        }
        // Contextual/ambiguous date fallback via Sarvam AI (NOT Gemini)
        if (resolved.error !== "PAST_DATE" && resolved.error !== "INVALID_DATE" && typeof interpretDateWithSarvam === "function") {
          const fallbackStartedAt = Date.now();
          logVoice("date_parse_fallback_started", {
            turnSeq: capturedTurnSeq,
            provider: "sarvam",
            language: currentLanguage,
          });
          try {
            const sarvamDate = await interpretDateWithSarvam({
              transcript: rawTranscript,
              languageCode: currentLanguage,
              state: conversationState,
              clinicNow,
              currentDraft: {
                doctor: selectedDoctor?.name || null,
                date: selectedDate,
                time: selectedSlot?.startTime || null,
              },
              fetchImpl: llmFetchImpl,
            });
            if (latestTranscriptSeq !== capturedTurnSeq || !isPlivoOpen()) {
              logVoice("stale_response_discarded", {
                turnSeq: capturedTurnSeq,
                latestTranscriptSeq,
                stage: "sarvam_date_fallback",
              });
              return false;
            }
            if (sarvamDate?.status === "resolved" && sarvamDate.resolvedDate) {
              if (sarvamDate.resolvedDate < clinicNow.date) {
                resolved = { date: null, error: "PAST_DATE", method: "sarvam_fallback" };
              } else {
                resolved = { date: sarvamDate.resolvedDate, error: null, method: "sarvam_fallback", expression: sarvamDate.dateExpression };
                logVoice("date_parse_fallback_success", {
                  turnSeq: capturedTurnSeq,
                  provider: "sarvam",
                  resolvedDate: sarvamDate.resolvedDate,
                  fallbackDurationMs: Date.now() - fallbackStartedAt,
                });
              }
            } else if (sarvamDate?.status === "ambiguous" && sarvamDate.clarificationQuestion) {
              dateRetryCount += 1;
              logVoice("date_parse_ambiguous", {
                turnSeq: capturedTurnSeq,
                provider: "sarvam",
                retryCount: dateRetryCount,
                durationMs: Date.now() - fallbackStartedAt,
              });
              await speak(sarvamDate.clarificationQuestion, "retryDate", { localized: true });
              return false;
            }
          } catch (sarvamErr) {
            logVoice("date_parse_fallback_failed", {
              turnSeq: capturedTurnSeq,
              provider: "sarvam",
              error: sarvamErr.message,
              fallbackDurationMs: Date.now() - fallbackStartedAt,
            });
          }
        }
      }

      if (!resolved.date) {
        dateRetryCount += 1;
        logVoice(
          resolved.error === "PAST_DATE" || resolved.error === "INVALID_DATE"
            ? "date_validation_failed"
            : "date_parse_ambiguous",
          {
            turnSeq: capturedTurnSeq,
            error: resolved.error || "AMBIGUOUS",
            reason: resolved.reason || null,
            retryCount: dateRetryCount,
            durationMs: Date.now() - parseStartedAt,
          }
        );
        const key = resolved.error === "PAST_DATE" ? "pastDate" : "retryDate";
        await speak(getLocalizedPrompt(key, currentLanguage), key);
        return false;
      }

      dateRetryCount = 0;
      logVoice("date_parse_deterministic_success", {
        turnSeq: capturedTurnSeq,
        method: resolved.method || "deterministic",
        expression: resolved.expression || null,
        resolvedDate: resolved.date,
        durationMs: Date.now() - parseStartedAt,
      });

      // Respect doctor-specific working days
      if (selectedDoctor) {
        logVoice("date_availability_lookup_started", {
          turnSeq: capturedTurnSeq,
          doctorId: selectedDoctor.id,
          date: resolved.date,
        });
        const allowedDays = await getDoctorAvailabilityDays(selectedDoctor.id);
        if (latestTranscriptSeq !== capturedTurnSeq || !isPlivoOpen()) {
          logVoice("stale_response_discarded", {
            turnSeq: capturedTurnSeq,
            latestTranscriptSeq,
            stage: "date_availability_lookup",
          });
          return false;
        }
        const targetDay = appointmentService.getDayOfWeek(resolved.date);
        const hasRecurringSchedule = allowedDays.length > 0;
        const availableOnDay = hasRecurringSchedule ? allowedDays.includes(targetDay) : false;
        logVoice("date_availability_lookup_completed", {
          turnSeq: capturedTurnSeq,
          doctorId: selectedDoctor.id,
          date: resolved.date,
          hasRecurringSchedule,
          availableOnDay,
        });
        if (hasRecurringSchedule && !availableOnDay) {
          const nextAvail = await findNextAvailableDate({
            doctorId: selectedDoctor.id,
            fromDate: resolved.date,
          });
          if (latestTranscriptSeq !== capturedTurnSeq || !isPlivoOpen()) {
            logVoice("stale_response_discarded", {
              turnSeq: capturedTurnSeq,
              latestTranscriptSeq,
              stage: "next_available_date",
            });
            return false;
          }
          if (nextAvail) {
            suggestedNextDate = nextAvail.date;
            await speak(
              `I'm sorry, Dr. ${selectedDoctor.name} is unavailable on ${bookingNlu.formatDateForSpeech(resolved.date)}. The next available appointment is on ${bookingNlu.formatDateForSpeech(nextAvail.date)}. Would you like me to check the available times?`,
              "doctorClosedWithNextDate"
            );
            return false;
          }
          await speak(
            `Dr. ${selectedDoctor.name} is not available on ${bookingNlu.formatDateForSpeech(resolved.date)}. Please choose another date.`,
            "doctorClosedOnDate"
          );
          return false;
        }
      }

      selectedDate = resolved.date;
      logVoice("conversation_state_preserved", {
        state: conversationState,
        hasPatientName: Boolean(pendingPatientName || verifiedPatient?.name),
        hasDoctor: Boolean(selectedDoctor?.id),
        selectedDate,
      });
      logVoice("APPOINTMENT_DATE_SELECTED", {
        doctorId: selectedDoctor?.id,
        date: selectedDate,
      });

      await fetchAndPresentAvailability();
      return true;
    }

    async function handleRescheduleTurn(transcript, nlu) {
      if (!rescheduleState) {
        rescheduleState = {
          step: "select_appointment",
          target: null,
          doctorId: null,
          doctorName: null,
          date: null,
          slot: null,
          slots: [],
        };
      }

      // Resolve any requested doctor change against authoritative active DB doctors
      if (activeDoctors.length === 0) {
        try {
          activeDoctors = await listActiveDoctors();
        } catch {
          activeDoctors = [];
        }
      }
      const docQuery = nlu?.entities?.doctor_name || transcript;
      const docMatch = bookingNlu.matchDoctorFromList(docQuery, activeDoctors, {
        allowOrdinal: false,
      });
      if (docMatch.status === "matched" && docMatch.doctor) {
        logVoice("doctor_resolution_result", {
          status: "matched",
          method: docMatch.method,
          normalizedCandidate: docMatch.normalizedCandidate,
          doctorId: docMatch.doctor.id,
          canonicalDoctorName: docMatch.doctor.name,
        });
      } else if (docMatch.status === "ambiguous" && docMatch.candidates?.length > 1) {
        logVoice("doctor_resolution_result", {
          status: "ambiguous",
          method: docMatch.method,
          normalizedCandidate: docMatch.normalizedCandidate,
          candidateCount: docMatch.candidates.length,
        });
        const names = docMatch.candidates.map((d) => d.name).join(" or ");
        await speak(
          `Which doctor did you mean: ${names}?`,
          "clarifyDoctor"
        );
        return;
      }

      if (rescheduleState.step === "alt_verify_phone") {
        const phone = extractIndianPhone(transcript);
        if (!phone) {
          await speakPrompt("retryPhone", {}, "retryPhone");
          return;
        }
        rescheduleState.altPhone = phone;
        rescheduleState.step = "alt_verify_name";
        await speakPrompt("altVerifyAskName", {}, "altVerifyAskName");
        return;
      }

      if (rescheduleState.step === "alt_verify_name") {
        const candidate = rescheduleState.candidateTarget;
        const normPhone = normalizeIndianPhone(candidate?.patient_phone || "");
        const normAlt = normalizeIndianPhone(rescheduleState.altPhone || "");
        const nameNorm = await normalizeNameToEnglish(transcript, currentUtteranceLanguage, { transliterateNameToEnglish });
        const spokenName = String(nameNorm?.normalized || transcript).trim().toLowerCase();
        const storedName = String(candidate?.patient_name || "").trim().toLowerCase();
        const exactMatch = Boolean(candidate && normPhone && normAlt === normPhone && spokenName && spokenName === storedName);

        if (exactMatch) {
          identityVerified = true;
          verificationStatus = "verified";
          verifiedPatient = { id: candidate.patient_id, name: candidate.patient_name, phone: candidate.patient_phone };
          rescheduleState.target = candidate;
          rescheduleState.candidateTarget = null;
          rescheduleState.doctorId = candidate.doctor_id;
          rescheduleState.doctorName = candidate.doctor_name;
          rescheduleState.step = "select_date";
          logVoice("appointment_owner_confirmed", { operation: "reschedule", method: "alt_phone_and_name", appointmentId: candidate.id });
          await speakPrompt(
            "rescheduleCurrentDetails",
            {
              doctorName: candidate.doctor_name,
              date: bookingNlu.formatDateForSpeech(candidate.date),
              time: bookingNlu.formatTimeForSpeech(candidate.startTime),
            },
            "rescheduleCurrentDetails"
          );
          return;
        }

        rescheduleState.altVerifyAttempts = (rescheduleState.altVerifyAttempts || 0) + 1;
        if (rescheduleState.altVerifyAttempts >= 2) {
          rescheduleState.candidateTarget = null;
          await terminateCallAfterHandoff({
            promptKey: "altVerifyFailed",
            reason: "alt_verification_failed",
            sessionStatus: "failed",
          });
          return;
        }
        rescheduleState.step = "alt_verify_phone";
        await speakPrompt("altVerifyAskPhone", {}, "altVerifyAskPhone");
        return;
      }

      if (rescheduleState.step === "confirm_owner") {
        const ownerIntent = bookingNlu.parseConfirmationIntent(transcript);
        if (ownerIntent === "YES") {
          const confirmedTarget = rescheduleState.candidateTarget;
          identityVerified = true;
          verifiedPatient = {
            id: confirmedTarget.patient_id,
            name: confirmedTarget.patient_name,
            phone: confirmedTarget.patient_phone,
          };
          rescheduleState.candidateTarget = null;
          rescheduleState.target = confirmedTarget;
          rescheduleState.doctorId =
            docMatch.status === "matched" && docMatch.doctor
              ? docMatch.doctor.id
              : confirmedTarget.doctor_id;
          rescheduleState.doctorName =
            docMatch.status === "matched" && docMatch.doctor
              ? docMatch.doctor.name
              : confirmedTarget.doctor_name;
          logVoice("appointment_owner_confirmed", {
            operation: "reschedule",
            appointmentId: confirmedTarget.id,
          });
          rescheduleState.step = "select_date";
          await speakPrompt(
            "rescheduleCurrentDetails",
            {
              doctorName: confirmedTarget.doctor_name,
              date: bookingNlu.formatDateForSpeech(confirmedTarget.date),
              time: bookingNlu.formatTimeForSpeech(confirmedTarget.startTime),
            },
            "rescheduleCurrentDetails"
          );
          return;
        }
        if (ownerIntent === "NO") {
          logVoice("appointment_owner_rejected", { operation: "reschedule" });
          rescheduleState.step = "alt_verify_phone";
          rescheduleState.altVerifyAttempts = 0;
          await speakPrompt("altVerifyAskPhone", {}, "altVerifyAskPhone");
          return;
        }
        await speakPrompt(
          "confirmPatientNameForBookingId",
          { patientName: rescheduleState.candidateTarget?.patient_name || "you" },
          "confirmPatientNameForBookingId"
        );
        return;
      }

      if (rescheduleState.step === "enter_booking_code" || rescheduleState.step === "select_appointment") {
        const codeCandidate = bookingNlu.extractBookingCodeCandidate(transcript);
        if (codeCandidate.valid && typeof getAppointmentByBookingCode === "function") {
          logVoice("booking_code_lookup_started", { operation: "reschedule" });
          const appt = await getAppointmentByBookingCode(codeCandidate.code);
          if (!appt) {
            logVoice("booking_code_lookup_result", { operation: "reschedule", found: false });
            await speakPrompt("bookingCodeNotFound", {}, "bookingCodeNotFound");
            return;
          }
          logVoice("booking_code_lookup_result", {
            operation: "reschedule",
            found: true,
            status: appt.status,
          });
          if (appt.status === "cancelled" || appt.status === "completed") {
            await speakPrompt("bookingCodeCancelled", { bookingCode: appt.booking_code }, "bookingCodeCancelled");
            return;
          }
          rescheduleState.candidateTarget = appt;
          rescheduleState.step = "confirm_owner";
          await speakPrompt(
            "confirmPatientNameForBookingId",
            { patientName: appt.patient_name },
            "confirmPatientNameForBookingId"
          );
          return;
        }
        if (rescheduleState.step === "enter_booking_code") {
          await speakPrompt("askRescheduleBookingCode", {}, "askRescheduleBookingCode");
          return;
        }
      }

      if (rescheduleState.step === "select_appointment") {
        const ordinalIdx = bookingNlu.parseAppointmentOrdinal(transcript);
        let chosen = null;
        if (nlu?.entities?.appointment_id) {
          chosen = patientAppointments.find((a) => a.id === nlu.entities.appointment_id);
        }
        if (!chosen && ordinalIdx !== null) {
          chosen = patientAppointments[ordinalIdx - 1] || null;
        }
        if (!chosen && patientAppointments.length === 1) {
          chosen = patientAppointments[0];
        }

        if (!chosen) {
          await speakPrompt(
            "reschedulePickAppt",
            { list: formatAppointmentsForSpeech(patientAppointments) },
            "reschedulePickAppt"
          );
          return;
        }

        rescheduleState.target = chosen;
        rescheduleState.doctorId =
          docMatch.status === "matched" && docMatch.doctor
            ? docMatch.doctor.id
            : chosen.doctor_id;
        rescheduleState.doctorName =
          docMatch.status === "matched" && docMatch.doctor
            ? docMatch.doctor.name
            : chosen.doctor_name;
        logVoice("reschedule_doctor_selected", {
          appointmentId: chosen.id,
          previousDoctorId: chosen.doctor_id,
          selectedDoctorId: rescheduleState.doctorId,
          canonicalDoctorName: rescheduleState.doctorName,
        });

        // If caller combined ordinal + date (e.g. "Two on Saturday"), proceed directly to availability lookup
        const clinicNow = getClinicCurrentDateTime();
        const inlineDate = bookingNlu.resolveAppointmentDate(transcript, clinicNow.date);
        if (inlineDate.date) {
          rescheduleState.date = inlineDate.date;
          const avail = await getAvailableSlots({
            doctorId: rescheduleState.doctorId,
            date: inlineDate.date,
          });
          if (avail.slots && avail.slots.length > 0) {
            rescheduleState.slots = avail.slots;
            rescheduleState.step = "select_time";
            await speakPrompt(
              "rescheduleAskTime",
              {
                date: bookingNlu.formatDateForSpeech(inlineDate.date, { language: currentLanguage }),
                slots: formatSlotsForSpeech(avail.slots),
              },
              "rescheduleAskTime"
            );
            return;
          }
          rescheduleState.step = "select_date";
          await speakPrompt(
            "rescheduleNoSlots",
            { date: bookingNlu.formatDateForSpeech(inlineDate.date) },
            "rescheduleNoSlots"
          );
          return;
        }

        rescheduleState.step = "select_date";
        await speakPrompt(
          "rescheduleAskDate",
          { doctorName: rescheduleState.doctorName },
          "rescheduleAskDate"
        );
        return;
      }

      // Allow caller to switch/change doctor during select_date or select_time
      if (
        (rescheduleState.step === "select_date" || rescheduleState.step === "select_time") &&
        docMatch.status === "matched" &&
        docMatch.doctor &&
        docMatch.doctor.id !== rescheduleState.doctorId
      ) {
        const previousDoctorId = rescheduleState.doctorId || rescheduleState.target?.doctor_id;
        rescheduleState.doctorId = docMatch.doctor.id;
        rescheduleState.doctorName = docMatch.doctor.name;
        rescheduleState.slot = null;
        rescheduleState.slots = [];
        logVoice("reschedule_doctor_selected", {
          appointmentId: rescheduleState.target?.id,
          previousDoctorId,
          selectedDoctorId: rescheduleState.doctorId,
          canonicalDoctorName: rescheduleState.doctorName,
        });
      }

      if (rescheduleState.step === "select_date") {
        const clinicNow = getClinicCurrentDateTime();
        const candidate = nlu?.entities?.appointment_date || transcript;
        const resolved = bookingNlu.resolveAppointmentDate(candidate, clinicNow.date);

        if (!resolved.date) {
          await speakPrompt("rescheduleRetryDate", {}, "rescheduleRetryDate");
          return;
        }

        const effectiveDoctorId = rescheduleState.doctorId || rescheduleState.target.doctor_id;
        const avail = await getAvailableSlots({
          doctorId: effectiveDoctorId,
          date: resolved.date,
        });

        if (!avail.slots || avail.slots.length === 0) {
          await speakPrompt(
            "rescheduleNoSlots",
            { date: bookingNlu.formatDateForSpeech(resolved.date) },
            "rescheduleNoSlots"
          );
          return;
        }

        rescheduleState.date = resolved.date;
        rescheduleState.slots = avail.slots;
        rescheduleState.step = "select_time";
        await speakPrompt(
          "rescheduleAskTime",
          {
            date: bookingNlu.formatDateForSpeech(resolved.date, { language: currentLanguage }),
            slots: formatSlotsForSpeech(avail.slots),
          },
          "rescheduleAskTime"
        );
        return;
      }

      if (rescheduleState.step === "select_time") {
        const timeCandidate = nlu?.entities?.appointment_time || transcript;
        const slot = bookingNlu.matchAvailableSlot(timeCandidate, rescheduleState.slots);
        if (!slot) {
          await speakPrompt(
            "rescheduleRetryTime",
            { slots: formatSlotsForSpeech(rescheduleState.slots) },
            "rescheduleRetryTime"
          );
          return;
        }

        rescheduleState.slot = slot;
        rescheduleState.step = "confirm";
        await speakPrompt(
          "rescheduleConfirm",
          {
            doctorName: rescheduleState.doctorName || rescheduleState.target.doctor_name,
            oldDate: bookingNlu.formatDateForSpeech(rescheduleState.target.date),
            oldTime: bookingNlu.formatTimeForSpeech(rescheduleState.target.startTime),
            newDate: bookingNlu.formatDateForSpeech(rescheduleState.date),
            newTime: bookingNlu.formatTimeForSpeech(slot.startTime),
          },
          "rescheduleConfirm"
        );
        return;
      }

      if (rescheduleState.step === "confirm") {
        const confirmed =
          nlu?.confirmation !== null && nlu?.confirmation !== undefined
            ? nlu.confirmation
            : bookingNlu.parseConfirmation(transcript);

        if (confirmed === false) {
          logVoice("confirmation_no_detected", { state: conversationState });
          rescheduleState.step = "select_date";
          await speakPrompt("rescheduleChangeDate", {}, "rescheduleChangeDate");
          return;
        }

        if (confirmed !== true) {
          await speakPrompt("rescheduleRepeatConfirm", {}, "rescheduleRepeatConfirm");
          return;
        }

        if (!isCallActive || !isPlivoOpen()) {
          logVoice("db_write_aborted_disconnected", { operation: "reschedule" });
          return;
        }

        if (lastQuestionRecord && !lastQuestionRecord.fullyPlayed) {
          lastAcceptedTranscript = null;
          logVoice("answer_rejected_question_cut_off", {
            operation: "reschedule",
            state: conversationState,
            promptId: lastQuestionRecord.promptId,
          });
          await repeatLastQuestion(lastQuestionRecord.promptId);
          return;
        }
        logVoice("confirmation_playback_verified", {
          operation: "reschedule",
          fullyPlayed: true,
        });

        try {
          const doctorIdBefore = rescheduleState.target.doctor_id;
          const targetDoctorId = rescheduleState.doctorId || doctorIdBefore;
          const updated = await rescheduleAppointment({
            appointmentId: rescheduleState.target.id,
            doctorId: targetDoctorId,
            date: rescheduleState.date,
            startTime: rescheduleState.slot.startTime,
            expectedPatientId: verifiedPatient.id,
          });
          const canonicalDoctorName =
            updated?.doctor?.name ||
            rescheduleState.doctorName ||
            rescheduleState.target.doctor_name;

          logVoice("reschedule_doctor_updated", {
            appointmentId: rescheduleState.target.id,
            doctorIdBefore,
            doctorIdAfter: updated?.doctor?.id || targetDoctorId,
            canonicalDoctorName,
          });

          transitionState(CALL_STATES.RESCHEDULE_SUCCESS, "reschedule_committed");
          logVoice("booking_committed", { operation: "reschedule" });
          const keptCode = updated?.bookingCode || rescheduleState.target?.booking_code || null;
          if (keptCode) {
            await speakPrompt(
              "rescheduleSuccessWithCode",
              {
                doctorName: canonicalDoctorName,
                newDate: bookingNlu.formatDateForSpeech(rescheduleState.date),
                newTime: bookingNlu.formatTimeForSpeech(rescheduleState.slot.startTime),
                bookingCode: keptCode,
              },
              "rescheduleSuccess"
            );
          } else {
            await speakPrompt(
              "rescheduleSuccess",
              {
                doctorName: canonicalDoctorName,
                newDate: bookingNlu.formatDateForSpeech(rescheduleState.date),
                newTime: bookingNlu.formatTimeForSpeech(rescheduleState.slot.startTime),
              },
              "rescheduleSuccess"
            );
          }
          rescheduleState = null;
          transitionState(CALL_STATES.POST_ACTION_ASSISTANCE, "post_reschedule_assistance");
          logVoice("post_action_assistance_started", { afterOperation: "reschedule" });
          scheduleSilenceTimeout();
        } catch (error) {
          logVoice("BOOKING_FAILED", { operation: "reschedule", error: error.message });
          if (error.statusCode === 409) {
            const fresh = await getAvailableSlots({
              doctorId: rescheduleState.doctorId || rescheduleState.target.doctor_id,
              date: rescheduleState.date,
            });
            rescheduleState.slots = fresh.slots || [];
            rescheduleState.step = rescheduleState.slots.length > 0 ? "select_time" : "select_date";
            await speakPrompt("rescheduleConflict", {}, "rescheduleConflict");
            return;
          }
          await terminateCallAfterHandoff({
            promptKey: "rescheduleFailed",
            reason: "reschedule_handoff_to_clinic",
            sessionStatus: "completed",
          });
        }
      }
    }

    async function handleCancelTurn(transcript, nlu) {
      if (!cancelState) {
        cancelState = { step: "select_appointment", target: null };
      }

      if (cancelState.step === "ask_reason") {
        if (cancelState.reasonHandled) {
          return;
        }
        cancelState.reasonHandled = true;
        const declinesReason = bookingNlu.isNoReasonResponse(transcript);

        logVoice("cancellation_reason_evaluated", {
          declined: declinesReason,
          reasonLength: declinesReason ? 0 : transcript.trim().length,
          state: conversationState,
        });

        if (!declinesReason && transcript.trim().length >= 2) {
          try {
            await saveCancellationReason({
              appointmentId: cancelState.target.id,
              patientId: verifiedPatient.id,
              reason: transcript.trim(),
            });
          } catch {
            // Keep cancellation committed even if optional reason update fails
          }
        }

        const keptCode = cancelState.bookingCode || cancelState.target?.booking_code || null;
        const cancelledDoctorName = cancelState.target?.doctor_name || "";
        const cancelledDate = cancelState.target?.date
          ? bookingNlu.formatDateForSpeech(cancelState.target.date)
          : "";

        if (keptCode) {
          await speakPrompt("cancelSuccessWithCode", { bookingCode: keptCode }, "cancelSuccess");
        } else {
          await speakPrompt(
            "cancelSuccess",
            {
              doctorName: cancelledDoctorName,
              date: cancelledDate,
            },
            "cancelSuccess"
          );
        }
        cancelState = null;
        verificationStatus = "verified";
        transitionState(CALL_STATES.POST_ACTION_ASSISTANCE, "post_cancel_assistance");
        logVoice("post_action_assistance_started", { afterOperation: "cancel" });
        scheduleSilenceTimeout();
        return;
      }

      if (cancelState.step === "alt_verify_phone") {
        const phone = extractIndianPhone(transcript);
        if (!phone) {
          await speakPrompt("retryPhone", {}, "retryPhone");
          return;
        }
        cancelState.altPhone = phone;
        cancelState.step = "alt_verify_name";
        await speakPrompt("altVerifyAskName", {}, "altVerifyAskName");
        return;
      }

      if (cancelState.step === "alt_verify_name") {
        const candidate = cancelState.candidateTarget;
        const normPhone = normalizeIndianPhone(candidate?.patient_phone || "");
        const normAlt = normalizeIndianPhone(cancelState.altPhone || "");
        const nameNorm = await normalizeNameToEnglish(transcript, currentUtteranceLanguage, { transliterateNameToEnglish });
        const spokenName = String(nameNorm?.normalized || transcript).trim().toLowerCase();
        const storedName = String(candidate?.patient_name || "").trim().toLowerCase();
        const exactMatch = Boolean(candidate && normPhone && normAlt === normPhone && spokenName && spokenName === storedName);

        if (exactMatch) {
          identityVerified = true;
          verificationStatus = "verified";
          verifiedPatient = { id: candidate.patient_id, name: candidate.patient_name, phone: candidate.patient_phone };
          cancelState.target = candidate;
          cancelState.candidateTarget = null;
          cancelState.step = "confirm";
          logVoice("appointment_owner_confirmed", { operation: "cancel", method: "alt_phone_and_name", appointmentId: candidate.id });
          await speakPrompt(
            "cancelConfirm",
            {
              doctorName: candidate.doctor_name,
              date: bookingNlu.formatDateForSpeech(candidate.date),
              time: bookingNlu.formatTimeForSpeech(candidate.startTime),
            },
            "cancelConfirm"
          );
          return;
        }

        cancelState.altVerifyAttempts = (cancelState.altVerifyAttempts || 0) + 1;
        if (cancelState.altVerifyAttempts >= 2) {
          cancelState.candidateTarget = null;
          await terminateCallAfterHandoff({
            promptKey: "altVerifyFailed",
            reason: "alt_verification_failed",
            sessionStatus: "failed",
          });
          return;
        }
        cancelState.step = "alt_verify_phone";
        await speakPrompt("altVerifyAskPhone", {}, "altVerifyAskPhone");
        return;
      }

      if (cancelState.step === "confirm_owner") {
        const ownerIntent = bookingNlu.parseConfirmationIntent(transcript);
        if (ownerIntent === "YES") {
          const confirmedTarget = cancelState.candidateTarget;
          identityVerified = true;
          verificationStatus = "verified";
          verifiedPatient = {
            id: confirmedTarget.patient_id,
            name: confirmedTarget.patient_name,
            phone: confirmedTarget.patient_phone,
          };
          cancelState.candidateTarget = null;
          cancelState.target = confirmedTarget;
          logVoice("appointment_owner_confirmed", {
            operation: "cancel",
            appointmentId: confirmedTarget.id,
          });
          cancelState.step = "confirm";
          await speakPrompt(
            "cancelConfirm",
            {
              doctorName: confirmedTarget.doctor_name,
              date: bookingNlu.formatDateForSpeech(confirmedTarget.date),
              time: bookingNlu.formatTimeForSpeech(confirmedTarget.startTime),
            },
            "cancelConfirm"
          );
          return;
        }
        if (ownerIntent === "NO") {
          logVoice("appointment_owner_rejected", { operation: "cancel" });
          cancelState.step = "alt_verify_phone";
          cancelState.altVerifyAttempts = 0;
          await speakPrompt("altVerifyAskPhone", {}, "altVerifyAskPhone");
          return;
        }
        await speakPrompt(
          "confirmPatientNameForBookingId",
          { patientName: cancelState.candidateTarget?.patient_name || "you" },
          "confirmPatientNameForBookingId"
        );
        return;
      }

      if (cancelState.step === "enter_booking_code" || cancelState.step === "select_appointment") {
        const codeCandidate = bookingNlu.extractBookingCodeCandidate(transcript);
        if (codeCandidate.valid && typeof getAppointmentByBookingCode === "function") {
          logVoice("booking_code_lookup_started", { operation: "cancel" });
          const appt = await getAppointmentByBookingCode(codeCandidate.code);
          if (!appt) {
            logVoice("booking_code_lookup_result", { operation: "cancel", found: false });
            await speakPrompt("bookingCodeNotFound", {}, "bookingCodeNotFound");
            return;
          }
          logVoice("booking_code_lookup_result", {
            operation: "cancel",
            found: true,
            status: appt.status,
          });
          if (appt.status === "cancelled" || appt.status === "completed") {
            await speakPrompt("bookingCodeCancelled", { bookingCode: appt.booking_code }, "bookingCodeCancelled");
            return;
          }
          cancelState.candidateTarget = appt;
          cancelState.step = "confirm_owner";
          await speakPrompt(
            "confirmPatientNameForBookingId",
            { patientName: appt.patient_name },
            "confirmPatientNameForBookingId"
          );
          return;
        }
        if (cancelState.step === "enter_booking_code") {
          await speakPrompt("askCancelBookingCode", {}, "askCancelBookingCode");
          return;
        }
      }

      if (cancelState.step === "select_appointment") {
        const ordinalIdx = bookingNlu.parseAppointmentOrdinal(transcript);
        let chosen = null;
        if (nlu?.entities?.appointment_id) {
          chosen = patientAppointments.find((a) => a.id === nlu.entities.appointment_id);
        }
        if (!chosen && ordinalIdx !== null) {
          chosen = patientAppointments[ordinalIdx - 1] || null;
        }
        if (!chosen && patientAppointments.length === 1) {
          chosen = patientAppointments[0];
        }

        if (!chosen) {
          await speakPrompt(
            "cancelPickAppt",
            { list: formatAppointmentsForSpeech(patientAppointments) },
            "cancelPickAppt"
          );
          return;
        }

        cancelState.target = chosen;
        cancelState.step = "confirm";
        await speakPrompt(
          "cancelConfirm",
          {
            doctorName: chosen.doctor_name,
            date: bookingNlu.formatDateForSpeech(chosen.date),
            time: bookingNlu.formatTimeForSpeech(chosen.startTime),
          },
          "cancelConfirm"
        );
        return;
      }

      if (cancelState.step === "confirm") {
        if (cancelState.committed) {
          logVoice("duplicate_cancel_ignored", {
            state: conversationState,
            bookingCode: cancelState.bookingCode || null,
          });
          return;
        }

        // Security invariant: destructive cancellation requires deterministic explicit YES.
        // Never allow LLM nlu.confirmation alone to authorize commit when deterministic parser returns UNKNOWN.
        const deterministicIntent = bookingNlu.parseConfirmationIntent(transcript, {
          context: "cancel",
        });

        logVoice("confirmation_classification", {
          operation: "cancel",
          deterministicIntent,
          llmConfirmation: nlu?.confirmation ?? null,
          state: conversationState,
        });

        if (deterministicIntent === "NO") {
          logVoice("confirmation_authorization_decision", {
            operation: "cancel",
            authorized: false,
            reason: "explicit_no",
          });
          logVoice("confirmation_no_detected", { state: conversationState });
          cancelState = null;
          transitionState(CALL_STATES.APPOINTMENT_INTENT, "cancel_aborted");
          await speakPrompt("cancelNotCancelled", {}, "cancelNotCancelled");
          return;
        }

        if (deterministicIntent !== "YES") {
          logVoice("confirmation_authorization_decision", {
            operation: "cancel",
            authorized: false,
            reason: "ambiguous_or_unknown",
          });
          await speakPrompt("cancelRepeatConfirm", {}, "cancelRepeatConfirm");
          return;
        }

        if (!isCallActive || !isPlivoOpen()) {
          logVoice("db_write_aborted_disconnected", { operation: "cancel" });
          return;
        }

        if (lastQuestionRecord && !lastQuestionRecord.fullyPlayed) {
          lastAcceptedTranscript = null;
          logVoice("answer_rejected_question_cut_off", {
            operation: "cancel",
            state: conversationState,
            promptId: lastQuestionRecord.promptId,
          });
          await repeatLastQuestion(lastQuestionRecord.promptId);
          return;
        }

        logVoice("confirmation_authorization_decision", {
          operation: "cancel",
          authorized: true,
          reason: "deterministic_explicit_yes",
        });
        logVoice("confirmation_playback_verified", {
          operation: "cancel",
          fullyPlayed: true,
        });

        cancelState.committed = true;

        try {
          const cancelled = await cancelAppointment({
            appointmentId: cancelState.target.id,
            expectedPatientId: verifiedPatient.id,
            cancellationReason: null,
            cancellationSource: "voice",
          });

          cancelState.bookingCode = cancelled?.bookingCode || cancelState.target?.booking_code || null;
          cancelState.step = "ask_reason";
          transitionState(CALL_STATES.CANCEL_SUCCESS, "cancel_committed");
          logVoice("booking_committed", { operation: "cancel", bookingCode: cancelState.bookingCode });
          await speakPrompt("askCancellationReason", {}, "askCancellationReason");
        } catch (error) {
          cancelState.committed = false;
          logVoice("BOOKING_FAILED", { operation: "cancel", error: error.message });
          await terminateCallAfterHandoff({
            promptKey: "cancelFailed",
            reason: "cancel_handoff_to_clinic",
            sessionStatus: "completed",
          });
        }
      }
    }

    function canSkipGeminiDeterministically(transcript) {
      const clean = String(transcript || "").trim();
      if (!clean) return false;
      if (bookingNlu.detectClinicQuestionInUtterance(clean)) return false;
      if (bookingNlu.isOutOfScopeQuestion(clean)) return false;
      if (classifyUtterance(clean) === UTTERANCE_INTENTS.CORRECTION) return false;

      const wordCount = clean.split(/\s+/).filter(Boolean).length;

      if (conversationState === CALL_STATES.WAITING_FOR_PATIENT_NAME) {
        return (
          wordCount <= 4 &&
          !/\d/.test(clean) &&
          bookingNlu.isPlausiblePatientName(clean)
        );
      }
      if (conversationState === CALL_STATES.WAITING_FOR_PATIENT_AGE) {
        return (
          wordCount <= 5 &&
          numberNormalizer.extractAge(clean, currentLanguage, { contextual: true }).success
        );
      }
      if (conversationState === CALL_STATES.WAITING_FOR_PHONE_SELECTION) {
        return (
          Boolean(extractIndianPhone(clean)) ||
          (wordCount <= 6 && detectPhoneSelectionIntent(clean) !== "UNKNOWN")
        );
      }
      if (
        conversationState === CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER ||
        conversationState === CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER
      ) {
        return true;
      }
      if (conversationState === CALL_STATES.HEALTH_ISSUE_INTAKE) {
        return wordCount <= 5 && !/\d/.test(clean) && !bookingNlu.isBookingRequestPhrase(clean);
      }
      if (conversationState === CALL_STATES.DATE_SELECTION) {
        const clinicNow = getClinicCurrentDateTime();
        const res = bookingNlu.resolveAppointmentDate(clean, clinicNow.date);
        return wordCount <= 8 && Boolean(res.date);
      }
      if (conversationState === CALL_STATES.BOOKING_CONFIRMATION) {
        return wordCount <= 4 && bookingNlu.parseConfirmation(clean) !== null;
      }
      if (conversationState === CALL_STATES.TIME_SELECTION) {
        if (/\b(more\s+options|more\s+slots|other\s+times?|other\s+slots|next\s+slots?|later\s+slots?)\b/i.test(clean)) {
          return true;
        }
        if (bookingNlu.matchAvailableSlot(clean, availableSlots, lastAnnouncedSlots)) {
          return true;
        }
        if (bookingNlu.parseSpokenTimeToHhMm(clean) !== null) {
          return true;
        }
        return false;
      }
      if (conversationState !== CALL_STATES.RESCHEDULE_FLOW || !rescheduleState) {
        return false;
      }
      if (rescheduleState.step === "select_date") {
        const clinicNow = getClinicCurrentDateTime();
        const res = bookingNlu.resolveAppointmentDate(clean, clinicNow.date);
        return Boolean(res.date) || res.error === "TIME_NOT_DATE";
      }
      if (rescheduleState.step === "select_time") {
        if (bookingNlu.matchAvailableSlot(clean, rescheduleState.slots)) {
          return true;
        }
        if (bookingNlu.parseSpokenTimeToHhMm(clean) !== null) {
          return true;
        }
        return false;
      }
      if (rescheduleState.step === "confirm") {
        return bookingNlu.parseConfirmation(clean) !== null;
      }
      return false;
    }

    async function handlePostVerificationTurn(transcript, itemMeta = {}) {
      if (
        conversationState === CALL_STATES.RESCHEDULE_FLOW &&
        rescheduleState?.step === "select_time" &&
        itemMeta?.capturedStep === "select_date"
      ) {
        const clinicNow = getClinicCurrentDateTime();
        const maybeDate = bookingNlu.resolveAppointmentDate(transcript, clinicNow.date);
        const maybeTime = bookingNlu.parseSpokenTimeToHhMm(transcript);
        if (maybeDate.date && !maybeTime) {
          logVoice("stale_date_transcript_ignored", {
            seq: itemMeta.seq || null,
            capturedStep: itemMeta.capturedStep,
            processingStep: rescheduleState.step,
            transcript,
          });
          return;
        }
      }

      if (activeDoctors.length === 0) {
        try {
          activeDoctors = await listActiveDoctors();
        } catch {
          activeDoctors = [];
        }
      }

      const skipGemini = canSkipGeminiDeterministically(transcript);
      const nlu = skipGemini ? null : await interpretTurnSafe(transcript);
      if (!isCallActive || !isPlivoOpen()) {
        return;
      }
      if (itemMeta?.seq && itemMeta.seq < latestTranscriptSeq) {
        logVoice("stale_response_ignored", {
          seq: itemMeta.seq,
          latestTranscriptSeq,
          state: conversationState,
        });
        return;
      }
      if (await handleEmergencyIfDetected(transcript, nlu)) {
        return;
      }
      if (await handleOutOfScopeIfDetected(transcript, nlu)) {
        return;
      }

      const hadComplaintBefore = Boolean(patientComplaint);
      const absorbed = absorbEntities(transcript, nlu, { allowCorrection: true });

      const clinicTopic =
        (nlu?.has_clinic_question && nlu?.enquiry_topic) ||
        bookingNlu.detectClinicQuestionInUtterance(transcript);
      const isPureSlotSelection =
        conversationState === CALL_STATES.TIME_SELECTION &&
        !nlu?.has_clinic_question &&
        Boolean(bookingNlu.parseSpokenTimeToHhMm(transcript));

      if (clinicTopic && !isPureSlotSelection) {
        const clinicAnswer = await answerClinicQuestionText(clinicTopic, transcript, nlu);
        if (
          conversationState === CALL_STATES.HEALTH_ISSUE_INTAKE &&
          !hadComplaintBefore &&
          patientComplaint
        ) {
          await recommendDoctorAndProceed(clinicAnswer);
          return;
        }
        if (
          conversationState === CALL_STATES.APPOINTMENT_INTENT &&
          (nlu?.intent === "book_appointment" || bookingNlu.detectNaturalIntent(transcript) === "BOOK_APPOINTMENT")
        ) {
          if (selectedDoctor && pendingDateCandidate) {
            selectedDate = pendingDateCandidate;
            pendingDateCandidate = null;
            await fetchAndPresentAvailability(clinicAnswer);
            return;
          }
          if (selectedDoctor) {
            transitionState(CALL_STATES.DATE_SELECTION, "doctor_preselected");
            const askDateMsg = getLocalizedPrompt("askDate", currentLanguage);
            await speak(`${clinicAnswer} ${askDateMsg}`, "askDate", { localized: true });
            return;
          }
        }
        const pendingPrompt = getPendingQuestionPrompt();
        await speak(`${clinicAnswer} ${pendingPrompt}`.trim(), "midWorkflowClinicEnquiry", {
          localized: true,
        });
        return;
      }

      if (
        nlu?.is_correction &&
        Array.isArray(nlu.corrected_fields) &&
        nlu.corrected_fields.length > 0 &&
        absorbed &&
        nlu.corrected_fields.every((f) =>
          ["patient_name", "patient_age", "phone_number", "complaint"].includes(f)
        ) &&
        conversationState !== CALL_STATES.HEALTH_ISSUE_INTAKE
      ) {
        const ack = await resolveLocalizedPrompt(
          "correctionAcknowledged",
          currentLanguage,
          {},
          localizeSpeechText
        );
        const pendingPrompt = getPendingQuestionPrompt();
        await speak(`${ack} ${pendingPrompt}`.trim(), "correctionAck", {
          localized: true,
        });
        return;
      }

      if (conversationState === CALL_STATES.APPOINTMENT_INTENT) {
        let intent = nlu?.intent && nlu.intent !== "unknown" ? nlu.intent : null;
        if (!intent) {
          const fallback = detectCallIntent(transcript);
          if (fallback === CALL_INTENTS.BOOK) intent = "book_appointment";
          else if (fallback === CALL_INTENTS.RESCHEDULE) intent = "reschedule_appointment";
          else if (fallback === CALL_INTENTS.CANCEL) intent = "cancel_appointment";
        }

        logVoice("APPOINTMENT_INTENT_DETECTED", {
          intent: intent || "unknown",
        });

        if (intent === "book_appointment") {
          activeDoctors = await listActiveDoctors();
          if (nlu?.entities?.doctor_name) {
            const matched = bookingNlu.matchDoctorFromList(nlu.entities.doctor_name, activeDoctors);
            if (matched.doctor) {
              selectedDoctor = matched.doctor;
              logVoice("DOCTOR_SELECTED", { doctorId: selectedDoctor.id, doctorName: selectedDoctor.name });
              if (nlu.entities.appointment_date) {
                transitionState(CALL_STATES.DATE_SELECTION, "doctor_preselected");
                await handleDateInput(nlu.entities.appointment_date, transcript);
                return;
              }
              transitionState(CALL_STATES.DATE_SELECTION, "doctor_preselected");
              await speak(
                `Sure, Dr. ${selectedDoctor.name}. What date would you like for your appointment?`,
                "askDate"
              );
              return;
            }
          }
          await startDoctorSelection();
          return;
        }

        if (intent === "reschedule_appointment") {
          patientAppointments = await getPatientUpcomingAppointments(verifiedPatient.id);
          if (patientAppointments.length === 0) {
            await speak(
              "You do not have any upcoming appointments to reschedule. Would you like to book a new appointment instead?",
              "noApptsToReschedule"
            );
            return;
          }
          rescheduleState = null;
          transitionState(CALL_STATES.RESCHEDULE_FLOW, "reschedule_requested");
          if (patientAppointments.length === 1) {
            const a = patientAppointments[0];
            rescheduleState = { step: "select_date", target: a, date: null, slot: null, slots: [] };
            await speak(
              `I found your upcoming appointment with Dr. ${a.doctor_name} on ${bookingNlu.formatDateForSpeech(a.date)} at ${bookingNlu.formatTimeForSpeech(a.startTime)}. What new date would you like?`,
              "rescheduleAskDate"
            );
            return;
          }
          await speak(
            `You have ${patientAppointments.length} upcoming appointments: ${formatAppointmentsForSpeech(patientAppointments)}. Which one would you like to reschedule?`,
            "reschedulePickAppt"
          );
          return;
        }

        if (intent === "cancel_appointment") {
          patientAppointments = await getPatientUpcomingAppointments(verifiedPatient.id);
          if (patientAppointments.length === 0) {
            await speak(
              "You do not have any upcoming appointments to cancel. Would you like to book a new appointment instead?",
              "noApptsToCancel"
            );
            return;
          }
          cancelState = null;
          transitionState(CALL_STATES.CANCEL_FLOW, "cancel_requested");
          if (patientAppointments.length === 1) {
            const a = patientAppointments[0];
            cancelState = { step: "confirm", target: a };
            await speak(
              `I found your appointment with Dr. ${a.doctor_name} on ${bookingNlu.formatDateForSpeech(a.date)} at ${bookingNlu.formatTimeForSpeech(a.startTime)}. Should I cancel this appointment?`,
              "cancelConfirm"
            );
            return;
          }
          await speak(
            `You have ${patientAppointments.length} upcoming appointments: ${formatAppointmentsForSpeech(patientAppointments)}. Which one would you like to cancel?`,
            "cancelPickAppt"
          );
          return;
        }

        await speak(
          "Please tell me if you would like to book a new appointment, reschedule an existing appointment, or cancel an appointment.",
          "retryIntent"
        );
        return;
      }

      if (conversationState === CALL_STATES.HEALTH_ISSUE_INTAKE) {
        if (activeDoctors.length === 0) {
          activeDoctors = await listActiveDoctors();
        }

        if (!patientComplaint) {
          originalComplaintTranscript = transcript.trim();
          if (bookingNlu.isBookingRequestPhrase(originalComplaintTranscript)) {
            await speakPrompt("askHealthIssue", {}, "askHealthIssue");
            return;
          }
          const normComplaint = await normalizeMedicalTextToEnglish(
            originalComplaintTranscript,
            currentUtteranceLanguage,
            { translateMedicalTextToEnglish }
          );
          if (!normComplaint.valid) {
            await speakPrompt("retryHealthIssue", {}, "retryHealthIssue");
            return;
          }
          patientComplaint = normComplaint.normalized;
          logVoice("TEXT_NORMALIZATION", {
            originalLanguage: currentUtteranceLanguage,
            fieldType: "reason_for_visit",
            operation: normComplaint.operation,
            source: normComplaint.source,
            normalizedOutput: patientComplaint,
          });
        }

        updateCallSessionProgress(callId, {
          healthIssue: patientComplaint,
          conversationState: CALL_STATES.DATE_SELECTION,
        }).catch(() => { });

        const doctorQuery = nlu?.entities?.doctor_name || transcript;
        const explicitDoctor = bookingNlu.matchDoctorFromList(
          doctorQuery,
          activeDoctors
        ).doctor;

        if (explicitDoctor) {
          selectedDoctor = explicitDoctor;
        }

        await recommendDoctorAndProceed();
        return;
      }

      if (conversationState === CALL_STATES.DOCTOR_RECOMMENDATION_CONFIRMATION) {
        if (!pendingRecommendedDoctor) {
          transitionState(CALL_STATES.DOCTOR_SELECTION, "missing_pending_recommendation");
          await startDoctorSelection();
          return;
        }

        const confirmIntent = bookingNlu.parseConfirmationIntent(transcript);
        if (confirmIntent === "YES") {
          const acceptedDoc = pendingRecommendedDoctor;
          pendingRecommendedDoctor = null;
          logVoice("doctor_recommendation_accepted", {
            callId,
            doctorId: acceptedDoc.id,
            doctorName: acceptedDoc.name,
            state: conversationState,
          });
          await presentDoctorWeeklyAvailability(acceptedDoc);
          return;
        }

        if (confirmIntent === "NO") {
          const declinedDoc = pendingRecommendedDoctor;
          const alts = pendingAlternativeDoctors.slice();
          pendingRecommendedDoctor = null;
          pendingAlternativeDoctors = [];
          selectedDoctor = null;
          logVoice("doctor_recommendation_declined", {
            callId,
            doctorId: declinedDoc.id,
            doctorName: declinedDoc.name,
            alternativeCount: alts.length,
            state: conversationState,
          });
          transitionState(CALL_STATES.DOCTOR_SELECTION, "recommendation_declined");
          if (alts.length > 0) {
            const altList = formatDoctorListForSpeech(alts);
            const altMsg = currentLanguage.startsWith("hi")
              ? `कोई बात नहीं। इसी समस्या के लिए हमारे पास ये अन्य उपयुक्त डॉक्टर हैं: ${altList}। आप किसे पसंद करेंगे?`
              : currentLanguage.startsWith("mr")
                ? `काही हरकत नाही. याच त्रासासाठी आमचे इतर योग्य डॉक्टर आहेत: ${altList}. तुम्हाला कोणते डॉक्टर हवे आहेत?`
                : `No problem. For the same concern, other suitable specialists are: ${altList}. Which doctor would you prefer?`;
            await speak(altMsg, "offerAlternativeSpecialists", { localized: true });
            return;
          }
          const declineMsg = currentLanguage.startsWith("hi")
            ? "कोई बात नहीं। क्या आप किसी दूसरे डॉक्टर को पसंद करेंगे या कोई अन्य विकल्प जानना चाहेंगे?"
            : currentLanguage.startsWith("mr")
              ? "काही हरकत नाही. तुम्हाला दुसरे कोणते डॉक्टर हवे आहेत का, की इतर पर्याय पाहायचे आहेत?"
              : "No problem. Do you have another doctor preference, or would you like to hear another suitable option?";
          await speak(declineMsg, "askOtherDoctorPreference", { localized: true });
          return;
        }

        // Check if caller named a different doctor instead of answering yes/no
        if (activeDoctors.length === 0) {
          activeDoctors = await listActiveDoctors();
        }
        const namedMatch = bookingNlu.matchDoctorFromList(
          nlu?.entities?.doctor_name || transcript,
          activeDoctors,
          { allowOrdinal: false }
        );
        if (namedMatch.doctor) {
          pendingRecommendedDoctor = null;
          await presentDoctorWeeklyAvailability(namedMatch.doctor);
          return;
        }

        const cleanName = cleanDoctorName(pendingRecommendedDoctor.name);
        const specLabel = pendingRecommendedDoctor.specialization || "specialist";
        const repeatRecMsg = currentLanguage.startsWith("hi")
          ? `क्या आप हमारे ${specLabel} डॉ. ${cleanName} की अपॉइंटमेंट उपलब्धता देखना चाहेंगे? कृपया हाँ या नहीं कहें।`
          : currentLanguage.startsWith("mr")
            ? `तुम्हाला आमचे ${specLabel} डॉ. ${cleanName} यांची अपॉइंटमेंट उपलब्धता पाहायची आहे का? कृपया हो किंवा नाही सांगा.`
            : `Would you like me to check availability for Dr. ${cleanName}, our ${specLabel}? Please say yes or no.`;
        await speak(repeatRecMsg, "repeatDoctorRecommendation", { localized: true });
        return;
      }

      if (conversationState === CALL_STATES.DOCTOR_SELECTION) {
        if (activeDoctors.length === 0) {
          activeDoctors = await listActiveDoctors();
        }
        const doctorQuery = nlu?.entities?.doctor_name || transcript;
        const match = bookingNlu.matchDoctorFromList(doctorQuery, activeDoctors);

        if (match.noPreference) {
          await speak(
            `Our available doctors are ${formatDoctorListForSpeech(activeDoctors)}. Please tell me which doctor you prefer.`,
            "offerDoctors"
          );
          return;
        }

        if (!match.doctor) {
          await speak(
            `I could not find that doctor. Available doctors are: ${formatDoctorListForSpeech(activeDoctors)}. Please choose one.`,
            "doctorNotFound"
          );
          return;
        }

        await presentDoctorWeeklyAvailability(match.doctor);
        return;
      }

      if (conversationState === CALL_STATES.DATE_SELECTION) {
        const changeReq = nlu?.change_request || bookingNlu.parseChangeRequest(transcript);
        if (changeReq === "doctor") {
          await startDoctorSelection();
          return;
        }

        const dateCandidate = nlu?.entities?.appointment_date || transcript;
        await handleDateInput(dateCandidate, transcript);
        return;
      }

      if (conversationState === CALL_STATES.TIME_SELECTION) {
        const changeReq = nlu?.change_request || bookingNlu.parseChangeRequest(transcript);
        if (changeReq === "doctor") {
          await startDoctorSelection();
          return;
        }
        if (changeReq === "date") {
          selectedDate = null;
          availableSlots = [];
          lastAnnouncedSlots = [];
          slotBatchOffset = 0;
          selectedSlot = null;
          transitionState(CALL_STATES.DATE_SELECTION, "caller_change_date");
          await speak("Sure, what new date would you like?", "askDate");
          return;
        }

        const periodMatch = transcript
          .toLowerCase()
          .match(/\b(morning|afternoon|evening)\b/);
        const periodPref =
          nlu?.entities?.time_preference ||
          (periodMatch ? periodMatch[1] : null);

        if (
          periodPref &&
          (bookingNlu.parseConfirmation(transcript) === false ||
            /\bprefer\b/i.test(transcript))
        ) {
          const periodSlots = bookingNlu.filterSlotsByPeriod(
            availableSlots,
            periodPref
          );
          if (periodSlots.length > 0) {
            await speak(
              getLocalizedPrompt("askPeriodSlots", currentLanguage, {
                period: periodPref,
                slots: formatSlotsForSpeech(periodSlots),
              }),
              "askPeriodSlots"
            );
            return;
          }
          await speak(
            getLocalizedPrompt("noPeriodSlots", currentLanguage, {
              period: periodPref,
              slots: formatSlotsForSpeech(availableSlots),
            }),
            "noPeriodSlots"
          );
          return;
        }

        if (/\b(more\s+options|more\s+slots|other\s+times?|other\s+slots|next\s+slots?|later\s+slots?)\b/i.test(transcript)) {
          const nextOffset = slotBatchOffset + MAX_SPOKEN_SLOTS;
          if (nextOffset >= availableSlots.length) {
            const existingBatch = formatSlotsForSpeech(availableSlots, slotBatchOffset);
            const noMoreMsg = currentLanguage.startsWith("hi")
              ? `इस तारीख पर कोई और अतिरिक्त समय उपलब्ध नहीं है। उपलब्ध समय हैं: ${existingBatch}। आप कौन सा समय चाहेंगे?`
              : currentLanguage.startsWith("mr")
                ? `या तारखेला आणखी इतर वेळा उपलब्ध नाहीत. उपलब्ध वेळा आहेत: ${existingBatch}. तुम्हाला कोणती वेळ हवी आहे?`
                : `There are no additional times available on that date. The available times are ${existingBatch}. Which time would you prefer?`;
            await speak(noMoreMsg, "noMoreSlots", { localized: true });
            return;
          }
          const batchText = presentSlotBatch(availableSlots, nextOffset);
          await speak(
            `More available times are ${batchText}. Which time would you prefer?`,
            "moreSlotsBatch"
          );
          return;
        }

        const timeCandidate = nlu?.entities?.appointment_time || transcript;
        const matchedSlot =
          bookingNlu.matchAvailableSlot(timeCandidate, availableSlots, lastAnnouncedSlots) ||
          bookingNlu.matchAvailableSlot(transcript, availableSlots, lastAnnouncedSlots);

        if (!matchedSlot) {
          const fresh = await getAvailableSlots({
            doctorId: selectedDoctor.id,
            date: selectedDate,
          });
          availableSlots = fresh.slots || [];

          if (availableSlots.length === 0) {
            selectedDate = null;
            transitionState(CALL_STATES.DATE_SELECTION, "slots_exhausted");
            await speak(
              getLocalizedPrompt("noSlots", currentLanguage, {
                doctorName: selectedDoctor.name,
                requestedDate: "",
              }),
              "noSlots"
            );
            return;
          }

          const parsedRequested = bookingNlu.parseSpokenTimeToHhMm(timeCandidate) ||
            bookingNlu.parseSpokenTimeToHhMm(transcript);
          if (parsedRequested) {
            const nearest = bookingNlu.findNearestAvailableSlots(
              parsedRequested,
              availableSlots,
              3
            );
            lastAnnouncedSlots = nearest;
            const requestedSpeech = bookingNlu.formatTimeForSpeech(`${parsedRequested}:00`);
            const nearestSpeech = formatSlotsForSpeech(nearest, 0);
            await speak(
              `I'm sorry, ${requestedSpeech} is not available. The nearest available slots are: ${nearestSpeech}. Which time would you prefer?`,
              "retryTimeSlot"
            );
            return;
          }

          // Unclear/noisy utterance (e.g. "Ene."): short focused clarification instead of reading all slots
          await speak(
            `I didn't catch the time clearly. Could you please say which time you prefer, such as ${presentSlotBatch(availableSlots, slotBatchOffset)}?`,
            "clarifyTimeSlot"
          );
          return;
        }

        selectedSlot = matchedSlot;
        logVoice("TIME_SLOT_SELECTED", {
          doctorId: selectedDoctor.id,
          date: selectedDate,
          startTime: selectedSlot.startTime,
        });

        await promptBookingConfirmation();
        return;
      }

      if (conversationState === CALL_STATES.BOOKING_CONFIRMATION) {
        if (bookingCommitted) {
          return;
        }

        const changeReq = nlu?.change_request || bookingNlu.parseChangeRequest(transcript);
        if (changeReq === "doctor") {
          selectedSlot = null;
          await startDoctorSelection();
          return;
        }
        if (changeReq === "date") {
          selectedSlot = null;
          selectedDate = null;
          transitionState(CALL_STATES.DATE_SELECTION, "caller_change_date");
          await speak("Sure, what date would you prefer instead?", "askDate");
          return;
        }
        if (changeReq === "time") {
          selectedSlot = null;
          transitionState(CALL_STATES.TIME_SELECTION, "caller_change_time");
          await speak(
            `Sure, available slots are: ${formatSlotsForSpeech(availableSlots)}. Which time would you prefer?`,
            "askTimeSlot"
          );
          return;
        }

        const confirmed =
          nlu?.confirmation !== null && nlu?.confirmation !== undefined
            ? nlu.confirmation
            : bookingNlu.parseConfirmation(transcript);

        if (confirmed === false) {
          logVoice("confirmation_no_detected", { state: conversationState });
          if (
            /\b(don'?t want|do not want|cancel|no booking|never mind|forget it)\b/i.test(
              transcript
            ) ||
            /(नहीं करना|कैंसल|बुक नहीं|नाही|नको|रद्द)/.test(transcript)
          ) {
            transitionState(CALL_STATES.COMPLETED, "caller_rejected_booking");
            await speak(
              getLocalizedPrompt("bookingRejected", currentLanguage),
              "bookingRejected"
            );
            await endCallGracefully();
            return;
          }

          await speak(
            getLocalizedPrompt("askWhatToChange", currentLanguage),
            "askWhatToChange"
          );
          return;
        }

        if (confirmed !== true) {
          logVoice("confirmation_retry", { state: conversationState });
          await speak(
            getLocalizedPrompt("repeatBookingConfirm", currentLanguage),
            "repeatConfirmation"
          );
          return;
        }
        logVoice("confirmation_yes_detected", { state: conversationState });

        if (!isCallActive || !isPlivoOpen()) {
          logVoice("db_write_aborted_disconnected", { operation: "book" });
          return;
        }

        if (!selectedDoctor?.id || !selectedDate || !selectedSlot?.startTime) {
          transitionState(CALL_STATES.DATE_SELECTION, "missing_booking_fields");
          await speakPrompt("askDate", {}, "askDate");
          return;
        }

        if (!verifiedPatient?.id && (!pendingPatientName || pendingPatientAge === null || !(registeredPhone || session?.caller_phone))) {
          transitionState(CALL_STATES.WAITING_FOR_PATIENT_NAME, "missing_patient_profile");
          await speakPrompt("askPatientName", {}, "askPatientName");
          return;
        }

        if (lastQuestionRecord && !lastQuestionRecord.fullyPlayed) {
          lastAcceptedTranscript = null;
          logVoice("answer_rejected_question_cut_off", {
            operation: "book",
            state: conversationState,
            promptId: lastQuestionRecord.promptId,
          });
          await repeatLastQuestion(lastQuestionRecord.promptId);
          return;
        }
        logVoice("confirmation_playback_verified", {
          operation: "book",
          fullyPlayed: true,
        });

        logVoice("BOOKING_CONFIRMATION_RECEIVED", {
          doctorId: selectedDoctor.id,
          date: selectedDate,
          startTime: selectedSlot.startTime,
        });

        if (pendingPatientName && /[^\x00-\x7F]/.test(pendingPatientName)) {
          originalPatientNameTranscript = originalPatientNameTranscript || pendingPatientName;
          const normBookingName = await normalizeNameToEnglish(
            pendingPatientName,
            currentUtteranceLanguage,
            { transliterateNameToEnglish }
          );
          if (normBookingName.valid) {
            pendingPatientName = normBookingName.normalized;
            logVoice("TEXT_NORMALIZATION", {
              originalLanguage: currentUtteranceLanguage,
              fieldType: "patient_name",
              operation: normBookingName.operation,
              source: normBookingName.source,
              valid: true,
            });
          }
        }

        if (patientComplaint && bookingNlu.isBookingRequestPhrase(patientComplaint)) {
          patientComplaint = null;
        }

        if (patientComplaint && /[^\x00-\x7F]/.test(patientComplaint)) {
          originalComplaintTranscript = originalComplaintTranscript || patientComplaint;
          const normBookingComplaint = await normalizeMedicalTextToEnglish(
            patientComplaint,
            currentUtteranceLanguage,
            { translateMedicalTextToEnglish }
          );
          if (normBookingComplaint.valid) {
            patientComplaint = normBookingComplaint.normalized;
            logVoice("TEXT_NORMALIZATION", {
              originalLanguage: currentUtteranceLanguage,
              fieldType: "reason_for_visit",
              operation: normBookingComplaint.operation,
              source: normBookingComplaint.source,
              normalizedOutput: patientComplaint,
            });
          } else {
            logVoice("TEXT_NORMALIZATION_FAILED", {
              originalLanguage: currentUtteranceLanguage,
              fieldType: "reason_for_visit",
            });
          }
        }

        bookingCommitted = true;
        transitionState(CALL_STATES.BOOKING_IN_PROGRESS, "caller_confirmed");
        logVoice("BOOKING_STARTED", {
          patientId: verifiedPatient?.id ?? null,
          doctorId: selectedDoctor.id,
          date: selectedDate,
          startTime: selectedSlot.startTime,
        });

        try {
          if (pendingPatientName && pendingPatientAge !== null && (registeredPhone || session?.caller_phone)) {
            bookedAppointment = await persistProfileAndBookAppointment({
              providerCallId: callId,
              patientName: pendingPatientName,
              age: pendingPatientAge,
              registeredPhone: registeredPhone || session.caller_phone,
              callerPhone: session?.caller_phone || null,
              phoneMode: phoneMode || "existing",
              doctorId: selectedDoctor.id,
              date: selectedDate,
              startTime: selectedSlot.startTime,
              reasonForVisit: patientComplaint,
            });
          } else {
            bookedAppointment = await bookAppointment({
              patientId: verifiedPatient.id,
              doctorId: selectedDoctor.id,
              date: selectedDate,
              startTime: selectedSlot.startTime,
              bookingSource: "voice",
              reasonForVisit: patientComplaint,
              contactPhone: registeredPhone || verifiedPatientPhone || session?.caller_phone || null,
              callerPhone: session?.caller_phone || null,
            });
          }

          transitionState(CALL_STATES.BOOKING_SUCCESS, "db_commit_success");
          lastBookedCode = bookedAppointment?.bookingCode || null;
          pendingRepeatBookingCode = Boolean(lastBookedCode);
          logVoice("booking_committed", {
            operation: "book",
            appointmentId: bookedAppointment.id,
            bookingCode: lastBookedCode,
            doctorId: selectedDoctor.id,
            date: selectedDate,
            startTime: selectedSlot.startTime,
          });
          logVoice("BOOKING_SUCCESS", {
            appointmentId: bookedAppointment.id,
            bookingCode: lastBookedCode,
            doctorId: selectedDoctor.id,
            date: selectedDate,
            startTime: selectedSlot.startTime,
          });

          if (lastBookedCode) {
            await speak(
              getLocalizedPrompt("bookingSuccessWithCode", currentLanguage, {
                bookingCode: lastBookedCode,
              }),
              "bookingSuccess"
            );
          } else {
            const patientName = verifiedPatient?.name || pendingPatientName;
            const namePart = patientName ? `, ${patientName}` : "";
            await speak(
              getLocalizedPrompt("bookingSuccess", currentLanguage, {
                namePart,
                date: bookingNlu.formatDateForSpeech(selectedDate),
                time: bookingNlu.formatTimeForSpeech(selectedSlot.startTime),
                doctorName: cleanDoctorName(selectedDoctor.name),
              }),
              "bookingSuccess"
            );
          }
          transitionState(CALL_STATES.POST_ACTION_ASSISTANCE, "post_booking_assistance");
          logVoice("post_action_assistance_started", { afterOperation: "book" });
          scheduleSilenceTimeout();
        } catch (error) {
          bookingCommitted = false;
          logVoice("BOOKING_FAILED", {
            error: error.message,
            code: error.code || null,
          });

          if (error.statusCode === 409) {
            const fresh = await getAvailableSlots({
              doctorId: selectedDoctor.id,
              date: selectedDate,
            });
            availableSlots = fresh.slots || [];
            selectedSlot = null;

            if (availableSlots.length > 0) {
              transitionState(CALL_STATES.TIME_SELECTION, "slot_taken_retry");
              await speak(
                `Sorry, that slot was just taken. Available slots are now: ${formatSlotsForSpeech(availableSlots)}. Which time would you prefer?`,
                "slotTaken"
              );
              return;
            }

            selectedDate = null;
            transitionState(CALL_STATES.DATE_SELECTION, "no_slots_after_conflict");
            await speak(
              "Sorry, that slot was just taken and no slots remain on that date. Please choose another date.",
              "slotTakenNoSlots"
            );
            return;
          }

          transitionState(CALL_STATES.BOOKING_FAILED, "db_booking_error");
          await speak(
            getLocalizedPrompt("bookingFailed", currentLanguage),
            "bookingFailed"
          );
        }
        return;
      }

      if (conversationState === CALL_STATES.RESCHEDULE_FLOW) {
        await handleRescheduleTurn(transcript, nlu);
        return;
      }

      if (
        conversationState === CALL_STATES.CANCEL_FLOW ||
        (conversationState === CALL_STATES.CANCEL_SUCCESS && cancelState?.step === "ask_reason")
      ) {
        await handleCancelTurn(transcript, nlu);
      }
    }

    async function handleTranscriptTurn(item) {
      if (isCallEnding || conversationState === CALL_STATES.ENDING) return;
      const rawTranscript = item.text.trim();
      if (!rawTranscript) return;

      if (bookingNlu.isStandaloneFiller(rawTranscript)) {
        logVoice("filler_ignored", {
          state: conversationState,
          transcriptLength: rawTranscript.length,
        });
        return;
      }
      const transcript = bookingNlu.stripFillers(rawTranscript) || rawTranscript;

      clearCutoffRecoveryTimer();
      clearEmptyTranscriptTimer();
      clearSilenceTimeoutTimer();
      silenceRepromptCount = 0;

      if (
        isWaitingState() &&
        lastQuestionRecord &&
        lastQuestionRecord.cutOff &&
        !lastQuestionRecord.fullyPlayed &&
        (bookingNlu.parseConfirmation(transcript) === true ||
          bookingNlu.parseConfirmationIntent(transcript) === "YES")
      ) {
        lastAcceptedTranscript = null;
        logVoice("answer_rejected_question_cut_off", {
          operation: "affirmation_before_question_finished",
          state: conversationState,
          promptId: lastQuestionRecord.promptId,
          transcriptLength: transcript.length,
        });
        await repeatLastQuestion(lastQuestionRecord.promptId);
        return;
      }

      updateLanguage(item.languageMessage, transcript);

      if (conversationState === CALL_STATES.BOOKING_CONFIRMATION) {
        logVoice("confirmation_transcript_received", {
          state: conversationState,
          transcriptLength: transcript.length,
        });
      }

      if (conversationState === CALL_STATES.POST_ACTION_ASSISTANCE) {
        if (pendingRepeatBookingCode && lastBookedCode) {
          const repeatIntent = bookingNlu.parseConfirmationIntent(transcript);
          if (repeatIntent === "YES") {
            pendingRepeatBookingCode = false;
            await speakPrompt(
              "repeatBookingCode",
              { spokenCode: bookingNlu.formatBookingCodeForSpeech(lastBookedCode) },
              "repeatBookingCode"
            );
            return;
          }
          if (repeatIntent === "NO") {
            pendingRepeatBookingCode = false;
            await speakPrompt("postActionFollowUp", {}, "postActionFollowUp");
            return;
          }
        }

        if (
          lastBookedCode &&
          /\b(repeat|again|reference|booking\s+(?:code|id|number))\b/i.test(transcript)
        ) {
          pendingRepeatBookingCode = false;
          await speakPrompt(
            "repeatBookingCode",
            { spokenCode: bookingNlu.formatBookingCodeForSpeech(lastBookedCode) },
            "repeatBookingCode"
          );
          return;
        }

        const lowerPost = transcript.toLowerCase();
        const wantsToFinish =
          bookingNlu.parseConfirmationIntent(transcript) === "NO" ||
          /\b(no\s+thanks?|that'?s?\s+all|nothing\s+else|bye|goodbye|i'?m\s+good|all\s+good|done|thank\s+you\s+bye)\b/i.test(lowerPost) ||
          /(नहीं|बस|इतना ही|कुछ नहीं|नाही|नको|काही नाही|बाय|नमस्कार|धन्यवाद बस|nahi|bas|kuch nahi|kahi nahi|no need)/i.test(transcript);

        if (wantsToFinish) {
          await speakPrompt("postActionGoodbye", {}, "postActionGoodbye");
          await endCallGracefully("post_action_completed");
          return;
        }

        if (await handleOutOfScopeIfDetected(transcript, null)) {
          return;
        }

        const postClinicQ = bookingNlu.detectClinicQuestionInUtterance(transcript);
        if (postClinicQ) {
          const answer = await answerClinicQuestionText(postClinicQ, transcript);
          const followUp = getLocalizedPrompt("postActionFollowUp", currentLanguage);
          await speak(`${answer} ${followUp}`, "postActionFollowUp", { localized: true });
          return;
        }

        const nextIntent = bookingNlu.detectNaturalIntent(transcript);
        if (nextIntent === "BOOK_APPOINTMENT") {
          bookingCommitted = false;
          selectedDoctor = null;
          selectedDate = null;
          selectedSlot = null;
          patientComplaint = null;
          transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "post_action_new_booking");
          await speakPrompt("askHealthIssue", {}, "askHealthIssue");
          return;
        }
        if (nextIntent === "RESCHEDULE_APPOINTMENT" || nextIntent === "CANCEL_APPOINTMENT") {
          bookingCommitted = false;
          transitionState(CALL_STATES.APPOINTMENT_INTENT, "post_action_modify_intent");
          await handlePostVerificationTurn(transcript, item);
          return;
        }

        // Semantic classification via Sarvam when local rules are unsure
        const postNlu = await interpretTurnSafe(transcript);
        if (postNlu && (await handleOutOfScopeIfDetected(transcript, postNlu))) {
          return;
        }
        if (postNlu?.clinic_question_topic) {
          const answer = await answerClinicQuestionText(postNlu.clinic_question_topic, transcript, postNlu);
          const followUp = getLocalizedPrompt("postActionFollowUp", currentLanguage);
          await speak(`${answer} ${followUp}`, "postActionFollowUp", { localized: true });
          return;
        }

        await speakPrompt("postActionFollowUp", {}, "postActionFollowUp");
        return;
      }

      if (llmConversationEnabled && isWaitingState() && typeof runConversationTurn === "function") {
        const bookingContext = {
          state: conversationState,
          hasPatientName: Boolean(pendingPatientName || verifiedPatient?.name),
          hasPatientAge: pendingPatientAge !== null && pendingPatientAge !== undefined,
          hasComplaint: Boolean(patientComplaint),
          doctorId: selectedDoctor?.id || null,
          doctorName: selectedDoctor?.name || null,
          activeDoctorRef,
          lastMentionedDoctors: lastMentionedDoctors.map((d) => ({ id: d.id, name: d.name })),
          date: selectedDate || null,
          startTime: selectedSlot?.startTime || null,
        };
        const explicitYes =
          bookingNlu.parseConfirmation(transcript) === true ||
          bookingNlu.parseConfirmationIntent(transcript) === "YES";
        const toolContext = {
          callId,
          identityVerified,
          verifiedPatient,
          selectedDoctor,
          activeDoctorRef,
          patientComplaint,
          callerPhone: session?.caller_phone || null,
          contactPhone: registeredPhone || verifiedPatientPhone || session?.caller_phone || null,
          confirmationFullyPlayed: Boolean(lastQuestionRecord?.fullyPlayed && isConfirmationActive()),
          explicitCallerYes: explicitYes,
          expectedBooking:
            selectedDoctor?.id && selectedDate && selectedSlot?.startTime
              ? { doctorId: selectedDoctor.id, date: selectedDate, startTime: selectedSlot.startTime }
              : null,
          executedMutations: callExecutedMutations,
        };

        try {
          const llmResult = await runConversationTurn({
            utterance: transcript,
            history: conversationHistory,
            state: conversationState,
            preferredLanguage: preferredConversationLanguage,
            bookingContext,
            toolContext,
            sttFinalAt: item.sttFinalAtMs || null,
            firstTokenTimeoutMs: llmFirstTokenTimeoutMs,
            fetchImpl: llmFetchImpl,
            toolDeps: {
              listActiveDoctors,
              getAvailableSlots,
              bookAppointment,
              persistProfileAndBookAppointment,
              rescheduleAppointment,
              cancelAppointment,
              getPatientUpcomingAppointments,
              verifyPatientByCallerName,
              verifyPatientByAlternateNumber,
              normalizeIndianPhone,
              getClinicConfig,
            },
            onValidatedSentence: async (sentence) => {
              await speak(sentence, "llmReply", { localized: true });
            },
          });

          if (llmResult?.ok) {
            conversationHistory.push({ role: "user", content: transcript });
            conversationHistory.push({ role: "assistant", content: llmResult.text || "" });
            if (conversationHistory.length > 20) {
              conversationHistory.splice(0, conversationHistory.length - 20);
            }
            logVoice("llm_turn", {
              provider: llmResult.provider || "sarvam",
              model: llmResult.model || conversationService.DEFAULT_SARVAM_MODEL,
              firstTokenMs: llmResult.telemetry?.firstTokenMs ?? null,
              latencyMs: llmResult.telemetry?.totalLatencyMs ?? null,
              toolExecutionMs: llmResult.telemetry?.toolExecutionMs ?? 0,
              factCheckMs: llmResult.telemetry?.factCheckMs ?? 0,
              toolCalls: (llmResult.toolCalls || []).map((t) => t.name).join(",") || "none",
              outcome: "ok",
            });
            return;
          }

          if (llmResult?.fallbackReason === "fact_check_failed" && llmResult.factCheckFailure) {
            logVoice("fact_check_failed", {
              rejectedClaimType: llmResult.factCheckFailure.rejectedClaimType,
              reason: llmResult.factCheckFailure.reason,
            });
          }
          logVoice("llm_fallback", {
            reason: llmResult?.fallbackReason || "unknown_llm_failure",
            provider: llmResult?.provider || "sarvam",
            latencyMs: llmResult?.telemetry?.totalLatencyMs ?? null,
          });
        } catch (llmErr) {
          logVoice("llm_fallback", {
            reason: llmErr.code || "llm_exception",
            provider: "sarvam",
            error: llmErr.message,
          });
        }
      }

      logVoice("processing_transcript", {
        seq: item.seq || null,
        sttEvent: item.eventType,
        transcript,
        language: currentLanguage,
        capturedState: item.capturedState || null,
        capturedStep: item.capturedStep || null,
        processingState: conversationState,
        processingStep: rescheduleState?.step || cancelState?.step || null,
      });

      if (await handleEmergencyIfDetected(transcript, null)) {
        return;
      }

      if (await handleOutOfScopeIfDetected(transcript, null)) {
        return;
      }

      if (pendingUnsupportedLanguage) {
        const requestedCap = getLanguageCapability(pendingUnsupportedLanguage);
        const requestedLabel = requestedCap?.name || pendingUnsupportedLanguage;
        pendingUnsupportedLanguage = null;
        await speakPrompt(
          "unsupportedLanguage",
          {
            requestedLanguage: requestedLabel,
            supportedList:
              "English, Hindi, Marathi, Gujarati, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi, or Odia",
          },
          "unsupportedLanguage"
        );
        return;
      }

      const utteranceIntent = classifyUtterance(transcript);
      logVoice("utterance_intent_detected", {
        seq: item.seq || null,
        playbackGenerationId,
        intent: utteranceIntent,
      });
      logVoice("global_intent_classified", {
        seq: item.seq || null,
        prevState: item.capturedState || conversationState,
        verificationStatus: session?.verification_status || "unknown",
        intent: utteranceIntent,
      });

      if (utteranceIntent === UTTERANCE_INTENTS.AFFIRMATION) {
        logVoice("affirmation_detected", {
          seq: item.seq || null,
          verificationStatus: session?.verification_status || "unknown",
        });
      } else if (utteranceIntent === UTTERANCE_INTENTS.NEGATION) {
        logVoice("negation_detected", {
          seq: item.seq || null,
          verificationStatus: session?.verification_status || "unknown",
        });
      }

      if (utteranceIntent === UTTERANCE_INTENTS.REPEAT_REQUEST) {
        logVoice("repeat_request_detected", {
          seq: item.seq || null,
          state: conversationState,
        });
        const repeatText = lastSpokenPrompt?.text || getPendingQuestionPrompt();
        await speak(repeatText, "repeatPrompt", {
          ...(lastSpokenPrompt?.options || {}),
          isRepeat: true,
        });
        return;
      }

      if (utteranceIntent === UTTERANCE_INTENTS.SPEAK_SLOWLY_REQUEST) {
        logVoice("repeat_request_detected", {
          seq: item.seq || null,
          state: conversationState,
          pace: 0.85,
        });
        const slowText = lastSpokenPrompt?.text || getPendingQuestionPrompt();
        await speak(slowText, "speakSlowlyPrompt", {
          ...(lastSpokenPrompt?.options || {}),
          pace: 0.85,
          isRepeat: true,
        });
        return;
      }

      if (utteranceIntent === UTTERANCE_INTENTS.CLARIFICATION_REQUEST) {
        logVoice("clarification_request_detected", {
          seq: item.seq || null,
          state: conversationState,
        });
        await speak(getPendingQuestionPrompt(), "clarifyPendingQuestion", {
          isRepeat: true,
        });
        return;
      }

      const isPreProfileState =
        conversationState === CALL_STATES.WAITING_FOR_PATIENT_NAME ||
        conversationState === CALL_STATES.WAITING_FOR_PATIENT_AGE ||
        conversationState === CALL_STATES.WAITING_FOR_PHONE_SELECTION ||
        conversationState === CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER;
      const isPostVerifState =
        conversationState === CALL_STATES.APPOINTMENT_INTENT ||
        conversationState === CALL_STATES.HEALTH_ISSUE_INTAKE ||
        conversationState === CALL_STATES.DOCTOR_RECOMMENDATION_CONFIRMATION ||
        conversationState === CALL_STATES.DOCTOR_SELECTION ||
        conversationState === CALL_STATES.DATE_SELECTION ||
        conversationState === CALL_STATES.TIME_SELECTION ||
        conversationState === CALL_STATES.BOOKING_CONFIRMATION ||
        conversationState === CALL_STATES.RESCHEDULE_FLOW ||
        conversationState === CALL_STATES.CANCEL_FLOW;
      const isInitialResponseState =
        conversationState === CALL_STATES.WAITING_FOR_PATIENT_RESPONSE ||
        conversationState === CALL_STATES.CLARIFYING_INTENT ||
        conversationState === CALL_STATES.GENERAL_ENQUIRY;

      if (
        !isPreProfileState &&
        !isPostVerifState &&
        !isInitialResponseState
      ) {
        const midTopic =
          utteranceIntent === UTTERANCE_INTENTS.DOCTOR_INFORMATION_REQUEST
            ? "doctors"
            : bookingNlu.detectClinicQuestionInUtterance(transcript);
        if (midTopic) {
          const answer = await answerClinicQuestionText(midTopic, transcript, null);
          const pendingPrompt = getPendingQuestionPrompt();
          await speak(`${answer} ${pendingPrompt}`.trim(), "midWorkflowClinicEnquiry", {
            localized: true,
            isRepeat: true,
          });
          return;
        }
      }

      if (utteranceIntent === UTTERANCE_INTENTS.WORKFLOW_CANCEL_REQUEST) {
        await speakPrompt("bookingRejected", {}, "workflowCancelled");
        await endCallGracefully();
        return;
      }

      const clearUnfinishedBookingData = () => {
        clearPhoneBuffer();
        pendingPatientName = null;
        originalPatientNameTranscript = null;
        pendingPatientAge = null;
        registeredPhone = null;
        pendingPhoneCandidate = null;
        phoneMode = null;
        patientComplaint = null;
        originalComplaintTranscript = null;
        selectedDoctor = null;
        selectedDate = null;
        pendingDateCandidate = null;
        pendingTimeCandidate = null;
        selectedSlot = null;
        availableSlots = [];
        lastAnnouncedSlots = [];
        suggestedNextDate = null;
        bookingCommitted = false;
        fieldStatus.name = "missing";
        fieldStatus.age = "missing";
        fieldStatus.phone = "missing";
        fieldStatus.complaint = "missing";
        fieldStatus.doctor = "missing";
        fieldStatus.date = "missing";
        fieldStatus.time = "missing";
      };

      const switchToModificationFlow = async (targetIntent) => {
        clearUnfinishedBookingData();
        callIntent = targetIntent;
        if (identityVerified && verifiedPatient?.id) {
          if (targetIntent === CALL_INTENTS.CANCEL) {
            await startCancelFlow();
          } else {
            await startRescheduleFlow();
          }
          return;
        }
        if (session?.verification_status === "pending_name_confirmation") {
          candidatePatientId = candidatePatientId || session.patient_id || null;
          transitionState(
            CALL_STATES.WAITING_FOR_CALLER_NAME,
            "switched_to_modification_verify_first"
          );
          await speak(
            getPrompt("callerName", currentLanguage, callIntent),
            "callerName"
          );
          return;
        }
        transitionState(
          CALL_STATES.WAITING_FOR_UNMATCHED_NAME,
          "switched_to_modification_unmatched"
        );
        await speak(
          getPrompt("unmatchedName", currentLanguage, callIntent),
          "unmatchedName"
        );
      };

      const isActiveBookingCollectionState =
        conversationState === CALL_STATES.WAITING_FOR_PATIENT_NAME ||
        conversationState === CALL_STATES.WAITING_FOR_PATIENT_AGE ||
        conversationState === CALL_STATES.WAITING_FOR_PHONE_SELECTION ||
        conversationState === CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER ||
        conversationState === CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER ||
        conversationState === CALL_STATES.HEALTH_ISSUE_INTAKE ||
        conversationState === CALL_STATES.DOCTOR_RECOMMENDATION_CONFIRMATION ||
        conversationState === CALL_STATES.DOCTOR_SELECTION ||
        conversationState === CALL_STATES.DATE_SELECTION ||
        conversationState === CALL_STATES.TIME_SELECTION ||
        conversationState === CALL_STATES.BOOKING_CONFIRMATION;

      if (isActiveBookingCollectionState) {
        const switchIntent = bookingNlu.detectNaturalIntent(transcript);
        if (switchIntent === "CANCEL_APPOINTMENT") {
          await switchToModificationFlow(CALL_INTENTS.CANCEL);
          return;
        }
        if (switchIntent === "RESCHEDULE_APPOINTMENT") {
          await switchToModificationFlow(CALL_INTENTS.RESCHEDULE);
          return;
        }
      }

      if (
        utteranceIntent === UTTERANCE_INTENTS.CANCELLATION_REQUEST &&
        identityVerified &&
        verifiedPatient?.id &&
        conversationState !== CALL_STATES.CANCEL_FLOW
      ) {
        callIntent = CALL_INTENTS.CANCEL;
        await startCancelFlow();
        return;
      }

      if (
        utteranceIntent === UTTERANCE_INTENTS.RESCHEDULE_REQUEST &&
        identityVerified &&
        verifiedPatient?.id &&
        conversationState !== CALL_STATES.RESCHEDULE_FLOW
      ) {
        callIntent = CALL_INTENTS.RESCHEDULE;
        await startRescheduleFlow();
        return;
      }

      if (conversationState === CALL_STATES.WAITING_FOR_PATIENT_NAME) {
        if (activeDoctors.length === 0) {
          try {
            activeDoctors = await listActiveDoctors();
          } catch {
            activeDoctors = [];
          }
        }
        const skipGemini = canSkipGeminiDeterministically(transcript);
        const nlu = skipGemini ? null : await interpretTurnSafe(transcript);
        if (!isCallActive || !isPlivoOpen()) return;
        if (await handleEmergencyIfDetected(transcript, nlu)) return;
        if (await handleOutOfScopeIfDetected(transcript, nlu)) return;

        absorbEntities(transcript, nlu, { allowCorrection: true });

        const clinicTopic =
          (nlu?.has_clinic_question && nlu?.enquiry_topic) ||
          bookingNlu.detectClinicQuestionInUtterance(transcript);
        if (clinicTopic) {
          const clinicAnswer = await answerClinicQuestionText(clinicTopic, transcript, nlu);
          if (pendingPatientName) {
            await advanceToNextMissingBookingStep(clinicAnswer);
            return;
          }
          await speak(`${clinicAnswer} ${getPendingQuestionPrompt()}`.trim(), "midWorkflowClinicEnquiry", {
            localized: true,
          });
          return;
        }

        const rawName = pendingPatientName || transcript.replace(/\s+/g, " ").trim();
        if (!bookingNlu.isPlausiblePatientName(rawName)) {
          pendingPatientName = null;
          await speak(
            getLocalizedPrompt("retryPatientName", currentLanguage),
            "retryPatientName"
          );
          return;
        }

        originalPatientNameTranscript = rawName;
        const normName = await normalizeNameToEnglish(
          rawName,
          currentUtteranceLanguage,
          { transliterateNameToEnglish }
        );
        if (!normName.valid || !bookingNlu.isPlausiblePatientName(normName.normalized)) {
          pendingPatientName = null;
          await speak(
            getLocalizedPrompt("retryPatientName", currentLanguage),
            "retryPatientName"
          );
          return;
        }

        pendingPatientName = normName.normalized;
        fieldStatus.name = "validated";
        logVoice("TEXT_NORMALIZATION", {
          originalLanguage: currentUtteranceLanguage,
          fieldType: "patient_name",
          operation: normName.operation,
          source: normName.source,
          valid: true,
        });
        updateCallSessionProgress(callId, {
          collectedName: pendingPatientName,
        }).catch(() => { });

        await advanceToNextMissingBookingStep();
        return;
      }

      if (conversationState === CALL_STATES.WAITING_FOR_PATIENT_AGE) {
        if (activeDoctors.length === 0) {
          try {
            activeDoctors = await listActiveDoctors();
          } catch {
            activeDoctors = [];
          }
        }
        const skipGemini = canSkipGeminiDeterministically(transcript);
        const nlu = skipGemini ? null : await interpretTurnSafe(transcript);
        if (!isCallActive || !isPlivoOpen()) return;
        if (await handleEmergencyIfDetected(transcript, nlu)) return;
        if (await handleOutOfScopeIfDetected(transcript, nlu)) return;

        const absorbed = absorbEntities(transcript, nlu, { allowCorrection: true });

        const clinicTopic =
          (nlu?.has_clinic_question && nlu?.enquiry_topic) ||
          bookingNlu.detectClinicQuestionInUtterance(transcript);
        if (clinicTopic) {
          const clinicAnswer = await answerClinicQuestionText(clinicTopic, transcript, nlu);
          if (pendingPatientAge !== null) {
            await advanceToNextMissingBookingStep(clinicAnswer);
            return;
          }
          await speak(`${clinicAnswer} ${getPendingQuestionPrompt()}`.trim(), "midWorkflowClinicEnquiry", {
            localized: true,
          });
          return;
        }

        const ageResult =
          pendingPatientAge !== null
            ? { success: true, value: pendingPatientAge, reason: "nlu_or_multi" }
            : numberNormalizer.extractAge(transcript, currentLanguage, {
              contextual: true,
            });

        logVoice("AGE_EXTRACTED", {
          attempted: true,
          success: ageResult.success,
          candidate: ageResult.value,
          reason: ageResult.reason,
          language: currentLanguage,
        });

        if (!ageResult.success) {
          if (nlu?.is_correction && absorbed) {
            const ack = await resolveLocalizedPrompt(
              "correctionAcknowledged",
              currentLanguage,
              {},
              localizeSpeechText
            );
            await speak(`${ack} ${getPendingQuestionPrompt()}`.trim(), "correctionAck", {
              localized: true,
            });
            return;
          }
          await speak(
            getLocalizedPrompt("retryPatientAge", currentLanguage),
            "retryPatientAge"
          );
          return;
        }

        pendingPatientAge = ageResult.value;
        fieldStatus.age = "validated";
        updateCallSessionProgress(callId, {
          collectedAge: pendingPatientAge,
        }).catch(() => { });

        await advanceToNextMissingBookingStep();
        return;
      }

      if (conversationState === CALL_STATES.WAITING_FOR_PHONE_SELECTION) {
        const skipGemini = canSkipGeminiDeterministically(transcript);
        const nlu = skipGemini ? null : await interpretTurnSafe(transcript);
        if (!isCallActive || !isPlivoOpen()) return;
        if (await handleEmergencyIfDetected(transcript, nlu)) return;
        if (await handleOutOfScopeIfDetected(transcript, nlu)) return;

        const absorbed = absorbEntities(transcript, nlu, {
          allowCorrection: true,
          deferPhoneToState: true,
        });

        const clinicTopic =
          (nlu?.has_clinic_question && nlu?.enquiry_topic) ||
          bookingNlu.detectClinicQuestionInUtterance(transcript);
        if (clinicTopic) {
          const clinicAnswer = await answerClinicQuestionText(clinicTopic, transcript, nlu);
          await speak(`${clinicAnswer} ${getPendingQuestionPrompt()}`.trim(), "midWorkflowClinicEnquiry", {
            localized: true,
          });
          return;
        }

        if (nlu?.is_correction && absorbed) {
          const ack = await resolveLocalizedPrompt(
            "correctionAcknowledged",
            currentLanguage,
            {},
            localizeSpeechText
          );
          await speak(`${ack} ${getPendingQuestionPrompt()}`.trim(), "correctionAck", {
            localized: true,
          });
          return;
        }
        const spokenDigits = extractPhoneDigits(transcript);
        const directPhone =
          matchIndianPhoneDigits(spokenDigits) || normalizeIndianPhone(spokenDigits);
        const phoneIntent = directPhone
          ? "DIRECT_PHONE_NUMBER"
          : detectPhoneSelectionIntent(transcript);

        logVoice("phone_selection_intent_detected", {
          intent: phoneIntent,
          attempts: phoneSelectionAttempts,
        });

        if (phoneIntent === "USE_INCOMING_CALLER_NUMBER" && !directPhone) {
          const callerPhone = normalizeIndianPhone(session?.caller_phone || "");
          if (!callerPhone) {
            phoneMode = "new";
            phoneSelectionAttempts = 0;
            transitionState(
              CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER,
              "caller_phone_unavailable"
            );
            await speak(
              getLocalizedPrompt("callerPhoneUnavailable", currentLanguage),
              "askNewPhoneNumber"
            );
            return;
          }

          phoneSelectionAttempts = 0;
          phoneMode = "existing";
          registeredPhone = callerPhone;
          verifiedPatientPhone = callerPhone;
          logVoice("selected_incoming_caller_number", {
            callerPhone: callSessionService.redactPhone(callerPhone),
          });

          updateCallSessionProgress(callId, {
            phoneMode: "existing",
            registeredPhone: callerPhone,
            conversationState: CALL_STATES.HEALTH_ISSUE_INTAKE,
          }).catch(() => { });

          await performBookingPhoneLookup(callerPhone);

          if (patientComplaint) {
            await recommendDoctorAndProceed();
            return;
          }

          transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "existing_phone_selected");
          await speak(
            getLocalizedPrompt("askHealthIssue", currentLanguage),
            "askHealthIssue"
          );
          return;
        }

        if (directPhone) {
          phoneSelectionAttempts = 0;
          phoneMode = "new";
          pendingPhoneCandidate = directPhone;
          logVoice("selected_alternate_phone_number", {
            mode: "direct_digits",
            phone: callSessionService.redactPhone(directPhone),
          });
          transitionState(
            CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER,
            "new_phone_extracted"
          );
          await speak(
            getLocalizedPrompt("confirmNewPhoneDigits", currentLanguage, {
              digits: bookingNlu.formatDigitsForSpeech(directPhone),
            }),
            "confirmNewPhoneDigits"
          );
          return;
        }

        if (phoneIntent === "USE_ALTERNATE_PHONE_NUMBER") {
          phoneSelectionAttempts = 0;
          phoneMode = "new";
          logVoice("selected_alternate_phone_number", {
            mode: "prompt_for_digits",
          });
          transitionState(
            CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER,
            "new_phone_selected"
          );
          await speak(
            getLocalizedPrompt("askNewPhoneNumber", currentLanguage),
            "askNewPhoneNumber"
          );
          return;
        }

        phoneSelectionAttempts++;
        logVoice("phone_selection_retry", {
          attempts: phoneSelectionAttempts,
          maxAttempts: MAX_PHONE_SELECTION_ATTEMPTS,
        });

        if (phoneSelectionAttempts >= MAX_PHONE_SELECTION_ATTEMPTS) {
          phoneSelectionAttempts = 0;
          phoneMode = "new";
          transitionState(
            CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER,
            "phone_selection_retry_limit_ask_digits"
          );
          await speak(
            getLocalizedPrompt("askNewPhoneNumber", currentLanguage),
            "askNewPhoneNumber"
          );
          return;
        }

        await speak(
          getLocalizedPrompt("askPhoneSelection", currentLanguage),
          "retryPhoneSelection"
        );
        return;
      }

      if (conversationState === CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER) {
        if (phoneChunkTimer) {
          clearTimeout(phoneChunkTimer);
          phoneChunkTimer = null;
        }

        const chunkDigits = extractPhoneDigits(transcript);
        if (!chunkDigits && !phoneDigitBuffer) {
          await speak(
            getLocalizedPrompt("reaskPhoneSlowly", currentLanguage),
            "reaskPhoneSlowly"
          );
          return;
        }

        phoneDigitBuffer = mergePhoneDigitChunk(phoneDigitBuffer, chunkDigits);
        const phone =
          matchIndianPhoneDigits(phoneDigitBuffer) ||
          normalizeIndianPhone(phoneDigitBuffer);

        if (phone) {
          clearPhoneBuffer();
          pendingPhoneCandidate = phone;
          transitionState(
            CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER,
            "new_phone_extracted"
          );
          await speak(
            getLocalizedPrompt("confirmNewPhoneDigits", currentLanguage, {
              digits: bookingNlu.formatDigitsForSpeech(phone),
            }),
            "confirmNewPhoneDigits"
          );
          return;
        }

        const expectedMinLength = phoneDigitBuffer.startsWith("0")
          ? 11
          : phoneDigitBuffer.startsWith("91") && phoneDigitBuffer.length === 11
            ? 12
            : 10;

        if (phoneDigitBuffer.length > 0 && phoneDigitBuffer.length < expectedMinLength) {
          phoneChunkTimer = setTimeout(() => {
            phoneChunkTimer = null;
            if (
              !isPlivoOpen() ||
              conversationState !== CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER ||
              !phoneDigitBuffer
            ) {
              return;
            }
            clearPhoneBuffer();
            speak(
              getLocalizedPrompt("reaskPhoneSlowly", currentLanguage),
              "reaskPhoneSlowly"
            ).catch(() => { });
          }, PHONE_CHUNK_TIMEOUT_MS);
          return;
        }

        clearPhoneBuffer();
        await speak(
          getLocalizedPrompt("reaskPhoneSlowly", currentLanguage),
          "reaskPhoneSlowly"
        );
        return;
      }

      if (conversationState === CALL_STATES.CONFIRMING_NEW_PHONE_NUMBER) {
        const confirmIntent = bookingNlu.parseConfirmationIntent(transcript);
        if (confirmIntent === "YES") {
          registeredPhone = pendingPhoneCandidate;
          verifiedPatientPhone = registeredPhone;
          pendingPhoneCandidate = null;
          phoneMode = "new";

          updateCallSessionProgress(callId, {
            phoneMode: "new",
            registeredPhone,
            conversationState: CALL_STATES.HEALTH_ISSUE_INTAKE,
          }).catch(() => { });

          await performBookingPhoneLookup(registeredPhone);

          if (patientComplaint) {
            await recommendDoctorAndProceed();
            return;
          }

          transitionState(CALL_STATES.HEALTH_ISSUE_INTAKE, "new_phone_confirmed");
          await speak(
            getLocalizedPrompt("askHealthIssueAfterPhone", currentLanguage),
            "askHealthIssue"
          );
          return;
        }

        const corrected = bookingNlu.applyPhoneDigitCorrection(
          pendingPhoneCandidate,
          transcript
        );
        if (corrected) {
          pendingPhoneCandidate = corrected;
          await speak(
            getLocalizedPrompt("confirmCorrectedPhone", currentLanguage, {
              digits: bookingNlu.formatDigitsForSpeech(corrected),
            }),
            "confirmCorrectedPhone"
          );
          return;
        }

        const fullNewPhone = extractIndianPhone(transcript);
        if (fullNewPhone) {
          pendingPhoneCandidate = fullNewPhone;
          await speak(
            getLocalizedPrompt("confirmNewPhoneDigits", currentLanguage, {
              digits: bookingNlu.formatDigitsForSpeech(fullNewPhone),
            }),
            "confirmNewPhoneDigits"
          );
          return;
        }

        if (confirmIntent === "UNKNOWN") {
          await speak(
            getLocalizedPrompt("confirmNewPhoneDigits", currentLanguage, {
              digits: bookingNlu.formatDigitsForSpeech(pendingPhoneCandidate),
            }),
            "confirmNewPhoneDigits"
          );
          return;
        }

        pendingPhoneCandidate = null;
        clearPhoneBuffer();
        transitionState(
          CALL_STATES.WAITING_FOR_NEW_PHONE_NUMBER,
          "new_phone_rejected"
        );
        await speak(
          getLocalizedPrompt("reaskPhoneSlowly", currentLanguage),
          "reaskPhoneSlowly"
        );
        return;
      }

      async function handleGeneralEnquiryTurn(intent, transcript, nlu) {
        transitionState(CALL_STATES.GENERAL_ENQUIRY, "general_enquiry");
        let topic =
          nlu?.enquiry_topic || bookingNlu.detectEnquiryTopic(transcript);
        if (intent === "doctor_information") topic = "doctors";
        else if (intent === "availability_enquiry") topic = "availability";

        const localizedAnswer = await answerClinicQuestionText(
          topic,
          transcript,
          nlu
        );
        const followUp = await resolveLocalizedPrompt(
          "enquiryFollowUp",
          currentLanguage,
          {},
          localizeSpeechText
        );

        await speak(`${localizedAnswer} ${followUp}`.trim(), "generalEnquiry", {
          localized: true,
        });
      }

      if (
        conversationState === CALL_STATES.WAITING_FOR_PATIENT_RESPONSE ||
        conversationState === CALL_STATES.CLARIFYING_INTENT ||
        conversationState === CALL_STATES.GENERAL_ENQUIRY
      ) {
        if (activeDoctors.length === 0) {
          try {
            activeDoctors = await listActiveDoctors();
          } catch {
            activeDoctors = [];
          }
        }
        const deterministicInitialIntent = bookingNlu.detectNaturalIntent(transcript);
        const initialMulti =
          deterministicInitialIntent === "BOOK_APPOINTMENT"
            ? bookingNlu.extractMultiFieldEntities(transcript, getClinicCurrentDateTime().date, activeDoctors)
            : {};
        const isPureBookingPhrase =
          deterministicInitialIntent === "BOOK_APPOINTMENT" &&
          bookingNlu.isBookingRequestPhrase(transcript) &&
          !initialMulti.patientName &&
          initialMulti.patientAge === undefined &&
          !initialMulti.phoneNumber &&
          !initialMulti.doctorName &&
          !initialMulti.appointmentDate &&
          !initialMulti.appointmentTime;
        const canSkipInitialGemini =
          (deterministicInitialIntent === "RESCHEDULE_APPOINTMENT" ||
            deterministicInitialIntent === "CANCEL_APPOINTMENT" ||
            isPureBookingPhrase) &&
          !bookingNlu.detectClinicQuestionInUtterance(transcript) &&
          !bookingNlu.isOutOfScopeQuestion(transcript) &&
          !bookingNlu.extractPhoneNumberCandidate(transcript);
        const nlu = canSkipInitialGemini ? null : await interpretTurnSafe(transcript);
        if (!isCallActive || !isPlivoOpen()) {
          return;
        }
        if (item.seq && item.seq < latestTranscriptSeq) {
          logVoice("stale_response_ignored", {
            seq: item.seq,
            latestTranscriptSeq,
            state: conversationState,
          });
          return;
        }
        if (await handleEmergencyIfDetected(transcript, nlu)) {
          return;
        }
        if (await handleOutOfScopeIfDetected(transcript, nlu)) {
          return;
        }

        absorbEntities(transcript, nlu, { allowCorrection: true });

        const hasBookingEntities = Boolean(
          pendingPatientName ||
          pendingPatientAge !== null ||
          registeredPhone ||
          patientComplaint ||
          selectedDoctor ||
          pendingDateCandidate ||
          pendingTimeCandidate
        );

        let naturalIntent =
          nlu?.intent && nlu.intent !== "unknown"
            ? nlu.intent
            : bookingNlu.detectNaturalIntent(transcript);

        if (
          (naturalIntent === "UNKNOWN_OR_UNCLEAR" ||
            naturalIntent === "unknown" ||
            naturalIntent === "GENERAL_CLINIC_ENQUIRY" ||
            naturalIntent === "general_clinic_enquiry") &&
          hasBookingEntities
        ) {
          naturalIntent = "book_appointment";
        }

        const clinicTopic =
          (nlu?.has_clinic_question && nlu?.enquiry_topic) ||
          bookingNlu.detectClinicQuestionInUtterance(transcript);

        if (naturalIntent === "BOOK_APPOINTMENT" || naturalIntent === "book_appointment") {
          callIntent = CALL_INTENTS.BOOK;
        } else if (
          naturalIntent === "RESCHEDULE_APPOINTMENT" ||
          naturalIntent === "reschedule_appointment"
        ) {
          callIntent = CALL_INTENTS.RESCHEDULE;
        } else if (
          naturalIntent === "CANCEL_APPOINTMENT" ||
          naturalIntent === "cancel_appointment"
        ) {
          callIntent = CALL_INTENTS.CANCEL;
        } else {
          callIntent = CALL_INTENTS.GENERAL;
        }

        logVoice("intent_detected", {
          intent: naturalIntent,
          callIntent,
          transcript,
        });

        if (
          (naturalIntent === "GENERAL_CLINIC_ENQUIRY" ||
            naturalIntent === "general_clinic_enquiry" ||
            naturalIntent === "DOCTOR_INFORMATION" ||
            naturalIntent === "doctor_information" ||
            naturalIntent === "AVAILABILITY_ENQUIRY" ||
            naturalIntent === "availability_enquiry") &&
          !hasBookingEntities
        ) {
          await handleGeneralEnquiryTurn(naturalIntent.toLowerCase(), transcript, nlu);
          return;
        }

        if (callIntent === CALL_INTENTS.GENERAL) {
          if (clinicTopic) {
            await handleGeneralEnquiryTurn("general_clinic_enquiry", transcript, nlu);
            return;
          }
          transitionState(CALL_STATES.CLARIFYING_INTENT, "intent_unclear");
          await speakPrompt("clarifyIntent", {}, "clarifyIntent");
          return;
        }

        let clinicAnswerPrefix = "";
        if (clinicTopic && callIntent === CALL_INTENTS.BOOK) {
          clinicAnswerPrefix = await answerClinicQuestionText(
            clinicTopic,
            transcript,
            nlu
          );
        }

        if (session.verification_status === "verified") {
          await onPatientVerified(
            { patientId: session.patient_id, patientName: null },
            "already_verified",
            null,
            clinicAnswerPrefix
          );
          return;
        }

        // New appointment booking starts without existing-patient verification at booking start,
        // even if the incoming caller number matches a patient record (pending_name_confirmation).
        if (callIntent === CALL_INTENTS.BOOK) {
          await advanceToNextMissingBookingStep(clinicAnswerPrefix, {
            initialProfile: !pendingPatientName,
          });
          return;
        }

        // Booking-ID-first workflow for rescheduling and cancellation
        if (callIntent === CALL_INTENTS.RESCHEDULE) {
          rescheduleState = {
            step: "enter_booking_code",
            target: null,
            candidateTarget: null,
            doctorId: null,
            doctorName: null,
            date: null,
            slot: null,
            slots: [],
            altVerifyAttempts: 0,
          };
          transitionState(CALL_STATES.RESCHEDULE_FLOW, "reschedule_booking_id_requested");
          await speakPrompt("askRescheduleBookingCode", {}, "askRescheduleBookingCode");
          return;
        }

        if (callIntent === CALL_INTENTS.CANCEL) {
          cancelState = {
            step: "enter_booking_code",
            target: null,
            candidateTarget: null,
            altVerifyAttempts: 0,
          };
          transitionState(CALL_STATES.CANCEL_FLOW, "cancel_booking_id_requested");
          await speakPrompt("askCancelBookingCode", {}, "askCancelBookingCode");
          return;
        }

        if (session.verification_status === "pending_name_confirmation") {
          candidatePatientId = candidatePatientId || session.patient_id || null;
          logVoice("existing_patient_verification_started", {
            candidatePatientId,
            callIntent,
          });
          if (pendingPatientName) {
            try {
              const result = await verifyPatientByCallerName({
                providerCallId: callId,
                patientName: pendingPatientName,
              });
              await onPatientVerified(result, "caller_name_verified_inline");
              return;
            } catch {
              pendingPatientName = null;
            }
          }
          transitionState(
            CALL_STATES.WAITING_FOR_CALLER_NAME,
            "existing_patient_verify_first"
          );
          await speak(
            getPrompt("callerName", currentLanguage, callIntent),
            "callerName"
          );
          return;
        }

        if (session.verification_status === "unmatched") {
          if (pendingPatientName && callIntent === CALL_INTENTS.BOOK) {
            if (pendingPatientAge === null) {
              transitionState(
                CALL_STATES.WAITING_FOR_UNMATCHED_AGE,
                "name_extracted_inline"
              );
              await speak(
                getPrompt("unmatchedAge", currentLanguage),
                "unmatchedAge"
              );
              return;
            }
            transitionState(
              CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
              "name_and_age_extracted_inline"
            );
            await speak(
              getPrompt("alternatePhone", currentLanguage),
              "alternatePhone"
            );
            return;
          }

          transitionState(
            CALL_STATES.WAITING_FOR_UNMATCHED_NAME,
            "first_patient_response"
          );
          await speak(
            getPrompt("unmatchedName", currentLanguage, callIntent),
            "unmatchedName"
          );
          return;
        }

        if (session.verification_status === "verified") {
          await onPatientVerified(
            { patientId: session.patient_id, patientName: null },
            "already_verified",
            null,
            clinicAnswerPrefix
          );
          return;
        }

        return;
      }

      if (
        conversationState === CALL_STATES.APPOINTMENT_INTENT ||
        conversationState === CALL_STATES.HEALTH_ISSUE_INTAKE ||
        conversationState === CALL_STATES.DOCTOR_RECOMMENDATION_CONFIRMATION ||
        conversationState === CALL_STATES.DOCTOR_SELECTION ||
        conversationState === CALL_STATES.DATE_SELECTION ||
        conversationState === CALL_STATES.TIME_SELECTION ||
        conversationState === CALL_STATES.BOOKING_CONFIRMATION ||
        conversationState === CALL_STATES.RESCHEDULE_FLOW ||
        conversationState === CALL_STATES.CANCEL_FLOW
      ) {
        await handlePostVerificationTurn(transcript, {
          seq: item.seq,
          capturedState: item.capturedState,
          capturedStep: item.capturedStep,
        });
        return;
      }

      if (
        conversationState === CALL_STATES.CANCEL_SUCCESS &&
        cancelState?.step === "ask_reason"
      ) {
        await handleCancelTurn(transcript, null);
        return;
      }

      if (
        conversationState === CALL_STATES.BOOKING_IN_PROGRESS ||
        conversationState === CALL_STATES.BOOKING_SUCCESS ||
        conversationState === CALL_STATES.CANCEL_SUCCESS ||
        conversationState === CALL_STATES.RESCHEDULE_SUCCESS ||
        conversationState === CALL_STATES.BOOKING_FAILED
      ) {
        return;
      }

      try {
        const verifyWithOrigin = async (rawCandidateName) => {
          let nameForCompare = rawCandidateName;
          if (typeof nameForCompare === "string" && /[^\x00-\x7F]/.test(nameForCompare)) {
            const norm = await normalizeNameToEnglish(
              nameForCompare,
              currentUtteranceLanguage,
              { transliterateNameToEnglish }
            );
            if (norm.valid && norm.normalized) {
              nameForCompare = norm.normalized;
            }
          }
          const useAlternate =
            (conversationState === CALL_STATES.WAITING_FOR_ALTERNATE_NAME ||
              spellingOriginState === CALL_STATES.WAITING_FOR_ALTERNATE_NAME) &&
            Boolean(alternatePhone) &&
            alternatePhone !== session?.caller_phone;

          if (useAlternate) {
            return verifyPatientByAlternateNumber({
              providerCallId: callId,
              registeredPhone: alternatePhone,
              patientName: nameForCompare,
            });
          }
          return verifyPatientByCallerName({
            providerCallId: callId,
            patientName: nameForCompare,
          });
        };

        if (conversationState === CALL_STATES.WAITING_FOR_CALLER_NAME) {
          if (
            /\b(speak\s+slowly|can\s+i\s+speak|say\s+it\s+slowly|wait\s+a\s+second|hold\s+on|one\s+moment|let\s+me\s+spell|can\s+i\s+spell|repeat\s+please)\b/i.test(transcript) ||
            /(हळू बोलू|सावकाश बोलू|धीरे बोलूं|एक मिनिट थांबा|एक मिनट रुकिए)/.test(transcript)
          ) {
            logVoice("verification_meta_request_ignored", {
              state: conversationState,
              transcriptLength: transcript.length,
            });
            await speak(getPrompt("callerName", currentLanguage, callIntent), "callerNameRetry");
            return;
          }
          if (wantsToProvideAnotherNumber(transcript)) {
            transitionState(
              CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
              "caller_requested_alternate_number"
            );
            await speak(getPrompt("askAlternateDigits", currentLanguage), "askAlternateDigits");
            return;
          }

          const rawConf = item.languageMessage?.confidence ?? item.languageMessage?.language_confidence;
          nameExtractionConfidence =
            rawConf !== undefined && rawConf !== null && rawConf !== "" && Number.isFinite(Number(rawConf))
              ? Number(rawConf)
              : null;

          const rawCandidateName =
            utteranceIntent === UTTERANCE_INTENTS.CORRECTION
              ? extractCorrectionValue(transcript) || extractSpokenNameCandidate(transcript) || transcript
              : extractSpokenNameCandidate(transcript) || transcript;

          let candidateName = rawCandidateName;
          if (typeof candidateName === "string" && /[^\x00-\x7F]/.test(candidateName)) {
            const normCaller = await normalizeNameToEnglish(
              candidateName,
              currentUtteranceLanguage,
              { transliterateNameToEnglish }
            );
            if (normCaller.valid && normCaller.normalized) {
              candidateName = normCaller.normalized;
              logVoice("TEXT_NORMALIZATION", {
                originalLanguage: currentUtteranceLanguage,
                fieldType: "caller_verification_name",
                operation: normCaller.operation,
                source: normCaller.source,
                valid: true,
              });
            }
          }

          recognizedName = candidateName;
          const normKey = callSessionService.normalizePatientName(candidateName);

          if (normKey && comparedNameCandidates.has(normKey)) {
            await speakPrompt(
              "identityMismatchSameName",
              { name: recognizedName },
              "identityMismatchSameName"
            );
            return;
          }

          try {
            const result = await verifyPatientByCallerName({
              providerCallId: callId,
              patientName: candidateName,
            });

            nameUnderstandingStatus = "confirmed";
            identityVerified = true;
            verificationStatus = "verified";
            candidatePatientId = result.patientId;

            logVoice("NAME_VERIFICATION_MATCHED", {
              candidatePatientId: result.patientId,
              verificationMethod: result.verificationMethod,
              callerPhone: callSessionService.redactPhone(session?.caller_phone),
              normalizedMatch: true,
            });
            await onPatientVerified(result, "caller_name_verified");
            return;
          } catch (verifyError) {
            logVoice("existing_patient_verification_failed", {
              candidatePatientId: session?.patient_id || null,
              fuzzyMatch: Boolean(verifyError?.fuzzyMatch),
              error: verifyError.message,
            });
            logVoice("NAME_VERIFICATION_MISMATCH", {
              candidatePatientId: session?.patient_id || null,
              verificationMethod: "caller_number_and_name",
              callerPhone: callSessionService.redactPhone(session?.caller_phone),
              fuzzyMatch: Boolean(verifyError?.fuzzyMatch),
              clarificationState: verifyError?.fuzzyMatch
                ? CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION
                : CALL_STATES.WAITING_FOR_CALLER_NAME,
              error: verifyError.message,
            });

            if (verifyError?.fuzzyMatch) {
              nameUnderstandingStatus = "uncertain";
              spellingOriginState = CALL_STATES.WAITING_FOR_CALLER_NAME;
              spellingAttempts = 0;
              pendingSpelledName = null;
              transitionState(
                CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION,
                "name_stt_mismatch_clarify_spelling"
              );
              await speakPrompt("askSpellName", {}, "askSpellName");
              return;
            }

            // Clear name understood, but does not match registered patient record
            nameUnderstandingStatus = "clear";
            if (normKey) comparedNameCandidates.add(normKey);
            verificationAttempts++;
            logVoice("verification_attempt_incremented", {
              seq: item.seq || null,
              prevState: CALL_STATES.WAITING_FOR_CALLER_NAME,
              verificationStatus: session?.verification_status || "unknown",
              attempts: verificationAttempts,
              maxAttempts: MAX_VERIFICATION_ATTEMPTS,
            });
            if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
              logVoice("verification_recovery_requested", {
                seq: item.seq || null,
                prevState: CALL_STATES.WAITING_FOR_CALLER_NAME,
                verificationStatus: session?.verification_status || "unknown",
              });
              await failVerification("max_identity_verification_attempts", "verificationFallback");
              return;
            }
            await speakPrompt(
              "identityMismatchAskRegisteredName",
              { name: recognizedName },
              "identityMismatchAskRegisteredName"
            );
            return;
          }
        }

        if (conversationState === CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION) {
          const directCandidate = extractSpokenNameCandidate(transcript) || transcript;
          try {
            const directResult = await verifyWithOrigin(directCandidate);
            logVoice("NAME_VERIFICATION_MATCHED", {
              candidatePatientId: directResult.patientId,
              verificationMethod: directResult.verificationMethod,
              callerPhone: callSessionService.redactPhone(
                alternatePhone || session?.caller_phone
              ),
              normalizedMatch: true,
            });
            await onPatientVerified(
              directResult,
              spellingOriginState === CALL_STATES.WAITING_FOR_ALTERNATE_NAME
                ? "alternate_name_verified"
                : "caller_name_verified"
            );
            return;
          } catch {
            // Fall through to letter-by-letter spelling reconstruction
          }

          const { reconstructed, letterCount } = reconstructSpokenSpelling(transcript);
          if (reconstructed && letterCount >= 2) {
            pendingSpelledName = reconstructed;
            logVoice("SPELLING_RECONSTRUCTED", {
              candidatePatientId: session?.patient_id || null,
              clarificationState: CALL_STATES.CONFIRMING_SPELLED_NAME,
              reconstructed,
              letterCount,
            });
            transitionState(
              CALL_STATES.CONFIRMING_SPELLED_NAME,
              "spelling_reconstructed"
            );
            await speakPrompt(
              "confirmSpelledName",
              { spelled: formatSpellingForReadback(reconstructed) },
              "confirmSpelledName"
            );
            return;
          }

          spellingAttempts++;
          if (spellingAttempts >= 2) {
            await failVerification(
              "name_ambiguous_fallback",
              "verificationFallback"
            );
            return;
          }
          await speakPrompt("askSpellName", {}, "askSpellName");
          return;
        }

        if (conversationState === CALL_STATES.CONFIRMING_SPELLED_NAME) {
          candidatePatientId = candidatePatientId || session?.patient_id || null;
          logVoice("spelling_confirmation_received", {
            seq: item.seq || null,
            prevState: item.capturedState || conversationState,
            verificationStatus: session?.verification_status || "unknown",
            candidatePatientId,
            reconstructed: pendingSpelledName,
            globalIntent: utteranceIntent,
          });

          // If caller provides a correction ("No, my name is Rahul" / "That's not what I said, it is Young")
          if (utteranceIntent === UTTERANCE_INTENTS.CORRECTION) {
            const correctedVal = extractCorrectionValue(transcript);
            const respelled = reconstructSpokenSpelling(correctedVal || transcript);
            const nextCandidate = correctedVal || respelled.reconstructed;
            if (nextCandidate && nextCandidate.length >= 2) {
              pendingSpelledName = nextCandidate;
              recognizedName = nextCandidate;
              spellingConfirmed = false;
              confirmedSpelling = null;
              await speakPrompt(
                "confirmSpelledName",
                { spelled: formatSpellingForReadback(pendingSpelledName) },
                "confirmSpelledName"
              );
              return;
            }
          }

          // If caller directly re-spelled their name in this state, reconstruct and re-confirm
          if (utteranceIntent === UTTERANCE_INTENTS.SPELLED_NAME_INPUT) {
            const respelled = reconstructSpokenSpelling(transcript);
            if (respelled.reconstructed && respelled.letterCount >= 2) {
              pendingSpelledName = respelled.reconstructed;
              spellingConfirmed = false;
              confirmedSpelling = null;
              await speakPrompt(
                "confirmSpelledName",
                { spelled: formatSpellingForReadback(pendingSpelledName) },
                "confirmSpelledName"
              );
              return;
            }
          }

          const confirmed =
            utteranceIntent === UTTERANCE_INTENTS.AFFIRMATION
              ? true
              : utteranceIntent === UTTERANCE_INTENTS.NEGATION
                ? false
                : bookingNlu.parseConfirmation(transcript);

          logVoice("SPELLING_CONFIRMATION_RESULT", {
            candidatePatientId,
            reconstructed: pendingSpelledName,
            explicitConfirmation: confirmed,
          });

          if (confirmed === false) {
          logVoice("confirmation_no_detected", { state: conversationState });
            // Rejected spelling -> ask to spell again, do NOT count as identity verification failure
            spellingConfirmed = false;
            confirmedSpelling = null;
            pendingSpelledName = null;
            logVoice("spelling_confirmation_rejected", {
              seq: item.seq || null,
              prevState: CALL_STATES.CONFIRMING_SPELLED_NAME,
              verificationStatus: session?.verification_status || "unknown",
            });
            transitionState(
              CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION,
              "spelling_rejected_retry"
            );
            await speakPrompt("askSpellName", {}, "askSpellName");
            return;
          }

          if (confirmed !== true) {
            await speakPrompt(
              "repeatSpelledConfirm",
              {},
              "repeatSpelledConfirm"
            );
            return;
          }

          // Operation A complete: caller confirmed the reconstructed spelling
          spellingConfirmed = true;
          confirmedSpelling = pendingSpelledName;
          recognizedName = confirmedSpelling;
          nameUnderstandingStatus = "confirmed";
          pendingSpelledName = null;
          logVoice("spelling_confirmation_accepted", {
            seq: item.seq || null,
            prevState: CALL_STATES.CONFIRMING_SPELLED_NAME,
            verificationStatus: session?.verification_status || "unknown",
            confirmedSpelling,
          });

          const confirmedNormKey = callSessionService.normalizePatientName(confirmedSpelling);
          if (confirmedNormKey && comparedNameCandidates.has(confirmedNormKey)) {
            transitionState(
              spellingOriginState || CALL_STATES.WAITING_FOR_CALLER_NAME,
              "unchanged_name_already_checked"
            );
            await speakPrompt(
              "identityMismatchSameName",
              { name: confirmedSpelling },
              "identityMismatchSameName"
            );
            return;
          }

          transitionState(
            CALL_STATES.SPELLING_ACCEPTED,
            "spelling_confirmed_by_caller"
          );

          // Operation B: Registered patient identity comparison
          transitionState(
            CALL_STATES.VERIFYING_PATIENT_IDENTITY,
            "starting_identity_comparison"
          );
          logVoice("identity_verification_started", {
            seq: item.seq || null,
            prevState: CALL_STATES.SPELLING_ACCEPTED,
            candidatePatientId,
            verificationStatus: session?.verification_status || "unknown",
          });

          try {
            const result = await verifyWithOrigin(confirmedSpelling);
            identityVerified = true;
            candidatePatientId = result.patientId;
            transitionState(
              CALL_STATES.IDENTITY_VERIFIED,
              "identity_comparison_matched"
            );
            logVoice("identity_verification_succeeded", {
              seq: item.seq || null,
              prevState: CALL_STATES.VERIFYING_PATIENT_IDENTITY,
              candidatePatientId,
              verificationStatus: "verified",
              verificationMethod: result.verificationMethod,
            });
            await onPatientVerified(
              result,
              spellingOriginState === CALL_STATES.WAITING_FOR_ALTERNATE_NAME
                ? "alternate_name_spelled_verified"
                : "caller_name_spelled_verified"
            );
            return;
          } catch (verifyErr) {
            identityVerified = false;
            verificationAttempts++;
            logVoice("verification_attempt_incremented", {
              seq: item.seq || null,
              prevState: CALL_STATES.VERIFYING_PATIENT_IDENTITY,
              verificationStatus: session?.verification_status || "unknown",
              attempts: verificationAttempts,
              maxAttempts: MAX_VERIFICATION_ATTEMPTS,
            });
            logVoice("identity_verification_failed", {
              seq: item.seq || null,
              prevState: CALL_STATES.VERIFYING_PATIENT_IDENTITY,
              candidatePatientId,
              verificationStatus: session?.verification_status || "unknown",
              error: verifyErr.message,
            });

            if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
              transitionState(
                CALL_STATES.IDENTITY_VERIFICATION_FAILED,
                "max_identity_verification_attempts"
              );
              logVoice("verification_recovery_requested", {
                seq: item.seq || null,
                prevState: CALL_STATES.IDENTITY_VERIFICATION_FAILED,
                verificationStatus: session?.verification_status || "unknown",
              });
              await failVerification(
                "max_identity_verification_attempts",
                "verificationFallback"
              );
              return;
            }

            if (confirmedNormKey) {
              comparedNameCandidates.add(confirmedNormKey);
            }
            spellingConfirmed = false;
            const mismatchName = confirmedSpelling;
            confirmedSpelling = null;
            // Do NOT ask the caller to spell the identical name again; ask for the registered name or alternate number
            transitionState(
              spellingOriginState || CALL_STATES.WAITING_FOR_CALLER_NAME,
              "identity_mismatch_ask_registered_name"
            );
            await speakPrompt(
              "identityMismatchAskRegisteredName",
              { name: mismatchName },
              "identityMismatchAskRegisteredName"
            );
            return;
          }
        }

        if (conversationState === CALL_STATES.WAITING_FOR_UNMATCHED_NAME) {
          absorbEntities(transcript, null);
          const cleanedName = (
            pendingPatientName || transcript.replace(/\s+/g, " ").trim()
          );
          if (cleanedName.length < 2 || /^\d+$/.test(cleanedName)) {
            verificationAttempts++;
            if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
              await failVerification("max_attempts_unmatched_name");
              return;
            }
            await speak(
              "I'm sorry, I couldn't clearly understand your name. Could you please repeat your full name?",
              "retryName"
            );
            return;
          }

          pendingPatientName = cleanedName;

          if (callIntent === CALL_INTENTS.BOOK && pendingPatientAge === null) {
            transitionState(
              CALL_STATES.WAITING_FOR_UNMATCHED_AGE,
              "unmatched_name_collected"
            );
            await speak(
              getPrompt("unmatchedAge", currentLanguage),
              "unmatchedAge"
            );
            return;
          }

          transitionState(
            CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
            "unmatched_name_collected"
          );
          await speak(
            getPrompt("alternatePhone", currentLanguage),
            "alternatePhone"
          );
          return;
        }

        if (conversationState === CALL_STATES.WAITING_FOR_UNMATCHED_AGE) {
          const ageVal = bookingNlu.extractAge(transcript, true);
          if (ageVal === null) {
            verificationAttempts++;
            if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
              await failVerification("max_attempts_unmatched_age");
              return;
            }
            await speak(getPrompt("unclearAge", currentLanguage), "unclearAge");
            return;
          }

          pendingPatientAge = ageVal;
          transitionState(
            CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
            "unmatched_age_collected"
          );
          await speak(
            getPrompt("alternatePhone", currentLanguage),
            "alternatePhone"
          );
          return;
        }

        if (conversationState === CALL_STATES.WAITING_FOR_ALTERNATE_PHONE) {
          if (phoneChunkTimer) {
            clearTimeout(phoneChunkTimer);
            phoneChunkTimer = null;
          }

          const chunkDigits = extractPhoneDigits(transcript);

          if (!chunkDigits && !phoneDigitBuffer) {
            if (wantsToRegisterWithCallerNumber(transcript)) {
              clearPhoneBuffer();
              if (pendingPatientName) {
                const result = await registerAndVerifyCallerPatient({
                  providerCallId: callId,
                  patientName: pendingPatientName,
                  age: pendingPatientAge,
                });
                await onPatientVerified(
                  result,
                  "new_patient_registered",
                  "registeredAndVerified"
                );
                return;
              }
              transitionState(
                CALL_STATES.WAITING_FOR_NEW_PATIENT_NAME,
                "caller_requested_self_registration"
              );
              await speak(
                getPrompt("newPatientName", currentLanguage),
                "newPatientName"
              );
              return;
            }

            if (wantsToProvideAnotherNumber(transcript)) {
              await speak(
                getPrompt("askAlternateDigits", currentLanguage),
                "askAlternateDigits"
              );
              return;
            }

            verificationAttempts++;
            logVoice("alternate_phone_invalid", {
              attempts: verificationAttempts,
              maxAttempts: MAX_VERIFICATION_ATTEMPTS,
              sameAsCaller: false,
              digitCount: 0,
            });

            if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
              await failVerification("max_attempts_alternate_phone");
              return;
            }

            await speak(getPrompt("retryPhone", currentLanguage), "retryPhone");
            return;
          }

          phoneDigitBuffer = mergePhoneDigitChunk(phoneDigitBuffer, chunkDigits);
          const phone =
            matchIndianPhoneDigits(phoneDigitBuffer) ||
            normalizeIndianPhone(phoneDigitBuffer);

          if (phone && (phone !== session.caller_phone || callIntent === CALL_INTENTS.BOOK)) {
            clearPhoneBuffer();
            alternatePhone = phone;

            if (pendingPatientName) {
              if (callIntent === CALL_INTENTS.BOOK) {
                pendingPhoneCandidate = alternatePhone;
                transitionState(
                  CALL_STATES.WAITING_FOR_PHONE_CONFIRMATION,
                  "phone_readback_confirm"
                );
                await speak(
                  `Let me repeat your number: ${bookingNlu.formatDigitsForSpeech(pendingPhoneCandidate)}. Is that correct?`,
                  "confirmPhoneDigits"
                );
                return;
              }

              const result = await verifyPatientByAlternateNumber({
                providerCallId: callId,
                registeredPhone: alternatePhone,
                patientName: pendingPatientName,
              });
              await onPatientVerified(result, "alternate_name_and_phone_verified");
              return;
            }

            transitionState(
              CALL_STATES.WAITING_FOR_ALTERNATE_NAME,
              "alternate_phone_accepted"
            );

            await speak(
              getPrompt("alternateName", currentLanguage),
              "alternateName"
            );
            return;
          }

          const expectedMinLength = phoneDigitBuffer.startsWith("0")
            ? 11
            : phoneDigitBuffer.startsWith("91") && phoneDigitBuffer.length === 11
              ? 12
              : 10;

          // If caller is still mid-number, wait briefly for remaining digits
          if (phoneDigitBuffer.length > 0 && phoneDigitBuffer.length < expectedMinLength) {
            logVoice("alternate_phone_partial_buffered", {
              digitCount: phoneDigitBuffer.length,
            });

            phoneChunkTimer = setTimeout(() => {
              phoneChunkTimer = null;
              if (
                !isPlivoOpen() ||
                conversationState !== CALL_STATES.WAITING_FOR_ALTERNATE_PHONE ||
                !phoneDigitBuffer
              ) {
                return;
              }

              const bufferedCount = phoneDigitBuffer.length;
              clearPhoneBuffer();
              verificationAttempts++;

              logVoice("alternate_phone_invalid", {
                attempts: verificationAttempts,
                maxAttempts: MAX_VERIFICATION_ATTEMPTS,
                sameAsCaller: false,
                digitCount: bufferedCount,
                reason: "partial_timeout",
              });

              if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
                failVerification("max_attempts_alternate_phone").catch((err) => {
                  logVoice("phone_timeout_fail_error", { error: err.message });
                });
                return;
              }

              speak(getPrompt("retryPhone", currentLanguage), "retryPhone").catch((err) => {
                logVoice("phone_timeout_speak_error", { error: err.message });
              });
            }, PHONE_CHUNK_TIMEOUT_MS);

            return;
          }

          const failedDigitCount = phoneDigitBuffer.length;
          const failedDigits = phoneDigitBuffer;
          const isSameAsCaller = Boolean(phone && phone === session.caller_phone);
          clearPhoneBuffer();
          verificationAttempts++;

          logVoice("alternate_phone_invalid", {
            attempts: verificationAttempts,
            maxAttempts: MAX_VERIFICATION_ATTEMPTS,
            sameAsCaller: isSameAsCaller,
            digitCount: failedDigitCount,
            extractedDigits: failedDigits,
          });

          if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
            await failVerification("max_attempts_alternate_phone");
            return;
          }

          const phoneRetryPromptId = isSameAsCaller
            ? "sameCallerPhone"
            : "retryPhone";
          await speak(
            getPrompt(phoneRetryPromptId, currentLanguage),
            phoneRetryPromptId
          );
          return;
        }

        if (conversationState === CALL_STATES.WAITING_FOR_PHONE_CONFIRMATION) {
          const confirmed = bookingNlu.parseConfirmation(transcript);
          if (confirmed === true) {
            const result = await resolveOrRegisterBookingPatient({
              providerCallId: callId,
              phone: pendingPhoneCandidate,
              patientName: pendingPatientName,
              age: pendingPatientAge,
            });
            pendingPhoneCandidate = null;
            await onPatientVerified(
              result,
              result.registered
                ? "new_booking_patient_registered"
                : "alternate_name_and_phone_verified"
            );
            return;
          }

          const corrected = bookingNlu.applyPhoneDigitCorrection(
            pendingPhoneCandidate,
            transcript
          );
          if (corrected) {
            pendingPhoneCandidate = corrected;
            alternatePhone = corrected;
            await speak(
              `Thank you for correcting me. Is your number ${bookingNlu.formatDigitsForSpeech(corrected)}?`,
              "confirmCorrectedPhone"
            );
            return;
          }

          const fullNewPhone = extractIndianPhone(transcript);
          if (fullNewPhone) {
            pendingPhoneCandidate = fullNewPhone;
            alternatePhone = fullNewPhone;
            await speak(
              `Let me repeat your number: ${bookingNlu.formatDigitsForSpeech(fullNewPhone)}. Is that correct?`,
              "confirmPhoneDigits"
            );
            return;
          }

          pendingPhoneCandidate = null;
          alternatePhone = null;
          clearPhoneBuffer();
          transitionState(
            CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
            "phone_rejected_reask"
          );
          await speak(
            "I couldn't clearly understand the mobile number. Could you please say the 10 digits slowly, one by one?",
            "reaskPhoneSlowly"
          );
          return;
        }

        if (conversationState === CALL_STATES.WAITING_FOR_ALTERNATE_NAME) {
          if (wantsToProvideAnotherNumber(transcript)) {
            transitionState(
              CALL_STATES.WAITING_FOR_ALTERNATE_PHONE,
              "caller_requested_different_alternate_number"
            );
            await speak(getPrompt("askAlternateDigits", currentLanguage), "askAlternateDigits");
            return;
          }

          const rawCandidateName =
            utteranceIntent === UTTERANCE_INTENTS.CORRECTION
              ? extractCorrectionValue(transcript) || extractSpokenNameCandidate(transcript) || transcript
              : extractSpokenNameCandidate(transcript) || transcript;

          let candidateName = rawCandidateName;
          if (typeof candidateName === "string" && /[^\x00-\x7F]/.test(candidateName)) {
            const normCaller = await normalizeNameToEnglish(
              candidateName,
              currentUtteranceLanguage,
              { transliterateNameToEnglish }
            );
            if (normCaller.valid && normCaller.normalized) {
              candidateName = normCaller.normalized;
              logVoice("TEXT_NORMALIZATION", {
                originalLanguage: currentUtteranceLanguage,
                fieldType: "caller_verification_name",
                operation: normCaller.operation,
                source: normCaller.source,
                valid: true,
              });
            }
          }

          recognizedName = candidateName;
          const normKey = callSessionService.normalizePatientName(candidateName);

          if (normKey && comparedNameCandidates.has(normKey)) {
            await speakPrompt(
              "identityMismatchSameName",
              { name: recognizedName },
              "identityMismatchSameName"
            );
            return;
          }

          try {
            const result = await verifyWithOrigin(candidateName);

            nameUnderstandingStatus = "confirmed";
            identityVerified = true;
            verificationStatus = "verified";
            candidatePatientId = result.patientId;

            logVoice("NAME_VERIFICATION_MATCHED", {
              candidatePatientId: result.patientId,
              verificationMethod: result.verificationMethod,
              callerPhone: callSessionService.redactPhone(alternatePhone || session?.caller_phone),
              normalizedMatch: true,
            });
            await onPatientVerified(result, "alternate_name_verified");
            return;
          } catch (verifyError) {
            logVoice("existing_patient_verification_failed", {
              candidatePatientId: session?.patient_id || null,
              fuzzyMatch: Boolean(verifyError?.fuzzyMatch),
              error: verifyError.message,
            });
            logVoice("NAME_VERIFICATION_MISMATCH", {
              candidatePatientId: null,
              verificationMethod: "alternate_number_and_name",
              callerPhone: callSessionService.redactPhone(alternatePhone || session?.caller_phone),
              fuzzyMatch: Boolean(verifyError?.fuzzyMatch),
              clarificationState: verifyError?.fuzzyMatch
                ? CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION
                : CALL_STATES.WAITING_FOR_ALTERNATE_NAME,
              error: verifyError.message,
            });

            if (verifyError?.fuzzyMatch) {
              nameUnderstandingStatus = "uncertain";
              spellingOriginState = CALL_STATES.WAITING_FOR_ALTERNATE_NAME;
              spellingAttempts = 0;
              pendingSpelledName = null;
              transitionState(
                CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION,
                "alternate_name_stt_mismatch_clarify_spelling"
              );
              await speakPrompt("askSpellName", {}, "askSpellName");
              return;
            }

            nameUnderstandingStatus = "clear";
            if (normKey) comparedNameCandidates.add(normKey);
            verificationAttempts++;
            logVoice("verification_attempt_incremented", {
              seq: item.seq || null,
              prevState: CALL_STATES.WAITING_FOR_ALTERNATE_NAME,
              verificationStatus: session?.verification_status || "unknown",
              attempts: verificationAttempts,
              maxAttempts: MAX_VERIFICATION_ATTEMPTS,
            });
            if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
              logVoice("verification_recovery_requested", {
                seq: item.seq || null,
                prevState: CALL_STATES.WAITING_FOR_ALTERNATE_NAME,
                verificationStatus: session?.verification_status || "unknown",
              });
              await failVerification("max_identity_verification_attempts", "verificationFallback");
              return;
            }
            await speakPrompt(
              "identityMismatchAskRegisteredName",
              { name: recognizedName },
              "identityMismatchAskRegisteredName"
            );
            return;
          }
        }

        if (conversationState === CALL_STATES.WAITING_FOR_NEW_PATIENT_NAME) {
          const result = await registerAndVerifyCallerPatient({
            providerCallId: callId,
            patientName: transcript,
          });

          await onPatientVerified(
            result,
            "new_patient_registered",
            "registeredAndVerified"
          );
          return;
        }

        if (conversationState === CALL_STATES.VERIFIED) {
          await speak(getPrompt("verified", currentLanguage), "verified");
        }
      } catch (error) {
        verificationAttempts++;

        logVoice("verification_attempt_failed", {
          attempts: verificationAttempts,
          maxAttempts: MAX_VERIFICATION_ATTEMPTS,
          error: error.message,
        });

        if (verificationAttempts >= MAX_VERIFICATION_ATTEMPTS) {
          await failVerification(
            conversationState === CALL_STATES.CONFIRMING_SPELLED_NAME
              ? "name_ambiguous_fallback"
              : "max_verification_attempts",
            conversationState === CALL_STATES.CONFIRMING_SPELLED_NAME
              ? "verificationFallback"
              : null
          );
          return;
        }

        if (conversationState === CALL_STATES.CONFIRMING_SPELLED_NAME) {
          transitionState(
            CALL_STATES.WAITING_FOR_SPELLING_CLARIFICATION,
            "spelled_name_mismatch_retry"
          );
          await speakPrompt("askSpellName", {}, "askSpellName");
          return;
        }

        await speak(getPrompt("retry", currentLanguage), "retry");
      }
    }

    async function processNextTranscript() {
      if (
        !isPlivoOpen() ||
        isProcessingTurn ||
        conversationState === CALL_STATES.INITIALIZING ||
        conversationState === CALL_STATES.GREETING ||
        pendingTranscripts.length === 0
      ) {
        return;
      }

      isProcessingTurn = true;
      logVoice("lock_acquired");

      try {
        while (isPlivoOpen() && pendingTranscripts.length > 0) {
          if (
            conversationState === CALL_STATES.FAILED ||
            conversationState === CALL_STATES.COMPLETED
          ) {
            pendingTranscripts.length = 0;
            break;
          }

          const item = pendingTranscripts.shift();
          const capturedVadEndMs = item.vadSpeechEndAtMs || lastVadSpeechEndAtMs || null;
          lastVadSpeechEndAtMs = 0;
          activeTurnTiming = {
            seq: item.seq,
            vadSpeechEndAtMs: capturedVadEndMs,
            sttFinalAtMs: item.sttFinalAtMs || Date.now(),
            queuedAtMs: item.queuedAtMs || Date.now(),
            processingStartedAtMs: Date.now(),
            responseGeneratedAtMs: null,
            ttsRequestAtMs: null,
            firstTtsChunkAtMs: null,
            playbackStartedAtMs: null,
          };
          startTurnWaitTimers(activeTurnTiming.processingStartedAtMs);
          try {
            await handleTranscriptTurn(item);
          } finally {
            cancelTurnWaitTimers();
          }
        }
      } catch (error) {
        logVoice("transcript_processing_error", {
          error: error.message,
        });
      } finally {
        isProcessingTurn = false;
        logVoice("lock_released");
      }
    }

    function isDuplicateTranscript(text, message, capturedState, capturedStep) {
      const transcriptId = getSarvamTranscriptId(message);
      if (transcriptId) {
        if (seenTranscriptIds.has(transcriptId)) {
          return { duplicate: true, reason: "duplicate_id" };
        }
        if (seenTranscriptIds.size >= MAX_SEEN_TRANSCRIPT_IDS) {
          const oldestId = seenTranscriptIds.values().next().value;
          seenTranscriptIds.delete(oldestId);
        }
        seenTranscriptIds.add(transcriptId);
      }

      const normalizedText = normalizeTranscriptText(text);

      const lastQueued = pendingTranscripts[pendingTranscripts.length - 1];
      if (
        lastQueued &&
        lastQueued.normalizedText === normalizedText &&
        lastQueued.capturedState === capturedState &&
        lastQueued.capturedStep === capturedStep
      ) {
        return { duplicate: true, reason: "already_in_queue" };
      }

      if (lastAcceptedTranscript) {
        const elapsedMs = Date.now() - lastAcceptedTranscript.at;
        const sameText = lastAcceptedTranscript.text === normalizedText;
        const sameContext =
          lastAcceptedTranscript.state === capturedState &&
          lastAcceptedTranscript.step === capturedStep;
        const sameTurnOrRecent =
          isProcessingTurn ||
          elapsedMs < DUPLICATE_TRANSCRIPT_WINDOW_MS;

        if (sameText && sameContext && sameTurnOrRecent) {
          return { duplicate: true, reason: "same_state_window" };
        }
      }

      return { duplicate: false, reason: null };
    }

    function queueTranscript(item) {
      if (!isPlivoOpen()) return;

      if (
        isCallEnding ||
        conversationState === CALL_STATES.ENDING ||
        conversationState === CALL_STATES.FAILED ||
        conversationState === CALL_STATES.COMPLETED
      ) {
        return;
      }

      const capturedState = conversationState;
      const capturedStep = rescheduleState?.step || cancelState?.step || null;

      if (
        isWeakFillerOrNoiseTranscript(item.text) &&
        (isAiSpeaking || isProcessingTurn || pendingTranscripts.length > 0)
      ) {
        logVoice("weak_transcript_ignored", {
          sttEvent: item.eventType,
          length: String(item.text || "").trim().length,
          capturedState,
          capturedStep,
        });
        return;
      }

      const dupCheck = isDuplicateTranscript(
        item.text,
        item.languageMessage,
        capturedState,
        capturedStep
      );

      if (dupCheck.duplicate) {
        logVoice("duplicate_transcript_ignored", {
          sttEvent: item.eventType,
          transcript: item.text,
          duplicateReason: dupCheck.reason,
          capturedState,
          capturedStep,
        });
        return;
      }

      if (pendingTranscripts.length >= MAX_PENDING_TRANSCRIPTS) {
        logVoice("transcript_queue_full_dropped", {
          sttEvent: item.eventType,
          transcript: item.text,
        });
        return;
      }

      const seq = ++transcriptSeq;
      latestTranscriptSeq = seq;
      const normalizedText = normalizeTranscriptText(item.text);
      lastAcceptedTranscript = {
        text: normalizedText,
        at: Date.now(),
        state: capturedState,
        step: capturedStep,
      };

      const queuedAtMs = Date.now();
      pendingTranscripts.push({
        ...item,
        seq,
        capturedState,
        capturedStep,
        normalizedText,
        queuedAtMs,
        sttFinalAtMs: item.sttFinalAtMs || queuedAtMs,
        vadSpeechEndAtMs: lastVadSpeechEndAtMs || null,
      });

      logVoice("transcript_queued", {
        seq,
        sttEvent: item.eventType,
        transcript: item.text,
        capturedState,
        capturedStep,
      });

      processNextTranscript();
    }

    // ------------------------------------------
    // Sarvam realtime speech-to-text connection
    // ------------------------------------------

    const sarvamWs = createSarvamSttWs();

    function sendAudioToSarvam(audio) {
      if (!isPlivoOpen()) return;

      if (sarvamWs.readyState === WebSocket.OPEN) {
        sarvamWs.send(
          JSON.stringify({
            event: "audio_input",
            audio,
          })
        );
        return;
      }

      if (pendingAudio.length < MAX_PENDING_AUDIO) {
        pendingAudio.push(audio);
      }
    }

    sarvamWs.on("open", () => {
      logVoice("sarvam_stt_connected");

      while (
        pendingAudio.length > 0 &&
        sarvamWs.readyState === WebSocket.OPEN &&
        isPlivoOpen()
      ) {
        sendAudioToSarvam(pendingAudio.shift());
      }
    });

    sarvamWs.on("message", (raw) => {
      try {
        const message = JSON.parse(raw.toString());

        const isSpeechStart =
          message.event === "speech_start" ||
          (message.type === "events" && message.data?.signal_type === "START_SPEECH");
        const isInterimSpeech =
          (message.event === "transcript.interim" && typeof message.text === "string" && message.text.trim()) ||
          (message.type === "data" && message.data?.is_final === false && typeof message.data?.transcript === "string" && message.data.transcript.trim());

        if (isInterimSpeech) {
          audioProcessor.markSpeechProcessing();
          clearEmptyTranscriptTimer();
          clearSilenceTimeoutTimer();
          const interimText = message.event === "transcript.interim" ? message.text : message.data?.transcript;
          logVoice("stt_partial_transcript", {
            sttEvent: message.event || message.type,
            length: interimText.trim().length,
            vadState: audioProcessor.getDiagnostics().vadState,
          });
        }

        if (isAiSpeaking && (isSpeechStart || isInterimSpeech)) {
          const vadDiag = audioProcessor.getDiagnostics();
          const confirmationProtected = isProtectedPlaybackActive() && !lastQuestionRecord?.fullyPlayed;
          const interimTextForCheck = isInterimSpeech
            ? String(message.event === "transcript.interim" ? message.text : message.data?.transcript).trim()
            : "";
          const isMeaningfulInterim =
            Boolean(interimTextForCheck) && !isWeakFillerOrNoiseTranscript(interimTextForCheck);

          if (confirmationProtected && !isMeaningfulInterim) {
            logVoice("false_barge_in_suppressed", {
              source: isInterimSpeech ? "sarvam_stt_interim" : "sarvam_speech_start",
              reason: "confirmation_protected_or_weak_acknowledgement",
              playbackGenerationId,
            });
            logVoice("barge_in_suppressed_confirmation_protected", {
              source: isInterimSpeech ? "sarvam_stt_interim" : "sarvam_speech_start",
              state: conversationState,
              playbackGenerationId,
            });
          } else {
            const hasLocalSpeechConfirmation =
              vadDiag.totalFrames === 0 ||
              vadDiag.vadState === VAD_STATES.SPEECH_DETECTED ||
              vadDiag.vadState === VAD_STATES.SPEECH_PROCESSING ||
              (vadDiag.lastSpeechAtMs > 0 && Date.now() - vadDiag.lastSpeechAtMs <= 450);

            if (isSpeechStart && !isInterimSpeech && !hasLocalSpeechConfirmation) {
              logVoice("barge_in_suppressed_noise", {
                source: "sarvam_speech_start",
                vadState: vadDiag.vadState,
                noiseFloorRms: vadDiag.noiseFloorRms,
                lastConfidence: vadDiag.lastConfidence,
                playbackGenerationId,
              });
            } else {
              logVoice("caller_speech_started_during_tts", {
                sttEvent: message.event || message.type,
                playbackGenerationId,
                vadConfidence: vadDiag.lastConfidence,
              });
              logVoice("genuine_barge_in_detected", {
                source: isInterimSpeech ? "sarvam_stt_interim" : "sarvam_stt_speech_start",
                playbackGenerationId,
              });
              logVoice("barge_in_detected", {
                source: isInterimSpeech ? "sarvam_stt_interim" : "sarvam_stt_speech_start",
                reason: isInterimSpeech ? "interim_transcript_received" : "speech_start_confirmed",
                playbackGenerationId,
              });
              interruptPlayback("stt_speech_detected");
            }
          }
        }

        const isLegacyFinal = message.event === "transcript.final";
        const isSarvamDataFinal =
          message.type === "data" &&
          message.data &&
          message.data.is_final !== false &&
          typeof message.data.transcript === "string";

        if (isLegacyFinal || isSarvamDataFinal) {
          const eventType = isLegacyFinal ? message.event : "sarvam.data.final";
          const rawText = isLegacyFinal
            ? message.text
            : message.data.transcript;
          const text = typeof rawText === "string" ? rawText.trim() : "";

          if (!text) {
            logVoice("empty_final_transcript_ignored", {
              sttEvent: eventType,
            });
            if (isWaitingState() && !isAiSpeaking && !isProcessingTurn && !isCallEnding) {
              logVoice("empty_transcript_after_speech", {
                state: conversationState,
                source: eventType,
              });
              speakDidntCatchAndRepeat().catch(() => { });
            }
            return;
          }

          if (
            isPlayingWaitPhrase &&
            lastWaitPhraseNormalized &&
            normalizeTranscriptText(text) === lastWaitPhraseNormalized
          ) {
            logVoice("wait_phrase_echo_ignored", {
              sttEvent: eventType,
              transcriptLength: text.length,
            });
            return;
          }

          const sttFinalAtMs = Date.now();
          lastUsableTranscriptAtMs = sttFinalAtMs;
          clearEmptyTranscriptTimer();
          clearCutoffRecoveryTimer();
          clearSilenceTimeoutTimer();
          silenceRepromptCount = 0;
          if (isAiSpeaking) {
            const vadDiag = audioProcessor.getDiagnostics();
            const isWeak = isWeakFillerOrNoiseTranscript(text);
            const confirmationProtected = isProtectedPlaybackActive() && !lastQuestionRecord?.fullyPlayed;
            if (confirmationProtected && isWeak) {
              logVoice("false_barge_in_suppressed", {
                source: "sarvam_final_during_tts",
                reason: "weak_acknowledgement_during_confirmation",
                playbackGenerationId,
              });
              logVoice("barge_in_suppressed_confirmation_protected", {
                source: "sarvam_final_during_tts",
                state: conversationState,
                playbackGenerationId,
              });
              return;
            }
            const hasLocalSpeechEvidence =
              vadDiag.totalFrames === 0 ||
              vadDiag.vadState === VAD_STATES.SPEECH_DETECTED ||
              vadDiag.vadState === VAD_STATES.SPEECH_PROCESSING ||
              (vadDiag.lastSpeechAtMs > 0 && sttFinalAtMs - vadDiag.lastSpeechAtMs <= 800);

            if (isWeak || !hasLocalSpeechEvidence) {
              logVoice("barge_in_rejected", {
                source: "sarvam_final_during_tts",
                reason: isWeak ? "weak_or_filler_transcript" : "no_local_vad_speech_evidence",
                transcriptLength: text.length,
                vadState: vadDiag.vadState,
                lastConfidence: vadDiag.lastConfidence,
                playbackGenerationId,
              });
              if (vadDiag.totalFrames > 0) {
                return;
              }
            } else {
              logVoice("transcript_received_during_tts", {
                sttEvent: eventType,
                playbackGenerationId,
                transcriptLength: text.length,
              });
              logVoice("genuine_barge_in_detected", {
                source: "sarvam_final_during_tts",
                playbackGenerationId,
              });
              logVoice("barge_in_detected", {
                source: "sarvam_final_during_tts",
                reason: "confirmed_caller_speech_during_tts",
                playbackGenerationId,
              });
              interruptPlayback("stt_final_during_tts");
            }
          }

          const dataPayload = isSarvamDataFinal ? message.data : {};
          const languageMessage = {
            ...message,
            ...dataPayload,
            language:
              message.language ??
              message.language_code ??
              dataPayload.language_code ??
              dataPayload.language ??
              null,
            language_confidence:
              message.language_confidence ??
              message.language_probability ??
              dataPayload.language_probability ??
              dataPayload.language_confidence ??
              null,
          };

          logVoice("stt_final_transcript", {
            sttEvent: eventType,
            length: text.length,
            vadState: audioProcessor.getDiagnostics().vadState,
          });
          audioProcessor.resetUtteranceState();

          queueTranscript({
            text,
            eventType,
            languageMessage,
            sttFinalAtMs,
          });

          return;
        }

        if (message.event === "error" || message.type === "error") {
          logVoice("sarvam_stt_error", {
            sttEvent: message.event || message.type,
            error: JSON.stringify(message),
          });
        }
      } catch (error) {
        logVoice("stt_message_parse_error", {
          error: error.message,
        });
      }
    });

    sarvamWs.on("error", (error) => {
      logVoice("sarvam_stt_socket_error", {
        error: error.message,
      });
    });

    sarvamWs.on("close", (code, reason) => {
      logVoice("sarvam_stt_disconnected", {
        code,
        reason: reason?.toString() || "",
      });
    });

    // ------------------------------------------
    // Plivo stream events
    // ------------------------------------------

    plivoWs.on("message", (raw) => {
      let message;

      try {
        message = JSON.parse(raw.toString());
      } catch {
        logVoice("invalid_plivo_message");
        return;
      }

      if (message.event === "start") {
        if (hasStarted) {
          logVoice("duplicate_plivo_start_ignored");
          return;
        }

        hasStarted = true;
        callId = message.start?.callId;
        streamId = message.start?.streamId;

        logVoice("plivo_stream_started", {
          elapsedSinceSocketConnectMs: Date.now() - callStartedAt,
        });

        initializeCallSession().catch((error) => {
          logVoice("call_session_init_failed", {
            error: error.message,
          });

          transitionState(CALL_STATES.FAILED, "session_init_failed");
          cleanup();

          if (plivoWs.readyState === WebSocket.OPEN) {
            plivoWs.close(1008, "Invalid call session");
          }
        });

        return;
      }

      if (message.event === "media") {
        if (message.media?.payload) {
          lastAudioFrameAtMs = Date.now();
          const frame = audioProcessor.processFrame(message.media.payload, {
            isAiSpeaking,
          });

          if (frame) {
            if (frame.totalFrames % 100 === 1) {
              logVoice("audio_frame_diagnostics", {
                totalFrames: frame.totalFrames,
                rawRms: frame.rawRms,
                filteredRms: frame.filteredRms,
                noiseFloorRms: frame.noiseFloorRms,
                speechStartThreshold: frame.speechStartThreshold,
                speechEndThreshold: frame.speechEndThreshold,
                snr: frame.snr,
                gain: frame.gain,
                confidence: frame.confidence,
                vadState: frame.vadState,
              });
            }

            if (frame.transition === "speech_start") {
              clearSilenceTimeoutTimer();
              clearEmptyTranscriptTimer();
              logVoice("vad_speech_start", {
                vadState: frame.vadState,
                confidence: frame.confidence,
                rawRms: frame.rawRms,
                filteredRms: frame.filteredRms,
                noiseFloorRms: frame.noiseFloorRms,
                speechStartThreshold: frame.speechStartThreshold,
                snr: frame.snr,
                zcr: frame.zcr,
              });
            } else if (frame.transition === "speech_end") {
              lastVadSpeechEndAtMs = lastAudioFrameAtMs;
              logVoice("vad_speech_end", {
                vadState: frame.vadState,
                noiseFloorRms: frame.noiseFloorRms,
                speechEndThreshold: frame.speechEndThreshold,
                speechDurationMs: frame.speechDurationMs,
                reason: "silence_window_elapsed",
              });
              scheduleEmptyTranscriptCheck(frame.speechDurationMs);
            }

            if (isAiSpeaking && frame.vadState === VAD_STATES.SPEECH_DETECTED && frame.isSpeechFrame) {
              if (isProtectedPlaybackActive() && !lastQuestionRecord?.fullyPlayed) {
                logVoice("false_barge_in_suppressed", {
                  source: "adaptive_vad",
                  reason: "confirmation_or_closing_protected",
                  playbackGenerationId,
                });
                logVoice("barge_in_suppressed_confirmation_protected", {
                  source: "adaptive_vad",
                  state: conversationState,
                  confidence: frame.confidence,
                  playbackGenerationId,
                });
              } else {
                logVoice("caller_speech_started_during_tts", {
                  source: "adaptive_vad",
                  rawRms: frame.rawRms,
                  filteredRms: frame.filteredRms,
                  noiseFloorRms: frame.noiseFloorRms,
                  confidence: frame.confidence,
                  snr: frame.snr,
                  playbackGenerationId,
                });
                logVoice("genuine_barge_in_detected", {
                  source: "adaptive_vad",
                  playbackGenerationId,
                });
                logVoice("barge_in_detected", {
                  source: "adaptive_vad",
                  reason: "sustained_caller_speech_above_noise_floor",
                  confidence: frame.confidence,
                  playbackGenerationId,
                });
                interruptPlayback("vad_speech");
              }
            }

            sendAudioToSarvam(frame.processedBase64);
          } else {
            sendAudioToSarvam(message.media.payload);
          }
        }

        return;
      }

      if (message.event === "playedStream") {
        const checkpointName = message.name;
        const entry = pendingCheckpoints.get(checkpointName);

        if (entry) {
          clearTimeout(entry.timer);
          pendingCheckpoints.delete(checkpointName);
          logVoice("playback_checkpoint_reached", {
            checkpoint: checkpointName,
          });
          entry.resolve(true);
        }

        return;
      }

      if (message.event === "stop") {
        logVoice("plivo_stream_stopped");
        cleanup();
      }
    });

    plivoWs.on("close", (code, reason) => {
      logVoice("plivo_socket_closed", {
        code,
        reason: reason?.toString() || "",
      });

      cleanup();
    });

    plivoWs.on("error", (error) => {
      logVoice("plivo_socket_error", {
        error: error.message,
      });
    });
  });

  console.log("[VOICE] Plivo stream endpoint ready: /api/voice/stream");

  return wss;
}

attachPlivoWebSocket.CALL_STATES = CALL_STATES;
attachPlivoWebSocket.WAITING_STATES = WAITING_STATES;
attachPlivoWebSocket.CONFIRMATION_STATES = CONFIRMATION_STATES;
attachPlivoWebSocket.STATE_SAFETY_POLICY = STATE_SAFETY_POLICY;
attachPlivoWebSocket.getTimeBasedGreeting = bookingNlu.getTimeBasedGreeting;
attachPlivoWebSocket.extractPhoneDigits = extractPhoneDigits;
attachPlivoWebSocket.extractIndianPhone = extractIndianPhone;
attachPlivoWebSocket.matchIndianPhoneDigits = matchIndianPhoneDigits;
attachPlivoWebSocket.mergePhoneDigitChunk = mergePhoneDigitChunk;
attachPlivoWebSocket.normalizePhoneTranscript = normalizePhoneTranscript;
attachPlivoWebSocket.defaultHangupPlivoCall = defaultHangupPlivoCall;

module.exports = attachPlivoWebSocket;
