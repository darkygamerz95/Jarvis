import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantSettings, AssistantState } from "../types/jarvis";
import { isNativeAndroid } from "../services/deviceBridge";
import {
  ELEVENLABS_VOICE_ID,
  cleanupElevenLabsAudio,
  containsWakeWord,
  createBrowserRecognizer,
  createElevenLabsPlaybackRefs,
  ensureMicrophoneHardwareAccess,
  isBrowserSpeechRecognitionSupported,
  playElevenLabsStream,
  speakOfflineFallback,
  type SpeechRecognitionLike,
} from "../modules/VoiceEngine";

interface UseJarvisVoiceOptions {
  settings: AssistantSettings;
  onCommandDetected: (transcript: string) => Promise<void>;
  onStateChange: (state: AssistantState) => void;
}

export function useJarvisVoice({
  settings,
  onCommandDetected,
  onStateChange,
}: UseJarvisVoiceOptions) {
  const [micActive, setMicActive] = useState(false);
  const [wakeWordArmed, setWakeWordArmed] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsStatus, setTtsStatus] = useState<string>(
    `ElevenLabs (${ELEVENLABS_VOICE_ID})`
  );
  const [audioLevel, setAudioLevel] = useState(0);
  const [frequencyData, setFrequencyData] = useState<Uint8Array | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const playbackRefsRef = useRef(createElevenLabsPlaybackRefs());
  const speechVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const speechSessionIdRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const isPausedRef = useRef(false);
  const wakeArmedRef = useRef(false);
  const micActiveRef = useRef(false);
  const isStartingMicRef = useRef(false);
  const lastTranscriptRef = useRef<{ text: string; ts: number }>({ text: "", ts: 0 });
  const nativeTtsResolverRef = useRef<(() => void) | null>(null);

  const onCommandDetectedRef = useRef(onCommandDetected);
  onCommandDetectedRef.current = onCommandDetected;
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const offlinePriorityRef = useRef(settings.offlinePriority);
  offlinePriorityRef.current = settings.offlinePriority;

  const native = isNativeAndroid();
  const browserSpeechSupported = isBrowserSpeechRecognitionSupported();
  const speechSupported = native || browserSpeechSupported;

  // Check ElevenLabs configuration status once on mount
  useEffect(() => {
    fetch("/api/ai/tts/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { configured?: boolean; voiceId?: string; voiceName?: string } | null) => {
        if (d?.configured) {
          const namePart = d.voiceName && d.voiceName !== "ElevenLabs" ? ` · ${d.voiceName}` : "";
          setTtsStatus(
            `ElevenLabs${namePart} (${d.voiceId || ELEVENLABS_VOICE_ID})`
          );
        } else {
          setTtsStatus("ElevenLabs API key missing (ELEVENLABS_API_KEY)");
        }
      })
      .catch(() => undefined);
  }, []);

  // Load Web SpeechSynthesis voices only for offline fallback
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        speechVoicesRef.current = list;
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
    };
  }, []);

  const unlockAudio = useCallback(() => {
    try {
      if (!playbackRefsRef.current.audioCtx) {
        playbackRefsRef.current.audioCtx = new AudioContext();
      }
      if (playbackRefsRef.current.audioCtx.state === "suspended") {
        void playbackRefsRef.current.audioCtx.resume();
      }
    } catch {
      // AudioContext unavailable
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speechSessionIdRef.current += 1;
    isSpeakingRef.current = false;
    isPausedRef.current = false;
    setIsSpeaking(false);
    setIsPaused(false);
    setAudioLevel(0);
    setFrequencyData(null);

    cleanupElevenLabsAudio(playbackRefsRef.current);

    if (native && window.JarvisAndroid) {
      window.JarvisAndroid.stopSpeaking();
      if (nativeTtsResolverRef.current) {
        nativeTtsResolverRef.current();
        nativeTtsResolverRef.current = null;
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    onStateChangeRef.current(micActiveRef.current ? "listening" : "idle");
  }, [native]);

  const pauseSpeaking = useCallback(() => {
    if (!isSpeakingRef.current || isPausedRef.current) return;
    isPausedRef.current = true;
    setIsPaused(true);
    setAudioLevel(0);
    const activeAudio = playbackRefsRef.current.activeAudioEl;
    if (activeAudio && !activeAudio.paused) {
      activeAudio.pause();
      setTtsStatus(`Paused (${ELEVENLABS_VOICE_ID})`);
    } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.pause();
    }
    onStateChangeRef.current("idle");
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    const activeAudio = playbackRefsRef.current.activeAudioEl;
    if (activeAudio) {
      onStateChangeRef.current("speaking");
      setTtsStatus(`ElevenLabs (${ELEVENLABS_VOICE_ID})`);
      void activeAudio.play().catch(() => {
        stopSpeaking();
      });
    } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
      onStateChangeRef.current("speaking");
      window.speechSynthesis.resume();
    }
  }, [stopSpeaking]);

  // Register Android Native Bridge Event Listener (STT + Native Offline TTS fallback)
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.__jarvisNativeEvent = (event, detail) => {
      if (event === "tts:ready") {
        setTtsStatus((prev) => (prev.includes("ElevenLabs") ? prev : "Android Offline TTS Ready"));
      } else if (event === "tts:start") {
        isSpeakingRef.current = true;
        setIsSpeaking(true);
        onStateChangeRef.current("speaking");
      } else if (event === "tts:done") {
        isSpeakingRef.current = false;
        isPausedRef.current = false;
        setIsSpeaking(false);
        setIsPaused(false);
        setAudioLevel(0);
        onStateChangeRef.current(micActiveRef.current ? "listening" : "idle");
        if (nativeTtsResolverRef.current) {
          nativeTtsResolverRef.current();
          nativeTtsResolverRef.current = null;
        }
      } else if (event === "tts:error") {
        const msg = String(detail?.message || "Android TTS failed");
        setVoiceError(msg);
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        if (nativeTtsResolverRef.current) {
          nativeTtsResolverRef.current();
          nativeTtsResolverRef.current = null;
        }
      } else if (event === "stt:ready") {
        micActiveRef.current = true;
        isStartingMicRef.current = false;
        setMicActive(true);
        setVoiceError(null);
        onStateChangeRef.current("listening");
      } else if (event === "stt:rms") {
        setAudioLevel(Number(detail?.level || 0));
      } else if (event === "stt:partial") {
        setInterimTranscript(String(detail?.transcript || ""));
      } else if (event === "stt:end") {
        setAudioLevel(0.1);
      } else if (event === "stt:cancelled") {
        micActiveRef.current = false;
        isStartingMicRef.current = false;
        wakeArmedRef.current = false;
        setMicActive(false);
        setWakeWordArmed(false);
        setInterimTranscript("");
        setAudioLevel(0);
        onStateChangeRef.current(isSpeakingRef.current ? "speaking" : "idle");
      } else if (event === "permissions:updated") {
        if (detail?.recordAudio === true) {
          setVoiceError((prev) =>
            prev && prev.toLowerCase().includes("microphone") ? null : prev
          );
        }
      } else if (event === "stt:result") {
        const transcript = String(detail?.transcript || "").trim();
        setInterimTranscript("");
        micActiveRef.current = false;
        isStartingMicRef.current = false;
        setMicActive(false);
        setAudioLevel(0);
        if (transcript) {
          const now = Date.now();
          if (
            lastTranscriptRef.current.text === transcript &&
            now - lastTranscriptRef.current.ts < 650
          ) {
            return;
          }
          lastTranscriptRef.current = { text: transcript, ts: now };

          if (wakeArmedRef.current && !containsWakeWord(transcript)) {
            if (window.JarvisAndroid) {
              micActiveRef.current = true;
              setMicActive(true);
              window.JarvisAndroid.startListening(offlinePriorityRef.current === "true");
            }
            return;
          }
          onStateChangeRef.current("processing");
          void onCommandDetectedRef.current(transcript);
        } else {
          onStateChangeRef.current("idle");
        }
      } else if (event === "stt:error") {
        const msg = String(detail?.message || "Microphone recognition error");
        const code = Number(detail?.code || 0);
        const permissionRequired = Boolean(detail?.permissionRequired);
        if (wakeArmedRef.current && (code === 6 || code === 7) && window.JarvisAndroid) {
          window.JarvisAndroid.startListening(offlinePriorityRef.current === "true");
          return;
        }
        setVoiceError(
          permissionRequired
            ? "Microphone permission is required for voice commands. Grant permission and tap the mic again."
            : msg
        );
        micActiveRef.current = false;
        isStartingMicRef.current = false;
        wakeArmedRef.current = false;
        setMicActive(false);
        setWakeWordArmed(false);
        setInterimTranscript("");
        setAudioLevel(0);
        onStateChangeRef.current("error");
      }
    };

    return () => {
      delete window.__jarvisNativeEvent;
    };
  }, []);

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      stopSpeaking();
      const sessionId = speechSessionIdRef.current;
      setVoiceError(null);

      if (settings.ttsEngine === "local" || !navigator.onLine || settings.offlinePriority === "true") {
        const reason = !navigator.onLine ? "offline" : "offline mode";
        await speakOfflineFallback({
          text: clean,
          sessionId,
          getSessionId: () => speechSessionIdRef.current,
          reason,
          settings,
          speechVoices: speechVoicesRef.current,
          isSpeakingRef,
          isPausedRef,
          micActiveRef,
          nativeTtsResolverRef,
          setIsSpeaking,
          setIsPaused,
          setTtsStatus,
          setAudioLevel,
          onStateChange: (s) => onStateChangeRef.current(s),
        });
        return;
      }

      const elRes = await playElevenLabsStream({
        text: clean,
        sessionId,
        getSessionId: () => speechSessionIdRef.current,
        refs: playbackRefsRef.current,
        settings,
        isSpeakingRef,
        isPausedRef,
        micActiveRef,
        setIsSpeaking,
        setIsPaused,
        setVoiceError,
        setTtsStatus,
        setAudioLevel,
        setFrequencyData,
        onStateChange: (s) => onStateChangeRef.current(s),
      });

      if (speechSessionIdRef.current !== sessionId) return;

      if (!elRes.ok) {
        const errText = elRes.error || "ElevenLabs voice synthesis unavailable.";
        setVoiceError(errText);
        setTtsStatus(errText);
        onStateChangeRef.current(micActiveRef.current ? "listening" : "idle");
      }
    },
    [settings, stopSpeaking]
  );

  const stopListening = useCallback(() => {
    micActiveRef.current = false;
    isStartingMicRef.current = false;
    wakeArmedRef.current = false;
    setMicActive(false);
    setWakeWordArmed(false);
    setInterimTranscript("");
    setAudioLevel(0);

    if (native && window.JarvisAndroid) {
      window.JarvisAndroid.stopListening();
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.onend = null;
        rec.onerror = null;
        rec.onresult = null;
        rec.stop();
      } catch {
        // Ignore stop race
      }
    }
    onStateChangeRef.current(isSpeakingRef.current ? "speaking" : "idle");
  }, [native]);

  const startListening = useCallback(
    async (mode: "direct" | "wakeword" = "direct") => {
      if (micActiveRef.current || isStartingMicRef.current) {
        return;
      }
      isStartingMicRef.current = true;

      try {
        unlockAudio();
        stopSpeaking();
        setVoiceError(null);

        if (native && window.JarvisAndroid) {
          if (
            window.JarvisAndroid.isSpeechRecognitionAvailable &&
            !window.JarvisAndroid.isSpeechRecognitionAvailable()
          ) {
            setVoiceError(
              "Android speech recognition service is unavailable on this device. Install or enable Google Speech Services."
            );
            onStateChangeRef.current("error");
            isStartingMicRef.current = false;
            return;
          }
          micActiveRef.current = true;
          wakeArmedRef.current = mode === "wakeword";
          setMicActive(true);
          setWakeWordArmed(mode === "wakeword");
          onStateChangeRef.current("listening");
          window.JarvisAndroid.startListening(settings.offlinePriority === "true");
          isStartingMicRef.current = false;
          return;
        }

        if (!browserSpeechSupported) {
          setVoiceError(
            "Speech recognition is unavailable in this browser. Type below or run inside Android Chrome / J.A.R.V.I.S. APK."
          );
          onStateChangeRef.current("error");
          isStartingMicRef.current = false;
          return;
        }

        const perm = await ensureMicrophoneHardwareAccess();
        if (!perm.ok) {
          setVoiceError(perm.error || "Microphone access denied.");
          onStateChangeRef.current("error");
          isStartingMicRef.current = false;
          return;
        }

        if (recognitionRef.current) {
          const old = recognitionRef.current;
          recognitionRef.current = null;
          try {
            old.onend = null;
            old.stop();
          } catch {
            // Ignore cleanup race
          }
        }

        const rec = createBrowserRecognizer();
        rec.continuous = mode === "wakeword" || settings.continuousMode === "true";
        rec.interimResults = true;
        rec.lang = "en-US";

        micActiveRef.current = true;
        wakeArmedRef.current = mode === "wakeword";
        setMicActive(true);
        setWakeWordArmed(mode === "wakeword");
        onStateChangeRef.current("listening");

        rec.onaudiostart = () => setAudioLevel(0.22);
        rec.onspeechstart = () => setAudioLevel(0.65);
        rec.onspeechend = () => setAudioLevel(0.15);

        rec.onresult = async (ev) => {
          let interim = "";
          let finalStr = "";
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const t = ev.results[i][0].transcript;
            if (ev.results[i].isFinal) finalStr += t;
            else interim += t;
          }

          if ((interim.trim() || finalStr.trim()) && isSpeakingRef.current) {
            stopSpeaking();
          }

          setInterimTranscript(interim.trim());
          setAudioLevel(interim ? 0.55 + Math.random() * 0.35 : 0.25);

          const committed = finalStr.trim();
          if (!committed) return;

          const now = Date.now();
          if (
            lastTranscriptRef.current.text === committed &&
            now - lastTranscriptRef.current.ts < 650
          ) {
            return;
          }
          lastTranscriptRef.current = { text: committed, ts: now };

          setInterimTranscript("");
          if (wakeArmedRef.current && !containsWakeWord(committed)) {
            return;
          }

          if (!rec.continuous) {
            micActiveRef.current = false;
            setMicActive(false);
            setAudioLevel(0);
            recognitionRef.current = null;
            try {
              rec.onend = null;
              rec.stop();
            } catch {
              // Ignore stop race
            }
          }
          onStateChangeRef.current("processing");
          await onCommandDetectedRef.current(committed);
        };

        rec.onerror = (ev) => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            setVoiceError("Microphone permission denied. Enable microphone access and try again.");
            stopListening();
            onStateChangeRef.current("error");
          } else if (ev.error === "audio-capture") {
            setVoiceError("No active microphone input detected.");
            stopListening();
            onStateChangeRef.current("error");
          } else if (ev.error === "network") {
            setVoiceError("Speech recognition network unavailable. Check connection and try again.");
            stopListening();
            onStateChangeRef.current("error");
          } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
            setVoiceError(`Voice recognition error: ${ev.error}`);
            stopListening();
          }
        };

        rec.onend = () => {
          if (micActiveRef.current && (wakeArmedRef.current || settings.continuousMode === "true")) {
            try {
              rec.start();
            } catch {
              stopListening();
            }
          } else if (micActiveRef.current) {
            stopListening();
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch (err: unknown) {
        setVoiceError(err instanceof Error ? err.message : "Could not start microphone.");
        stopListening();
      } finally {
        isStartingMicRef.current = false;
      }
    },
    [
      browserSpeechSupported,
      native,
      settings.continuousMode,
      settings.offlinePriority,
      stopListening,
      stopSpeaking,
      unlockAudio,
    ]
  );

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    speechSupported,
    micActive,
    wakeWordArmed,
    isSpeaking,
    isPaused,
    interimTranscript,
    voiceError,
    ttsStatus,
    audioLevel,
    frequencyData,
    unlockAudio,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    pauseSpeaking,
    resumeSpeaking,
  };
}
