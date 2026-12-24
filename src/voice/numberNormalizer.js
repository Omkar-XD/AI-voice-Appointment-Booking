const {
  normalizeLanguageCode,
  isLanguagePipelineSupported,
} = require("../config/languages");

const ENGLISH_UNITS = {
  zero: 0, oh: 0,
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

const ROMANIZED_NUMBER_WORDS = {
  shunya: 0, ek: 1, do: 2, don: 2, teen: 3, char: 4, chaar: 4,
  paanch: 5, pach: 5, paach: 5, chhah: 6, che: 6, saha: 6,
  saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, nav: 9, naau: 9,
  das: 10, daha: 10, gyarah: 11, akara: 11, barah: 12, bara: 12,
  pandrah: 15, pandhara: 15, atharah: 18, athra: 18,
  bees: 20, vees: 20, ikkees: 21, bais: 22, baais: 22, baavis: 22,
  pachis: 25, pacchis: 25, panchvis: 25, tees: 30, chalis: 40,
  pachas: 50, pannas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
  navvad: 90, sau: 100, shambhar: 100,
};

const ENGLISH_TENS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const HINDI_MARATHI_NUMBERS = {
  // Zero / Hundred
  "शून्य": 0, "सौ": 100, "शंभर": 100,
  // 1-10
  "एक": 1, "दो": 2, "दोन": 2, "तीन": 3, "चार": 4,
  "पांच": 5, "पाँच": 5, "पाच": 5, "छह": 6, "छः": 6, "सहा": 6,
  "सात": 7, "आठ": 8, "नौ": 9, "नऊ": 9, "दस": 10, "दहा": 10,
  // 11-20
  "ग्यारह": 11, "अकरा": 11, "बारह": 12, "बारा": 12,
  "तेरह": 13, "तेरा": 13, "चौदह": 14, "चौदा": 14,
  "पंद्रह": 15, "पन्द्रह": 15, "पंधरा": 15,
  "सोलह": 16, "सोळा": 16, "सत्रह": 17, "सतरा": 17,
  "अठारह": 18, "अट्ठारह": 18, "अठरा": 18,
  "उन्नीस": 19, "एकोणीस": 19, "बीस": 20, "वीस": 20,
  // 21-30
  "इक्कीस": 21, "एकवीस": 21, "बाईस": 22, "बाइस": 22, "बावीस": 22,
  "तेईस": 23, "तेवीस": 23, "चौबीस": 24, "चोवीस": 24,
  "पच्चीस": 25, "पंचवीस": 25, "छब्बीस": 26, "सव्वीस": 26,
  "सत्ताईस": 27, "सत्तावीस": 27, "अट्ठाईस": 28, "अठ्ठावीस": 28,
  "उनतीस": 29, "एकोणतीस": 29, "तीस": 30,
  // 31-40
  "इकतीस": 31, "एकतीस": 31, "बत्तीस": 32, "तैंतीस": 33, "तेहतीस": 33,
  "चौंतीस": 34, "चौतीस": 34, "पैंतीस": 35, "पस्तीस": 35,
  "छत्तीस": 36, "सैंतीस": 37, "सदतीस": 37, "अड़तीस": 38, "अडतीस": 38,
  "उनतालीस": 39, "एकोणचाळीस": 39, "चालीस": 40, "चाळीस": 40,
  // 41-50
  "इकतालीस": 41, "एक्केचाळीस": 41, "बयालीस": 42, "बेचाळीस": 42,
  "तैंतालीस": 43, "त्रेचाळीस": 43, "चवालीस": 44, "चव्वेचाळीस": 44,
  "पैंतालीस": 45, "पंचेचाळीस": 45, "छियालीस": 46, "सेहेचाळीस": 46,
  "सैंतालीस": 47, "सत्तेचाळीस": 47, "अड़तालीस": 48, "अठ्ठेचाळीस": 48,
  "उनचास": 49, "एकोणपन्नास": 49, "पचास": 50, "पन्नास": 50,
  // 51-60
  "इक्यावन": 51, "एक्कावन्न": 51, "बावन": 52, "बावन्न": 52,
  "तिरेपन": 53, "त्रेपन्न": 53, "चौवन": 54, "चोपन्न": 54,
  "पचपन": 55, "पंचावन्न": 55, "छप्पन": 56, "छप्पन्न": 56,
  "सत्तावन": 57, "सत्तावन्न": 57, "अट्ठावन": 58, "अठ्ठावन्न": 58,
  "उनसठ": 59, "एकोणसाठ": 59, "साठ": 60,
  // 61-70
  "इकसठ": 61, "एकसष्ठ": 61, "बासठ": 62, "बासष्ठ": 62,
  "तिरसठ": 63, "त्रेसष्ठ": 63, "चौंसठ": 64, "चौसष्ठ": 64,
  "पैंसठ": 65, "पासष्ठ": 65, "छियासठ": 66, "सहासष्ठ": 66,
  "सड़सठ": 67, "सदुसष्ठ": 67, "अड़सठ": 68, "अडुसष्ठ": 68,
  "उनहत्तर": 69, "एकोणसत्तर": 69, "सत्तर": 70,
  // 71-80
  "इकहत्तर": 71, "एक्काहत्तर": 71, "बहत्तर": 72, "बाहत्तर": 72,
  "तिहत्तर": 73, "त्र्याहत्तर": 73, "चौहत्तर": 74, "चौऱ्याहत्तर": 74,
  "पचहत्तर": 75, "पंच्याहत्तर": 75, "छिहत्तर": 76, "शहात्तर": 76,
  "सतहत्तर": 77, "सत्याहत्तर": 77, "अठहत्तर": 78, "अठ्ठ्याहत्तर": 78,
  "उनासी": 79, "एकोणऐंशी": 79, "अस्सी": 80, "ऐंशी": 80,
  // 81-90
  "इक्यासी": 81, "एक्याऐंशी": 81, "बयासी": 82, "ब्याऐंशी": 82,
  "तिरासी": 83, "त्र्याऐंशी": 83, "चौरासी": 84, "चौऱ्याऐंशी": 84,
  "पचासी": 85, "पंच्याऐंशी": 85, "छियासी": 86, "शहाऐंशी": 86,
  "सत्तासी": 87, "सत्त्याऐंशी": 87, "अट्ठासी": 88, "अठ्ठ्याऐंशी": 88,
  "नवासी": 89, "एकोणनव्वद": 89, "नब्बे": 90, "नव्वद": 90,
  // 91-99
  "इक्यानबे": 91, "एक्याण्णव": 91, "बानबे": 92, "ब्याण्णव": 92,
  "तिरानबे": 93, "त्र्याण्णव": 93, "चौरानबे": 94, "चौऱ्याण्णव": 94,
  "पचानबे": 95, "पंच्याण्णव": 95, "छियानबे": 96, "शहाण्णव": 96,
  "सत्तानबे": 97, "सत्त्याण्णव": 97, "अट्ठानबे": 98, "अठ्ठ्याण्णव": 98,
  "निन्यानबे": 99, "नव्व्याण्णव": 99,
};

const NUMBER_NEUTRAL_LATIN_WORDS = new Set([
  ...Object.keys(ENGLISH_UNITS),
  ...Object.keys(ENGLISH_TENS),
  ...Object.keys(ROMANIZED_NUMBER_WORDS),
  "hundred", "thousand", "lakh", "crore", "double", "triple", "and",
]);

const HINDI_MARATHI_NUMBER_SET = new Set(Object.keys(HINDI_MARATHI_NUMBERS));

function convertDevanagariDigits(text) {
  return String(text || "").replace(/[\u0966-\u096F]/g, (ch) =>
    String(ch.charCodeAt(0) - 0x0966)
  );
}

function normalizeTranscript(text, _language = "en-IN") {
  if (typeof text !== "string") return "";

  return convertDevanagariDigits(text.normalize("NFC"))
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseSpokenNumber(text, language = "en-IN") {
  const normalized = normalizeTranscript(text, language);
  if (!normalized) {
    return {
      success: false,
      value: null,
      needsClarification: true,
      reason: "EMPTY_TRANSCRIPT",
    };
  }

  const tokens = normalized.split(" ").filter(Boolean);
  const candidates = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    // Numeric token (e.g. "22", "150")
    if (/^\d+$/.test(token)) {
      candidates.push(Number(token));
      continue;
    }

    // Hindi / Marathi number words
    if (HINDI_MARATHI_NUMBERS[token] !== undefined) {
      candidates.push(HINDI_MARATHI_NUMBERS[token]);
      continue;
    }

    // Romanized Hindi / Marathi number words
    if (ROMANIZED_NUMBER_WORDS[token] !== undefined) {
      candidates.push(ROMANIZED_NUMBER_WORDS[token]);
      continue;
    }

    // English tens + optional units (e.g. "twenty two", "thirty five")
    if (ENGLISH_TENS[token] !== undefined) {
      let val = ENGLISH_TENS[token];
      const next = tokens[i + 1];
      if (next && ENGLISH_UNITS[next] !== undefined && ENGLISH_UNITS[next] >= 1 && ENGLISH_UNITS[next] <= 9) {
        val += ENGLISH_UNITS[next];
        i++;
      }
      candidates.push(val);
      continue;
    }

    // English units / teens + optional "hundred" (e.g. "one hundred", "one hundred twenty")
    if (ENGLISH_UNITS[token] !== undefined) {
      let val = ENGLISH_UNITS[token];
      if (tokens[i + 1] === "hundred" && val >= 1 && val <= 9) {
        val *= 100;
        i++;
        if (tokens[i + 1] === "and") {
          i++;
        }
        const remToken = tokens[i + 1];
        if (remToken && ENGLISH_TENS[remToken] !== undefined) {
          val += ENGLISH_TENS[remToken];
          i++;
          const unitToken = tokens[i + 1];
          if (unitToken && ENGLISH_UNITS[unitToken] !== undefined && ENGLISH_UNITS[unitToken] >= 1 && ENGLISH_UNITS[unitToken] <= 9) {
            val += ENGLISH_UNITS[unitToken];
            i++;
          }
        } else if (remToken && ENGLISH_UNITS[remToken] !== undefined) {
          val += ENGLISH_UNITS[remToken];
          i++;
        }
      }
      candidates.push(val);
    }
  }

  if (candidates.length === 0) {
    return {
      success: false,
      value: null,
      needsClarification: true,
      reason: "NO_NUMBER_FOUND",
    };
  }

  if (candidates.length > 1) {
    return {
      success: false,
      value: null,
      needsClarification: true,
      reason: "AMBIGUOUS_MULTIPLE_NUMBERS",
    };
  }

  return {
    success: true,
    value: candidates[0],
    needsClarification: false,
    reason: null,
  };
}

function validateAge(value) {
  if (!Number.isInteger(value)) {
    return { valid: false, reason: "NOT_AN_INTEGER" };
  }
  if (value < 0 || value > 120) {
    return { valid: false, reason: "OUT_OF_RANGE" };
  }
  return { valid: true, value };
}

function extractAge(transcript, language = "en-IN", options = {}) {
  const { contextual = false } = options;

  if (typeof transcript !== "string" || !transcript.trim()) {
    return {
      success: false,
      value: null,
      confidence: null,
      needsClarification: true,
      reason: "EMPTY_TRANSCRIPT",
    };
  }

  const normalized = normalizeTranscript(transcript, language);

  // Reject phone-number-like digit sequences (>= 7 digits)
  const strippedDigits = normalized.replace(/\s+/g, "");
  if (/\d{7,}/.test(strippedDigits)) {
    return {
      success: false,
      value: null,
      confidence: null,
      needsClarification: true,
      reason: "LOOKS_LIKE_PHONE_NUMBER",
    };
  }

  // Reject date/time expressions unless explicit age cue is present
  const hasExplicitAgeCue =
    /\b(age|aged|years?\s*old|yrs?\s*old|years?|yrs|i am|i'm|umar|saal|baras|varsh|varsha|vay)\b/.test(normalized) ||
    /(उम्र|वय|साल|वर्ष|वर्षे|वर्षांचा|वर्षांची)/.test(normalized);

  const looksLikeDateOrTime =
    /\b(tomorrow|today|day after|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|am|pm|o'clock|\d{1,2}(?:st|nd|rd|th))\b/.test(
      normalized
    ) || /(आज|कल|उद्या|परसों|परवा|बजे|वाजता)/.test(normalized);

  if (looksLikeDateOrTime && !hasExplicitAgeCue) {
    return {
      success: false,
      value: null,
      confidence: null,
      needsClarification: true,
      reason: "LOOKS_LIKE_DATE_OR_TIME",
    };
  }

  if (!contextual && !hasExplicitAgeCue) {
    return {
      success: false,
      value: null,
      confidence: null,
      needsClarification: false,
      reason: "NO_AGE_CONTEXT",
    };
  }

  // If sentence has other non-age parts (e.g. "I am 22 years old and I have fever"),
  // parse only the age clause if present; otherwise parse the full normalized text.
  let parseTarget = normalized;
  if (hasExplicitAgeCue) {
    const ageClauseMatch =
      normalized.match(
        /(?:age(?:\s+is)?|aged|i am|i'm)\s+(.+?)(?:\s+(?:years?|yrs|and)\b|$)/
      ) ||
      normalized.match(/(.+?)\s*(?:years?\s*old|yrs?\s*old|years?|yrs|saal|baras|varsh|varsha|साल|वर्ष|वर्षे|वर्षांचा|वर्षांची)/);

    if (ageClauseMatch && ageClauseMatch[1]) {
      // Strip leading filler words like "मेरी उम्र", "मी", "वय", "माझे वय"
      parseTarget = ageClauseMatch[1]
        .replace(/^(?:मेरी|माझे|माझी|मरीज़ की|रुग्णाचे|meri|majhe|majhi)?\s*(?:उम्र|वय|मी|मैं|umar|vay|mi|main)\s*/u, "")
        .trim() || normalized;
    }
  }

  const parsed = parseSpokenNumber(parseTarget, language);
  if (!parsed.success) {
    return {
      success: false,
      value: null,
      confidence: null,
      needsClarification: true,
      reason: parsed.reason,
    };
  }

  const validation = validateAge(parsed.value);
  if (!validation.valid) {
    return {
      success: false,
      value: null,
      confidence: null,
      needsClarification: true,
      reason: validation.reason,
    };
  }

  return {
    success: true,
    value: validation.value,
    confidence: null,
    needsClarification: false,
    reason: null,
  };
}

const MARATHI_MARKERS = [
  "मला", "मी", "आहे", "आहेत", "नाही", "तुम्ही", "तुम्हाला",
  "करायची", "करायचे", "करायचं", "रुग्णाचे", "वय", "वर्षे",
  "वर्षांचा", "वर्षांची", "सांगा", "माझे", "माझी", "काय",
  "कधी", "कोणता", "त्रास", "पाहिजे", "नक्की", "बरोबर",
  "वापरा", "बावीस", "अठरा", "पस्तीस", "चाळीस", "पन्नास",
  "आला", "दोन", "सहा", "नऊ", "दहा", "शंभर", "उद्या",
];

const HINDI_MARKERS = [
  "मुझे", "मैं", "हूँ", "हूं", "है", "हैं", "नहीं", "आप",
  "करना", "करनी", "मरीज़", "मरीज", "उम्र", "साल", "बताइए",
  "मेरा", "मेरी", "चाहिए", "हाँ", "हां", "जी", "ठीक",
  "बाईस", "अठारह", "पैंतीस", "चालीस", "पचास", "बुखार",
  "दो", "छह", "नौ", "दस", "सौ", "कल", "क्यों", "क्या",
];

const ROMANIZED_HINDI_MARKERS = new Set([
  "haan", "han", "nahi", "nahin", "ji", "mera", "meri", "mere", "umar", "saal",
  "baras", "naam", "mujhe", "main", "hum", "aap", "kya", "hai", "hain", "hoon",
  "hun", "chahiye", "bukhar", "dard", "kal", "aaj", "parso", "theek", "thik",
  "baje", "subah", "shaam", "dopahar", "kripya", "dhanyawad", "karna", "karni",
  "baat", "bataiye", "bataye", "mareez", "mariz", "samasya", "takleef",
]);

const ROMANIZED_MARATHI_MARKERS = new Set([
  "ho", "hoy", "naahi", "majha", "mazha", "maza", "majhe", "mazhe", "majhi",
  "naav", "nav", "vay", "varsh", "varsha", "mala", "mi", "aahe", "ahe", "aahet",
  "ahet", "udya", "parva", "taap", "dukhat", "kadhicha", "kiti", "kase",
  "barobar", "nakki", "nako", "krpaya", "dhanyavad", "karaychi", "karaycha",
  "bhet", "sanga", "rugna", "traas", "tras",
]);

const WEAK_SHORT_FILLERS = new Set([
  "o", "oh", "ok", "okay", "hmm", "hm", "um", "uh", "ah", "ha", "yes", "no",
  "yeah", "yep", "yup", "nope", "nah", "sure", "hi", "hello",
]);

function detectScriptLanguage(text) {
  if (/[\u0A80-\u0AFF]/.test(text)) return "gu-IN";
  if (/[\u0980-\u09FF]/.test(text)) {
    return /[ৰৱ]/.test(text) ? "as-IN" : "bn-IN";
  }
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta-IN";
  if (/[\u0C00-\u0C7F]/.test(text)) return "te-IN";
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn-IN";
  if (/[\u0D00-\u0D7F]/.test(text)) return "ml-IN";
  if (/[\u0A00-\u0A7F]/.test(text)) return "pa-IN";
  if (/[\u0B00-\u0B7F]/.test(text)) return "od-IN";
  if (/[\u0600-\u06FF]/.test(text)) return "ur-IN";
  return null;
}

function detectLanguageFromTranscript(transcript, metadata = {}, currentLanguage = "en-IN") {
  const rawLangInput = metadata?.language ?? metadata?.language_code ?? null;
  const rawLang = rawLangInput ? normalizeLanguageCode(rawLangInput) : null;
  const rawConf = metadata?.language_confidence;
  const hasValidConfidence =
    rawConf !== undefined &&
    rawConf !== null &&
    rawConf !== "" &&
    Number.isFinite(Number(rawConf));
  const confidence = hasValidConfidence ? Number(rawConf) : null;

  const text = String(transcript || "").trim();
  const cleanAlnum = convertDevanagariDigits(text)
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const transcriptLength = cleanAlnum.length;
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const nonDevanagariScriptLang = detectScriptLanguage(text);
  const allTokens = cleanAlnum.split(/\s+/).filter(Boolean);
  const isNumberToken = (tok) => {
    const low = tok.toLowerCase();
    return (
      /^\d+$/.test(low) ||
      NUMBER_NEUTRAL_LATIN_WORDS.has(low) ||
      HINDI_MARATHI_NUMBER_SET.has(low)
    );
  };
  const numberTokenCount = allTokens.filter(isNumberToken).length;
  const nonNumberTokens = allTokens.filter(
    (tok) => !isNumberToken(tok) && !WEAK_SHORT_FILLERS.has(tok.toLowerCase())
  );
  const isNumberDominated =
    numberTokenCount > 0 &&
    (nonNumberTokens.length === 0 ||
      (numberTokenCount >= 2 && nonNumberTokens.length <= 1));

  // Determine the raw utterance language for diagnostics (separate from preferredConversationLanguage)
  const utteranceLanguage =
    nonDevanagariScriptLang ||
    (hasDevanagari
      ? rawLang === "mr-IN" || rawLang === "hi-IN"
        ? rawLang
        : currentLanguage === "mr-IN" || currentLanguage === "hi-IN"
          ? currentLanguage
          : "hi-IN"
      : rawLang || (allTokens.some((t) => /^[a-zA-Z]+$/.test(t)) ? "en-IN" : currentLanguage));

  const latinWords = text
    .replace(/[\u0900-\u0D7F\u0600-\u06FF0-9]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z]{2,}/.test(w) && !NUMBER_NEUTRAL_LATIN_WORDS.has(w.toLowerCase()));
  const latinTokensLower = cleanAlnum
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => /^[a-z]+$/.test(w));

  // Numbers and number words are ALWAYS language-neutral for conversation-language switching
  if (isNumberDominated) {
    return {
      language: currentLanguage,
      utteranceLanguage,
      switched: false,
      isNumberDominated: true,
      confidence,
      transcriptLength,
      source: "number_neutral_preserved",
      reason: "numbers_are_language_neutral",
    };
  }

  // Explicit unsupported language reported by STT metadata or script (e.g., Urdu/Assamese/international)
  if (nonDevanagariScriptLang && !isLanguagePipelineSupported(nonDevanagariScriptLang)) {
    return {
      language: currentLanguage,
      switched: false,
      confidence,
      transcriptLength,
      source: "unsupported_script",
      reason: "unsupported_indic_script",
      unsupportedLanguage: nonDevanagariScriptLang,
    };
  }

  if (
    rawLang &&
    !isLanguagePipelineSupported(rawLang) &&
    (!hasValidConfidence || confidence >= 0.75) &&
    transcriptLength >= 4
  ) {
    return {
      language: currentLanguage,
      switched: false,
      confidence,
      transcriptLength,
      source: "unsupported_metadata",
      reason: "unsupported_stt_metadata",
      unsupportedLanguage: rawLang,
    };
  }

  // Never switch language on single-character, empty, or weak filler transcripts (e.g., "O.", "OK", "Hmm", "Yes")
  const isPureWeakFiller =
    latinTokensLower.length > 0 &&
    latinTokensLower.every((w) => WEAK_SHORT_FILLERS.has(w)) &&
    !hasDevanagari &&
    !nonDevanagariScriptLang;

  if (
    (!hasDevanagari && !nonDevanagariScriptLang && transcriptLength <= 2) ||
    isPureWeakFiller
  ) {
    return {
      language: currentLanguage,
      switched: false,
      confidence,
      transcriptLength,
      source: "weak_short_utterance_ignored",
      reason: transcriptLength <= 2 ? "transcript_too_short" : "weak_filler_utterance",
    };
  }

  // If explicit low confidence is reported, do NOT switch based on metadata alone
  if (hasValidConfidence && confidence < 0.75 && !hasDevanagari && !nonDevanagariScriptLang) {
    return {
      language: currentLanguage,
      switched: false,
      confidence,
      transcriptLength,
      source: "low_confidence_ignored",
      reason: "stt_confidence_below_threshold",
    };
  }

  // Non-Devanagari Indian scripts supported by full pipeline (gu-IN, bn-IN, ta-IN, te-IN, kn-IN, ml-IN, pa-IN, od-IN)
  // Guard against short noisy STT hallucinations (e.g., stray gu-IN / od-IN characters during a Hindi call)
  if (nonDevanagariScriptLang && isLanguagePipelineSupported(nonDevanagariScriptLang)) {
    const isSameAsCurrent = nonDevanagariScriptLang === currentLanguage;
    if (!isSameAsCurrent && (transcriptLength < 5 || allTokens.length < 2)) {
      return {
        language: currentLanguage,
        utteranceLanguage: nonDevanagariScriptLang,
        switched: false,
        confidence,
        transcriptLength,
        source: "weak_short_utterance_ignored",
        reason: "short_unexpected_indic_script_ignored",
      };
    }
    if (!isSameAsCurrent && hasValidConfidence && confidence < 0.85) {
      return {
        language: currentLanguage,
        utteranceLanguage: nonDevanagariScriptLang,
        switched: false,
        confidence,
        transcriptLength,
        source: "low_confidence_ignored",
        reason: "unexpected_indic_script_low_confidence",
      };
    }
    return {
      language: nonDevanagariScriptLang,
      utteranceLanguage: nonDevanagariScriptLang,
      switched: !isSameAsCurrent,
      confidence,
      transcriptLength,
      source: "indic_script",
      reason: "explicit_indic_script",
    };
  }

  // Devanagari script analysis (distinguish Marathi vs Hindi accurately)
  if (hasDevanagari) {
    const tokens = normalizeTranscript(text).split(" ").filter(Boolean);
    let mrScore = 0;
    let hiScore = 0;

    for (const t of tokens) {
      if (MARATHI_MARKERS.includes(t)) mrScore++;
      if (HINDI_MARKERS.includes(t)) hiScore++;
    }

    let detectedDevanagari = null;
    if (mrScore > hiScore) detectedDevanagari = "mr-IN";
    else if (hiScore > mrScore) detectedDevanagari = "hi-IN";
    else if (rawLang === "mr-IN" || rawLang === "hi-IN") detectedDevanagari = rawLang;
    else if (currentLanguage === "mr-IN" || currentLanguage === "hi-IN") {
      detectedDevanagari = currentLanguage;
    } else {
      detectedDevanagari = "hi-IN";
    }

    return {
      language: detectedDevanagari,
      switched: detectedDevanagari !== currentLanguage,
      confidence,
      transcriptLength,
      source: mrScore !== hiScore ? "devanagari_markers" : "stt_metadata",
      reason: mrScore !== hiScore ? "devanagari_marker_match" : "devanagari_script_with_context",
    };
  }

  // Romanized Hindi & Romanized Marathi contextual detection
  let romHiScore = 0;
  let romMrScore = 0;
  for (const t of latinTokensLower) {
    if (ROMANIZED_HINDI_MARKERS.has(t)) romHiScore++;
    if (ROMANIZED_MARATHI_MARKERS.has(t)) romMrScore++;
  }

  if (currentLanguage === "hi-IN" && romHiScore >= 1 && romHiScore >= romMrScore) {
    return {
      language: "hi-IN",
      switched: false,
      confidence,
      transcriptLength,
      source: "romanized_hindi_context",
      reason: "romanized_hindi_confirms_active_language",
    };
  }
  if (currentLanguage === "mr-IN" && romMrScore >= 1 && romMrScore >= romHiScore) {
    return {
      language: "mr-IN",
      switched: false,
      confidence,
      transcriptLength,
      source: "romanized_marathi_context",
      reason: "romanized_marathi_confirms_active_language",
    };
  }
  if (romHiScore >= 2 && romHiScore > romMrScore) {
    return {
      language: "hi-IN",
      switched: currentLanguage !== "hi-IN",
      confidence,
      transcriptLength,
      source: "romanized_hindi_markers",
      reason: "romanized_hindi_markers_detected",
    };
  }
  if (romMrScore >= 2 && romMrScore > romHiScore) {
    return {
      language: "mr-IN",
      switched: currentLanguage !== "mr-IN",
      confidence,
      transcriptLength,
      source: "romanized_marathi_markers",
      reason: "romanized_marathi_markers_detected",
    };
  }

  // Latin script handling: avoid switching away from an active non-English Indian language
  // on short English phrases, names, numbers, or isolated words
  const meaningfulLatinWords = latinWords.filter(
    (w) => !/^(dr|mr|mrs|ms|prof)$/i.test(w.replace(/[^a-zA-Z]/g, ""))
  );
  if (currentLanguage !== "en-IN") {
    const strongEnglishSwitch =
      meaningfulLatinWords.length >= 4 &&
      romHiScore === 0 &&
      romMrScore === 0 &&
      rawLang === "en-IN" &&
      (!hasValidConfidence || confidence >= 0.85);

    if (!strongEnglishSwitch) {
      return {
        language: currentLanguage,
        switched: false,
        confidence,
        transcriptLength,
        source: "preserved_active_language",
        reason: "insufficient_evidence_to_leave_active_language",
      };
    }
  }

  if (rawLang && isLanguagePipelineSupported(rawLang)) {
    if (hasValidConfidence && confidence < 0.75) {
      return {
        language: currentLanguage,
        switched: false,
        confidence,
        transcriptLength,
        source: "low_confidence_ignored",
        reason: "stt_confidence_below_threshold",
      };
    }
    return {
      language: rawLang,
      switched: rawLang !== currentLanguage,
      confidence,
      transcriptLength,
      source: "stt_metadata",
      reason: "stt_metadata_accepted",
    };
  }

  if (latinWords.length >= 3) {
    return {
      language: "en-IN",
      switched: currentLanguage !== "en-IN",
      confidence,
      transcriptLength,
      source: "latin_fallback",
      reason: "multiword_latin_fallback",
    };
  }

  return {
    language: currentLanguage,
    switched: false,
    confidence,
    transcriptLength,
    source: "unchanged",
    reason: "no_switch_signal",
  };
}

module.exports = {
  normalizeTranscript,
  parseSpokenNumber,
  validateAge,
  extractAge,
  detectLanguageFromTranscript,
  convertDevanagariDigits,
};
