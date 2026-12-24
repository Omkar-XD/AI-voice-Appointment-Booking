const { getLangKey } = require("./voicePrompts");

const WAIT_PHRASES = {
  en: {
    default: [
      "One moment please, let me check that for you.",
      "Please give me a second while I look into that.",
      "Just a moment, I'm checking.",
      "Hold on for a second, please.",
    ],
    availability: [
      "Let me check the available slots for you.",
      "One moment, I'm checking the doctor's schedule.",
      "Please wait a second while I check availability.",
      "Just a moment, looking up open appointment times.",
    ],
    booking_save: [
      "Please hold on while I save your appointment.",
      "One moment, confirming your booking now.",
      "Just a second, I'm finalizing your appointment.",
    ],
    appointment_lookup: [
      "Let me look up your existing appointment.",
      "One moment while I check your appointment details.",
      "Please wait a second, searching for your booking.",
    ],
    timeoutApology:
      "I'm sorry for the delay. Could you please repeat that once more?",
  },
  hi: {
    default: [
      "एक मिनट रुकिए, मैं देखती हूँ।",
      "कृपया एक पल प्रतीक्षा कीजिए, मैं जाँच रही हूँ।",
      "बस एक सेकंड, मैं अभी चेक करती हूँ।",
      "थोड़ा रुकिए, मैं जानकारी निकाल रही हूँ।",
    ],
    availability: [
      "एक मिनट, मैं उपलब्ध स्लॉट देख रही हूँ।",
      "कृपया रुकिए, मैं डॉक्टर का समय जाँच रही हूँ।",
      "बस एक सेकंड, उपलब्ध समय देख रही हूँ।",
    ],
    booking_save: [
      "एक मिनट रुकिए, मैं आपका अपॉइंटमेंट सेव कर रही हूँ।",
      "कृपया प्रतीक्षा कीजिए, बुकिंग पक्की हो रही है।",
      "बस एक सेकंड, अपॉइंटमेंट दर्ज कर रही हूँ।",
    ],
    appointment_lookup: [
      "एक मिनट, मैं आपका मौजूदा अपॉइंटमेंट देख रही हूँ।",
      "कृपया रुकिए, आपकी बुकिंग खोज रही हूँ।",
      "बस एक सेकंड, अपॉइंटमेंट की जानकारी निकाल रही हूँ।",
    ],
    timeoutApology:
      "देरी के लिए माफ़ कीजिए। कृपया क्या आप अपनी बात एक बार फिर बता सकते हैं?",
  },
  mr: {
    default: [
      "एक मिनिट थांबा, मी तपासते.",
      "कृपया एक क्षण थांबा, मी पाहते.",
      "फक्त एक सेकंद, मी लगेच तपासते.",
      "थोडा वेळ थांबा, मी माहिती काढते.",
    ],
    availability: [
      "एक मिनिट, मी उपलब्ध वेळा तपासते.",
      "कृपया थांबा, मी डॉक्टरांचे वेळापत्रक पाहते.",
      "फक्त एक सेकंद, उपलब्ध स्लॉट तपासते.",
    ],
    booking_save: [
      "एक मिनिट थांबा, मी तुमची अपॉइंटमेंट सेव्ह करत आहे.",
      "कृपया थांबा, बुकिंग पक्की करत आहे.",
      "फक्त एक सेकंद, तुमची अपॉइंटमेंट नोंदवत आहे.",
    ],
    appointment_lookup: [
      "एक मिनिट, मी तुमची सध्याची अपॉइंटमेंट पाहते.",
      "कृपया थांबा, तुमची बुकिंग शोधत आहे.",
      "फक्त एक सेकंद, अपॉइंटमेंटची माहिती तपासते.",
    ],
    timeoutApology:
      "उशिराबद्दल माफ करा. कृपया तुम्ही पुन्हा एकदा सांगाल का?",
  },
};

const audioCache = new Map();
let preloadStarted = false;

function getCacheKey(langKey, text) {
  return `${langKey}:${text}`;
}

function getWaitPhraseList(languageCode = "en-IN", step = "default") {
  const langKey = getLangKey(languageCode);
  const pool = WAIT_PHRASES[langKey] || WAIT_PHRASES.en;
  return pool[step] || pool.default;
}

function pickWaitPhrase(languageCode = "en-IN", step = "default", lastPhrase = null) {
  const list = getWaitPhraseList(languageCode, step);
  if (list.length === 0) return "";
  if (list.length === 1) return list[0];

  const candidates = list.filter((p) => p !== lastPhrase);
  const pool = candidates.length > 0 ? candidates : list;
  return pool[Math.floor(Math.random() * pool.length)];
}

function getTimeoutApology(languageCode = "en-IN") {
  const langKey = getLangKey(languageCode);
  return (WAIT_PHRASES[langKey] || WAIT_PHRASES.en).timeoutApology;
}

function getCachedWaitPhraseAudio(languageCode = "en-IN", text = "") {
  const langKey = getLangKey(languageCode);
  return audioCache.get(getCacheKey(langKey, text)) || null;
}

function setCachedWaitPhraseAudio(languageCode, text, chunks) {
  const langKey = getLangKey(languageCode);
  if (Array.isArray(chunks) && chunks.length > 0) {
    audioCache.set(getCacheKey(langKey, text), chunks);
  }
}

async function preloadWaitPhrases({ TtsService, languages = ["en-IN", "hi-IN", "mr-IN"] } = {}) {
  if (preloadStarted || typeof TtsService !== "function") return;
  preloadStarted = true;

  for (const langCode of languages) {
    const langKey = getLangKey(langCode);
    const groups = WAIT_PHRASES[langKey];
    if (!groups) continue;

    const allTexts = [
      ...groups.default,
      ...groups.availability,
      ...groups.booking_save,
      ...groups.appointment_lookup,
    ];

    let tempTts = null;
    try {
      let currentChunks = null;
      tempTts = new TtsService({
        languageCode: langCode,
        onAudioChunk: (chunk) => {
          if (currentChunks && typeof chunk === "string" && chunk) {
            currentChunks.push(chunk);
          }
        },
      });
      await tempTts.connect();

      for (const text of allTexts) {
        const key = getCacheKey(langKey, text);
        if (audioCache.has(key)) continue;
        currentChunks = [];
        try {
          await tempTts.speak(text);
          if (currentChunks.length > 0) {
            audioCache.set(key, [...currentChunks]);
          }
        } catch {
          // Skip individual phrase failures without blocking startup
        } finally {
          currentChunks = null;
        }
      }
    } catch {
      // Safe no-op when offline or SARVAM_API_KEY is missing
    } finally {
      if (tempTts) {
        try {
          tempTts.close();
        } catch {}
      }
    }
  }
}

function clearWaitPhraseCacheForTest() {
  audioCache.clear();
  preloadStarted = false;
}

module.exports = {
  WAIT_PHRASES,
  getWaitPhraseList,
  pickWaitPhrase,
  getTimeoutApology,
  getCachedWaitPhraseAudio,
  setCachedWaitPhraseAudio,
  preloadWaitPhrases,
  clearWaitPhraseCacheForTest,
};
