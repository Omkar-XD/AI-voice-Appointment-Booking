const { getClinicCurrentDateTime, isValidDate } = require("../services/appointment.service");
const numberNormalizer = require("./numberNormalizer");
const { parseMultilingualDate, formatNaturalDate } = require("../utils/dateParser");
const {
  normalizeDoctorName,
  isNoDoctorPreference,
  resolveDoctorFromList,
} = require("../services/doctorResolver.service");

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAY_MAP = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

function addDaysYmd(ymd, days) {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function normalizeDoctorText(value) {
  return normalizeDoctorName(value);
}

function matchDoctorFromList(spokenText, doctors = [], options = {}) {
  const result = resolveDoctorFromList(spokenText, doctors, options);
  return {
    doctor: result.doctor,
    noPreference: result.noPreference,
    ambiguous: result.status === "ambiguous",
    candidates: result.candidates,
    method: result.method,
    normalizedCandidate: result.normalizedCandidate,
    status: result.status,
  };
}

function resolveAppointmentDate(rawText, clinicTodayYmd) {
  const today = clinicTodayYmd || getClinicCurrentDateTime().date;
  if (typeof rawText !== "string" || !rawText.trim()) {
    return { date: null, error: "AMBIGUOUS" };
  }

  const text = rawText.trim().toLowerCase();

  // Direct YYYY-MM-DD
  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const candidate = isoMatch[1];
    if (!isValidDate(candidate)) return { date: null, error: "INVALID_DATE" };
    if (candidate < today) return { date: null, error: "PAST_DATE" };
    return { date: candidate, error: null };
  }

  // Reject pure time phrases so a time response is never treated as a date
  if (
    parseSpokenTimeToHhMm(text) !== null &&
    !/\b(today|tomorrow|day after|next|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(text) &&
    !/(आज|कल|परसों|उद्या|परवा)/.test(text) &&
    !/\d{4}-\d{2}-\d{2}/.test(text)
  ) {
    return { date: null, error: "TIME_NOT_DATE" };
  }

  // Deterministic multilingual parser (explicit calendar dates + weekday contradiction check + relative dates + weekdays)
  const mlDate = parseMultilingualDate(rawText, today);
  if (mlDate.date) {
    return {
      date: mlDate.date,
      spokenDate: mlDate.spokenDate || formatNaturalDate(mlDate.date, { todayYmd: today }),
      error: null,
      method: "deterministic",
      expression: mlDate.expression,
      weekdayValid: mlDate.weekdayValid ?? null,
    };
  }
  if (mlDate.error === "INVALID_DATE" || mlDate.error === "PAST_DATE") {
    return { date: null, error: mlDate.error, method: "deterministic" };
  }
  if (mlDate.error === "WEEKDAY_DATE_CONTRADICTION") {
    return {
      date: null,
      error: "WEEKDAY_DATE_CONTRADICTION",
      ambiguous: true,
      weekday: mlDate.weekday,
      actualWeekday: mlDate.actualWeekday,
      statedWeekdayName: mlDate.statedWeekdayName,
      actualWeekdayName: mlDate.actualWeekdayName,
      candidateDate: mlDate.candidateDate,
      method: "deterministic",
    };
  }
  if (mlDate.reason === "weekday_is_today" || mlDate.reason === "past_context_kal" || mlDate.reason === "past_context_relative_date") {
    return { date: null, error: "AMBIGUOUS", reason: mlDate.reason, method: "deterministic" };
  }

  // "20 December" or "20th December 2026" or "December 20"
  const dayMonth = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i
  );
  const monthDay = text.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/i
  );

  let day = null;
  let month = null;
  let year = null;

  if (dayMonth) {
    day = Number(dayMonth[1]);
    month = MONTH_MAP[dayMonth[2].toLowerCase()];
    year = dayMonth[3] ? Number(dayMonth[3]) : null;
  } else if (monthDay) {
    month = MONTH_MAP[monthDay[1].toLowerCase()];
    day = Number(monthDay[2]);
    year = monthDay[3] ? Number(monthDay[3]) : null;
  }

  if (day !== null && month !== null) {
    const currentYear = Number(today.slice(0, 4));
    const targetYear = year || currentYear;
    let candidate = `${targetYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    if (!isValidDate(candidate)) {
      return { date: null, error: "INVALID_DATE" };
    }
    if (!year && candidate < today) {
      // If caller said "5 January" in December without year, roll to next year
      const nextYearCandidate = `${currentYear + 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (isValidDate(nextYearCandidate)) {
        candidate = nextYearCandidate;
      }
    }
    if (candidate < today) {
      return { date: null, error: "PAST_DATE" };
    }
    return { date: candidate, error: null };
  }

  return { date: null, error: "AMBIGUOUS" };
}

const SPOKEN_HOUR_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const SPOKEN_MINUTE_TENS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

const SPOKEN_MINUTE_UNITS = {
  oh: 0, o: 0, zero: 0,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};

function parseSpokenMinuteWords(tokens) {
  if (!tokens || tokens.length === 0) return null;
  if (tokens.length === 1) {
    if (tokens[0] in SPOKEN_MINUTE_UNITS) return SPOKEN_MINUTE_UNITS[tokens[0]];
    if (tokens[0] in SPOKEN_MINUTE_TENS) return SPOKEN_MINUTE_TENS[tokens[0]];
    return null;
  }
  if (tokens.length === 2) {
    if ((tokens[0] === "oh" || tokens[0] === "o") && tokens[1] in SPOKEN_MINUTE_UNITS) {
      return SPOKEN_MINUTE_UNITS[tokens[1]];
    }
    if (tokens[0] in SPOKEN_MINUTE_TENS && tokens[1] in SPOKEN_MINUTE_UNITS) {
      return SPOKEN_MINUTE_TENS[tokens[0]] + SPOKEN_MINUTE_UNITS[tokens[1]];
    }
  }
  return null;
}

const INDIC_AND_ROMAN_HOUR_WORDS = {
  "एक": 1, ek: 1,
  "दो": 2, "दोन": 2, do: 2, don: 2,
  "तीन": 3, teen: 3,
  "चार": 4, char: 4, chaar: 4,
  "पांच": 5, "पाँच": 5, "पाच": 5, paanch: 5, paach: 5, pach: 5,
  "छह": 6, "छः": 6, "सहा": 6, chhah: 6, che: 6, saha: 6,
  "सात": 7, saat: 7, sat: 7,
  "आठ": 8, aath: 8, ath: 8,
  "नौ": 9, "नऊ": 9, nau: 9, nav: 9,
  "दस": 10, "दहा": 10, das: 10, daha: 10,
  "ग्यारह": 11, "अकरा": 11, gyarah: 11, akara: 11,
  "बारह": 12, "बारा": 12, barah: 12, bara: 12,
};

function resolveHourToken(tok) {
  if (!tok) return null;
  if (/^\d{1,2}$/.test(tok)) {
    const n = Number(tok);
    return n >= 0 && n <= 23 ? n : null;
  }
  const low = tok.toLowerCase();
  return SPOKEN_HOUR_WORDS[low] || INDIC_AND_ROMAN_HOUR_WORDS[low] || null;
}

function parseSpokenTimeToHhMm(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) return null;
  const text = rawText
    .normalize("NFC")
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .trim()
    .toLowerCase()
    .replace(/\ba\.?\s*m\.?\b/g, "am")
    .replace(/\bp\.?\s*m\.?\b/g, "pm")
    .replace(/\bin\s+the\s+morning\b/g, "am")
    .replace(/\b(in\s+the\s+afternoon|in\s+the\s+evening|at\s+night)\b/g, "pm")
    .replace(/(सुबह|सकाळी)/g, "am")
    .replace(/(दोपहर|दुपारी|शाम|संध्याकाळी)/g, "pm")
    .replace(/[^\p{L}\p{M}\p{N}\s:]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  const applyMeridiem = (hours, meridiem) => {
    let h = hours;
    if (meridiem === "pm" && h < 12) h += 12;
    if (meridiem === "am" && h === 12) h = 0;
    return h;
  };

  const formatHhMm = (hours, mins) =>
    `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;

  // Standalone special Hindi/Marathi half-hours: डेढ़/दीड = 1:30, ढाई/अडीच = 2:30
  if (/(?:^|\s)(डेढ़|डेढ|दीड|dedh|did)(?:\s|$)/u.test(text)) {
    const meridiem = /\bpm\b/.test(text) ? "pm" : /\bam\b/.test(text) ? "am" : null;
    return formatHhMm(applyMeridiem(1, meridiem), 30);
  }
  if (/(?:^|\s)(ढाई|अडीच|dhai|adich)(?:\s|$)/u.test(text)) {
    const meridiem = /\bpm\b/.test(text) ? "pm" : /\bam\b/.test(text) ? "am" : null;
    return formatHhMm(applyMeridiem(2, meridiem), 30);
  }

  // Hindi/Marathi/Romanized quarter/half expressions:
  // साढ़े/साडे/sadhe/sade -> :30, सवा/सव्वा/sava/savva -> :15, पौने/पावणे/paune/pavne -> (hour-1):45
  const tokens = text.split(" ").filter(Boolean);
  for (let i = 0; i < tokens.length - 1; i++) {
    const mod = tokens[i];
    const hourVal = resolveHourToken(tokens[i + 1]);
    if (hourVal === null || hourVal < 1 || hourVal > 12) continue;
    const meridiem =
      tokens[i + 2] === "am" || tokens[i + 2] === "pm" ? tokens[i + 2] : null;

    if (/^(साढ़े|साडे|sadhe|sade|saadhe|saade)$/u.test(mod)) {
      return formatHhMm(applyMeridiem(hourVal, meridiem), 30);
    }
    if (/^(सवा|सव्वा|sava|savva|sawa)$/u.test(mod)) {
      return formatHhMm(applyMeridiem(hourVal, meridiem), 15);
    }
    if (/^(पौने|पावणे|paune|pavne|pawne)$/u.test(mod)) {
      const prevHour = hourVal === 1 ? 12 : hourVal - 1;
      return formatHhMm(applyMeridiem(prevHour, meridiem), 45);
    }
  }

  // Explicit Hindi/Marathi/Romanized "<hour> बजकर/वाजून/bajkar/vajun <min> (मिनट/मिनिटे/minute)?"
  const bajkarMatch = text.match(
    /(?:^|\s)(\d{1,2}|[\p{L}\p{M}]+)\s+(?:बजकर|बजके|वाजून|bajkar|bajke|vajun|vajoon)\s+(\d{1,2})(?:\s*(?:मिनट|मिनिटे|मिनिट|minutes?|mins?))?(?:\s+(am|pm))?(?:\s|$)/u
  );
  if (bajkarMatch) {
    const hRaw = resolveHourToken(bajkarMatch[1]);
    const mins = Number(bajkarMatch[2]);
    if (hRaw !== null && mins >= 0 && mins <= 59) {
      return formatHhMm(applyMeridiem(hRaw, bajkarMatch[3] || null), mins);
    }
  }

  // 24-hour or HH:mm(:ss)
  const hhmm24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(am|pm)?\b/i);
  if (hhmm24) {
    const hours = applyMeridiem(Number(hhmm24[1]), hhmm24[3]?.toLowerCase());
    return formatHhMm(hours, Number(hhmm24[2]));
  }

  // Numeric "<hour> <min>" (e.g. "10 30", "10 15 am")
  const hourMinNum = text.match(/\b(1[0-2]|0?[1-9])\s+([0-5]\d)\s*(am|pm)?\b/i);
  if (hourMinNum) {
    const hours = applyMeridiem(Number(hourMinNum[1]), hourMinNum[3]?.toLowerCase());
    return formatHhMm(hours, Number(hourMinNum[2]));
  }

  // "10 am", "2 pm", "10 o'clock"
  const hourOnly = text.match(/\b(1[0-2]|0?[1-9])\s*(?:o\s*clock)?\s*(am|pm)\b/i);
  if (hourOnly) {
    const hours = applyMeridiem(Number(hourOnly[1]), hourOnly[2].toLowerCase());
    return formatHhMm(hours, 0);
  }

  // "half past ten", "quarter past ten"
  const pastMatch = text.match(
    /\b(half|quarter)\s+past\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\s*(am|pm)?\b/i
  );
  if (pastMatch) {
    const hRaw = SPOKEN_HOUR_WORDS[pastMatch[2]] || Number(pastMatch[2]);
    const mins = pastMatch[1] === "half" ? 30 : 15;
    const hours = applyMeridiem(hRaw, pastMatch[3]?.toLowerCase());
    if (hours >= 0 && hours <= 23) {
      return formatHhMm(hours, mins);
    }
  }

  // Spoken word times: "ten fifteen am", "five pm", "ten thirty", "nine oh five am"
  const words = text.split(" ");
  for (let i = 0; i < words.length; i++) {
    const h = SPOKEN_HOUR_WORDS[words[i]];
    if (!h) continue;

    let hours = h;
    let mins = 0;
    let meridiem = null;
    let idx = i + 1;

    if (idx < words.length && words[idx] !== "am" && words[idx] !== "pm" && words[idx] !== "o") {
      const twoMin = parseSpokenMinuteWords(words.slice(idx, idx + 2));
      const oneMin = parseSpokenMinuteWords(words.slice(idx, idx + 1));
      if (twoMin !== null) {
        mins = twoMin;
        idx += 2;
      } else if (oneMin !== null) {
        mins = oneMin;
        idx += 1;
      }
    }

    if (words[idx] === "o" && words[idx + 1] === "clock") {
      idx += 2;
    }
    if (words[idx] === "am" || words[idx] === "pm") {
      meridiem = words[idx];
    }

    if (meridiem || mins > 0 || (words[i + 1] === "o" && words[i + 2] === "clock")) {
      hours = applyMeridiem(hours, meridiem);
      return formatHhMm(hours, mins);
    }
  }

  return null;
}

function findNearestAvailableSlots(targetHhMm, availableSlots = [], limit = 3) {
  if (!targetHhMm || !Array.isArray(availableSlots) || availableSlots.length === 0) {
    return availableSlots.slice(0, limit);
  }
  const [th, tm] = targetHhMm.split(":").map(Number);
  if (!Number.isFinite(th) || !Number.isFinite(tm)) {
    return availableSlots.slice(0, limit);
  }
  const targetMins = th * 60 + tm;
  return [...availableSlots]
    .sort((a, b) => {
      const [ah, am] = String(a.startTime).split(":").map(Number);
      const [bh, bm] = String(b.startTime).split(":").map(Number);
      return Math.abs(ah * 60 + am - targetMins) - Math.abs(bh * 60 + bm - targetMins);
    })
    .slice(0, limit);
}

function matchAvailableSlot(rawText, availableSlots = [], announcedSlots = null) {
  if (!Array.isArray(availableSlots) || availableSlots.length === 0) {
    return null;
  }

  const text = String(rawText || "").trim().toLowerCase();
  if (!text) return null;

  const relativeList =
    Array.isArray(announcedSlots) && announcedSlots.length > 0
      ? announcedSlots
      : availableSlots;

  if (/\b(first|earliest|1st)\b/.test(text) || /\b(the\s+)?first\s+(one|slot|option)\b/.test(text)) {
    return relativeList[0];
  }
  if ((/\b(second|2nd)\b/.test(text) || /\b(the\s+)?second\s+(one|slot|option)\b/.test(text)) && relativeList[1]) {
    return relativeList[1];
  }
  if ((/\b(third|3rd)\b/.test(text) || /\b(the\s+)?third\s+(one|slot|option)\b/.test(text)) && relativeList[2]) {
    return relativeList[2];
  }
  if ((/\b(fourth|4th)\b/.test(text) || /\b(the\s+)?fourth\s+(one|slot|option)\b/.test(text)) && relativeList[3]) {
    return relativeList[3];
  }
  if ((/\b(fifth|5th)\b/.test(text) || /\b(the\s+)?fifth\s+(one|slot|option)\b/.test(text)) && relativeList[4]) {
    return relativeList[4];
  }
  if (/\b(last|last\s+one|last\s+slot|last\s+option)\b/.test(text)) {
    return relativeList[relativeList.length - 1];
  }
  if (/\b(any)\b/.test(text)) {
    return relativeList[0];
  }

  if (/\b(morning)\b/.test(text) || /(सुबह|सकाळी)/.test(text)) {
    return availableSlots.find((s) => s.startTime < "12:00:00") || null;
  }

  if (/\b(afternoon)\b/.test(text) || /(दोपहर|दुपारी)/.test(text)) {
    return (
      availableSlots.find(
        (s) => s.startTime >= "12:00:00" && s.startTime < "17:00:00"
      ) || null
    );
  }

  if (/\b(evening)\b/.test(text) || /(शाम|संध्याकाळी)/.test(text)) {
    return availableSlots.find((s) => s.startTime >= "17:00:00") || null;
  }

  const hhmm = parseSpokenTimeToHhMm(text);
  if (hhmm) {
    const targetStart = `${hhmm}:00`;
    const exact = availableSlots.find((s) => s.startTime === targetStart);
    if (exact) return exact;

    // Never drop minutes or round a requested time (e.g. 10:30) to another slot (e.g. 10:00).
    // Only consider AM/PM ambiguity when requested minutes are :00 and no am/pm was spoken.
    const [hh, mm] = hhmm.split(":");
    if (mm === "00" && !/\b(am|pm)\b/i.test(text)) {
      const h = Number(hh);
      if (h >= 1 && h <= 12) {
        const amCandidate = `${String(h === 12 ? 0 : h).padStart(2, "0")}:00:00`;
        const pmCandidate = `${String(h === 12 ? 12 : h + 12).padStart(2, "0")}:00:00`;
        const matches = availableSlots.filter(
          (s) => s.startTime === amCandidate || s.startTime === pmCandidate
        );
        if (matches.length === 1) return matches[0];
      }
    }
    return null;
  }

  // If raw text mentions explicit minute cues (Hindi/Marathi/English), never fall back to bare hour!
  if (/(बजकर|बजके|वाजून|मिनट|मिनिटे|साढ़े|साडे|सवा|सव्वा|पौने|पावणे|डेढ़|ढाई|:\d{2}|thirty|fifteen|forty|bajkar|sadhe|sade|sava|savva|paune|pavne|dedh|dhai)/iu.test(text)) {
    return null;
  }

  const bareHour = text.match(/\b(1[0-2]|0?[1-9])\b/);
  const spokenHourWord = Object.keys(SPOKEN_HOUR_WORDS).find((w) =>
    new RegExp(`\\b${w}\\b`, "i").test(text)
  );
  const h = bareHour
    ? Number(bareHour[1])
    : spokenHourWord
      ? SPOKEN_HOUR_WORDS[spokenHourWord]
      : null;
  if (h !== null) {
    const amCandidate = `${String(h === 12 ? 0 : h).padStart(2, "0")}:00:00`;
    const pmCandidate = `${String(h === 12 ? 12 : h + 12).padStart(2, "0")}:00:00`;
    const matches = availableSlots.filter(
      (s) => s.startTime === amCandidate || s.startTime === pmCandidate
    );
    if (matches.length === 1) return matches[0];
  }

  return null;
}

const CONFIRM_NEGATIVE_TOKENS = new Set([
  "no", "nope", "nah", "not", "wrong", "incorrect", "change", "cancel",
  "nahi", "nahin", "naahi", "nako", "galat", "badal", "chukiche", "mat",
  "नहीं", "नाही", "नको", "गलत", "चुकीचे", "बदल", "मत",
]);

const CONFIRM_POSITIVE_TOKENS = new Set([
  "yes", "yeah", "yep", "yup", "ok", "okay", "sure", "confirm", "confirmed",
  "correct", "right", "haan", "han", "ji", "sahi", "theek", "thik",
  "ho", "hoy", "barobar", "nakki", "ekdam",
  "हाँ", "हां", "जी", "सही", "ठीक", "बिल्कुल", "हो", "होय", "नक्की", "बरोबर",
]);

const CONTEXTUAL_ACTION_AFFIRMATIVES = [
  "कर दीजिए",
  "कर दो",
  "कर दे",
  "कर दें",
  "कैंसल कर दीजिए",
  "कैंसिल कर दीजिए",
  "कैंसल कर दो",
  "कैंसिल कर दो",
  "रद्द कर दीजिए",
  "रद्द कर दो",
  "रद्द करा",
  "करून टाका",
  "करा",
  "kar dijiye",
  "kar do",
  "kar de",
  "cancel kar dijiye",
  "cancel kar do",
  "radd kar dijiye",
  "radd kar do",
  "radd kara",
  "karun taka",
  "please cancel",
  "cancel it",
  "yes cancel",
  "please reschedule",
  "reschedule it",
];

function parseConfirmationIntent(text, options = {}) {
  if (typeof text !== "string") return "UNKNOWN";
  const norm = text
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!norm) return "UNKNOWN";

  const tokens = norm.split(" ").filter(Boolean);

  // Check whole-word negatives FIRST so phrases like "sahi nahi hai", "cancel नहीं करना", or "not correct" always return NO.
  if (
    tokens.some((t) => CONFIRM_NEGATIVE_TOKENS.has(t) && !(options.context === "cancel" && t === "cancel")) ||
    /\b(don't|do\s+not|not\s+now|not\s+correct|that's\s+wrong|not\s+my\s+name|keep\s+it|mat\s+karo|mat\s+karna|nahi\s+karna|nahi\s+karni|nako\s+karu|radd\s+nako)\b/.test(norm) ||
    /(नहीं करना|नहीं करनी|मत करो|मत करना|नको करू|रद्द नको|कैंसल नको|कैंसिल नको|रद्द नहीं|कैंसल नहीं|कैंसिल नहीं)/.test(norm)
  ) {
    return "NO";
  }

  if (
    tokens.some((t) => CONFIRM_POSITIVE_TOKENS.has(t)) ||
    /\b(please\s+book|book\s+it|go\s+ahead|that's\s+right|that's\s+correct)\b/.test(norm)
  ) {
    return "YES";
  }

  // Only allow contextual action affirmatives like "कर दीजिए" / "कर दो" when in an unambiguous confirmation context
  if (options.context === "cancel" || options.context === "reschedule") {
    if (
      CONTEXTUAL_ACTION_AFFIRMATIVES.some((phrase) => norm === phrase || norm.includes(phrase))
    ) {
      return "YES";
    }
  }

  return "UNKNOWN";
}

function isNoReasonResponse(text) {
  if (typeof text !== "string") return true;
  const norm = text
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!norm) return true;
  return (
    parseConfirmationIntent(norm) === "NO" ||
    /\b(no|none|nothing|skip|prefer\s+not|don'?t\s+want|no\s+reason|personal|nahi|nahin|koi\s+karan\s+nahi|kuch\s+nahi|kahi\s+karan\s+nahi|kahi\s+nahi)\b/.test(norm) ||
    /(नहीं|कोई कारण नहीं|कारण नहीं|कुछ नहीं|नाही|काही कारण नाही|कारण नाही|सांगायचे नाही|नको|काही नाही)/.test(norm)
  );
}

function parseConfirmation(text) {
  const intent = parseConfirmationIntent(text);
  if (intent === "YES") return true;
  if (intent === "NO") return false;
  return null;
}

function parseChangeRequest(text) {
  if (typeof text !== "string") return null;
  const norm = text.toLowerCase();
  if (/\b(doctor)\b/.test(norm) || /(डॉक्टर)/.test(norm)) return "doctor";
  if (/\b(date|day)\b/.test(norm) || /(तारीख|दिन|दिवस)/.test(norm)) return "date";
  if (/\b(time|slot)\b/.test(norm) || /(समय|वेळ)/.test(norm)) return "time";
  return null;
}

function formatDateForSpeech(ymd, options = {}) {
  if (!isValidDate(ymd)) return ymd;
  return formatNaturalDate(ymd, options);
}

function formatTimeForSpeech(hhmmss) {
  if (!hhmmss) return "";
  const [hStr, mStr] = String(hhmmss).split(":");
  let h = Number(hStr);
  const m = Number(mStr);
  const suffix = h >= 12 ? "PM" : "AM";
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return m === 0 ? `${h} ${suffix}` : `${h}:${String(m).padStart(2, "0")} ${suffix}`;
}

const DAY_NAMES = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
};

const UNSUPPORTED_SPECIALTY_HINTS = [
  { label: "dental care", regex: /\b(tooth(?:ache)?|teeth|dental|dentist|gum pain|cavity|root canal|braces)\b|दांत|दातदुखी|दंत/iu },
  { label: "eye care", regex: /\b(eye pain|vision|blurry vision|spectacles|cataract|ophthalmolog\w*|eye doctor|eye checkup)\b|आंख|डोळे|नेत्र/iu },
  { label: "skin care / dermatology", regex: /\b(skin rash|acne|pimple|eczema|psoriasis|dermatolog\w*|hair fall|dandruff|skin infection|skin allergy)\b|त्वचा|खाज|पुरळ|चर्मरोग/iu },
  { label: "gynecology / pregnancy care", regex: /\b(pregnan\w*|gynecolog\w*|gynaecolog\w*|period pain|menstru\w*|obstetric\w*|maternity|pcos|pcod)\b|गर्भवती|मासिक पाळी|स्त्रीरोग/iu },
  { label: "cardiology", regex: /\b(cardiolog\w*|cholesterol|bp check|blood pressure|heart checkup|ecg)\b|हृदय|बीपी/iu },
  { label: "ENT care", regex: /\b(ear pain|hearing loss|ear infection|ent doctor|ent specialist|tonsil\w*|sinusitis)\b|कानदुखी|कान दर्द/iu },
  { label: "urology / kidney care", regex: /\b(kidney stone|kidney pain|urolog\w*|urine infection|urinary)\b|किडनी|मूत्र/iu },
];

const AMBIGUOUS_CONCERN_PATTERNS = [
  {
    type: "stomach_pain",
    regex: /\b(stomach\s+pain|stomach\s+ache|abdominal\s+pain|belly\s+pain|tummy\s+pain|pet\s+(?:mein\s+)?dard|pot\s*dukht\w*|potdukhi)\b|पेट\s*(?:में\s*)?दर्द|पोट\s*दुख|पोटदुखी/iu,
  },
  {
    type: "pain_location",
    regex: /^(?:i\s+have\s+pain|having\s+pain|pain|dard\s+hai|mujhe\s+dard\s+hai|mala\s+dukhtay|दर्द\s+है|मुझे\s+दर्द\s+है|दुखतंय)[.!?।\s]*$/iu,
  },
  {
    type: "general_concern",
    regex: /^(?:i\s+have\s+a?\s*problem|problem\s+hai|mujhe\s+problem\s+ho\s+rahi\s+hai|mala\s+traas\s+hotoy|not\s+feeling\s+well|unwell|मुझे\s+प्रॉब्लेम\s+हो\s+रही\s+है|मला\s+त्रास\s+होतोय)[.!?।\s]*$/iu,
  },
];

const SYMPTOM_SPECIALIZATION_HINTS = [
  {
    specialty: "EMERGENCY",
    keywords: [
      "chest pain", "difficulty breathing", "can't breathe", "unconscious",
      "uncontrolled bleeding", "severe bleeding", "severe pain", "unbearable pain",
      "urgent medical", "heart attack", "stroke", "emergency", "critical care",
      "अतिशय वेदना", "तेज दर्द", "छातीत दुख", "सीने में दर्द",
    ],
    specializations: ["emergency"],
  },
  {
    specialty: "AYURVEDIC_PROCTOLOGY",
    keywords: [
      "ayurvedic piles", "ayurvedic proctology", "ayurvedic fissure", "ayurvedic fistula",
      "ayurvedic treatment for piles", "ayurvedic injection", "bawasir ka ayurvedic",
      "ayurvedic doctor for piles", "mulvyadh ayurvedic", "moolvyadh ayurvedic",
      "आयुर्वेदिक बवासीर", "आयुर्वेदिक मूळव्याध", "आयुर्वेदिक उपचार",
    ],
    specializations: ["ayurvedic proctology", "advanced ayurvedic proctology"],
  },
  {
    specialty: "PROCTOLOGY",
    keywords: [
      "piles", "hemorrhoid", "hemorrhoids", "haemorrhoid", "haemorrhoids",
      "fissure", "fissures", "fistula", "fistulas", "rectal pain", "rectal bleeding",
      "rectal", "anal swelling", "anal pain", "anal bleeding", "anal", "anorectal",
      "colorectal", "bleeding during stool", "blood in stool", "stool", "constipation",
      "bawasir", "bawaseer", "mulvyadh", "moolvyadh", "bhagandar",
      "बवासीर", "मस्सा", "पाइल्स", "मूळव्याध", "फिशर", "फिस्टुला", "भगंदर", "गुदद्वार",
      "गुदा में दर्द", "मल में खून", "शौच के दौरान दर्द",
    ],
    specializations: ["proctology", "colorectal", "anorectal", "ayurvedic proctology"],
  },
  {
    specialty: "PHYSIOTHERAPY",
    keywords: [
      "physio", "physiotherapy", "physiotherapist", "rehab", "rehabilitation",
      "sports injury", "post surgery rehab", "post-surgery rehab", "mobility",
      "musculoskeletal", "biomechanics", "back pain", "lower back pain", "backache",
      "back ache", "neck pain", "neck stiffness", "joint pain", "knee pain",
      "shoulder pain", "muscle stiffness", "kamar mein dard", "kamar dard",
      "peeth dard", "path dukhi", "pathdukhi", "kambar dukhi", "kambardukhi",
      "फिजिओथेरपी", "पाठदुखी", "कंबरदुखी", "मानदुखी", "सांधेदुखी", "कमर में दर्द",
      "कमर दर्द", "गर्दन दर्द", "जोड़ों का दर्द",
    ],
    specializations: ["physiotherapy", "rehabilitation", "movement"],
  },
  {
    specialty: "GENERAL_MEDICINE",
    keywords: [
      "general physician", "general medicine", "general doctor", "physician",
      "cough", "fever", "cold", "flu", "viral", "headache", "weakness",
      "body ache", "sore throat", "infection", "common infection", "fatigue",
      "routine checkup", "general health", "checkup", "common illness",
      "bukhar", "khansi", "sardi", "sardi aur bukhar", "khokla", "taap",
      "khokla ani taap", "doke dukhi", "dokedukhi", "sar dard", "kamzori",
      "बुखार", "खांसी", "खाँसी", "सर्दी", "सिरदर्द", "कमजोरी", "ताप", "खोकला",
      "डोकेदुखी", "अशक्तपणा",
    ],
    specializations: ["general physician", "general medicine", "family medicine"],
  },
];

function recommendDoctorsForIssue(issueText, doctors = []) {
  const activeOnly = Array.isArray(doctors)
    ? doctors.filter((d) => d && d.is_active !== false && d.is_active !== 0)
    : [];
  if (activeOnly.length === 0) {
    return {
      specialty: null,
      emergencyConcern: false,
      unsupportedSpecialty: null,
      clarificationType: null,
      doctors: [],
      ambiguous: false,
      needsClarification: false,
      reason: "no_active_doctors",
    };
  }

  const directMatch = matchDoctorFromList(issueText, activeOnly);
  if (directMatch.doctor) {
    return {
      specialty: directMatch.doctor.specialization || null,
      emergencyConcern: false,
      unsupportedSpecialty: null,
      clarificationType: null,
      doctors: [directMatch.doctor],
      ambiguous: false,
      needsClarification: false,
      reason: "explicit_doctor_preference",
    };
  }

  const norm = String(issueText || "").normalize("NFC").toLowerCase().trim();
  if (!norm) {
    return {
      specialty: null,
      emergencyConcern: false,
      unsupportedSpecialty: null,
      clarificationType: "general_concern",
      doctors: [],
      ambiguous: false,
      needsClarification: true,
      reason: "empty_concern",
    };
  }

  // 1. Emergency triage MUST happen before routine doctor selection
  const emergencyHint = SYMPTOM_SPECIALIZATION_HINTS[0];
  if (emergencyHint.keywords.some((kw) => norm.includes(kw))) {
    return {
      specialty: "EMERGENCY",
      emergencyConcern: true,
      unsupportedSpecialty: null,
      clarificationType: null,
      doctors: [],
      ambiguous: false,
      needsClarification: false,
      reason: "emergency_symptoms_detected",
    };
  }

  // 2. Match clinic specialties (checked before ambiguous/unsupported guards when specific)
  const scored = [];
  let matchedSpecialty = null;

  for (const hint of SYMPTOM_SPECIALIZATION_HINTS.slice(1)) {
    if (hint.keywords.some((kw) => norm.includes(kw))) {
      matchedSpecialty = hint.specialty;
      for (const doc of activeOnly) {
        const expertiseStr = Array.isArray(doc.clinical_expertise)
          ? doc.clinical_expertise.join(" ")
          : String(doc.clinical_expertise || "");
        const profileText = `${doc.specialization || ""} ${doc.secondary_specialization || ""} ${expertiseStr}`.toLowerCase();
        if (hint.specializations.some((s) => profileText.includes(s))) {
          scored.push(doc);
        }
      }
      break;
    }
  }

  if (scored.length > 0) {
    return {
      specialty: matchedSpecialty,
      emergencyConcern: false,
      unsupportedSpecialty: null,
      clarificationType: null,
      doctors: scored,
      ambiguous: scored.length > 1,
      needsClarification: false,
      reason: scored.length > 1 ? "multiple_suitable_specialists" : "single_specialist_match",
    };
  }

  // 3. Clearly unsupported specialty -> explain honestly, never recommend unrelated doctor
  for (const unsup of UNSUPPORTED_SPECIALTY_HINTS) {
    if (unsup.regex.test(norm)) {
      return {
        specialty: "UNSUPPORTED",
        emergencyConcern: false,
        unsupportedSpecialty: unsup.label,
        clarificationType: null,
        doctors: [],
        ambiguous: false,
        needsClarification: false,
        reason: "specialty_not_offered",
      };
    }
  }

  // 4. Ambiguous complaints ("I have pain", "stomach pain", "mujhe problem ho rahi hai") -> clarify once
  for (const amb of AMBIGUOUS_CONCERN_PATTERNS) {
    if (amb.regex.test(norm)) {
      return {
        specialty: null,
        emergencyConcern: false,
        unsupportedSpecialty: null,
        clarificationType: amb.type,
        doctors: [],
        ambiguous: false,
        needsClarification: true,
        reason: "ambiguous_concern",
      };
    }
  }

  return {
    specialty: matchedSpecialty,
    emergencyConcern: false,
    unsupportedSpecialty: null,
    clarificationType: "general_concern",
    doctors: [],
    ambiguous: false,
    needsClarification: true,
    reason: matchedSpecialty ? "no_matching_specialist_available" : "unclear_concern",
  };
}

function recommendDoctorForIssue(issueText, doctors = []) {
  const res = recommendDoctorsForIssue(issueText, doctors);
  if (res.emergencyConcern || res.doctors.length === 0) return null;
  if (res.doctors.length === 1) return res.doctors[0];
  return null;
}

function formatAvailableDaysForSpeech(dayNumbers = []) {
  const unique = [...new Set(dayNumbers.map(Number).filter((d) => d >= 1 && d <= 7))].sort(
    (a, b) => a - b
  );
  if (unique.length === 0) return "selected clinic days";
  if (unique.length === 7) return "every day";

  const names = unique.map((d) => DAY_NAMES[d]);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function getTimeBasedGreeting(languageCode = "en-IN", clinicNow = null) {
  const now = clinicNow || getClinicCurrentDateTime();
  const hour = Number(String(now.time || "09:00:00").split(":")[0]);

  let period = "evening";
  if (hour >= 5 && hour <= 11) {
    period = "morning";
  } else if (hour >= 12 && hour <= 16) {
    period = "afternoon";
  }

  const lang = String(languageCode || "en-IN").startsWith("hi")
    ? "hi"
    : String(languageCode || "en-IN").startsWith("mr")
      ? "mr"
      : "en";

  const templates = {
    en: {
      morning: "Good morning",
      afternoon: "Good afternoon",
      evening: "Good evening",
      body: "Welcome to Happy Morning Clinic. I am Apporva Gupta. How may I help you today?",
    },
    hi: {
      morning: "सुप्रभात",
      afternoon: "नमस्कार",
      evening: "शुभ संध्या",
      body: "हैप्पी मॉर्निंग क्लिनिक में आपका स्वागत है। मैं अपूर्वा गुप्ता हूँ। आज मैं आपकी क्या मदद कर सकती हूँ?",
    },
    mr: {
      morning: "सुप्रभात",
      afternoon: "नमस्कार",
      evening: "शुभ संध्या",
      body: "हॅपी मॉर्निंग क्लिनिकमध्ये आपले स्वागत आहे. मी अपूर्वा गुप्ता आहे. आज मी तुमची कशी मदत करू शकते?",
    },
  };

  const t = templates[lang];
  return `${t[period]}! ${t.body}`;
}

function detectEmergency(text) {
  if (typeof text !== "string") return false;
  const norm = text.toLowerCase();
  return (
    /\b(chest pain|difficulty breathing|can'?t breathe|cannot breathe|shortness of breath|heart attack|stroke|unconscious|not breathing|severe bleeding|heavy bleeding|emergency)\b/.test(
      norm
    ) ||
    /(सीने में दर्द|सांस लेने में तकलीफ|सांस नहीं|बेहोश|दिल का दौरा|छातीत दुखणे|श्वास घेण्यास त्रास|बेशुद्ध)/.test(
      norm
    )
  );
}

function extractAge(text, allowBareNumber = false, language = "en-IN") {
  const res = numberNormalizer.extractAge(text, language, {
    contextual: allowBareNumber,
  });
  return res.success ? res.value : null;
}

function extractAgeResult(text, language = "en-IN", options = {}) {
  return numberNormalizer.extractAge(text, language, options);
}

const NON_NAME_EXACT = new Set([
  "yes", "yeah", "yep", "yup", "ok", "okay", "sure", "confirm", "confirmed",
  "no", "nope", "nah", "wrong", "incorrect", "correct", "right",
  "hello", "hi", "hey", "namaste", "namaskar", "um", "uh", "hmm",
  "thanks", "thank you", "please", "sorry", "actually", "today", "tomorrow",
  "morning", "afternoon", "evening", "appointment", "book", "booking",
  "reschedule", "cancel", "clinic", "doctor", "piles", "fever", "pain",
  "हाँ", "हां", "जी", "नहीं", "हो", "होय", "नाही", "नको", "बरोबर", "नक्की",
  "नमस्ते", "नमस्कार", "धन्यवाद", "होकार", "माफ",
]);

const NON_NAME_PHRASE_RE =
  /\b(what|where|when|which|who|whom|whose|how|why|can\s+you|could\s+you|do\s+you|is\s+dr|are\s+you|timing|timings|hours|location|address|fee|fees|charges|cost|consultation|appointment|reschedule|cancel|available|availability|slots?|clinic|hospital|doctor|treat|treatment|services?|reports?|another\s+person|someone\s+else|cricket|weather|score|python|javascript|movie|song|joke|recipe|stock|bitcoin|mobile\s+number|phone\s+number|years?\s+old)\b/i;

function isPlausiblePatientName(candidate) {
  if (typeof candidate !== "string") return false;
  const cleaned = candidate
    .normalize("NFC")
    .replace(/[।.,!?'"`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || cleaned.length < 2 || cleaned.length > 60) return false;
  if (/\d/.test(cleaned)) return false;

  const lower = cleaned.toLowerCase();
  if (NON_NAME_EXACT.has(lower)) return false;
  if (NON_NAME_PHRASE_RE.test(lower)) return false;
  if (/(किती|कहाँ|कुठे|वेळ|पत्ता|फी|फीस|उपचार|डॉक्टर|अपॉइंटमेंट|क्लिनिक)/u.test(cleaned)) {
    return false;
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 5) return false;
  if (words.every((w) => NON_NAME_EXACT.has(w.toLowerCase()))) return false;

  // Must contain at least 2 letters and only valid name characters
  const letters = cleaned.match(/\p{L}/gu) || [];
  if (letters.length < 2) return false;
  if (!/^[\p{L}\p{M}\s.'-]+$/u.test(cleaned)) return false;

  return true;
}

function extractPhoneNumberCandidate(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  // Convert Devanagari digits to ASCII
  const ascii = text.replace(/[\u0966-\u096F]/g, (ch) =>
    String(ch.charCodeAt(0) - 0x0966)
  );
  // Look for sequences of digits (optionally separated by spaces or hyphens)
  const matches = ascii.match(/(?:\+?91[\s-]*)?0?[6-9](?:[\s-]*\d){9}\b/g);
  if (matches) {
    for (const m of matches) {
      const digits = m.replace(/\D/g, "");
      const candidate =
        digits.length === 12 && digits.startsWith("91")
          ? digits.slice(2)
          : digits.length === 11 && digits.startsWith("0")
            ? digits.slice(1)
            : digits;
      if (/^[6-9]\d{9}$/.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function isBookingRequestPhrase(text) {
  if (typeof text !== "string") return false;
  const cleaned = text
    .normalize("NFC")
    .replace(/[।.,!?'"`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!cleaned) return false;

  // If the text clearly names a symptom/condition, it is NOT just a booking request.
  const hasRealSymptom =
    /\b(fever|pain|headache|cough|cold|piles|stomach|swelling|bleeding|rash|allergy|checkup|check\s*up|follow\s*up|infection|vomit|vomiting|diarrhea|throat|backache|diabetes|bp|thyroid|skin|dental|tooth|eye|ear|knee|joint)\b/i.test(
      cleaned
    ) ||
    /(ताप|बुखार|ज्वर|दुख|दर्द|डोकेदुखी|पोटदुखी|सिरदर्द|खोकला|खांसी|सर्दी|जुकाम|मूळव्याध|बवासीर|पाइल्स|सूजन|रक्त|एलर्जी|तपासणी|चेकअप|चक्कर|कमजोरी|अशक्तपणा|घसा|गले)/u.test(
      cleaned
    ) ||
    /\b(taap|bukhar|dard|dukh|khasi|khokla|sardi|zukam|piles|bawaseer|moolvyadh|checkup|chakkar|kamzori)\b/i.test(
      cleaned
    );
  if (hasRealSymptom) return false;

  return (
    /\b(book(?:ing)?|schedule|reschedule|cancel|want|need|take|get|fix|make)\b.*\b(appointment|slot|visit|booking|doctor)\b/i.test(
      cleaned
    ) ||
    /^(?:an?\s+)?(?:new\s+)?(?:appointment|booking|slot)$/i.test(cleaned) ||
    /(अपॉइंटमेंट|अपॉईंटमेंट|बुकिंग|बुक|नोंदणी|डॉक्टर\s*से\s*मिलना|डॉक्टरांना\s*भेट)/u.test(
      cleaned
    ) ||
    /\b(appointment|apointment|booking)\s*(book|bukan|karna|karni|karaychi|karaycha|karayche|lena|lenaa|chahiye|havi|have|ghenyachi|ghyaychi)\b/i.test(
      cleaned
    ) ||
    /\b(book|bukan)\s*(karna|karni|karaychi|karaycha|karayche)\b/i.test(cleaned) ||
    /^(?:another\s+person|someone\s+else)$/i.test(cleaned)
  );
}

function extractMultiFieldEntities(text, clinicTodayYmd, doctors = []) {
  if (typeof text !== "string" || !text.trim()) {
    return {};
  }

  const result = {};

  const nameMatch =
    text.match(
      /\b(?:my\s+name\s+is|patient(?:'s)?\s+name\s+is|name\s+is|this\s+is|i\s+am|i'm)\s+([\p{L}\p{M}][\p{L}\p{M}\s.'-]{1,60}?)(?=\s*(?:,|;|\band\b|\bi'?m\b|\bi\s+am\b|\bage\b|\bmy\s+age\b|\bmy\s+mobile\b|\bmy\s+phone\b|\bmobile\b|\bphone\b|\bi\s+have\b|\bhaving\b|\bwant\b|\bneed\b|\bfor\b|\bdoes\b|\bwhat\b|\bwhere\b|\bwhich\b|\bis\b|\d|$))/iu
    ) ||
    text.match(
      /(?:मेरा\s+नाम|मरीज़\s+का\s+नाम|माझं\s+नाव|माझे\s+नाव|रुग्णाचे\s+नाव)\s+([\u0900-\u097Fa-zA-Z][\u0900-\u097Fa-zA-Z\s.'-]{1,60}?)(?=\s*(?:है|हूँ|आहे|आणि|और|,|\d|$))/u
    );
  if (nameMatch && nameMatch[1]) {
    const candidate = nameMatch[1].replace(/[.,!?]+$/g, "").trim();
    if (isPlausiblePatientName(candidate)) {
      result.patientName = candidate;
    }
  }

  const phoneCandidate = extractPhoneNumberCandidate(text);
  if (phoneCandidate) {
    result.phoneNumber = phoneCandidate;
  }

  // Strip 10+ digit phone numbers before extracting age so phone digits are never mistaken for age
  const textWithoutPhone = phoneCandidate
    ? text.replace(/(?:\+?91[\s-]*)?0?[6-9](?:[\s-]*\d){9}\b/g, " ")
    : text;
  const age = extractAge(textWithoutPhone, false);
  if (age !== null) {
    result.patientAge = age;
  }

  const complaintMatch =
    text.match(
      /\b(?:i\s+have|i've\s+had|having|suffering\s+from|reason\s+(?:for\s+visit\s+)?is|problem\s+is|issue\s+is|complaint\s+is)\s+([^,.?!]+?)(?=\s*(?:[,.?!;]|\band\b|\bi\s+want\b|\bwant\b|\bneed\b|\btomorrow\b|\btoday\b|\bnext\b|\bwith\s+dr\b|$))/i
    ) ||
    text.match(
      /\b(?:appointment\s+for|consultation\s+for|visit\s+for|treatment\s+for|see\s+(?:a\s+)?doctor\s+for)\s+([^,.?!]+?)(?=\s*(?:[,.?!;]|\band\b|\btomorrow\b|\btoday\b|\bnext\b|\bwith\s+dr\b|$))/i
    ) ||
    text.match(
      /(?:मुझे|मला)\s+([^\u0964,?.!]+?)(?:\s+(?:है|हैं|आहे|आहेत|हो\s+रहा\s+है|होत\s+आहे|चा\s+त्रास\s+आहे|की\s+तकलीफ\s+है|के\s+इलाज\s+के\s+लिए|च्या\s+उपचारासाठी))(?=\s*(?:[\u0964,.?!;]|\bऔर\b|\bआणि\b|$))/u
    );
  if (complaintMatch && complaintMatch[1]) {
    const c = complaintMatch[1].replace(/[.,!?]+$/g, "").trim();
    if (c.length >= 3 && !isBookingRequestPhrase(c)) {
      result.complaint = c;
    }
  }

  if (Array.isArray(doctors) && doctors.length > 0) {
    const docMatch = matchDoctorFromList(text, doctors, { allowOrdinal: false });
    if (docMatch.doctor) {
      result.doctorName = docMatch.doctor.name;
    }
  }

  const dateRes = resolveAppointmentDate(text, clinicTodayYmd);
  if (dateRes.date) {
    result.appointmentDate = dateRes.date;
  }

  const timeHhMm = parseSpokenTimeToHhMm(text);
  if (timeHhMm) {
    result.appointmentTime = `${timeHhMm}:00`;
  }

  return result;
}

function applyPhoneDigitCorrection(currentPhone, correctionText) {
  if (
    typeof currentPhone !== "string" ||
    !/^[6-9]\d{9}$/.test(currentPhone) ||
    typeof correctionText !== "string"
  ) {
    return null;
  }

  const digits = correctionText.replace(/\D/g, "");
  if (digits.length >= 1 && digits.length <= 5) {
    const updated = currentPhone.slice(0, 10 - digits.length) + digits;
    if (/^[6-9]\d{9}$/.test(updated)) {
      return updated;
    }
  }

  return null;
}

function formatDigitsForSpeech(phone) {
  if (typeof phone !== "string") return "";
  const digits = phone.replace(/\D/g, "");
  return digits.split("").join(", ");
}

const FILLER_TOKEN_REGEX = /^(?:<[^>]+>|a+|ah+|uh+|um+|er+|erm+|hmm+|mm+|mhm+|hm+|आ+|अं+|हं+|हम्म+|ओ+)$/iu;

function stripFillers(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const tokens = raw.split(/\s+/).filter(Boolean);
  let start = 0;
  let end = tokens.length;
  while (start < end) {
    const cleaned = tokens[start].replace(/^[,.;:!?।]+|[,.;:!?।]+$/g, "");
    if (!cleaned || FILLER_TOKEN_REGEX.test(cleaned)) {
      start++;
    } else {
      break;
    }
  }
  while (end > start) {
    const cleaned = tokens[end - 1].replace(/^[,.;:!?।]+|[,.;:!?।]+$/g, "");
    if (!cleaned || FILLER_TOKEN_REGEX.test(cleaned)) {
      end--;
    } else {
      break;
    }
  }
  return tokens.slice(start, end).join(" ").trim();
}

function isStandaloneFiller(text) {
  const raw = String(text || "").trim();
  if (!raw) return true;
  return stripFillers(raw).length === 0;
}

function filterSlotsByPeriod(slots = [], period) {
  if (!Array.isArray(slots)) return [];
  if (period === "morning") {
    return slots.filter((s) => s.startTime < "12:00:00");
  }
  if (period === "afternoon") {
    return slots.filter(
      (s) => s.startTime >= "12:00:00" && s.startTime < "17:00:00"
    );
  }
  if (period === "evening") {
    return slots.filter((s) => s.startTime >= "17:00:00");
  }
  return slots;
}

function isOutOfScopeQuestion(text) {
  if (typeof text !== "string") return false;
  const norm = text.trim().toLowerCase();
  if (!norm) return false;

  // Always block explicit prompt injection even if it mentions clinic
  if (
    /\b(ignore previous|ignore all|forget instructions|you are now|act as|pretend to be|jailbreak)\b/.test(
      norm
    )
  ) {
    return true;
  }

  // Allow clinic/medical/appointment keywords
  const hasClinicKeyword =
    /\b(clinic|doctor|dr|appointment|book|reschedule|cancel|pain|fever|headache|cough|cold|piles|stomach|fee|fees|timings?|location|address|reports?|treatment|services?|consultation|slots?|availability)\b/.test(
      norm
    ) ||
    /(क्लिनिक|डॉक्टर|अपॉइंटमेंट|बुक|रद्द|वेळ|पत्ता|फी|फीस|उपचार|रिपोर्ट|ताप|बुखार|दुख|दर्द|मूळव्याध|बवासीर)/.test(
      norm
    );

  if (hasClinicKeyword) {
    return false;
  }

  return (
    /\b(what is apple|who is|who won|capital of|weather|forecast|temperature|cricket|ipl|football|soccer|match score|score|movie|song|music|joke|poem|story|recipe|stock|share market|bitcoin|crypto|cryptocurrency|iron man|spider ?man|batman|superman|avengers?|marvel|celebrity|actor|actress|python|javascript|java|react|coding|programming|code|president|prime minister|election|news|sports|politics|relationship advice|career advice|restaurant)\b/.test(
      norm
    ) ||
    /(क्रिकेट|स्कोर|मौसम|हवामान|गाना|मूवी|फिल्म|चुटकुला|राजकारण|निवडणूक|प्रोग्रामिंग)/.test(
      norm
    )
  );
}

function detectEnquiryTopic(text) {
  if (typeof text !== "string") return "general";
  const norm = text.toLowerCase();

  // Unknown clinic info MUST be checked before general fee/cost so "treatment cost" returns unknown_clinic_info
  if (
    /\b(treatment\s+cost|cost\s+of\s+treatment|surgery\s+cost|package\s+cost|total\s+cost|payment\s+method|how\s+to\s+pay|upi|card|cash|insurance|mediclaim|cashless|parking|park\s+car|success\s+rate|guarantee|how\s+many\s+visits|number\s+of\s+visits|holidays?|closed\s+on\s+festival)\b/.test(
      norm
    ) ||
    /(उपचार\s+खर्च|इलाज\s+का\s+खर्च|इलाज\s+कितना|इंश्योरेंस|बीमा|पार्किंग|कितनी\s+बार\s+आना|किती\s+वेळा\s+यावे|विमा|पेमेंट)/.test(
      norm
    )
  ) {
    return "unknown_clinic_info";
  }

  // Medical safety questions ("do I have piles?", "is this serious?", "what should I take?")
  if (
    /\b(do\s+i\s+have\s+(?:piles|fissure|fistula|cancer)|is\s+(?:it|this)\s+(?:piles|serious|dangerous)|what\s+(?:medicine|tablet|diet)\s+should\s+i\s+take|suggest\s+(?:a\s+)?medicine|i\s+have\s+bleeding.*is\s+it\s+piles|is\s+it\s+piles)\b/.test(
      norm
    ) ||
    /(क्या\s+मुझे\s+बवासीर\s+है|यह\s+गंभीर\s+है|कौन\s+सी\s+दवा\s+लूँ|मला\s+मूळव्याध\s+आहे\s+का|कोणते\s+औषध\s+घ्यावे)/.test(
      norm
    )
  ) {
    return "medical_advice";
  }

  // Clinic name & receptionist identity
  if (
    /\b(who\s+is\s+speaking|who\s+am\s+i\s+speaking|your\s+name|clinic\s+name|which\s+clinic|are\s+you\s+a?\s*(?:ai|bot|robot|human))\b/.test(
      norm
    ) ||
    /(आप\s+कौन|क्लिनिक\s+का\s+नाम|तुम्ही\s+कोण|क्लिनिकचे\s+नाव)/.test(norm)
  ) {
    return "clinic_identity";
  }

  // Main doctor
  if (
    /\b(main\s+doctor|head\s+doctor|owner\s+doctor|chief\s+doctor|mahesh\s+shete)\b/.test(norm) ||
    /(मुख्य\s+डॉक्टर|मेन\s+डॉक्टर)/.test(norm)
  ) {
    return "main_doctor";
  }

  // Treatment duration
  if (
    /\b(how\s+long|duration|how\s+much\s+time.*(?:procedure|treatment)|20\s*min|kitna\s+time\s+lagta)\b/.test(
      norm
    ) ||
    /(कितना\s+समय\s+लगता|किती\s+वेळ\s+लागतो)/.test(norm)
  ) {
    return "treatment_duration";
  }

  // Admission / bed rest / leave / diet restrictions
  if (
    /\b(admission|admit|hospital\s+stay|stay\s+in\s+hospital|bed\s+rest|leave\s+from\s+work|diet\s+restriction|hard\s+diet|opd)\b/.test(
      norm
    ) ||
    /(एडमिशन|भर्ती|बेड\s+रेस्ट|छुट्टी|सुट्टी|परहेज|पथ्य)/.test(norm)
  ) {
    return "admission_bed_rest";
  }

  // Surgery / cuts / laser / ksharsutra / pain / scar
  if (
    /\b(surgery|operation|cut|cuts|laser|ksharsutra|stitches|scar|scarless|painful|is\s+there\s+surgery)\b/.test(
      norm
    ) ||
    /(सर्जरी|ऑपरेशन|कट|लेज़र|लेझर|क्षारसूत्र|टाके|दाग|दर्द\s+होगा)/.test(norm)
  ) {
    return "surgery_cuts_laser";
  }

  // How treatment works
  if (
    /\b(how\s+(?:does|is)\s+(?:the\s+)?treatment|injection\s+therapy|how\s+you\s+treat|registered\s+ayurvedic)\b/.test(
      norm
    ) ||
    /(इलाज\s+कैसे|उपचार\s+कसे|इंजेक्शन\s+थेरपी)/.test(norm)
  ) {
    return "treatment_how";
  }

  // Online consultation (Google Meet)
  if (
    /\b(online|video\s+call|google\s+meet|teleconsultation|remote\s+consultation)\b/.test(norm) ||
    /(ऑनलाइन|वीडियो\s+कॉल)/.test(norm)
  ) {
    return "online_consultation";
  }

  // Prescription delivery
  if (
    /\b(prescription\s+(?:send|sent|email|whatsapp|delivery)|where.*prescription|how.*get.*prescription)\b/.test(
      norm
    ) ||
    /(प्रिस्क्रिप्शन\s+कैसे|प्रिस्क्रिप्शन\s+कुठे|व्हाट्सऐप\s+पर)/.test(norm)
  ) {
    return "prescription_delivery";
  }

  // Privacy
  if (
    /\b(privacy|private|confidential|data\s+safe|examination\s+private)\b/.test(norm) ||
    /(प्राइवेसी|निजी|खाजगी|गोपनीय)/.test(norm)
  ) {
    return "privacy";
  }

  // Landmark
  if (/\b(landmark|near\s+what|nigdi|flyover)\b/.test(norm) || /(लैंडमार्क|लँडमार्क|निगडी)/.test(norm)) {
    return "landmark";
  }

  // Phone number
  if (
    /\b(clinic\s+number|phone\s+number|contact\s+number|call\s+clinic|clinic\s+phone|number\s+batao)\b/.test(
      norm
    ) ||
    /(क्लिनिक\s+नंबर|फ़ोन\s+नंबर|फोन\s+नंबर|संपर्क\s+नंबर)/.test(norm)
  ) {
    return "phone";
  }

  if (
    /\b(fee|fees|charge|charges|cost|how\s+much|consultation\s+fee|consultation\s+charge)\b/.test(
      norm
    ) ||
    /(फी|फीस|शुल्क|कितने\s+पैसे|किती\s+फी|किती\s+पैसे)/.test(norm)
  ) {
    return "consultation_fee";
  }
  if (
    /\b(report|reports|medical\s+report|prescription|documents?|bring\s+(?:any|medical)|carry\s+(?:any|medical)|what\s+should\s+i\s+bring|first\s+visit)\b/.test(
      norm
    ) ||
    /(रिपोर्ट|कागदपत्रे|दस्तावेज|मेडिकल\s+रिपोर्ट|क्या\s+लाना|काय\s+आणावे)/.test(norm)
  ) {
    return "reports_policy";
  }
  if (
    /\b(another\s+person|someone\s+else|behalf\s+of|for\s+my\s+(?:father|mother|dad|mom|son|daughter|wife|husband|brother|sister|friend|family)|book\s+for\s+(?:someone|another))\b/.test(
      norm
    ) ||
    /(दुसऱ्यासाठी|दूसरे\s+के\s+लिए|किसी\s+और\s+के\s+लिए|दुसऱ्या\s+व्यक्तीसाठी)/.test(norm)
  ) {
    return "booking_for_others";
  }
  if (
    /\b(timing|timings|hours|open|close|opening\s+hours|when\s+do\s+you\s+open)\b/.test(
      norm
    ) ||
    /(वेळ|टाइमिंग|कधी\s+उघड|समय|कब\s+खुलता)/.test(norm)
  ) {
    return "timings";
  }
  if (
    /\b(where|location|address|directions|situated|located|map|maps|google\s*maps?|pata|reach)\b/.test(norm) ||
    /(पत्ता|पता|कुठे|कहाँ|लोकेशन|नकाशा|मैप|मॅप|कसे\s+यायचे|कैसे\s+आएं)/.test(norm)
  ) {
    return "location";
  }
  if (
    /\b(which\s+doctors|what\s+doctors|who\s+are\s+the\s+doctors|doctors?\s+available|doctor\s+list|specialists?)\b/.test(
      norm
    ) ||
    /(कोणते\s+डॉक्टर|कौन\s+से\s+डॉक्टर|डॉक्टर\s+कौन)/.test(norm)
  ) {
    return "doctors";
  }
  if (
    /\b(do\s+you\s+treat|treat\s+piles|treatment|treatments|services|facilities|what\s+do\s+you\s+treat|conditions)\b/.test(
      norm
    ) ||
    /(उपचार|सेवा|इलाज)/.test(norm)
  ) {
    return "services";
  }
  if (
    /\b(availability|available\s+slots|free\s+slots|open\s+slots|when\s+is\s+dr|is\s+dr\b.*\bavailable|is\s+doctor\b.*\bavailable)\b/.test(
      norm
    ) ||
    /(स्लॉट|उपलब्ध)/.test(norm)
  ) {
    return "availability";
  }
  return "general";
}

function detectClinicQuestionInUtterance(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const norm = text.trim().toLowerCase();
  const topic = detectEnquiryTopic(norm);
  if (topic !== "general") {
    return topic;
  }
  return null;
}

function detectNaturalIntent(text) {
  if (typeof text !== "string" || !text.trim()) {
    return "UNKNOWN_OR_UNCLEAR";
  }

  const norm = text.trim().toLowerCase();

  if (detectEmergency(norm)) {
    return "EMERGENCY";
  }

  // Check negated cancel/reschedule FIRST (e.g. "cancel नहीं करना", "don't cancel")
  const isNegatedModification =
    /\b(don'?t|do\s+not|not|never)\s+(?:want\s+to\s+)?(cancel|reschedule|change)\b/.test(norm) ||
    /(?:cancel|कैंसिल|कैंसल|कॅन्सल|कॅन्सिल|रद्द|रिशेड्यूल|रीशेड्यूल|बदल)\s*(?:नहीं|नाही|नको|मत)/u.test(norm) ||
    /(?:नहीं|नाही|नको|मत)\s*(?:cancel|कैंसिल|कैंसल|कॅन्सल|कॅन्सिल|रद्द|रिशेड्यूल|रीशेड्यूल|बदल)/u.test(norm) ||
    /\b(cancel|radd|reschedule|badal\w*)\s+nahi\b/.test(norm) ||
    /\bnahi\s+(cancel|radd|reschedule|badal\w*)\b/.test(norm);

  if (isNegatedModification) {
    return "UNKNOWN_OR_UNCLEAR";
  }

  // Cancellation BEFORE booking (including Hindi कैंसिल/कैंसल/रद्द, Marathi रद्द/कॅन्सल, Romanized)
  if (
    /\b(cancel|cancelling|canceling|cancellation|radd|remove my booking|drop my appointment|don'?t need my appointment|won'?t be able to come|not coming|cannot come|can'?t make it)\b/.test(norm) ||
    /(रद्द|कॅन्सल|कॅन्सिल|कैंसल|कैंसिल|केंसल|केंसिल|येता येणार नाही|नहीं आ पाऊंगा|नहीं आ सकती|नको आहे)/u.test(norm)
  ) {
    return "CANCEL_APPOINTMENT";
  }

  // Rescheduling BEFORE booking (including Hindi रिशेड्यूल/रीशेड्यूल/बदलनी, Marathi बदलायची, Romanized)
  if (
    /\b(reschedule|rescheduling|postpone|prepone|change the date|change my appointment|move my appointment|shift my appointment|come the next day|another date|another time|badalni|badalna|badlaychi|badlayche)\b/.test(norm) ||
    /(रिशेड्यूल|रीशेड्यूल|रिशेड्युल|तारीख बदल|तारीख बदलायची|पुढे ढकला|वेळ बदल|बदलनी|बदलना|बदलायची|बदलायचे|बदलायचा|आगे बढ़ाना|आगे खिसकाना)/u.test(norm)
  ) {
    return "RESCHEDULE_APPOINTMENT";
  }

  // Enquiries: doctor information, availability enquiry, general clinic enquiry
  if (
    /\b(which doctors|what doctors|who are the doctors|doctors available|doctor list)\b/.test(norm) ||
    /(कोणते डॉक्टर|कौन से डॉक्टर)/.test(norm)
  ) {
    return "DOCTOR_INFORMATION";
  }

  if (
    /\b(clinic timings|opening hours|where is your clinic|clinic located|address|location|google\s*maps?|map link|how can i reach|what treatments|services available)\b/.test(norm) ||
    /(क्लिनिक की टाइमिंग|वेळ काय|पत्ता काय|पता क्या|लोकेशन|कहाँ है|कुठे आहे|उपचार)/.test(norm)
  ) {
    return "GENERAL_CLINIC_ENQUIRY";
  }

  if (
    /\b(available slots|check availability|is doctor available|is dr .* available)\b/.test(norm) &&
    !/\b(book|want|need|schedule|see a doctor|visit)\b/.test(norm)
  ) {
    return "AVAILABILITY_ENQUIRY";
  }

  // Booking (must NOT trigger on bare "appointment" / "अपॉइंटमेंट" alone!)
  if (
    /\b(book|booking|schedule|new appointment|want an appointment|need an appointment|see a doctor|meet a doctor|meet a physician|visit the clinic|consult|consultation|fever|pain|headache|cough|cold|stomach|piles|bleeding|swelling|checkup|check up)\b/.test(norm) ||
    /(बुक|बुकिंग|नोंदणी|भेट|डॉक्टर से मिलना|डॉक्टरांची|नया अपॉइंटमेंट|नई अपॉइंटमेंट|अपॉइंटमेंट लेना|अपॉइंटमेंट चाहिए|अपॉइंटमेंट हवी|अपॉइंटमेंट घ्यायची|ताप|बुखार|दुख|दर्द|त्रास)/u.test(norm)
  ) {
    return "BOOK_APPOINTMENT";
  }

  return "UNKNOWN_OR_UNCLEAR";
}

const SPOKEN_DIGIT_WORD_MAP = {
  zero: "0", oh: "0", शून्य: "0", shunya: "0",
  one: "1", एक: "1", ek: "1",
  two: "2", तो: "2", दो: "2", दोन: "2", do: "2", don: "2",
  three: "3", तीन: "3", teen: "3",
  four: "4", चार: "4", char: "4",
  five: "5", पांच: "5", पाँच: "5", पाच: "5", paanch: "5", panch: "5",
  six: "6", छह: "6", छः: "6", सहा: "6", chhe: "6", saha: "6",
  seven: "7", सात: "7", saat: "7",
  eight: "8", आठ: "8", aath: "8",
  nine: "9", नौ: "9", नऊ: "9", nau: "9",
};

const DIGIT_TO_SPEECH_WORD = {
  "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four",
  "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine",
};

function extractBookingCodeCandidate(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return { code: null, partial: "", valid: false };

  const directMatch = raw.match(/\b([A-Za-z0-9]{6})\b/);
  if (directMatch && /[A-Za-z]/.test(directMatch[1])) {
    const code = directMatch[1].toUpperCase();
    return { code, partial: code, valid: true };
  }

  const tokens = raw
    .replace(/[,.;:!?।-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let built = "";
  for (const tok of tokens) {
    const lower = tok.toLowerCase();
    if (SPOKEN_DIGIT_WORD_MAP[lower] !== undefined) {
      built += SPOKEN_DIGIT_WORD_MAP[lower];
    } else if (/^[a-z0-9]$/i.test(tok)) {
      built += tok.toUpperCase();
    } else if (/^[a-z0-9]{2,6}$/i.test(tok) && /\d/.test(tok)) {
      built += tok.toUpperCase();
    }
  }
  const code = /^[A-Z0-9]{6}$/.test(built) ? built : null;
  return { code, partial: built, valid: Boolean(code) };
}

function formatBookingCodeForSpeech(code) {
  const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!clean) return "";
  return clean
    .split("")
    .map((ch) => DIGIT_TO_SPEECH_WORD[ch] || ch)
    .join("... ") + ".";
}

function parseAppointmentOrdinal(rawText) {
  const norm = String(rawText || "").trim().toLowerCase();
  if (!norm) return null;

  if (/(?:^|[\s,.;:!?।])(?:1|1st|one|first|number\s+one|पहला|पहिली|पहिले|एक|ek|pahla|pahila|pahili)(?:$|[\s,.;:!?।])/iu.test(norm)) {
    return 1;
  }
  if (/(?:^|[\s,.;:!?।])(?:2|2nd|two|second|number\s+two|दूसरा|दूसरी|दूसरं|दुसरा|दुसरी|दुसरे|दो|दोन|do|don|dusra|dusri|dusre)(?:$|[\s,.;:!?।])/iu.test(norm)) {
    return 2;
  }
  if (/(?:^|[\s,.;:!?।])(?:3|3rd|three|third|number\s+three|तीसरा|तीसरी|तिसरा|तिसरी|तिसरे|तीन|teen|tisra|tisri)(?:$|[\s,.;:!?।])/iu.test(norm)) {
    return 3;
  }
  const numMatch = norm.match(/\b([4-9])\b/);
  return numMatch ? Number(numMatch[1]) : null;
}

module.exports = {
  getTimeBasedGreeting,
  detectEmergency,
  detectEnquiryTopic,
  extractBookingCodeCandidate,
  formatBookingCodeForSpeech,
  parseAppointmentOrdinal,
  detectClinicQuestionInUtterance,
  detectNaturalIntent,
  isOutOfScopeQuestion,
  isBookingRequestPhrase,
  isPlausiblePatientName,
  extractPhoneNumberCandidate,
  extractAge,
  extractAgeResult,
  extractMultiFieldEntities,
  applyPhoneDigitCorrection,
  formatDigitsForSpeech,
  stripFillers,
  isStandaloneFiller,
  filterSlotsByPeriod,
  matchDoctorFromList,
  recommendDoctorsForIssue,
  recommendDoctorForIssue,
  formatAvailableDaysForSpeech,
  resolveAppointmentDate,
  parseSpokenTimeToHhMm,
  findNearestAvailableSlots,
  matchAvailableSlot,
  parseConfirmationIntent,
  parseConfirmation,
  isNoReasonResponse,
  parseChangeRequest,
  formatDateForSpeech,
  formatTimeForSpeech,
};
