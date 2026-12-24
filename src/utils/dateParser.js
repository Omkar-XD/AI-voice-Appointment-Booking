"use strict";

const CLINIC_TIMEZONE = "Asia/Kolkata";

function getTodayInKolkata(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINIC_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

function isValidYmd(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ""))) return false;
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function getDayOfWeekUtc(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const WEEKDAY_PATTERNS = [
  { day: 0, regex: /(?:^|[\s,.;:!?।])(?:sunday(?:la)?|sun|रविवार(?:ी)?|रविवारला|raviwar(?:i|la)?|ravivar(?:i|la)?|ravivaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
  { day: 1, regex: /(?:^|[\s,.;:!?।])(?:monday(?:la)?|mon|सोमवार(?:ी)?|सोमवारला|somwar(?:i|la)?|somvar(?:i|la)?|somvaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
  { day: 2, regex: /(?:^|[\s,.;:!?।])(?:tuesday(?:la)?|tues?(?:la)?|मंगळवार(?:ी)?|मंगळवारला|मंगलवार(?:ी)?|mangalwar(?:i|la)?|mangalvar(?:i|la)?|mangalvaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
  { day: 3, regex: /(?:^|[\s,.;:!?।])(?:wednesday(?:la)?|wed(?:la)?|बुधवार(?:ी)?|बुधवारला|budhwar(?:i|la)?|budhvar(?:i|la)?|budhvaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
  { day: 4, regex: /(?:^|[\s,.;:!?।])(?:thursday(?:la)?|thurs?(?:la)?|thu(?:la)?|गुरुवार(?:ी)?|गुरुवारला|गुरूवार(?:ी)?|guruwar(?:i|la)?|guruvar(?:i|la)?|guruvaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
  { day: 5, regex: /(?:^|[\s,.;:!?।])(?:friday(?:la)?|fri(?:la)?|शुक्रवार(?:ी)?|शुक्रवारला|shukrawar(?:i|la)?|shukravar(?:i|la)?|shukrwari|shukravaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
  { day: 6, regex: /(?:^|[\s,.;:!?।])(?:saturday(?:la)?|sat(?:la)?|शनिवार(?:ी)?|शनिवारला|shaniwar(?:i|la)?|shanivar(?:i|la)?|shanivaar(?:la)?)(?:$|[\s,.;:!?।])/iu },
];

const NEXT_WEEK_MODIFIER_RE =
  /(?:^|[\s,.;:!?।])(?:next|पुढच्या|पुढील|पुढचा|पुढचे|अगले|अगली|agle|agli|pudhchya|pudhil|pudhcha|coming)(?:$|[\s,.;:!?।])/iu;

const PAST_CONTEXT_RE =
  /(?:^|[\s,.;:!?।])(?:yesterday|last|previous|ago|बीता|बीते|गेलेला|गेल्या|था|होता|होतो|आया था|आलो होतो)(?:$|[\s,.;:!?।])/iu;

const MONTH_MAP = Object.freeze({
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
});

const EN_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HI_WEEKDAYS = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
const MR_WEEKDAYS = ["रविवार", "सोमवार", "मंगळवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];

function extractWeekdayFromText(text) {
  for (const entry of WEEKDAY_PATTERNS) {
    if (entry.regex.test(text)) {
      return entry.day;
    }
  }
  return null;
}

function daysBetweenYmd(fromYmd, toYmd) {
  const [y1, m1, d1] = fromYmd.split("-").map(Number);
  const [y2, m2, d2] = toYmd.split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

function formatNaturalDate(ymd, options = {}) {
  if (!isValidYmd(ymd)) return String(ymd || "");
  const today = options.todayYmd && isValidYmd(options.todayYmd)
    ? options.todayYmd
    : getTodayInKolkata();
  const lang = String(options.language || "en-IN").toLowerCase();
  const diff = daysBetweenYmd(today, ymd);
  const dow = getDayOfWeekUtc(ymd);

  if (lang.startsWith("hi")) {
    if (diff === 0) return "आज";
    if (diff === 1) return "कल";
    if (diff === 2) return "परसों";
    if (diff >= 3 && diff <= 6) return `इस ${HI_WEEKDAYS[dow]}`;
    if (diff >= 7 && diff <= 13) return `अगले ${HI_WEEKDAYS[dow]}`;
  } else if (lang.startsWith("mr")) {
    if (diff === 0) return "आज";
    if (diff === 1) return "उद्या";
    if (diff === 2) return "परवा";
    if (diff >= 3 && diff <= 6) return `या ${MR_WEEKDAYS[dow]}ी`;
    if (diff >= 7 && diff <= 13) return `पुढच्या ${MR_WEEKDAYS[dow]}ी`;
  } else {
    if (diff === 0) return "today";
    if (diff === 1) return "tomorrow";
    if (diff === 2) return "the day after tomorrow";
    if (diff >= 3 && diff <= 6) return EN_WEEKDAYS[dow];
    if (diff >= 7 && diff <= 13) return `next ${EN_WEEKDAYS[dow]}`;
  }

  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(dt);
}

function parseExplicitCalendarDate(rawText, today) {
  const text = String(rawText || "").normalize("NFC").trim();
  const lower = text.toLowerCase();

  const dayMonth = lower.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i
  );
  const monthDay = lower.match(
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

  if (day === null || month === null) {
    return null;
  }

  const currentYear = Number(today.slice(0, 4));
  const targetYear = year || currentYear;
  let candidate = `${targetYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  if (!isValidYmd(candidate)) {
    return { date: null, error: "INVALID_DATE", ambiguous: false, method: "deterministic" };
  }

  if (!year && candidate < today) {
    const nextYearCandidate = `${currentYear + 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (isValidYmd(nextYearCandidate)) {
      candidate = nextYearCandidate;
    }
  }

  if (candidate < today) {
    return { date: null, error: "PAST_DATE", ambiguous: false, method: "deterministic" };
  }

  // Validate weekday consistency when both weekday and explicit date are spoken
  const statedWeekday = extractWeekdayFromText(text);
  const actualWeekday = getDayOfWeekUtc(candidate);
  if (statedWeekday !== null && statedWeekday !== actualWeekday) {
    return {
      date: null,
      error: "WEEKDAY_DATE_CONTRADICTION",
      ambiguous: true,
      weekday: statedWeekday,
      actualWeekday,
      statedWeekdayName: EN_WEEKDAYS[statedWeekday],
      actualWeekdayName: EN_WEEKDAYS[actualWeekday],
      candidateDate: candidate,
      method: "deterministic",
    };
  }

  return {
    date: candidate,
    spokenDate: formatNaturalDate(candidate, { todayYmd: today }),
    error: null,
    ambiguous: false,
    method: "deterministic",
    expression: "explicit_calendar_date",
    weekdayValid: statedWeekday === null ? null : true,
  };
}

function parseMultilingualDate(rawText, referenceDateYmd = null, options = {}) {
  const today = referenceDateYmd && isValidYmd(referenceDateYmd)
    ? referenceDateYmd
    : getTodayInKolkata();

  if (typeof rawText !== "string" || !rawText.trim()) {
    return { date: null, error: "AMBIGUOUS", ambiguous: true, method: "deterministic" };
  }

  const text = rawText.normalize("NFC").trim();
  const lower = text.toLowerCase();

  // Direct ISO YYYY-MM-DD
  const isoMatch = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    const candidate = isoMatch[1];
    if (!isValidYmd(candidate)) {
      return { date: null, error: "INVALID_DATE", ambiguous: false, method: "deterministic" };
    }
    if (candidate < today) {
      return { date: null, error: "PAST_DATE", ambiguous: false, method: "deterministic" };
    }
    return {
      date: candidate,
      spokenDate: formatNaturalDate(candidate, { todayYmd: today, language: options.language }),
      error: null,
      ambiguous: false,
      method: "deterministic",
      expression: "iso_date",
    };
  }

  // Check explicit calendar dates (e.g. "23 December", "Tuesday, 23 December") BEFORE weekday-only parsing
  // so an explicit date is never discarded and contradictions are caught.
  const explicit = parseExplicitCalendarDate(text, today);
  if (explicit) {
    if (explicit.date && options.language) {
      explicit.spokenDate = formatNaturalDate(explicit.date, { todayYmd: today, language: options.language });
    }
    return explicit;
  }

  // Relative: day after tomorrow (+2)
  if (
    /(?:^|[\s,.;:!?।])(?:day\s+after\s+tomorrow|परसों|परवा|परवाला|परव्याला|parso|parson|parva|parvala|parwa|parwala)(?:$|[\s,.;:!?।])/iu.test(text)
  ) {
    if (PAST_CONTEXT_RE.test(text)) {
      return {
        date: null,
        error: "AMBIGUOUS",
        ambiguous: true,
        reason: "past_context_relative_date",
        method: "deterministic",
      };
    }
    return {
      date: addDaysYmd(today, 2),
      error: null,
      ambiguous: false,
      method: "deterministic",
      expression: "day_after_tomorrow",
    };
  }

  // Relative: tomorrow (+1)
  if (
    /(?:^|[\s,.;:!?।])(?:tomorrow|tomorow|उद्या|उद्याला|उद्याचा|उद्याचे|udya|udyala|udyaa|कल|kal|kalla)(?:$|[\s,.;:!?।])/iu.test(text)
  ) {
    // Hindi "कल" with clear past context is ambiguous (yesterday vs tomorrow)
    if (PAST_CONTEXT_RE.test(text)) {
      return {
        date: null,
        error: "AMBIGUOUS",
        ambiguous: true,
        reason: "past_context_kal",
        method: "deterministic",
      };
    }
    return {
      date: addDaysYmd(today, 1),
      error: null,
      ambiguous: false,
      method: "deterministic",
      expression: "tomorrow",
    };
  }

  // Relative: today (+0)
  if (
    /(?:^|[\s,.;:!?।])(?:today|आज|आजच|आजचा|आजचे|aaj|aajch|aj|ajcha)(?:$|[\s,.;:!?।])/iu.test(text)
  ) {
    return {
      date: today,
      error: null,
      ambiguous: false,
      method: "deterministic",
      expression: "today",
    };
  }

  // Weekdays (Marathi, Hindi, English, Romanized, "-la" / "-wari" / "chalel" forms)
  const hasNextModifier = NEXT_WEEK_MODIFIER_RE.test(text);
  for (const entry of WEEKDAY_PATTERNS) {
    if (entry.regex.test(text)) {
      const todayDay = getDayOfWeekUtc(today);
      let diff = (entry.day - todayDay + 7) % 7;

      // If caller names today's weekday without "next", clarify rather than guessing
      if (diff === 0 && !hasNextModifier && !options.assumeNextWeekIfToday) {
        return {
          date: null,
          error: "AMBIGUOUS",
          ambiguous: true,
          reason: "weekday_is_today",
          weekday: entry.day,
          method: "deterministic",
        };
      }
      if (diff === 0 && hasNextModifier) {
        diff = 7;
      } else if (hasNextModifier && diff < 7) {
        // Explicit "next Thursday" when Thursday is upcoming: advance to next week's occurrence
        diff += 7;
      }

      return {
        date: addDaysYmd(today, diff),
        error: null,
        ambiguous: false,
        method: "deterministic",
        expression: `weekday_${entry.day}`,
      };
    }
  }

  return { date: null, error: "AMBIGUOUS", ambiguous: true, method: "deterministic" };
}

module.exports = {
  CLINIC_TIMEZONE,
  getTodayInKolkata,
  isValidYmd,
  addDaysYmd,
  daysBetweenYmd,
  getDayOfWeekUtc,
  extractWeekdayFromText,
  formatNaturalDate,
  parseExplicitCalendarDate,
  parseMultilingualDate,
};
