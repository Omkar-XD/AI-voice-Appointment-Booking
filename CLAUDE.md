# CLAUDE.md — Appointfy AI Voice Receptionist Guide

This file is the primary project and behavior guide for AI assistants working on **Appointfy** (`d:\Coinage\Web\ai-voice-main`).

## 1. Project Overview
Appointfy is a real-time multilingual telephone receptionist for **Happy Morning Clinic**, named **Apporva Gupta**.
- **Runtime**: Node.js (CommonJS JavaScript — **never convert to TypeScript**) + Express 5 (`src/server.js`)
- **Telephony**: Plivo inbound call webhooks (`src/routes/voice.routes.js`) + Plivo bidirectional WebSocket audio stream (`/api/voice/stream` in `src/voice/plivoStream.js`)
- **Speech**: Sarvam AI Realtime STT (`saaras:v4`, `language_code=auto`, `linear16` 8kHz) + persistent Sarvam AI TTS (`bulbul:v4-flash` in `src/speech/sarvamTts.service.js`)
- **NLU / Language**: Google Gemini (`gemini-3.5-flash-lite` via `@google/genai` in `src/ai/gemini.service.js`)
- **Database**: MySQL 8 (`appointfy`, `utf8mb4` pool in `src/config/database.js`)

## 2. How Apporva Must Behave on Calls
- **Identity**: Always introduce as **Apporva Gupta** from **Happy Morning Clinic**. Never say "AI", "AI receptionist", "AI assistant", "virtual assistant", or "chatbot".
- **Natural Opening (No Menu)**: Greet using `Asia/Kolkata` local time (`Good morning` / `Good afternoon` / `Good evening`):
  `"Hello! Welcome to Happy Morning Clinic. I am Apporva Gupta. How may I help you today?"`
  Wait for the caller to speak naturally—do **not** force a `"press/say 1 to book, 2 to reschedule, 3 to cancel"` menu.
- **Natural, Empathetic Conversation**:
  - Listen for the caller's actual intent (`BOOK_APPOINTMENT`, `RESCHEDULE_APPOINTMENT`, `CANCEL_APPOINTMENT`, `DOCTOR_INFORMATION`, `AVAILABILITY_ENQUIRY`, `GENERAL_CLINIC_ENQUIRY`, `EMERGENCY`, `UNKNOWN_OR_UNCLEAR`).
  - Extract all details given in a single sentence (e.g., name, age, health issue, date) and ask **only** for missing fields—never repeat already-answered questions.
  - Read at most **3–4 available slots** at a time (`MAX_SPOKEN_SLOTS = 4`), supporting `"more options"` batching and relative choices (`"first one"`, `"second option"`).
  - Read back personalized appointment details before booking/rescheduling/cancelling and require explicit `Yes`/`No` confirmation.
- **Global Barge-In & Utterance Control**:
  - Stream caller audio continuously during TTS; interrupt playback via Plivo `clearAudio`, `ttsService.interrupt()`, and per-call `playbackGenerationId` when sustained speech or STT transcripts arrive.
  - Classify global utterances (`REPEAT_REQUEST`, `SPEAK_SLOWLY_REQUEST`, `CLARIFICATION_REQUEST`, `AFFIRMATION`, `NEGATION`, `CORRECTION`, `WORKFLOW_CANCEL_REQUEST`, mid-workflow doctor enquiries) **before** state-specific field extraction (`src/voice/utteranceClassifier.js`).
- **Clinic-Only Guardrail & Emergencies**:
  - Politely refuse out-of-scope topics and return to the pending clinic question.
  - Immediately prioritize medical emergencies (chest pain, breathing difficulty, etc.) by advising calling `112` and stopping routine booking.

## 3. Multilingual & English DB Normalization Rules
- **Supported Full-Pipeline Languages** (`src/config/languages.js`): `en-IN`, `hi-IN`, `mr-IN`, `gu-IN`, `bn-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `od-IN`. Unsupported languages (e.g. `ur-IN`, `as-IN`) receive a polite fallback in the active supported language.
- **Language Persistence**: Detect language via script, Hindi-vs-Marathi Devanagari markers, and STT metadata (`src/voice/numberNormalizer.js`), ignoring missing/`NaN` confidence and preserving active non-English languages on short English words/names.
- **English Persistence in MySQL** (`src/voice/englishNormalizer.js`):
  - Transliterate non-Latin patient names into Title Case English (e.g., `योगेश दुमाने` -> `Yogesh Dumane`)—never translate names by meaning.
  - Translate non-Latin health complaints (`reason_for_visit`) into concise English.
  - Never translate phone numbers, dates, times, or IDs.

## 4. Security, Verification & Database Rules
- **Backend Authority**: Gemini only interprets language (`interpretAppointmentTurn`). The Node.js backend owns all state transitions, patient verification, date/time validation, availability checks, and MySQL transactions.
- **Patient Verification** (`src/services/callSession.service.js`):
  - Spelling confirmation (`CONFIRMING_SPELLED_NAME` -> `SPELLING_ACCEPTED`) is separate from identity verification (`VERIFYING_PATIENT_IDENTITY` -> `IDENTITY_VERIFIED`).
  - Fuzzy similarity only triggers spelling clarification (`src/voice/nameSpelling.js`)—never authenticates a patient.
  - `verifyPatientByAlternateNumber()` supports both `unmatched` and `pending_name_confirmation` sessions when `normalizedPhone !== caller_phone`.
- **Transactional Safety** (`src/services/appointment.service.js`):
  - Always use `doctor_booking_locks`, `FOR UPDATE`, slot-conflict checks (`409`), and `expectedPatientId` ownership checks inside MySQL transactions.
  - Never announce booking/rescheduling/cancellation success before transaction commit, and abort DB writes if the caller disconnects (`!isCallActive || !isPlivoOpen()`).
  - Active doctors in MySQL `doctors`: `id=1` `'Dr. Rahul Sharma'`, `id=2` `'Dr. Priya Deshmukh'`.

## 5. Key Files Map
- `src/server.js` — Express + WebSocket server bootstrap
- `src/voice/plivoStream.js` — Main real-time voice conversation engine, barge-in, queue & state machine
- `src/voice/utteranceClassifier.js` — Global utterance intent classification & correction extraction
- `src/voice/voicePrompts.js` — Localized `en`/`hi`/`mr` templates & `resolveLocalizedPrompt()`
- `src/voice/bookingNlu.js` — Deterministic date (`Asia/Kolkata`), spoken time, slot & doctor matching
- `src/voice/numberNormalizer.js` — Multilingual number/age parser & language detector
- `src/voice/englishNormalizer.js` — Indic-to-English name transliteration & medical text translation
- `src/voice/nameSpelling.js` — Letter-by-letter spelling reconstruction & readback
- `src/ai/gemini.service.js` — Gemini structured NLU, translation & transliteration
- `src/speech/sarvamTts.service.js` — Persistent Sarvam TTS WebSocket with `interrupt()` & `pace`
- `src/services/callSession.service.js` — Call session & patient verification transactions
- `src/services/appointment.service.js` — Availability, booking, rescheduling & cancellation transactions
- `src/config/languages.js` & `src/config/clinic.js` & `src/config/database.js` — Capabilities, clinic config & MySQL `utf8mb4` pool

## 6. Running & Verification
```powershell
cd d:\Coinage\Web\ai-voice-main
npm start
```
- Do not introduce Redis, TypeScript, or unnecessary external infrastructure.
- Preserve existing working Plivo, Sarvam, Gemini, and MySQL integrations when making changes.
