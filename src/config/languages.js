const LANGUAGE_CAPABILITIES = Object.freeze({
  "en-IN": {
    code: "en-IN",
    name: "English",
    nativeName: "English",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_EN",
    defaultSpeaker: "simran_en_customer",
  },
  "hi-IN": {
    code: "hi-IN",
    name: "Hindi",
    nativeName: "हिन्दी",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_HI",
    defaultSpeaker: "simran_en_customer",
  },
  "mr-IN": {
    code: "mr-IN",
    name: "Marathi",
    nativeName: "मराठी",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_MR",
    defaultSpeaker: "simran_en_customer",
  },
  "gu-IN": {
    code: "gu-IN",
    name: "Gujarati",
    nativeName: "ગુજરાતી",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_GU",
    defaultSpeaker: "simran_en_customer",
  },
  "bn-IN": {
    code: "bn-IN",
    name: "Bengali",
    nativeName: "বাংলা",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_BN",
    defaultSpeaker: "simran_en_customer",
  },
  "ta-IN": {
    code: "ta-IN",
    name: "Tamil",
    nativeName: "தமிழ்",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_TA",
    defaultSpeaker: "simran_en_customer",
  },
  "te-IN": {
    code: "te-IN",
    name: "Telugu",
    nativeName: "తెలుగు",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_TE",
    defaultSpeaker: "simran_en_customer",
  },
  "kn-IN": {
    code: "kn-IN",
    name: "Kannada",
    nativeName: "ಕನ್ನಡ",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_KN",
    defaultSpeaker: "simran_en_customer",
  },
  "ml-IN": {
    code: "ml-IN",
    name: "Malayalam",
    nativeName: "മലയാളം",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_ML",
    defaultSpeaker: "simran_en_customer",
  },
  "pa-IN": {
    code: "pa-IN",
    name: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_PA",
    defaultSpeaker: "simran_en_customer",
  },
  "od-IN": {
    code: "od-IN",
    name: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    sttSupported: true,
    ttsSupported: true,
    geminiSupported: true,
    fullPipelineSupported: true,
    speakerEnv: "SARVAM_TTS_SPEAKER_OD",
    defaultSpeaker: "simran_en_customer",
  },
  // Explicitly tracked as unsupported in current Sarvam TTS bulbul:v4-flash pipeline
  "ur-IN": {
    code: "ur-IN",
    name: "Urdu",
    nativeName: "اردو",
    sttSupported: false,
    ttsSupported: false,
    geminiSupported: true,
    fullPipelineSupported: false,
    speakerEnv: null,
    defaultSpeaker: null,
  },
  "as-IN": {
    code: "as-IN",
    name: "Assamese",
    nativeName: "অসমীয়া",
    sttSupported: false,
    ttsSupported: false,
    geminiSupported: true,
    fullPipelineSupported: false,
    speakerEnv: null,
    defaultSpeaker: null,
  },
});

const SUPPORTED_VOICE_LANGUAGES = Object.freeze(
  Object.values(LANGUAGE_CAPABILITIES)
    .filter((entry) => entry.fullPipelineSupported)
    .map((entry) => entry.code)
);

const SUPPORTED_VOICE_LANGUAGE_SET = new Set(SUPPORTED_VOICE_LANGUAGES);

function normalizeLanguageCode(code) {
  if (!code || typeof code !== "string") return "en-IN";
  const trimmed = code.trim();
  if (trimmed === "or-IN" || trimmed === "or") return "od-IN";
  if (LANGUAGE_CAPABILITIES[trimmed]) return trimmed;

  const lower = trimmed.toLowerCase();
  for (const key of Object.keys(LANGUAGE_CAPABILITIES)) {
    if (key.toLowerCase() === lower) return key;
    if (key.split("-")[0].toLowerCase() === lower) return key;
  }
  return trimmed;
}

function isLanguagePipelineSupported(code) {
  const normalized = normalizeLanguageCode(code);
  return Boolean(LANGUAGE_CAPABILITIES[normalized]?.fullPipelineSupported);
}

function getLanguageCapability(code) {
  const normalized = normalizeLanguageCode(code);
  return LANGUAGE_CAPABILITIES[normalized] || null;
}

function getSpeakerForLanguage(languageCode) {
  const normalized = normalizeLanguageCode(languageCode);
  const cap = LANGUAGE_CAPABILITIES[normalized];
  if (!cap || !cap.ttsSupported) {
    return LANGUAGE_CAPABILITIES["en-IN"].defaultSpeaker;
  }
  const override = cap.speakerEnv ? process.env[cap.speakerEnv] : null;
  return (override && override.trim()) || cap.defaultSpeaker;
}

module.exports = {
  LANGUAGE_CAPABILITIES,
  SUPPORTED_VOICE_LANGUAGES,
  SUPPORTED_VOICE_LANGUAGE_SET,
  normalizeLanguageCode,
  isLanguagePipelineSupported,
  getLanguageCapability,
  getSpeakerForLanguage,
};
