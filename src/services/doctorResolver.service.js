"use strict";

const appointmentService = require("./appointment.service");
const { transliterateDevanagariDeterministic } = require("../voice/englishNormalizer");

function levenshtein(a, b) {
  const s = String(a || "");
  const t = String(b || "");
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function normalizeDoctorName(value) {
  let raw = String(value || "").normalize("NFC").trim();
  if (!raw) return "";

  // Strip Devanagari titles before transliteration
  raw = raw.replace(/(?:^|\s)(?:डॉ|डॉक्टर)\s*\.?(?=\s|$)/gu, " ");

  // Transliterate Devanagari doctor names deterministically (e.g. "राहुल शर्मा" -> "Rahul Sharma")
  if (/[\u0900-\u097F]/.test(raw)) {
    const translit = transliterateDevanagariDeterministic(raw);
    if (translit) {
      raw = translit;
    }
  }

  return raw
    .toLowerCase()
    .replace(/\b(dr|doctor|prof|mr|mrs|ms)\b\.?/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isNoDoctorPreference(text) {
  const norm = String(text || "").toLowerCase();
  return (
    /\b(any|anyone|anybody|no preference|whoever|first available|any doctor)\b/.test(norm) ||
    /(कोई भी|किसी भी|कोणीही)/.test(norm)
  );
}

function matchInitialAndSurname(inputTokens, docTokens) {
  if (docTokens.length < 2 || inputTokens.length < 2) return false;
  const firstDoc = docTokens[0];
  const lastDoc = docTokens[docTokens.length - 1];
  for (let i = 0; i < inputTokens.length - 1; i++) {
    const a = inputTokens[i];
    const b = inputTokens[i + 1];
    if (a.length === 1 && firstDoc.startsWith(a) && b === lastDoc) {
      return true;
    }
  }
  return false;
}

function resolveDoctorFromList(spokenText, doctors = [], options = {}) {
  if (!Array.isArray(doctors) || doctors.length === 0) {
    return {
      status: "unmatched",
      doctor: null,
      candidates: [],
      noPreference: false,
      normalizedCandidate: "",
      method: "none",
    };
  }

  const allowOrdinal = options.allowOrdinal !== false;

  if (isNoDoctorPreference(spokenText)) {
    return {
      status: "no_preference",
      doctor: null,
      candidates: [],
      noPreference: true,
      normalizedCandidate: "",
      method: "no_preference",
    };
  }

  const normalizedInput = normalizeDoctorName(spokenText);
  if (!normalizedInput) {
    return {
      status: "unmatched",
      doctor: null,
      candidates: [],
      noPreference: false,
      normalizedCandidate: "",
      method: "empty",
    };
  }

  if (allowOrdinal) {
    if (/\b(first|1|1st)\b/.test(normalizedInput) && doctors[0]) {
      return {
        status: "matched",
        doctor: doctors[0],
        candidates: [doctors[0]],
        noPreference: false,
        normalizedCandidate: normalizedInput,
        method: "ordinal",
      };
    }
    if (/\b(second|2|2nd)\b/.test(normalizedInput) && doctors[1]) {
      return {
        status: "matched",
        doctor: doctors[1],
        candidates: [doctors[1]],
        noPreference: false,
        normalizedCandidate: normalizedInput,
        method: "ordinal",
      };
    }
    if (/\b(third|3|3rd)\b/.test(normalizedInput) && doctors[2]) {
      return {
        status: "matched",
        doctor: doctors[2],
        candidates: [doctors[2]],
        noPreference: false,
        normalizedCandidate: normalizedInput,
        method: "ordinal",
      };
    }
  }

  const rawTokens = normalizedInput.split(" ").filter(Boolean);
  const inputTokens = rawTokens.filter((t) => t.length >= 2);

  // 1. Exact full normalized name or contained full name (e.g. "i want to reschedule with dr rahul sharma")
  const exactMatches = [];
  for (const doc of doctors) {
    const docNorm = normalizeDoctorName(doc.name);
    if (!docNorm) continue;
    if (docNorm === normalizedInput || normalizedInput.includes(docNorm)) {
      exactMatches.push(doc);
    }
  }
  if (exactMatches.length === 1) {
    return {
      status: "matched",
      doctor: exactMatches[0],
      candidates: exactMatches,
      noPreference: false,
      normalizedCandidate: normalizedInput,
      method: "exact_normalized",
    };
  }
  if (exactMatches.length > 1) {
    return {
      status: "ambiguous",
      doctor: null,
      candidates: exactMatches,
      noPreference: false,
      normalizedCandidate: normalizedInput,
      method: "exact_normalized_ambiguous",
    };
  }

  // 2. Unambiguous initial + surname match (e.g. "Dr. R. Sharma")
  const initialMatches = [];
  for (const doc of doctors) {
    const docTokens = normalizeDoctorName(doc.name).split(" ").filter((t) => t.length >= 2);
    if (matchInitialAndSurname(rawTokens, docTokens)) {
      initialMatches.push(doc);
    }
  }
  if (initialMatches.length === 1) {
    return {
      status: "matched",
      doctor: initialMatches[0],
      candidates: initialMatches,
      noPreference: false,
      normalizedCandidate: normalizedInput,
      method: "initial_and_surname",
    };
  }
  if (initialMatches.length > 1) {
    return {
      status: "ambiguous",
      doctor: null,
      candidates: initialMatches,
      noPreference: false,
      normalizedCandidate: normalizedInput,
      method: "initial_and_surname_ambiguous",
    };
  }

  // 3. Conservative token match (exact token or single-character edit distance for >= 4 chars)
  const scored = [];
  for (const doc of doctors) {
    const docTokens = normalizeDoctorName(doc.name).split(" ").filter((t) => t.length >= 2);
    if (docTokens.length === 0) continue;

    let tokenMatches = 0;
    for (const dt of docTokens) {
      let bestTok = 0;
      for (const it of inputTokens) {
        if (dt === it) {
          bestTok = 1;
          break;
        }
        const maxLen = Math.max(dt.length, it.length);
        if (maxLen >= 4 && levenshtein(dt, it) <= 1) {
          bestTok = Math.max(bestTok, 0.85);
        }
      }
      tokenMatches += bestTok;
    }

    const score = tokenMatches / docTokens.length;
    if (score >= 0.45) {
      scored.push({ doc, score });
    }
  }

  if (scored.length === 0) {
    return {
      status: "unmatched",
      doctor: null,
      candidates: [],
      noPreference: false,
      normalizedCandidate: normalizedInput,
      method: "no_match",
    };
  }

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const topCandidates = scored
    .filter((s) => Math.abs(s.score - topScore) < 0.15)
    .map((s) => s.doc);

  if (topCandidates.length > 1) {
    return {
      status: "ambiguous",
      doctor: null,
      candidates: topCandidates,
      noPreference: false,
      normalizedCandidate: normalizedInput,
      method: "token_ambiguous",
    };
  }

  return {
    status: "matched",
    doctor: topCandidates[0],
    candidates: topCandidates,
    noPreference: false,
    normalizedCandidate: normalizedInput,
    method: topScore === 1 ? "exact_tokens" : "conservative_token_match",
  };
}

async function resolveDoctorFromDatabase(spokenText, options = {}) {
  const listFn = options.listActiveDoctors || appointmentService.listActiveDoctors;
  const doctors = await listFn();
  return resolveDoctorFromList(spokenText, doctors, options);
}

module.exports = {
  normalizeDoctorName,
  isNoDoctorPreference,
  resolveDoctorFromList,
  resolveDoctorFromDatabase,
};
