# Context.md — Appointfy AI Voice Receptionist

Comprehensive technical context and analysis of everything built, fixed, and verified in **Appointfy** (`d:\Coinage\Web\ai-voice-main`).

---

## 1. Project Overview & Tech Stack

**Appointfy** is a real-time, multilingual telephone receptionist named **Apporva Gupta** for **Happy Morning Clinic**.

- **Runtime**: Node.js (CommonJS JavaScript — no TypeScript) + Express 5 (`src/server.js`)
- **Telephony**: Plivo inbound call webhooks (`src/routes/voice.routes.js`, signature-verified with `plivo.validateV3Signature`) + bidirectional WebSocket audio stream (`/api/voice/stream` in `src/voice/plivoStream.js`, `audio/x-l16;rate=8000`, `keepCallAlive="true"`) + Plivo Call Hangup API (`plivo.Client(...).calls.hangup(callUuid)`)
- **Speech-to-Text (STT)**: Sarvam AI Realtime STT WebSocket (`saaras:v4`, `language_code=auto`, `stream_type=fast`, `encoding=linear16`, `sample_rate=8000`, `endpointing=vad`)
- **Text-to-Speech (TTS)**: Persistent Sarvam AI TTS WebSocket (`bulbul:v4-flash` in `src/speech/sarvamTts.service.js`) with `interrupt()`, `setLanguage()`, `pace` control, 45 s idle disconnect timer, stale-socket cleanup, and safe reconnect retry
- **Primary Conversational Intelligence (NLU)**: Sarvam AI Chat Completions (`sarvam-105b-conversations` via `POST https://api.sarvam.ai/v2/chat/completions` in `src/ai/conversation.service.js`, reusing `SARVAM_API_KEY`). Google Gemini (`src/ai/gemini.service.js`) remains optional and **disabled by default** (`GEMINI_FALLBACK_ENABLED=false`).
- **Database**: MySQL 8 (`appointfy`, `utf8mb4` connection pool in `src/config/database.js`)
- **Timezone**: `Asia/Kolkata`

---

## 2. Architecture & Real-Time Pipeline

```mermaid
flowchart LR
    Caller["Caller (PSTN / Plivo)"] <-->|"8kHz linear16 PCM"| PlivoWS["Plivo WebSocket (/api/voice/stream)"]
    PlivoWS -->|"media payload"| AudioProc["audioProcessor.js\n(85Hz HPF, noise floor, soft-knee NS, adaptive VAD)"]
    AudioProc -->|"conditioned linear16"| SarvamSTT["Sarvam Realtime STT\n(saaras:v4)"]
    SarvamSTT -->|"partials / finals / metadata"| Queue["Transcript Queue & Deduplicator\n(weak-filler filter, seq guard)"]
    Queue --> LangMgr["Language Manager\n(numberNormalizer.js + switch gate)"]
    LangMgr --> Classifier["Intent & Entity Layer\n(utteranceClassifier.js + bookingNlu.js + Gemini NLU)"]
    Classifier --> StateMachine["Authoritative Backend State Machine\n(plivoStream.js)"]
    StateMachine --> Services["MySQL Services\n(callSession.service.js, appointment.service.js)"]
    StateMachine --> Prompts["Localized Prompts\n(voicePrompts.js: en/hi/mr + Gemini fallback)"]
    Prompts --> SarvamTTS["Sarvam Realtime TTS\n(bulbul:v4-flash)"]
    SarvamTTS -->|"playAudio + checkpoint"| PlivoWS
    StateMachine -.->|"terminal handoff"| Hangup["terminateCallAfterHandoff()\n(ENDING -> TTS ack -> Plivo Hangup -> cleanup)"]
```

### Design Principles
- **Two Separate Responsibilities**: The conversational intent/entity layer (`utteranceClassifier.js`, `bookingNlu.js`, `gemini.service.js`) interprets caller utterances; the backend state machine (`plivoStream.js`) owns validation, state transitions, patient verification, slot checks, and MySQL transactions.
- **No Unnecessary Infrastructure**: Pure Node.js + MySQL; no Redis, external queues, or TypeScript.
- **Identity & Clinic Scope**: Always introduces as **Apporva Gupta** from **Happy Morning Clinic** (never "AI", "assistant", or "chatbot"). Politely refuses unrelated questions and prioritizes medical emergencies (`112`).

---

## 3. Repository & Module Map

### Entry Point & Config
- `src/server.js` — Express 5 + HTTP server + WebSocket bootstrap (`/api/doctors`, `/api/availability`, `/api/patients`, `/api/appointments`, `/api/voice`, `/health`)
- `src/config/clinic.js` — Clinic metadata from env (`clinicName`, `receptionistName`, `location`, `timings`, `services`, `consultationFee`, `reportsPolicy`, `bookingForOthersAllowed`, `emergencyNumber: "112"`, `timezone: "Asia/Kolkata"`)
- `src/config/database.js` — MySQL 8 `utf8mb4` pool
- `src/config/languages.js` — Full-pipeline language capability registry (11 supported languages: `en-IN`, `hi-IN`, `mr-IN`, `gu-IN`, `bn-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `od-IN`; unsupported languages such as `ur-IN`, `as-IN` get a polite fallback)

### Routes
- `src/routes/voice.routes.js` — Plivo `/incoming` webhook (V3 signature check, creates call session, returns `<Stream bidirectional="true" keepCallAlive="true">`)
- `src/routes/doctors.routes.js`
- `src/routes/availability.routes.js`
- `src/routes/patients.routes.js`
- `src/routes/appointments.routes.js`
- `src/routes/health.routes.js`

### Core Services & AI
- `src/services/callSession.service.js` — Call session lifecycle, `lookupPatientByPhone()`, `verifyPatientByCallerName()`, `verifyPatientByAlternateNumber()`, `registerAndVerifyCallerPatient()`, `updateCallSessionProgress()`, `completeCallSession()`, `failCallSession()`
- `src/services/appointment.service.js` — `listActiveDoctors()`, `getDoctorAvailabilityDays()`, `getAvailableSlots()` (doctor-specific `slot_duration_minutes` + `doctor_schedule_overrides`), `findNextAvailableDate()`, transactional `bookAppointment()`, `persistProfileAndBookAppointment()` (with `crypto.randomInt()` unique 6-char `booking_code`, `ER_DUP_ENTRY` collision retry, `doctor_booking_locks`, `FOR UPDATE`, `contact_phone`/`caller_phone` persistence), `getAppointmentByBookingCode()`, `rescheduleAppointment()`, `cancelAppointment()`, `saveCancellationReason()`
- `src/services/doctorProfile.service.js` — Dynamic doctor profile retrieval and specialty-based recommendations from `doctor_profiles`
- `src/services/doctorResolver.service.js` — Normalized doctor-name resolution strictly against active MySQL `doctors` rows
- `src/services/clinicKnowledge.service.js` — Token-efficient 3-domain knowledge retrieval (clinic info, cached doctor profiles, 10 concise health-guide summaries)
- `src/ai/conversation.service.js` — Primary Sarvam `sarvam-105b-conversations` client (`callSarvamJson()`, `interpretDateWithSarvam()`, `interpretTurnWithSarvam()`, `runConversationTurn()`)
- `src/ai/conversationTools.js` — 9 controlled backend tools (no direct SQL access for the LLM)
- `src/ai/factChecker.js` — Grounding checks ensuring facts come only from DB/`clinic.js`
- `src/ai/gemini.service.js` — Optional legacy fallback (`GEMINI_FALLBACK_ENABLED=false` by default)
- `src/speech/sarvamTts.service.js` — Persistent Sarvam TTS WebSocket client with 45 s idle disconnect, stale-socket cleanup on timeout/error, and single reconnect retry when `audioChunks === 0`

### Voice Pipeline (`src/voice/`)
- `src/voice/plivoStream.js` — Real-time WebSocket engine, call state machine, audio/VAD integration, barge-in gating, transcript queue, latency instrumentation, language-switch gate, clinic Q&A routing, and centralized idempotent call termination (`terminateCallAfterHandoff`)
- `src/voice/audioProcessor.js` — Per-call 8 kHz linear16 PCM noise suppression & adaptive VAD (`VAD_STATES`: `LISTENING`, `SPEECH_DETECTED`, `SPEECH_PROCESSING`, `END_OF_UTTERANCE`)
- `src/voice/bookingNlu.js` — Deterministic date (`Asia/Kolkata`), spoken time, slot matching, doctor matching (`allowOrdinal` option), `isPlausiblePatientName()`, `extractPhoneNumberCandidate()`, `extractMultiFieldEntities()`, `detectEnquiryTopic()`, `detectClinicQuestionInUtterance()`, `isOutOfScopeQuestion()`, `detectNaturalIntent()`
- `src/voice/numberNormalizer.js` — Multilingual number/age parser (English, Hindi, Marathi, Romanized Hindi/Marathi), number-neutral `detectLanguageFromTranscript()`, Devanagari & Romanized marker classification
- `src/voice/utteranceClassifier.js` — Global utterance intent classification (`REPEAT_REQUEST`, `SPEAK_SLOWLY_REQUEST`, `CLARIFICATION_REQUEST`, `AFFIRMATION`, `NEGATION`, `CORRECTION`, `SPELLED_NAME_INPUT`, etc.)
- `src/voice/voicePrompts.js` — Localized `en`/`hi`/`mr` templates & `resolveLocalizedPrompt()` (including clinic Q&A, corrections, polite out-of-scope refusals, and terminal handoff closings)
- `src/voice/waitPhrases.js` — Pre-generated in-memory multilingual wait phrases (never played during confirmations or closings)
- `src/voice/englishNormalizer.js` — Indic-to-English name transliteration & medical complaint translation for MySQL persistence
- `src/voice/nameSpelling.js` — Letter-by-letter spelling reconstruction & readback
- `src/utils/dateParser.js` — Deterministic multilingual date parser (`Asia/Kolkata`, Marathi/Hindi/English/Romanized, handles `AMBIGUOUS` cases without LLM stalls)

### Database Migrations (`migrations/`)
- `001_call_sessions_profile_fields.sql`
- `002_appointments_status_check.sql`
- `003_call_sessions_multilingual_traceability.sql`
- `005_doctor_profiles.sql` — Creates `doctor_profiles`, deactivates legacy doctors (IDs 1–2), inserts 5 active doctors (IDs 3–7)
- `006_schedule_overrides.sql` — Creates `doctor_schedule_overrides`, seeds verified `2026-12-23` reference overrides (55 min for IDs 3–6, 45 min for ID 7)
- `007_appointment_notifications.sql` — Creates centralized transactional SMS outbox table `appointment_notifications` (with FKs, UNIQUE `idempotency_key`, CHECK constraints, and retry/webhook indexes)
- `008_add_dr_priya_deshmukh.sql` — Idempotently inserts Dr. Priya Deshmukh (`General Physician` / `General Medicine`, `is_active = 1`) with no invented qualifications or schedule
- `009_dr_priya_demo_availability.sql` — TEMPORARY DEMO/TEST weekly schedule for Dr. Priya Deshmukh ONLY (Mon–Fri `10:00–13:00`, 30-min slots, bounded `effective_from = 2026-12-23`, `effective_to = 2027-01-31`); safe to remove/replace once real timings are confirmed
- `010_verified_doctor_weekly_schedules.sql` — Idempotent verified recurring weekly schedules from Akurdi Clinic screenshots (IDs `3, 4, 5`: Mon–Sun 55 min; ID `6` Shubham: Mon–Sat 55 min, Sun off; ID `7` Saanchi: Tue–Sun 45 min, Mon off)

---

## 4. State Machine & Booking Flow

### Existing New-Appointment Booking Sequence (Preserved)
1. `INITIALIZING` → `GREETING` → `WAITING_FOR_PATIENT_RESPONSE`
2. `WAITING_FOR_PATIENT_NAME` (`startProfileAskName` / `askPatientName`)
3. `WAITING_FOR_PATIENT_AGE` (`askPatientAge`)
4. `WAITING_FOR_PHONE_SELECTION` (`askPhoneSelection`) → if new number: `WAITING_FOR_NEW_PHONE_NUMBER` → `CONFIRMING_NEW_PHONE_NUMBER`
5. **Post-Phone Patient Lookup**: `performBookingPhoneLookup(registeredPhone)` runs *after* the booking mobile number is collected and validated (logs `PATIENT_PHONE_LOOKUP` without treating a phone match as identity proof)
6. `HEALTH_ISSUE_INTAKE` (`askHealthIssue`)
7. `recommendDoctorAndProceed()` → `DATE_SELECTION`
8. `AVAILABILITY_CHECK` → `TIME_SELECTION` (max `MAX_SPOKEN_SLOTS = 4` per batch)
9. `BOOKING_CONFIRMATION` (personalized readback + explicit `Yes`/`No`)
10. `BOOKING_IN_PROGRESS` → `BOOKING_SUCCESS` (or `BOOKING_FAILED`)

### New Booking vs. Modification Verification (Fixed)
- **Bug Fixed**: Previously, `if (session.verification_status === "pending_name_confirmation")` ran *before* `if (callIntent === CALL_INTENTS.BOOK)` in `WAITING_FOR_PATIENT_RESPONSE`, hijacking new booking calls into `existing_patient_verification_started` → `WAITING_FOR_CALLER_NAME` whenever the incoming Plivo caller number existed in `patients`.
- **Current Behavior**:
  - `CALL_INTENTS.BOOK` is checked *before* `pending_name_confirmation` so new bookings immediately start the profile/booking workflow (`advanceToNextMissingBookingStep`) without early name verification.
  - `CALL_INTENTS.RESCHEDULE` and `CALL_INTENTS.CANCEL` continue to require strict caller identity verification (`WAITING_FOR_CALLER_NAME`, spelling clarification, `expectedPatientId` ownership checks) before permitting any modification.
  - Incoming Plivo `session.caller_phone` is kept separate from selected booking `registeredPhone`.

### Completion & Post-Action States (Updated 2026-12-23)
- Dedicated completion states prevent cancellations and reschedules from being logged as bookings:
  - `BOOKING_SUCCESS` — new appointment committed
  - `CANCEL_SUCCESS` — cancellation committed (`reason="cancel_committed"`); while `cancelState.step === "ask_reason"`, caller turns still route to `handleCancelTurn()` and `isClosingMessageActive()` returns `false`
  - `RESCHEDULE_SUCCESS` — reschedule committed (`reason="reschedule_committed"`)
  - `POST_ACTION_ASSISTANCE` — follow-up assistance state entered cleanly after booking/cancel/reschedule (`cancelState = null`, `rescheduleState = null`)
- `cleanup()` maps `BOOKING_SUCCESS`, `CANCEL_SUCCESS`, and `RESCHEDULE_SUCCESS` to `COMPLETED`.

### Booking-ID-First Cancellation & Reschedule Safety (Updated 2026-12-23)
- Flow: `enter_booking_code` → `confirm_owner` → (if rejected: `alt_verify_phone` → `alt_verify_name`) → `confirm` → commit.
- `verificationStatus` is explicitly updated to `"verified"` once owner or alternate verification succeeds.
- **Deterministic confirmation safety**: `handleCancelTurn()` (`step === "confirm"`) authorizes cancellation **only** when `bookingNlu.parseConfirmationIntent(transcript, { context: "cancel" }) === "YES"` (raw LLM `nlu.confirmation` alone never commits). Negatives are checked first; contextual imperatives (`कर दीजिए`, `कर दो`, `रद्द करा`, `kar dijiye`, `kar do`, `radd kara`) are accepted only in unambiguous `cancel`/`reschedule` context.
- **Idempotency**: `cancelState.committed` prevents duplicate commits from retries or repeated transcripts; logs `confirmation_classification`, `confirmation_authorization_decision`, and `duplicate_cancel_ignored`.
- **Optional cancellation reason**: `bookingNlu.isNoReasonResponse()` handles `"नहीं"`, `"नहीं, कोई कारण नहीं है।"`, `"कोई कारण नहीं"`, `"नाही"`, `"काही कारण नाही"`, `"no reason"`, `"skip"`, etc. Stores `NULL` when declined, guarded by `cancelState.reasonHandled`, announces `cancelSuccessWithCode` / `cancelSuccess` immediately, clears `cancelState = null`, and transitions to `POST_ACTION_ASSISTANCE`.

### Terminal Call State
- `CALL_STATES.ENDING` blocks any new transcripts in `queueTranscript()` and `handleTranscriptTurn()` while the final closing message finishes playing.

---

## 5. Natural Conversation Understanding

- **Multi-Field Extraction in a Single Utterance**:
  - Extracts and independently validates `patient_name`, `patient_age`, `phone_number`, `complaint`, `doctor_name`, `appointment_date`, and `appointment_time` via Gemini NLU + deterministic `bookingNlu.extractMultiFieldEntities()`.
  - `advanceToNextMissingBookingStep()` skips any already-collected, validated fields and asks only for the next missing field in the existing sequence.
  - `isPlausiblePatientName()` blocks affirmations (`Yes`, `Okay`, `हाँ`, `हो`), negations, greetings, digits, and question text from being accepted as patient names.
  - `extractPhoneNumberCandidate()` handles `+91`, leading `0`, spaces/hyphens, and Devanagari digits; validates `/^[6-9]\d{9}$/`.
  - `SPOKEN_DIGIT_WORDS` supports English, Devanagari, and Romanized Hindi/Marathi digit words.
- **Clinic-Related Questions Mid-Workflow**:
  - `answerClinicQuestionText()` handles `timings`, `location`, `doctors`, `consultation_fee`, `services`, `availability` (live DB slot check), `reports_policy`, and `booking_for_others` from verified `clinic.js` + MySQL data without inventing missing details.
  - Keeps `conversationState` unchanged, preserves all collected fields, and appends `getPendingQuestionPrompt()`.
- **Out-of-Scope Guardrail**:
  - `isOutOfScopeQuestion()` rejects prompt injections and unrelated topics (cricket, weather, coding, entertainment, etc.) without whitelisting generic words like `"today"` or `"tomorrow"`.
  - Responds with a polite clinic-only refusal (`outOfScope`, varied with `outOfScopeFollowUp` on repeat) and returns to the pending booking question.
- **Mixed-Intent Utterances & Corrections**:
  - Handles utterances containing both booking details and a clinic question (e.g., `"My name is Rahul, I am 36 years old, and does your clinic treat piles?"` or `"I want an appointment with Dr. Rahul tomorrow, and what is the consultation fee?"`) by absorbing validated entities, answering the clinic question, and advancing to the next missing field or live availability check.
  - Supports field-level corrections (`is_correction` + `corrected_fields`) without overwriting unrelated confirmed fields or restarting the booking.
- **Classifier Fix**:
  - Tightened `isSpelledSequence()` in `utteranceClassifier.js` so sentences containing `"I"` and `"a"` (e.g., `"I want to book a new appointment"`) are not misclassified as `SPELLED_NAME_INPUT`.

---

## 6. Multilingual & Language-Number Separation

### Independent Language State (`src/voice/plivoStream.js`)
- `preferredConversationLanguage` — authoritative language Apporva speaks in
- `lastConfirmedConversationLanguage` — last confirmed conversation language
- `utteranceLanguage` — detected language/script of the current utterance (diagnostics only)
- `detectedLanguage` — candidate language returned by `detectLanguageFromTranscript()`
- `detectedLanguageConfidence` — STT language confidence when provided
- `sttLanguage` / `sttDetectedLanguage` — language reported by Sarvam STT
- `ttsLanguage` / `ttsPlaybackLanguage` — active TTS language (always follows `preferredConversationLanguage`)

### Stability Rules (`src/voice/numberNormalizer.js` + `plivoStream.js`)
- **Weak/Short Utterance Guard Fixed**: Previously, `"O."` was stripped by `[a-zA-Z]{2,}` so it bypassed active-language preservation and switched `hi-IN` → `en-IN` via `stt_metadata`. Now `transcriptLength <= 2` and `WEAK_SHORT_FILLERS` (`O`, `OK`, `Hmm`, `Yes`, `No`, etc.) never trigger a language switch.
- **Numbers Are Language-Neutral**: `NUMBER_NEUTRAL_LATIN_WORDS`, `HINDI_MARATHI_NUMBER_SET`, and `ROMANIZED_NUMBER_WORDS` mark digits and number words as neutral (`isNumberDominated = true`, `source: "number_neutral_preserved"`).
  - Hindi/Marathi conversation + English numbers → stays Hindi/Marathi, extracts numbers accurately.
  - English conversation + Hindi/Marathi numbers → stays English, extracts numbers accurately.
- **Romanized Hindi & Marathi**: Contextual markers (`ROMANIZED_HINDI_MARKERS`, `ROMANIZED_MARATHI_MARKERS`) prevent transcripts like `"Haan."`, `"Haan, meri umar 25 saal hai"`, or `"Ho, majha naav Rahul aahe"` from switching to English.
- **Switch Gate**: Leaving an established non-English language via non-Indic/metadata evidence requires either `>= 4` meaningful non-number English words (no Romanized markers, high confidence `>= 0.85` when reported) or 2 consecutive consistent utterances.
- **Unexpected Non-Devanagari Script Guard (Updated 2026-12-23)**: Short (`< 5` chars or `< 2` tokens) or low-confidence (`< 0.85`) unexpected Indic script detections (e.g., stray `gu-IN` / `od-IN` STT hallucinations during a Hindi call) are ignored in `numberNormalizer.js`, and `updateLanguage()` requires **2 consecutive consistent utterances** before switching away from established primary languages (`hi-IN`, `mr-IN`, `en-IN`).
- **English Persistence in MySQL**: Non-Latin patient names are transliterated to Title Case English and non-Latin health complaints are translated to concise English before DB storage (`englishNormalizer.js`).
- **Diagnostics**: Structured `language_evaluation` and `language_switch_rejected` logs record `previousPreferredLanguage`, `utteranceLanguage`, `sttReportedLanguage`, `detectedLanguageConfidence`, `isNumberDominated`, `decision`, `reason`, and `finalTtsLanguage`.

---

## 7. Audio Processing, Adaptive VAD, Barge-in & Latency

### Noise Suppression & Adaptive VAD (`src/voice/audioProcessor.js`)
- **Single-Pass 8 kHz linear16 PCM Processing**:
  1. 85 Hz 1st-order IIR high-pass filter (`HP_ALPHA = 0.935`) — removes DC offset, fan/AC hum, and rumble.
  2. 300 Hz+ speech-band side-channel (`SB_ALPHA = 0.79`) + Zero-Crossing Rate (ZCR) for voice texture plausibility.
  3. **Spike-Resistant Adaptive Noise Floor**: Only updates `noiseFloorRms` on non-speech frames with `filteredRms <= effectiveNoise * 2.2` (prevents transient pops/clicks from corrupting the baseline).
  4. **Soft-Knee Noise Suppression**: Attenuates stationary background noise down to `minGain = 0.22` with 320 ms hangover so quiet words and natural endings are never hard-clipped.
  5. **Hysteresis & Explicit States**: Separate `speechStartThreshold` and `speechEndThreshold` (`0.62 * speechStartThreshold`), `minSpeechFrames = 5` (100 ms), `silenceWindowFrames = 30` (600 ms end-of-utterance window), and `speechDurationMs` tracking.
  6. Soft speech default lowered (`VAD_MIN_SPEECH_RMS = 180`).

### Barge-in & Transcript Queue Fixes (`src/voice/plivoStream.js`)
- **Sarvam `speech_start` & `transcript.final` Gating**: When `isAiSpeaking` is true and local audio frames exist (`totalFrames > 0`), barge-in requires non-weak transcript text and local VAD speech evidence (`SPEECH_DETECTED`, `SPEECH_PROCESSING`, or recent speech within 450 ms for `speech_start` / 800 ms for `transcript.final`). Noise/echo triggers log `barge_in_suppressed_noise` or `barge_in_rejected` without interrupting TTS.
- **Duplicate Interruption Guard**: `lastInterruptedGenerationId` prevents interrupting the same playback generation twice.
- **Queue Protection**: Weak fillers/noise (`isWeakFillerOrNoiseTranscript`) are dropped in `queueTranscript()` when `isAiSpeaking || isProcessingTurn || pendingTranscripts.length > 0` so they cannot increment `latestTranscriptSeq` and invalidate a valid pending async response.

### TTS WebSocket Lifecycle & Playback Integrity (Updated 2026-12-23)
- `SarvamTtsService` (`src/speech/sarvamTts.service.js`) uses a 45 s idle disconnect timer (`idleTimeoutMs = 45000`), cleared on send/final/close.
- On Sarvam provider idle/timeout errors (`"Websocket was left open without any messages for too long."`), the stale socket is immediately disconnected and logged (`tts_provider_error`, `tts_idle_disconnect`, `tts_reconnect_retry`).
- `speak()` performs one safe reconnect-and-retry if a socket error occurs **before any audio chunks arrive** (`audioChunks === 0`).
- In `plivoStream.js`, `audioChunks === 0` no longer marks `lastQuestionRecord.fullyPlayed = true` or logs `question_fully_played`; it logs `tts_incomplete_audio` instead.

### Latency Optimizations & Instrumentation
- Extended `canSkipGeminiDeterministically()` to safely skip Gemini NLU on clean single-field turns in `WAITING_FOR_PATIENT_NAME`, `WAITING_FOR_PATIENT_AGE`, `WAITING_FOR_PHONE_SELECTION`, `WAITING_FOR_NEW_PHONE_NUMBER`, `CONFIRMING_NEW_PHONE_NUMBER`, `DATE_SELECTION`, and `BOOKING_CONFIRMATION` (when no clinic question, out-of-scope query, or correction is detected).
- Added structured `turn_latency_breakdown` logs (`sttFinalizationLatencyMs`, `queueWaitMs`, `intentProcessingMs`, `ttsGenerationMs`, `timeToFirstAudioMs`, `totalResponseLatencyMs`) and VAD logs (`audio_frame_diagnostics`, `vad_speech_start`, `vad_speech_end`, `audio_capture_terminated`).

---

## 8. Automatic Call Termination on Terminal Handoff

- **Centralized Helper**: `terminateCallAfterHandoff()` in `src/voice/plivoStream.js`:
  1. Idempotent via `callTerminationPromise` and `isCallEnding`.
  2. Transitions to `CALL_STATES.ENDING`, clears phone/transcript buffers, and rejects any subsequent caller transcripts.
  3. Speaks the localized closing message (`rescheduleFailed`, `cancelFailed`, or `verificationFallback` in `en`/`hi`/`mr`) and waits for the TTS playback checkpoint.
  4. Persists final session status (`completeCallSession` or `failCallSession`).
  5. Calls `hangupPlivoCall(callId)` (`defaultHangupPlivoCall` uses `plivo.Client(...).calls.delete(callUuid)`), catching API errors so cleanup always completes.
  6. Logs `call_terminated`, runs `cleanup()`, and closes the Plivo WebSocket.
- **Scope**: Triggered only on terminal handoffs (`rescheduleFailed`, `cancelFailed`, `failVerification` / `verificationFallback`, and existing explicit call-end paths). Ordinary thank-you messages and general clinic enquiries do **not** hang up the call.

---

## 9. Environment Variables

### Currently Present in `.env` (keys only)
`PORT`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DEFAULT_APPOINTMENT_DURATION_MINUTES`, `PLIVO_AUTH_TOKEN`, `PUBLIC_BASE_URL`, `SARVAM_API_KEY`, `GEMINI_API_KEY`

### Optional / Supported Env Vars
- **Plivo Call Hangup API**: `PLIVO_AUTH_ID` (required alongside `PLIVO_AUTH_TOKEN` for live `plivo.Client.calls.delete(callUuid)` hangup)
- **Clinic Information** (`src/config/clinic.js`): `CLINIC_NAME`, `RECEPTIONIST_NAME`, `CLINIC_LOCATION`, `CLINIC_TIMINGS`, `CLINIC_SERVICES`, `CLINIC_CONSULTATION_FEE`, `CLINIC_REPORTS_POLICY`, `CLINIC_BOOK_FOR_OTHERS`
- **Audio / VAD Tuning** (`src/voice/audioProcessor.js`): `NOISE_SUPPRESSION_ENABLED`, `VAD_MIN_SPEECH_RMS`, `BARGE_IN_RMS_THRESHOLD`, `VAD_SNR_MULTIPLIER`, `BARGE_IN_CONSECUTIVE_FRAMES`, `VAD_SILENCE_WINDOW_FRAMES`

---

## 10. Verification & Testing Status

- All 29 root `test-*.js` automated test files were **deleted** on 2026-12-23 at user request (none were referenced by `package.json` or `src/`).
- Verification workflow is now:
  1. Syntax validation with `node --check` on modified JavaScript files (passed for `sarvamTts.service.js`, `bookingNlu.js`, `numberNormalizer.js`, `plivoStream.js`).
  2. Manual live Plivo call testing by the user.

---

## 11. Active Doctor Profiles, Scheduling & Recent Changes

### Active Doctors (MySQL `appointfy.doctors` + `doctor_profiles`)
- **ID 3**: Dr. Rushikesh Gaikwad Patil (`Proctology` / `Emergency Medicine`, `BHMS`) — **55 min**
- **ID 4**: Dr. Sumed Madan (`Ayurvedic Proctology`, `BAMS`) — **55 min**
- **ID 5**: Dr. Aamer Shaikh (`Proctology` / `Emergency Medicine`, `BAMS`, `PGDEMS`, `CCH`, `CVD`, `CSD`) — **55 min**
- **ID 6**: Dr. Shubham Pisal (`Advanced Ayurvedic Proctology`, `BAMS`) — **55 min**
- **ID 7**: Dr. Saanchi Karanjikar (`Physiotherapy` / `Movement and Rehabilitation`, `BPT`, `MPT`) — **45 min**
- **ID 8**: Dr. Priya Deshmukh (`General Physician` / `General Medicine`, `is_active = 1`, qualifications/schedule pending clinic input)
- Legacy doctors **ID 1** and **ID 2** were removed previously; Dr. Priya Deshmukh was re-added cleanly via Migration `008` with `GENERAL_MEDICINE` specialty routing.

### Scheduling Data Notes
- **All 6 active doctors now have recurring rows in `doctor_availability` (verified 2026-12-23):**
  - IDs `3, 4, 5` (Rushikesh, Sumed, Aamer): **Mon–Sun (`1–7`)**, `10:00–21:00`, **55 min** (12 slots: `10:00 AM`–`8:05 PM`).
  - ID `6` (Shubham Pisal): **Mon–Sat (`1–6`)**, **Sunday OFF**, `10:00–21:00`, **55 min** (12 slots).
  - ID `7` (Saanchi Karanjikar): **Tue–Sun (`2–7`)**, **Monday OFF**, `10:00–20:30`, **45 min** (14 slots: `10:00 AM`–`7:45 PM`).
  - ID `8` (Priya Deshmukh — **DEMO only**): **Mon–Fri (`1–5`)**, `10:00–13:00`, **30 min** (6 slots, `effective_to = 2027-01-31`).
- `doctor_schedule_overrides` still retains the 5 `2026-12-23` reference `custom_hours` rows.

### Changelog
- **2026-12-23**:
  - Fixed cancellation & reschedule state transitions (`CANCEL_SUCCESS`, `RESCHEDULE_SUCCESS`, proper `CANCEL_SUCCESS` routing while `ask_reason` is active).
  - Enforced deterministic explicit confirmation for cancellation (`parseConfirmationIntent(..., { context: "cancel" })`, `cancelState.committed`, `verificationStatus = "verified"`).
  - Added `isNoReasonResponse()` for optional cancellation reasons (`"नहीं"`, `"नहीं, कोई कारण नहीं है।"`, etc.).
  - Hardened language stability against noisy `gu-IN` / `od-IN` STT glitches (script length/confidence guard + 2-utterance switch confirmation).
  - Hardened `SarvamTtsService` WebSocket lifecycle (45 s idle disconnect, stale-socket cleanup, reconnect retry on zero-chunk error, `tts_incomplete_audio` safety check in `plivoStream.js`).
  - Deleted all 29 unused root `test-*.js` files.
  - **Doctor recommendation intelligence**: Replaced `doctors[0]` fallback in `bookingNlu.recommendDoctorForIssue()` with `recommendDoctorsForIssue()` covering `EMERGENCY`, `PROCTOLOGY`, and `PHYSIOTHERAPY` (matching `specialization`, `secondary_specialization`, `clinical_expertise`; excluding inactive doctors). `plivoStream.js` `recommendDoctorAndProceed()` now triggers emergency triage (`EMERGENCY_HANDLING`), asks a clarifying question for unclear concerns, and lists all suitable specialists when multiple doctors qualify instead of defaulting to one doctor.
  - **Truthful slot availability**: Removed misleading `count` text from `rescheduleAskTime` in `voicePrompts.js` (`en`/`hi`/`mr`), fixed `moreSlotsBatch` in `plivoStream.js` so it truthfully states no additional times remain instead of wrapping silently, cleared stale `availableSlots`/`lastAnnouncedSlots` on doctor/date switch, and added structured `availability_evaluated` logging (`generatedCount`, `occupiedCount`, `blockedCount`, `availableCount`, `zeroSlotReason`) to `appointment.service.js`.
  - **Natural date handling & contradiction detection**: Updated `src/utils/dateParser.js` to parse explicit calendar dates (`"23 December"`, `"Tuesday, 23 December"`) BEFORE weekday-only parsing, detect weekday-vs-date contradictions (`WEEKDAY_DATE_CONTRADICTION`), and added `formatNaturalDate(ymd, { todayYmd, language })` for natural spoken dates (`today`, `tomorrow`, `the day after tomorrow`, weekday names, `next [weekday]`, Hindi/Marathi equivalents). Wired into `bookingNlu.js` and `plivoStream.js`.
  - **Centralized transactional SMS notifications**: Executed `migrations/007_appointment_notifications.sql` on live MySQL `appointfy`. Added `src/services/smsProvider.service.js` (DLT-ready Indian SMS adapter: `msg91`/`fast2sms`/generic REST, webhook HMAC verification, phone masking), `src/services/notification.service.js` (transactional outbox enqueue, atomic row-claiming worker with bounded backoff, timeout ambiguity guard, monotonic delivery webhook), and `src/routes/notifications.routes.js` (protected admin list/detail/retry + signed delivery webhook). Wired outbox inserts inside all 4 `appointment.service.js` transactions (dispatching strictly post-commit) and updated `bookingSuccessWithCode` (`en`/`hi`/`mr`) to note an SMS confirmation will be sent. Added `tests/notifications.test.js` (12/12 mocked tests passing).
  - **Clinic location, Google Maps & schedule mismatch fix**: Added official Happy Morning Piles Clinic address (`4th Floor, Ecorb Millinia Tower, Vivek Nagar, Akurdi, PCMC, Pune – 411035`), landmark (`Nigdi Flyover`), Google Maps URL, phone (`+91 70667 47811`), and consultation fee (`₹500`) to `src/config/clinic.js` and `clinicKnowledge.service.js`. Expanded location/maps intent detection in `bookingNlu.js` for English/Hindi/Marathi/Romanized (`"location bhejo"`, `"google maps"`, `"पता"`, `"पत्ता"`). Fixed the `availableOnDay: true` bug in `plivoStream.js` when `doctor_availability` has `0` rows (`hasRecurringSchedule` logged separately; `zeroSlotReason === "no_schedule_for_date"` now truthfully explains missing schedule configuration instead of claiming doctor unavailability).
  - **Shared weekly availability flow for all doctors (incl. Dr. Priya Deshmukh ID `8`)**: Extracted `presentDoctorWeeklyAvailability(doctor, prefixText)` in `plivoStream.js` and routed BOTH `recommendDoctorAndProceed()` and `DOCTOR_SELECTION` through it. Eliminated the hardcoded `"What date would you like?"` shortcut in `DOCTOR_SELECTION` that skipped fetching `doctor_availability`. When `availDays.length === 0`, Apporva now truthfully reports `doctorScheduleNotConfigured` (`en`/`hi`/`mr`) instead of substituting `"selected clinic days"` or asking for an arbitrary date.
  - **Doctor recommendation confirmation state (`DOCTOR_RECOMMENDATION_CONFIRMATION`)**: Added `DOCTOR_RECOMMENDATION_CONFIRMATION` (in `WAITING_STATES`) and `pendingRecommendedDoctor` in `plivoStream.js`. Single-doctor symptom recommendations (e.g., `"Cough and fever hai."` → Dr. Priya Deshmukh ID `8`, physiotherapy → Dr. Saanchi Karanjikar ID `7`) now announce the doctor's name and specialty and wait for explicit `YES`/`NO` agreement before fetching weekly availability or entering `DATE_SELECTION`. Added structured logs: `doctor_recommendation_generated`, `doctor_recommendation_announced`, `doctor_recommendation_confirmation_requested`, `doctor_recommendation_accepted`, `doctor_recommendation_declined`, `doctor_weekly_schedule_fetched`, and `doctor_schedule_not_configured`.
  - **Dr. Priya Deshmukh demo availability & English numeric speech**: Executed `migrations/009_dr_priya_demo_availability.sql` (idempotent, bounded `2026-12-23`–`2027-01-31`, Mon–Fri `10:00–13:00`, 30 min = 6 demo slots/day; other doctors untouched). Added shared `src/voice/numericSpeechNormalizer.js` wired at the single `ttsService.speak()` choke point in `plivoStream.js` so phone numbers and OTPs (individual English digits, comma-paced) — including `bookingNlu.formatDigitsForSpeech()` fixed to separate every digit rather than 5-digit chunks (`92929, 29292`) — are always spoken digit-by-digit in English, while ages remain normal English cardinals (`52` → `"fifty two"`) and Hindi/Marathi conversation language stays intact.
  - **Intelligent single-doctor recommendation & specialty guardrails**: Upgraded `bookingNlu.recommendDoctorsForIssue()` with `AYURVEDIC_PROCTOLOGY`, `UNSUPPORTED_SPECIALTY_HINTS` (dental, eye, skin, gynecology, cardiology, ENT, urology), and `AMBIGUOUS_CONCERN_PATTERNS` (`pain_location`, `stomach_pain`, `general_concern`) plus expanded English/Hindi/Marathi/Hinglish synonyms (`moolvyadh`, `sardi aur bukhar`, `khokla ani taap`, `kamar mein dard`, etc.). `plivoStream.js` now selects **one** best-matching doctor (preferring doctors with recurring availability in MySQL), stores same-specialty alternatives in `pendingAlternativeDoctors` (offered only if the caller declines), announces that single doctor with explicit yes/no confirmation before checking weekly availability, honestly declines unsupported specialties, and asks one targeted clarifying question for ambiguous complaints.
  - **Phase 11 — Clinic knowledge base & return-to-flow**: Added structured multilingual `CLINIC_KNOWLEDGE`, `getClinicKnowledgeAnswer()`, and `detectDoctorDataMismatches()` in `src/config/clinic.js` (canonical name `Happy Morning Piles Clinic`, grouped spoken phone `70667, 47811`, verified website facts only). Extended `bookingNlu.detectEnquiryTopic()` for all Phase 11 topics (`unknown_clinic_info`, `medical_advice`, `clinic_identity`, `main_doctor`, `treatment_how`, `treatment_duration`, `admission_bed_rest`, `surgery_cuts_laser`, `online_consultation`, `prescription_delivery`, `privacy`, `landmark`, `phone`, `reports_policy`). Wired `answerClinicQuestionText()` in `plivoStream.js` with 3-turn repeat guard (`location`/`consultation_fee`), `clinic_data_mismatch` logging, and structured `clinic_question_detected`/`clinic_answer_given`/`clinic_unknown_topic`/`flow_resumed` logs. Added `tests/phase11-clinic-knowledge.test.js` (`10/10` passing).
