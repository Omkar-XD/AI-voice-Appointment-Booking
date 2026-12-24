const {
  isRepeatRequest,
  isSpeakSlowlyRequest,
  isClarificationRequest,
} = require("./utteranceClassifier");

const SPOKEN_LETTER_MAP = Object.freeze({
  a: "A", ay: "A", aye: "A", eh: "A",
  b: "B", bee: "B", be: "B",
  c: "C", see: "C", sea: "C", cee: "C",
  d: "D", dee: "D", de: "D", di: "D",
  e: "E", ee: "E",
  f: "F", ef: "F", eff: "F",
  g: "G", gee: "G", jee: "G", ji: "G",
  h: "H", aitch: "H", etch: "H", haitch: "H",
  i: "I", eye: "I", ai: "I",
  j: "J", jay: "J", jey: "J",
  k: "K", kay: "K", key: "K",
  l: "L", el: "L", ell: "L",
  m: "M", em: "M",
  n: "N", en: "N",
  o: "O", oh: "O", owe: "O",
  p: "P", pee: "P", pea: "P", pi: "P",
  q: "Q", cue: "Q", queue: "Q", kyoo: "Q",
  r: "R", are: "R", ar: "R",
  s: "S", ess: "S", es: "S",
  t: "T", tee: "T", tea: "T", ti: "T",
  u: "U", you: "U", yoo: "U",
  v: "V", vee: "V", vi: "V",
  w: "W", doubleyou: "W", doubleu: "W",
  x: "X", ex: "X",
  y: "Y", why: "Y", wye: "Y",
  z: "Z", zed: "Z", zee: "Z",
});

const WORD_BOUNDARY_WORDS = new Set(["space", "blank", "gap", "next"]);

function extractSpokenNameCandidate(transcript) {
  if (typeof transcript !== "string") return "";
  let text = transcript.normalize("NFC").trim();
  if (!text) return "";

  text = text
    .replace(/^(?:hello|hi|hey|yes|yeah|ok|okay)[,\s]+/i, "")
    .replace(
      /^(?:my\s+name\s+is|name\s+is|patient\s+name\s+is|registered\s+name\s+is|i\s+am|i'm|this\s+is|it\s+is|it's|spelled\s+as|spelling\s+is)\s+/i,
      ""
    )
    .replace(/^(?:मेरा\s+नाम|माझे\s+नाव|माझं\s+नाव)\s+/u, "")
    .replace(/\s+(?:है|हूँ|आहे)$/u, "")
    .replace(/\s+/g, " ")
    .trim();

  return text;
}

function reconstructSpokenSpelling(transcript) {
  const candidate = extractSpokenNameCandidate(transcript);
  if (!candidate) {
    return { reconstructed: null, letterCount: 0 };
  }

  if (
    isRepeatRequest(transcript) ||
    isSpeakSlowlyRequest(transcript) ||
    isClarificationRequest(transcript) ||
    /^(?:no|nope|nah|yes|yeah|ok|okay)$/i.test(candidate.trim())
  ) {
    return { reconstructed: null, letterCount: 0 };
  }

  // Handle multi-word "double you" / "double u" before splitting
  const prepped = candidate
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\bdouble\s+(?:you|u)\b/gi, "doubleyou")
    .replace(/\s+/g, " ")
    .trim();

  if (!prepped) {
    return { reconstructed: null, letterCount: 0 };
  }

  const rawTokens = prepped.split(" ").filter(Boolean);
  const wordGroups = [];
  let currentLetters = [];
  let totalLetters = 0;

  const flushLetters = () => {
    if (currentLetters.length > 0) {
      wordGroups.push(currentLetters.join(""));
      currentLetters = [];
    }
  };

  for (const token of rawTokens) {
    const lower = token.toLowerCase();

    if (WORD_BOUNDARY_WORDS.has(lower)) {
      flushLetters();
      continue;
    }

    // If token is a single ASCII letter or a known spoken alphabet name
    const mappedLetter = SPOKEN_LETTER_MAP[lower];
    if (mappedLetter) {
      currentLetters.push(mappedLetter);
      totalLetters += 1;
      continue;
    }

    // Mixed token like "DSA" or a full word like "Young"
    flushLetters();
    wordGroups.push(token);
    totalLetters += token.length;
  }

  flushLetters();

  const reconstructed = wordGroups.join(" ").trim();
  if (!reconstructed || reconstructed.length < 2) {
    return { reconstructed: null, letterCount: 0 };
  }

  return {
    reconstructed,
    letterCount: totalLetters,
  };
}

function formatSpellingForReadback(name) {
  if (typeof name !== "string" || !name.trim()) return "";
  return name
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 4 && /^[A-Z0-9]+$/.test(word)) {
        return word.split("").join(", ");
      }
      return word;
    })
    .join(" ");
}

module.exports = {
  extractSpokenNameCandidate,
  reconstructSpokenSpelling,
  formatSpellingForReadback,
};
