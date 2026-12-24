const VAD_STATES = Object.freeze({
  LISTENING: "LISTENING",
  SPEECH_DETECTED: "SPEECH_DETECTED",
  SPEECH_PROCESSING: "SPEECH_PROCESSING",
  END_OF_UTTERANCE: "END_OF_UTTERANCE",
});

/**
 * Stateful per-call server-side audio preprocessor & adaptive VAD
 * for 8kHz linear16 mono PCM streams (Plivo -> Sarvam STT).
 *
 * Single-pass processing:
 *  1. 85 Hz 1st-order IIR high-pass filter (removes DC offset, fan/AC hum)
 *  2. Speech-band (300Hz+) energy & ZCR feature extraction
 *  3. Adaptive noise floor tracking (stationary noise estimation)
 *  4. Soft-knee noise suppression with hangover (preserves quiet speech)
 *  5. Adaptive SNR + speech-band VAD state machine
 */
function createAudioPreprocessor(options = {}) {
  const minSpeechRms = Number(
    options.minSpeechRms ?? process.env.VAD_MIN_SPEECH_RMS ?? 180
  );
  const bargeInMinRms = Number(
    options.bargeInMinRms ?? process.env.BARGE_IN_RMS_THRESHOLD ?? 900
  );
  const snrMultiplier = Number(
    options.snrMultiplier ?? process.env.VAD_SNR_MULTIPLIER ?? 2.3
  );
  const minSpeechFrames = Number(
    options.minSpeechFrames ?? process.env.BARGE_IN_CONSECUTIVE_FRAMES ?? 5
  );
  const silenceWindowFrames = Number(
    options.silenceWindowFrames ?? process.env.VAD_SILENCE_WINDOW_FRAMES ?? 30
  ); // 30 * 20ms = 600ms
  const suppressionHangoverFrames = Number(
    options.suppressionHangoverFrames ?? 16
  ); // 320ms
  const minNoiseFloor = Number(options.minNoiseFloor ?? 55);
  const maxNoiseFloor = Number(options.maxNoiseFloor ?? 1800);
  const minGain = Number(options.minGain ?? 0.22);
  const noiseSuppressionEnabled =
    options.noiseSuppressionEnabled ??
    process.env.NOISE_SUPPRESSION_ENABLED !== "false";

  // High-pass filter state (85 Hz @ 8000 Hz -> alpha ~= 0.935)
  const HP_ALPHA = 0.935;
  let prevRawX = 0;
  let prevHpY = 0;

  // Speech-band 300 Hz high-pass side-channel (alpha ~= 0.79)
  const SB_ALPHA = 0.79;
  let prevSbX = 0;
  let prevSbY = 0;

  // Adaptive noise & gain state
  let noiseFloorRms = Number(options.initialNoiseFloorRms ?? 110);
  let smoothedGain = 1.0;
  let hangoverRemaining = 0;

  // VAD state machine
  let vadState = VAD_STATES.LISTENING;
  let consecutiveSpeechFrames = 0;
  let consecutiveSilenceFrames = 0;
  let lastSpeechAtMs = 0;
  let speechStartAtMs = 0;
  let lastSpeechDurationMs = 0;
  let lastConfidence = 0;
  let totalFrames = 0;

  function clampInt16(val) {
    if (val > 32767) return 32767;
    if (val < -32768) return -32768;
    return val | 0;
  }

  function processFrame(base64Audio, optionsArg = {}) {
    if (typeof base64Audio !== "string" || !base64Audio) {
      return null;
    }

    let inBuf;
    try {
      inBuf = Buffer.from(base64Audio, "base64");
    } catch {
      return null;
    }

    const sampleCount = Math.floor(inBuf.length / 2);
    if (sampleCount === 0) return null;

    totalFrames += 1;
    const filteredSamples = new Float32Array(sampleCount);

    let rawSumSq = 0;
    let hpSumSq = 0;
    let sbSumSq = 0;
    let zeroCrossings = 0;
    let prevSign = 0;

    for (let i = 0; i < sampleCount; i++) {
      const x = inBuf.readInt16LE(i * 2);
      rawSumSq += x * x;

      // 85 Hz high-pass filter (removes DC offset + low-frequency hum)
      const y = HP_ALPHA * (prevHpY + x - prevRawX);
      prevRawX = x;
      prevHpY = y;
      filteredSamples[i] = y;
      hpSumSq += y * y;

      // 300 Hz+ speech-band side-channel
      const sb = SB_ALPHA * (prevSbY + y - prevSbX);
      prevSbX = y;
      prevSbY = sb;
      sbSumSq += sb * sb;

      const sign = y >= 0 ? 1 : -1;
      if (i > 0 && sign !== prevSign) {
        zeroCrossings += 1;
      }
      prevSign = sign;
    }

    const rawRms = Math.sqrt(rawSumSq / sampleCount);
    const filteredRms = Math.sqrt(hpSumSq / sampleCount);
    const speechBandRms = Math.sqrt(sbSumSq / sampleCount);
    const zcr = sampleCount > 1 ? zeroCrossings / (sampleCount - 1) : 0;

    // Adaptive SNR against current stationary noise floor
    const effectiveNoise = Math.max(noiseFloorRms, minNoiseFloor);
    const snr = filteredRms / effectiveNoise;
    const speechBandRatio =
      filteredRms > 1 ? Math.min(1, speechBandRms / filteredRms) : 0;

    // Dynamic speech threshold: adapts to background noise, never below minSpeechRms
    const adaptiveThreshold = Math.max(
      minSpeechRms,
      effectiveNoise * snrMultiplier
    );
    const isBargeInMode = Boolean(optionsArg.isAiSpeaking);
    const speechStartThreshold = isBargeInMode
      ? Math.max(bargeInMinRms, effectiveNoise * (snrMultiplier + 0.3))
      : adaptiveThreshold;
    // Hysteresis: use a lower speech-end threshold once speech is active so natural pauses/dips aren't clipped
    const speechEndThreshold = Math.round(speechStartThreshold * 0.62);
    const inActiveSpeech =
      vadState === VAD_STATES.SPEECH_DETECTED ||
      vadState === VAD_STATES.SPEECH_PROCESSING;
    const activeThreshold = inActiveSpeech
      ? speechEndThreshold
      : speechStartThreshold;

    // Speech-like ZCR & band plausibility (also allow high-energy synthetic test signals)
    const isPlausibleVoiceTexture =
      (zcr >= 0.02 && zcr <= 0.55 && speechBandRatio >= 0.25) ||
      filteredRms >= Math.max(2000, speechStartThreshold * 1.5);

    const energyScore = Math.min(1, filteredRms / Math.max(speechStartThreshold, 1));
    const snrScore = Math.min(1, Math.max(0, (snr - 1.0) / 2.5));
    const textureScore = isPlausibleVoiceTexture ? 1.0 : 0.35;
    const confidence = Number(
      Math.min(
        1,
        Math.max(0, (energyScore * 0.45 + snrScore * 0.35 + textureScore * 0.2))
      ).toFixed(3)
    );
    lastConfidence = confidence;

    const isSpeechFrame =
      filteredRms >= activeThreshold && isPlausibleVoiceTexture;

    // Update stationary noise floor only during non-speech frames, ignoring transient loud spikes
    if (!isSpeechFrame && filteredRms <= effectiveNoise * 2.2) {
      const alpha = filteredRms < noiseFloorRms ? 0.12 : 0.02;
      noiseFloorRms = Math.min(
        maxNoiseFloor,
        Math.max(minNoiseFloor, (1 - alpha) * noiseFloorRms + alpha * filteredRms)
      );
    }

    // Soft-knee noise suppression gain with hangover
    if (isSpeechFrame) {
      hangoverRemaining = suppressionHangoverFrames;
    } else if (hangoverRemaining > 0) {
      hangoverRemaining -= 1;
    }

    let targetGain = 1.0;
    if (noiseSuppressionEnabled && !isSpeechFrame && hangoverRemaining === 0) {
      // Soft knee: attenuate stationary background noise without hard-cutting quiet speech
      const ratio = Math.min(1, Math.max(0, (snr - 0.8) / 1.4));
      targetGain = minGain + (1 - minGain) * ratio;
    }

    // Smooth gain transitions (fast attack to 1.0, gentle release to minGain)
    const gainAlpha = targetGain > smoothedGain ? 0.45 : 0.12;
    smoothedGain = smoothedGain + gainAlpha * (targetGain - smoothedGain);

    // Encode conditioned audio
    let processedBase64 = base64Audio;
    if (noiseSuppressionEnabled) {
      const outBuf = Buffer.allocUnsafe(sampleCount * 2);
      for (let i = 0; i < sampleCount; i++) {
        outBuf.writeInt16LE(
          clampInt16(Math.round(filteredSamples[i] * smoothedGain)),
          i * 2
        );
      }
      processedBase64 = outBuf.toString("base64");
    }

    // Explicit VAD state machine transitions
    let transition = null;
    if (isSpeechFrame) {
      consecutiveSpeechFrames += 1;
      consecutiveSilenceFrames = 0;
      lastSpeechAtMs = Date.now();

      if (
        (vadState === VAD_STATES.LISTENING ||
          vadState === VAD_STATES.END_OF_UTTERANCE) &&
        consecutiveSpeechFrames >= minSpeechFrames
      ) {
        vadState = VAD_STATES.SPEECH_DETECTED;
        speechStartAtMs = Date.now() - consecutiveSpeechFrames * 20;
        transition = "speech_start";
      }
    } else {
      consecutiveSpeechFrames = 0;
      if (
        vadState === VAD_STATES.SPEECH_DETECTED ||
        vadState === VAD_STATES.SPEECH_PROCESSING
      ) {
        consecutiveSilenceFrames += 1;
        if (consecutiveSilenceFrames >= silenceWindowFrames) {
          lastSpeechDurationMs = speechStartAtMs
            ? Math.max(0, Date.now() - speechStartAtMs)
            : 0;
          vadState = VAD_STATES.END_OF_UTTERANCE;
          transition = "speech_end";
        }
      } else if (vadState === VAD_STATES.END_OF_UTTERANCE) {
        vadState = VAD_STATES.LISTENING;
      }
    }

    return {
      processedBase64,
      rawRms: Math.round(rawRms),
      filteredRms: Math.round(filteredRms),
      speechBandRms: Math.round(speechBandRms),
      noiseFloorRms: Math.round(noiseFloorRms),
      speechStartThreshold: Math.round(speechStartThreshold),
      speechEndThreshold: Math.round(speechEndThreshold),
      activeThreshold: Math.round(activeThreshold),
      snr: Number(snr.toFixed(2)),
      zcr: Number(zcr.toFixed(3)),
      confidence,
      gain: Number(smoothedGain.toFixed(2)),
      isSpeechFrame,
      vadState,
      transition,
      speechDurationMs: lastSpeechDurationMs,
      totalFrames,
    };
  }

  function markSpeechProcessing() {
    if (vadState === VAD_STATES.SPEECH_DETECTED) {
      vadState = VAD_STATES.SPEECH_PROCESSING;
    }
  }

  function resetUtteranceState() {
    consecutiveSpeechFrames = 0;
    consecutiveSilenceFrames = 0;
    vadState = VAD_STATES.LISTENING;
  }

  function getDiagnostics() {
    return {
      vadState,
      noiseFloorRms: Math.round(noiseFloorRms),
      lastConfidence,
      lastSpeechAtMs,
      lastSpeechDurationMs,
      totalFrames,
    };
  }

  return {
    processFrame,
    markSpeechProcessing,
    resetUtteranceState,
    getDiagnostics,
  };
}

module.exports = {
  VAD_STATES,
  createAudioPreprocessor,
};
