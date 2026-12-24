"use strict";

const DIGIT_WORDS = Object.freeze([
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
]);

const ONES = [
  "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];

const TENS = [
  "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
];

function convertDevanagariDigits(text) {
  return String(text || "").replace(/[\u0966-\u096F]/g, (ch) =>
    String(ch.charCodeAt(0) - 0x0966)
  );
}

function numberToEnglishWords(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0 || !Number.isInteger(num)) {
    return String(n);
  }
  if (num === 0) return "zero";
  if (num < 20) return ONES[num];
  if (num < 100) {
    const t = Math.floor(num / 10);
    const o = num % 10;
    return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
  }
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem ? `${ONES[h]} hundred ${numberToEnglishWords(rem)}` : `${ONES[h]} hundred`;
  }
  if (num < 1000000) {
    const th = Math.floor(num / 1000);
    const rem = num % 1000;
    return rem
      ? `${numberToEnglishWords(th)} thousand ${numberToEnglishWords(rem)}`
      : `${numberToEnglishWords(th)} thousand`;
  }
  return digitsToSpokenEnglish(String(num));
}

function digitsToSpokenEnglish(digitsStr) {
  return String(digitsStr || "")
    .replace(/\D/g, "")
    .split("")
    .map((d) => DIGIT_WORDS[Number(d)] || d)
    .join(", ");
}

/**
 * Normalizes numeric values inside any English, Hindi, Marathi, or mixed-language
 * TTS prompt into natural English spoken words while preserving the surrounding language.
 * Safe and idempotent: never modifies stored DB values or backend state.
 */
function normalizeNumbersForEnglishSpeech(text) {
  if (typeof text !== "string" || !text.trim()) return text;

  let out = convertDevanagariDigits(text);

  // 1. Indian currency amounts (₹500, Rs. 500, Rs 500) -> "five hundred rupees"
  out = out.replace(/(?:₹|Rs\.?|INR)\s*(\d[\d,]*)/gi, (_, rawNum) => {
    const clean = Number(rawNum.replace(/,/g, ""));
    if (!Number.isFinite(clean)) return _;
    return `${numberToEnglishWords(clean)} rupees`;
  });

  // 2. Times (10:30 AM, 10:00 PM, 1:05 pm) -> "ten thirty AM" / "ten AM"
  out = out.replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)\b/g, (_, hStr, mStr, suffix) => {
    const h = Number(hStr);
    const m = Number(mStr);
    const up = suffix.toUpperCase();
    if (h < 1 || h > 12 || m < 0 || m > 59) return _;
    if (m === 0) return `${numberToEnglishWords(h)} ${up}`;
    if (m < 10) return `${numberToEnglishWords(h)} oh ${numberToEnglishWords(m)} ${up}`;
    return `${numberToEnglishWords(h)} ${numberToEnglishWords(m)} ${up}`;
  });

  // 3a. OTP / verification code (4–6 digits) -> individual English digits
  out = out.replace(/\b(otp|one[\s-]time\s+password|verification\s+code|pin)(?:\s+is|\s*:)?\s+(\d(?:[\s,.\-]*\d){3,7})\b/gi, (_, label, digitsChunk) => {
    return `${label} ${digitsToSpokenEnglish(digitsChunk)}`;
  });

  // 3b. Phone numbers (+91 70667 47811, 9292929292, 92929, 29292, 9, 2, 9, ...) -> individual English digits
  out = out.replace(/(?:\+91[\s,\-]*)?(?<!\d)(\d(?:[\s,.\-]*\d){9,11})(?!\d)/g, (match, digitsChunk) => {
    const digits = digitsChunk.replace(/\D/g, "");
    if (digits.length === 10 || (digits.length === 12 && digits.startsWith("91"))) {
      const localDigits = digits.length === 12 ? digits.slice(2) : digits;
      return match.trim().startsWith("+91")
        ? `plus nine, one, ${digitsToSpokenEnglish(localDigits)}`
        : digitsToSpokenEnglish(localDigits);
    }
    return match;
  });

  // 4. Standalone integers (ages like 25, counts, dates like 23, etc.) -> English cardinal words
  // Skip already-spelled English words naturally because regex matches digits only.
  out = out.replace(/(?<![A-Za-z0-9])(\d{1,6})(?![A-Za-z0-9])/g, (_, numStr) => {
    // Keep 4-digit years natural (e.g., 2026 -> twenty twenty six)
    if (numStr.length === 4 && (numStr.startsWith("19") || numStr.startsWith("20"))) {
      const first = Number(numStr.slice(0, 2));
      const second = Number(numStr.slice(2, 4));
      return second === 0
        ? `${numberToEnglishWords(first)} hundred`
        : `${numberToEnglishWords(first)} ${numberToEnglishWords(second)}`;
    }
    return numberToEnglishWords(Number(numStr));
  });

  return out;
}

module.exports = {
  convertDevanagariDigits,
  numberToEnglishWords,
  digitsToSpokenEnglish,
  normalizeNumbersForEnglishSpeech,
};
