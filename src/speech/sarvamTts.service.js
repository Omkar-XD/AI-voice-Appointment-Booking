
const WebSocket = require("ws");
const {
  SUPPORTED_VOICE_LANGUAGES,
  getSpeakerForLanguage,
} = require("../config/languages");

const SUPPORTED_LANGUAGES = SUPPORTED_VOICE_LANGUAGES;

class SarvamTtsService {
  constructor({ onAudioChunk, languageCode = "en-IN" }) {
    if (typeof onAudioChunk !== "function") {
      throw new Error("onAudioChunk callback is required");
    }

    this.onAudioChunk = onAudioChunk;
    this.languageCode = this.normalizeLanguage(languageCode);
    this.speaker = getSpeakerForLanguage(this.languageCode);
    this.pace = 1.0;
    this.generationId = 0;

    this.ws = null;
    this.ready = false;
    this.connecting = null;
    this.pendingRequest = null;
    this.speechQueue = Promise.resolve();
    this.closed = false;
    this.idleTimer = null;
    this.idleTimeoutMs = 45000;
    this.lastActivityAt = Date.now();
  }

  clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  resetIdleTimer() {
    this.clearIdleTimer();
    this.lastActivityAt = Date.now();
    if (this.closed || !this.ws || this.pendingRequest) return;
    this.idleTimer = setTimeout(() => {
      if (this.closed || this.pendingRequest) return;
      console.log(
        JSON.stringify({
          event: "tts_idle_disconnect",
          language: this.languageCode,
          idleMs: Date.now() - this.lastActivityAt,
        })
      );
      this.disconnectSocket();
    }, this.idleTimeoutMs);
    if (typeof this.idleTimer.unref === "function") {
      this.idleTimer.unref();
    }
  }

  normalizeLanguage(code) {
    return SUPPORTED_LANGUAGES.includes(code) ? code : "en-IN";
  }

  connect() {
    if (this.closed) {
      return Promise.reject(new Error("TTS service is closed"));
    }

    if (this.ready && this.ws?.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    if (this.connecting) {
      return this.connecting;
    }

    this.connecting = new Promise((resolve, reject) => {
      if (!process.env.SARVAM_API_KEY) {
        reject(new Error("SARVAM_API_KEY is missing"));
        return;
      }

      const url = new URL("wss://api.sarvam.ai/text-to-speech/ws");
      url.searchParams.set("model", "bulbul:v4-flash");
      url.searchParams.set("send_completion_event", "true");

      const ws = new WebSocket(url, {
        headers: {
          "Api-Subscription-Key": process.env.SARVAM_API_KEY,
        },
      });

      this.ws = ws;

      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        ws.terminate();
        finish(new Error("Sarvam TTS connection timed out"));
      }, 15000);

      const finish = (error) => {
        if (settled) return;

        settled = true;
        clearTimeout(timer);

        if (error) {
          if (this.ws === ws) {
            this.ready = false;
            this.ws = null;
          }

          reject(error);
          return;
        }

        if (this.ws !== ws || this.closed) {
          reject(new Error("TTS connection was superseded"));
          return;
        }

        this.ready = true;
        this.resetIdleTimer();

        console.log(
          JSON.stringify({
            event: "tts_ws_connected",
            language: this.languageCode,
          })
        );
        resolve();
      };

      ws.on("open", () => {
        ws.send(
          JSON.stringify({
            type: "config",
            data: {
              language_code: this.languageCode,
              speaker: this.speaker,
              speech_sample_rate: 8000,
              output_audio_codec: "linear16",
              pace: this.pace,
              min_buffer_size: 30,
              max_chunk_length: 100,
            },
          }),
          finish
        );
      });

      ws.on("message", (raw) => {
        let message;

        try {
          message = JSON.parse(raw.toString());
        } catch (error) {
          console.error("Invalid Sarvam TTS message:", error.message);
          return;
        }

        if (message.type === "audio") {
          const audio = message.data?.audio;

          if (!audio || !this.pendingRequest) return;

          this.pendingRequest.audioChunks++;

          try {
            this.onAudioChunk(audio, message.data?.content_type);
          } catch (error) {
            console.error("Audio callback failed:", error.message);
          }

          return;
        }

        if (
          message.type === "event" &&
          message.data?.event_type === "final"
        ) {
          const pending = this.pendingRequest;
          if (!pending) return;

          clearTimeout(pending.timeout);
          this.pendingRequest = null;
          this.resetIdleTimer();

          pending.resolve({
            audioChunks: pending.audioChunks,
            receivedFinal: true,
          });

          return;
        }

        if (message.type === "error") {
          const errorMessage = message.data?.message || "Sarvam TTS provider error";
          const error = new Error(errorMessage);
          const isIdleTimeoutError = /left open without any messages|idle|timeout/i.test(errorMessage);

          console.error(
            JSON.stringify({
              event: "tts_provider_error",
              language: this.languageCode,
              error: errorMessage,
              isIdleTimeoutError,
            })
          );
          this.failPending(error);
          // Disconnect stale socket immediately so the next speak() reconnects cleanly
          if (isIdleTimeoutError || !this.pendingRequest) {
            this.disconnectSocket();
          }
        }
      });

      ws.on("error", (error) => {
        this.ready = false;
        finish(error);
        this.failPending(error);
      });

      ws.on("close", (code, reason) => {
        if (this.ws === ws) {
          this.ready = false;
          this.ws = null;
        }

        this.failPending(
          new Error(
            `Sarvam TTS connection closed (${code}): ${
              reason?.toString() || ""
            }`
          )
        );

        finish(
          new Error("Sarvam TTS closed before connection completed")
        );
      });
    }).finally(() => {
      this.connecting = null;
    });

    return this.connecting;
  }

  failPending(error) {
    const pending = this.pendingRequest;
    if (!pending) return;

    clearTimeout(pending.timeout);
    if (error && typeof error === "object" && error.audioChunks === undefined) {
      error.audioChunks = pending.audioChunks;
    }
    this.pendingRequest = null;
    this.resetIdleTimer();
    pending.reject(error);
  }

  setLanguage(languageCode) {
    const nextLanguage = this.normalizeLanguage(languageCode);

    const task = this.speechQueue.then(async () => {
      if (this.closed) {
        throw new Error("TTS service is closed");
      }

      if (
        nextLanguage === this.languageCode &&
        this.ready
      ) {
        return;
      }

      this.languageCode = nextLanguage;
      this.speaker = getSpeakerForLanguage(nextLanguage);
      this.disconnectSocket();

      await this.connect();
    });

    this.speechQueue = task.catch(() => {});
    return task;
  }

  interrupt() {
    this.generationId++;
    const pending = this.pendingRequest;
    if (!pending) return false;

    clearTimeout(pending.timeout);
    this.pendingRequest = null;
    pending.resolve({
      audioChunks: pending.audioChunks,
      interrupted: true,
    });
    return true;
  }

  speak(text, options = {}) {
    const targetPace =
      typeof options.pace === "number" && options.pace >= 0.5 && options.pace <= 1.5
        ? options.pace
        : 1.0;

    const task = this.speechQueue.then(async () => {
      if (this.closed) {
        throw new Error("TTS service is closed");
      }

      if (typeof text !== "string" || !text.trim()) {
        throw new Error("Valid speech text is required");
      }

      if (text.length > 2500) {
        throw new Error("TTS text exceeds 2500 characters");
      }

      if (this.pace !== targetPace) {
        this.pace = targetPace;
        this.disconnectSocket();
      }

      await this.connect();
      try {
        return await this.sendSpeech(text.trim());
      } catch (err) {
        const canRetry =
          !this.closed &&
          err &&
          /left open without any messages|closed|not connected|socket/i.test(err.message || "") &&
          (err.audioChunks ?? 0) === 0;
        if (!canRetry) throw err;

        console.log(
          JSON.stringify({
            event: "tts_reconnect_retry",
            language: this.languageCode,
            reason: err.message,
          })
        );
        this.disconnectSocket();
        await this.connect();
        return this.sendSpeech(text.trim());
      }
    });

    this.speechQueue = task.catch(() => {});
    return task;
  }

  sendSpeech(text) {
    return new Promise((resolve, reject) => {
      if (
        !this.ready ||
        this.ws?.readyState !== WebSocket.OPEN
      ) {
        reject(new Error("Sarvam TTS is not connected"));
        return;
      }

      if (this.pendingRequest) {
        reject(new Error("Another TTS request is active"));
        return;
      }

      const pending = {
        resolve,
        reject,
        audioChunks: 0,
        timeout: setTimeout(() => {
          this.failPending(
            new Error("Sarvam TTS response timed out")
          );
          this.disconnectSocket();
        }, 30000),
      };

      this.clearIdleTimer();
      this.pendingRequest = pending;

      try {
        this.ws.send(
          JSON.stringify({
            type: "text",
            data: { text },
          }),
          (error) => {
            if (error) this.failPending(error);
          }
        );

        this.ws.send(
          JSON.stringify({ type: "flush" }),
          (error) => {
            if (error) this.failPending(error);
          }
        );
      } catch (error) {
        this.failPending(error);
      }
    });
  }

  disconnectSocket() {
    this.clearIdleTimer();
    const ws = this.ws;

    this.ready = false;
    this.ws = null;

    if (
      ws &&
      (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      )
    ) {
      ws.close();
    }
  }

  close() {
    if (this.closed) return;

    this.closed = true;
    this.clearIdleTimer();
    this.failPending(new Error("TTS service closed"));
    this.disconnectSocket();
  }
}

module.exports = SarvamTtsService;
