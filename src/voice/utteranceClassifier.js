const UTTERANCE_INTENTS = Object.freeze({
  REPEAT_REQUEST: "REPEAT_REQUEST",
  SPEAK_SLOWLY_REQUEST: "SPEAK_SLOWLY_REQUEST",
  CLARIFICATION_REQUEST: "CLARIFICATION_REQUEST",
  AFFIRMATION: "AFFIRMATION",
  NEGATION: "NEGATION",
  CORRECTION: "CORRECTION",
  SPELLED_NAME_INPUT: "SPELLED_NAME_INPUT",
  NAME_INPUT: "NAME_INPUT",
  AGE_INPUT: "AGE_INPUT",
  PHONE_NUMBER_INPUT: "PHONE_NUMBER_INPUT",
  DATE_SELECTION: "DATE_SELECTION",
  TIME_SELECTION: "TIME_SELECTION",
  DOCTOR_INFORMATION_REQUEST: "DOCTOR_INFORMATION_REQUEST",
  AVAILABILITY_REQUEST: "AVAILABILITY_REQUEST",
  BOOKING_REQUEST: "BOOKING_REQUEST",
  RESCHEDULE_REQUEST: "RESCHEDULE_REQUEST",
  CANCELLATION_REQUEST: "CANCELLATION_REQUEST",
  GENERAL_CLINIC_ENQUIRY: "GENERAL_CLINIC_ENQUIRY",
  WORKFLOW_CANCEL_REQUEST: "WORKFLOW_CANCEL_REQUEST",
  UNKNOWN: "UNKNOWN",
});

function isRepeatRequest(text) {
  const norm = String(text || "").trim().toLowerCase();
  if (!norm) return false;
  return (
    /\b(repeat|say\s+(?:that|it)\s+again|come\s+again|pardon|once\s+more|tell\s+me\s+again)\b/.test(norm) ||
    /(दोबारा बोल|फिर से बोल|पुन्हा सांगा|परत सांगा)/.test(norm)
  );
}

function isSpeakSlowlyRequest(text) {
  const norm = String(text || "").trim().toLowerCase();
  if (!norm) return false;
  return (
    /\b(speak\s+(?:more\s+)?slowly|say\s+(?:it|that)\s+slowly|slow\s+down|slower|too\s+fast)\b/.test(norm) ||
    /(धीरे बोल|हळू बोला|सावकाश सांगा)/.test(norm)
  );
}

function isClarificationRequest(text) {
  const norm = String(text || "").trim().toLowerCase();
  if (!norm) return false;
  return (
    /\b(what\s+do\s+you\s+mean|i\s+(?:didn'?t|did\s+not|don'?t)\s+understand|not\s+clear|clarify|explain)\b/.test(norm) ||
    /(समझ नहीं आया|क्या मतलब|समजले नाही|म्हणजे काय)/.test(norm)
  );
}

function isWorkflowCancelRequest(text) {
  const norm = String(text || "").trim().toLowerCase();
  if (!norm) return false;
  // Distinguish "cancel my appointment" from "cancel this conversation / never mind"
  if (/\b(appointment|booking|slot)\b/.test(norm)) return false;
  return /\b(never\s*mind|cancel\s+this\s+(?:call|conversation|process)|stop\s+this|forget\s+it|hang\s+up)\b/.test(norm);
}

function isSpelledSequence(text) {
  const norm = String(text || "").trim();
  if (!norm || isRepeatRequest(norm) || isSpeakSlowlyRequest(norm) || isClarificationRequest(norm)) {
    return false;
  }
  // Never classify time expressions like "Ten A M" or "10 AM" as spelled names
  if (/\b(a\.?\s*m\.?|p\.?\s*m\.?|o'?clock)\b/i.test(norm) || /\d/.test(norm)) {
    return false;
  }
  const tokens = norm.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return false;
  const alphabetRe =
    /^(?:[a-zA-Z]|ay|bee|see|sea|dee|ee|ef|eff|gee|jee|aitch|eye|jay|kay|el|ell|em|en|oh|pee|pea|cue|queue|are|ar|ess|es|tee|tea|you|vee|doubleyou|ex|why|zed|zee|space)$/i;
  const singleOrAlphabetCount = tokens.filter((t) => alphabetRe.test(t)).length;
  // Avoid misclassifying normal sentences containing "I" and "a" (e.g., "I want to book a new appointment")
  return singleOrAlphabetCount >= 2 && singleOrAlphabetCount / tokens.length >= 0.6;
}

function normalizeUtteranceForIntent(text) {
  return String(text || "")
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isAffirmationUtterance(text) {
  const clean = normalizeUtteranceForIntent(text);
  if (!clean) return false;
  // Do not match if it also contains explicit negation
  if (isNegationUtterance(clean)) return false;

  return (
    /^(yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|correct|right|yes that'?s correct|yes that is correct|that'?s correct|that is correct|that'?s right|that is right|yes it is)$/i.test(
      clean
    ) ||
    /^(हाँ|हां|जी|जी हाँ|जी हां|बिल्कुल सही|सही है|हो|होय|बरोबर|नक्की|एकदम बरोबर)$/u.test(
      clean
    )
  );
}

function isNegationUtterance(text) {
  const clean = normalizeUtteranceForIntent(text);
  if (!clean) return false;
  return (
    /^(no|nope|nah|wrong|incorrect|not correct|no that'?s wrong|no that is wrong|that'?s wrong|that is wrong|that'?s not my name|that is not my name|not my name|no it is not)$/i.test(
      clean
    ) ||
    /^(नहीं|नाही|नको|गलत है|सही नहीं है|चुकीचे आहे)$/u.test(clean)
  );
}

function extractCorrectionValue(transcript) {
  const text = String(transcript || "").normalize("NFC").trim();
  if (!text) return "";

  const m =
    text.match(/(?:my\s+name\s+is|it\s+is|it's|i\s+said|i\s+meant|change\s+it\s+to)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s.-]{1,80}?)(?:\s*,?\s*not\s+.*|$)/i) ||
    text.match(/^(?:no|nope|sorry|actually)[,\s]+(?:it\s+is|it's|my\s+name\s+is)?\s*([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s.-]{1,80}?)(?:\s*,?\s*not\s+.*|$)/i);

  if (m && m[1]) {
    return m[1].replace(/[.,!?]+$/g, "").trim();
  }
  return "";
}

function classifyUtterance(transcript, context = {}) {
  const text = String(transcript || "").trim();
  if (!text) return UTTERANCE_INTENTS.UNKNOWN;

  const norm = normalizeUtteranceForIntent(text);

  if (isSpeakSlowlyRequest(norm)) {
    return UTTERANCE_INTENTS.SPEAK_SLOWLY_REQUEST;
  }
  if (isRepeatRequest(norm)) {
    return UTTERANCE_INTENTS.REPEAT_REQUEST;
  }
  if (isClarificationRequest(norm)) {
    return UTTERANCE_INTENTS.CLARIFICATION_REQUEST;
  }
  if (isWorkflowCancelRequest(norm)) {
    return UTTERANCE_INTENTS.WORKFLOW_CANCEL_REQUEST;
  }

  // Questions about doctors/timings/clinic can occur mid-workflow
  if (
    /\b(which\s+doctor|who\s+is\s+the\s+doctor|doctor'?s?\s+name|doctors?\s+available|doctor'?s?\s+timings)\b/.test(norm) ||
    /(कोणते डॉक्टर|कौन से डॉक्टर)/.test(norm)
  ) {
    return UTTERANCE_INTENTS.DOCTOR_INFORMATION_REQUEST;
  }
  if (
    /\b(clinic\s+timings|opening\s+hours|where\s+is\s+(?:your|the)\s+clinic|clinic\s+located|address|treatments?|consultation\s+fee|fees?|do\s+you\s+treat|medical\s+reports?|another\s+person|someone\s+else)\b/.test(norm)
  ) {
    return UTTERANCE_INTENTS.GENERAL_CLINIC_ENQUIRY;
  }
  if (/\b(available\s+slots|available\s+timings|doctor'?s?\s+availability)\b/.test(norm)) {
    return UTTERANCE_INTENTS.AVAILABILITY_REQUEST;
  }

  if (
    /\b(actually|instead)\b.*\b(cancel|remove|drop)\b.*\b(appointment|booking)\b/.test(norm)
  ) {
    return UTTERANCE_INTENTS.CANCELLATION_REQUEST;
  }
  if (
    /\b(actually|instead)\b.*\b(reschedule|change|move|shift)\b.*\b(appointment|date|time)\b/.test(norm)
  ) {
    return UTTERANCE_INTENTS.RESCHEDULE_REQUEST;
  }

  if (
    /\b(that'?s\s+not\s+what\s+i\s+said|not\s+what\s+i\s+said)\b/.test(norm) ||
    (/\b(sorry|actually|instead|correction|i\s+meant|change\s+it\s+to|not\s+[a-z]+)\b/.test(norm) &&
      !/\b(book|reschedule|cancel)\b/.test(norm)) ||
    /^(?:no|nope)[,\s]+(?:my\s+name\s+is|it\s+is|it'?s|i\s+said)\b/.test(norm)
  ) {
    return UTTERANCE_INTENTS.CORRECTION;
  }

  if (isAffirmationUtterance(norm)) {
    return UTTERANCE_INTENTS.AFFIRMATION;
  }
  if (isNegationUtterance(norm)) {
    return UTTERANCE_INTENTS.NEGATION;
  }

  if (isSpelledSequence(text)) {
    return UTTERANCE_INTENTS.SPELLED_NAME_INPUT;
  }

  if (context.nlu?.intent === "reschedule_appointment") {
    return UTTERANCE_INTENTS.RESCHEDULE_REQUEST;
  }
  if (context.nlu?.intent === "cancel_appointment") {
    return UTTERANCE_INTENTS.CANCELLATION_REQUEST;
  }
  if (context.nlu?.intent === "book_appointment") {
    return UTTERANCE_INTENTS.BOOKING_REQUEST;
  }

  return UTTERANCE_INTENTS.UNKNOWN;
}

function detectPhoneSelectionIntent(text) {
  const norm = normalizeUtteranceForIntent(text);
  if (!norm) return "UNKNOWN";

  const hasNewCue =
    /\b(new|another|different|other|second|2nd|2ra|dusra|dusre|dusrya|dusri|doosra|doosre|doosri|vegla|veglya|alag|navin|naya|naye|anya)\b/.test(
      norm
    ) ||
    /(नया|नये|दूसरा|दूसरे|दूसरी|अलग|नवीन|दुसरा|दुसऱ्या|दुसर्या|दुसरी|वेगळा|वेगळ्या|वेगळया|अन्य|2रा|२रा|2री|२री)/u.test(
      norm
    );

  const hasIncomingCue =
    /\b(existing|current|this\s+number|calling\s+number|same\s+number|use\s+this|my\s+current|from\s+this|with\s+this|yes|yeah|yep|sure|ok|okay)\b/.test(
      norm
    ) ||
    /(उसी\s+से|उसी\s+नंबर|उस\s+नंबर|वही\s+नंबर|वही\s+वाला|इसी\s+नंबर|इस\s+नंबर|इसी\s+मोबाइल|यही\s+नंबर|यही\s+वाला|जो\s+नंबर|अभी\s+वाला|मौजूदा\s+नंबर|याच\s+नंबर|ह्याच\s+नंबर|याच\s+मोबाईल|तोच\s+नंबर|हाच\s+नंबर|या\s+नंबरवरून|सध्याचा\s+नंबर|वापरा|हाँ|हां|जी|हो|होय)/.test(
      norm
    );

  if (hasIncomingCue && !hasNewCue) {
    return "USE_INCOMING_CALLER_NUMBER";
  }

  if (hasNewCue) {
    return "USE_ALTERNATE_PHONE_NUMBER";
  }

  return "UNKNOWN";
}

module.exports = {
  UTTERANCE_INTENTS,
  classifyUtterance,
  detectPhoneSelectionIntent,
  extractCorrectionValue,
  normalizeUtteranceForIntent,
  isAffirmationUtterance,
  isNegationUtterance,
  isRepeatRequest,
  isSpeakSlowlyRequest,
  isClarificationRequest,
  isWorkflowCancelRequest,
  isSpelledSequence,
};
