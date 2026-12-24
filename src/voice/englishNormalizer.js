const DEVANAGARI_VOWELS = {
  "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u",
  "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ॲ": "a",
};

const DEVANAGARI_MATRAS = {
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u",
  "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "a",
};

const DEVANAGARI_CONSONANTS = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "ng",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "ny",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "ळ": "l", "व": "v",
  "श": "sh", "ष": "sh", "स": "s", "ह": "h",
  "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "फ़": "f", "ड़": "d", "ढ़": "dh",
};

const DEVANAGARI_SIGNS = {
  "ं": "n", "ँ": "n", "ः": "h",
};

const MEDICAL_PHRASE_FALLBACKS = [
  [/(ताप|बुखार|ज्वर)/u, "Fever"],
  [/(पोटदुखी|पोट दुख|पेट दर्द|पेट में दर्द|स्टोमक पेन)/u, "Stomach pain"],
  [/(डोकेदुखी|डोकं दुख|सिर दर्द|सिरदर्द|सर दर्द)/u, "Headache"],
  [/(खोकला|खांसी|खाँसी)/u, "Cough"],
  [/(सर्दी|जुकाम|ज़ुकाम|पडसे)/u, "Cold"],
  [/(मूळव्याध|बवासीर|पाइल्स)/u, "Piles"],
  [/(अंगदुखी|शरीर दर्द|बदन दर्द)/u, "Body pain"],
  [/(घसा दुख|गले में दर्द|खराश)/u, "Sore throat"],
  [/(अशक्तपणा|कमजोरी|चक्कर)/u, "Weakness"],
  [/(तपासणी|चेकअप|फॉलोअप)/u, "General consultation"],
];

function stripHonorificsAndPunctuation(text) {
  return String(text || "")
    .normalize("NFC")
    .replace(/[।.,!?'"`]+/g, " ")
    .replace(/^(?:my\s+name\s+is|name\s+is|i\s+am|i'm|मेरा\s+नाम|माझं\s+नाव|माझे\s+नाव|माझ्या\s+मुलाचे\s+नाव|रुग्णाचे\s+नाव)\s+/iu, "")
    .replace(/\s+(?:है|हूँ|आहे|आहेत)$/iu, "")
    .replace(/^(?:mr|mrs|ms|shri|smt|kumari|श्री|श्रीमती|सौ|कु)\s+/iu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function toTitleCase(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function transliterateDevanagariWord(word) {
  const chars = Array.from(word);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (DEVANAGARI_VOWELS[ch]) {
      out += DEVANAGARI_VOWELS[ch];
      continue;
    }
    if (DEVANAGARI_CONSONANTS[ch]) {
      out += DEVANAGARI_CONSONANTS[ch];
      const next = chars[i + 1];
      if (next === "्") {
        i++; // halant: suppress inherent 'a'
      } else if (next && DEVANAGARI_MATRAS[next]) {
        out += DEVANAGARI_MATRAS[next];
        i++;
      } else if (i < chars.length - 1) {
        // Inherent schwa inside word unless followed by anusvara/sign at end? Keep 'a' inside word
        out += "a";
      }
      continue;
    }
    if (DEVANAGARI_SIGNS[ch]) {
      const next = chars[i + 1];
      out += next && /[पफबभम]/.test(next) ? "m" : DEVANAGARI_SIGNS[ch];
      continue;
    }
    if (/[a-zA-Z0-9]/.test(ch)) {
      out += ch;
    }
  }
  return out;
}

function transliterateDevanagariDeterministic(text) {
  const cleaned = stripHonorificsAndPunctuation(text);
  if (!cleaned) return null;
  const words = cleaned.split(/\s+/).filter(Boolean);
  const latinWords = words
    .map((w) => (/[\u0900-\u097F]/.test(w) ? transliterateDevanagariWord(w) : w))
    .filter(Boolean);
  const joined = toTitleCase(latinWords.join(" "));
  return joined && !/[^\x00-\x7F]/.test(joined) ? joined : null;
}

async function normalizeNameToEnglish(originalName, languageCode = "en-IN", deps = {}) {
  const cleaned = stripHonorificsAndPunctuation(originalName);
  if (!cleaned) {
    return {
      original: originalName,
      normalized: null,
      language: languageCode,
      operation: "none",
      source: "empty",
      valid: false,
    };
  }

  // Already Latin/ASCII
  if (!/[^\x00-\x7F]/.test(cleaned)) {
    const normalized = toTitleCase(cleaned);
    return {
      original: originalName,
      normalized,
      language: languageCode,
      operation: "ascii_normalize",
      source: "deterministic",
      valid: normalized.length >= 2,
    };
  }

  // Try Gemini transliteration first (preserves natural Indian English spellings like Chavan, Sharma)
  if (typeof deps.transliterateNameToEnglish === "function") {
    const geminiName = await deps.transliterateNameToEnglish(cleaned, languageCode);
    if (geminiName && !/[^\x00-\x7F]/.test(geminiName) && geminiName.length >= 2) {
      return {
        original: originalName,
        normalized: toTitleCase(stripHonorificsAndPunctuation(geminiName)),
        language: languageCode,
        operation: "transliterate",
        source: "gemini",
        valid: true,
      };
    }
  }

  // Deterministic Devanagari fallback
  const deterministic = transliterateDevanagariDeterministic(cleaned);
  if (deterministic && deterministic.length >= 2) {
    return {
      original: originalName,
      normalized: deterministic,
      language: languageCode,
      operation: "transliterate",
      source: "deterministic_devanagari",
      valid: true,
    };
  }

  return {
    original: originalName,
    normalized: null,
    language: languageCode,
    operation: "transliterate",
    source: "failed",
    valid: false,
  };
}

async function normalizeMedicalTextToEnglish(originalText, languageCode = "en-IN", deps = {}) {
  const cleaned = String(originalText || "")
    .normalize("NFC")
    .replace(/[।]+/g, ".")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return {
      original: originalText,
      normalized: null,
      language: languageCode,
      operation: "none",
      source: "empty",
      valid: false,
    };
  }

  if (!/[^\x00-\x7F]/.test(cleaned)) {
    return {
      original: originalText,
      normalized: cleaned,
      language: languageCode,
      operation: "ascii_normalize",
      source: "deterministic",
      valid: true,
    };
  }

  if (typeof deps.translateMedicalTextToEnglish === "function") {
    const translated = await deps.translateMedicalTextToEnglish(cleaned, languageCode);
    if (translated && !/[^\x00-\x7F]/.test(translated)) {
      return {
        original: originalText,
        normalized: translated,
        language: languageCode,
        operation: "translate",
        source: "gemini",
        valid: true,
      };
    }
  }

  const matched = [];
  for (const [re, label] of MEDICAL_PHRASE_FALLBACKS) {
    if (re.test(cleaned)) matched.push(label);
  }
  if (matched.length > 0) {
    const formatted =
      matched.length === 1
        ? matched[0]
        : matched.length === 2
          ? `${matched[0]} and ${matched[1].toLowerCase()}`
          : `${matched.slice(0, -1).join(", ")} and ${matched[matched.length - 1].toLowerCase()}`;
    return {
      original: originalText,
      normalized: formatted,
      language: languageCode,
      operation: "translate",
      source: "deterministic_medical_dict",
      valid: true,
    };
  }

  return {
    original: originalText,
    normalized: null,
    language: languageCode,
    operation: "translate",
    source: "failed",
    valid: false,
  };
}

module.exports = {
  stripHonorificsAndPunctuation,
  toTitleCase,
  transliterateDevanagariDeterministic,
  normalizeNameToEnglish,
  normalizeMedicalTextToEnglish,
};
