import type { AssistantSettings, AssistantState } from "../types/jarvis";
import { isNativeAndroid } from "../services/deviceBridge";

export const ELEVENLABS_VOICE_ID = "IKne3meq5aSn9XLyUdCD";
const MAX_CLIENT_BLOB_CACHE = 32;

export function splitIntoSpeakableChunks(text: string): string[] {
  const cleaned = text.replace(/\*\*/g, "").replace(/`/g, "").trim();
  if (cleaned.length <= 180) return [cleaned];
  const sentences = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [cleaned];
  const chunks: string[] = [];
  let buf = "";
  for (const s of sentences) {
    if ((buf + " " + s).trim().length > 180) {
      if (buf.trim()) chunks.push(buf.trim());
      buf = s.trim();
    } else {
      buf = (buf + " " + s).trim();
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
}

export interface ElevenLabsPlaybackRefs {
  audioCtx: AudioContext | null;
  activeAudioEl: HTMLAudioElement | null;
  activeObjectUrl: string | null;
  ttsAbort: AbortController | null;
  clientBlobCache: Map<string, Blob>;
}

export function createElevenLabsPlaybackRefs(): ElevenLabsPlaybackRefs {
  return {
    audioCtx: null,
    activeAudioEl: null,
    activeObjectUrl: null,
    ttsAbort: null,
    clientBlobCache: new Map<string, Blob>(),
  };
}

export function cleanupElevenLabsAudio(refs: ElevenLabsPlaybackRefs): void {
  if (refs.ttsAbort) {
    refs.ttsAbort.abort();
    refs.ttsAbort = null;
  }
  if (refs.activeAudioEl) {
    const el = refs.activeAudioEl;
    el.onended = null;
    el.onerror = null;
    el.pause();
    el.removeAttribute("src");
    el.load();
    refs.activeAudioEl = null;
  }
  if (refs.activeObjectUrl) {
    URL.revokeObjectURL(refs.activeObjectUrl);
    refs.activeObjectUrl = null;
  }
}

function fetchChunkBlob(
  chunkText: string,
  refs: ElevenLabsPlaybackRefs,
  sessionId: number,
  getSessionId: () => number
): Promise<{ ok: boolean; blob?: Blob; fromCache?: boolean; error?: string; aborted?: boolean }> {
  const cached = refs.clientBlobCache.get(chunkText);
  if (cached) {
    return Promise.resolve({ ok: true, blob: cached, fromCache: true });
  }

  const controller = new AbortController();
  refs.ttsAbort = controller;
  const timeoutTimer = window.setTimeout(() => controller.abort(), 12000);

  return fetch(`/api/ai/tts/stream?text=${encodeURIComponent(chunkText)}`, {
    method: "GET",
    signal: controller.signal,
  })
    .then(async (resp) => {
      window.clearTimeout(timeoutTimer);
      if (getSessionId() !== sessionId) return { ok: true, aborted: true };

      if (!resp.ok) {
        let errMsg = `ElevenLabs synthesis failed (HTTP ${resp.status}).`;
        try {
          const errData = (await resp.json()) as { error?: string };
          if (errData.error) errMsg = errData.error;
        } catch {
          // Ignore non-JSON error
        }
        return { ok: false, error: errMsg };
      }

      const contentType = resp.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try {
          const errData = (await resp.json()) as { error?: string };
          return { ok: false, error: errData.error || "ElevenLabs returned JSON instead of audio." };
        } catch {
          return { ok: false, error: "ElevenLabs returned unexpected response format." };
        }
      }

      const audioBlob = await resp.blob();
      if (getSessionId() !== sessionId) return { ok: true, aborted: true };
      if (!audioBlob || audioBlob.size === 0) {
        return { ok: false, error: "ElevenLabs returned an empty audio stream." };
      }

      if (refs.clientBlobCache.size >= MAX_CLIENT_BLOB_CACHE) {
        const oldest = refs.clientBlobCache.keys().next().value;
        if (oldest) refs.clientBlobCache.delete(oldest);
      }
      refs.clientBlobCache.set(chunkText, audioBlob);
      return { ok: true, blob: audioBlob, fromCache: false };
    })
    .catch((err: unknown) => {
      window.clearTimeout(timeoutTimer);
      if (getSessionId() !== sessionId) return { ok: true, aborted: true };
      if (err instanceof Error && err.name === "AbortError") {
        return { ok: false, error: "ElevenLabs audio request timed out." };
      }
      return { ok: false, error: "Network error reaching ElevenLabs TTS endpoint." };
    });
}

function releaseActiveAudioOnly(refs: ElevenLabsPlaybackRefs): void {
  if (refs.activeAudioEl) {
    const el = refs.activeAudioEl;
    el.onended = null;
    el.onerror = null;
    el.pause();
    el.removeAttribute("src");
    el.load();
    refs.activeAudioEl = null;
  }
  if (refs.activeObjectUrl) {
    URL.revokeObjectURL(refs.activeObjectUrl);
    refs.activeObjectUrl = null;
  }
}

export async function playElevenLabsStream(params: {
  text: string;
  sessionId: number;
  getSessionId: () => number;
  refs: ElevenLabsPlaybackRefs;
  settings: AssistantSettings;
  isSpeakingRef: { current: boolean };
  isPausedRef: { current: boolean };
  micActiveRef: { current: boolean };
  setIsSpeaking: (v: boolean) => void;
  setIsPaused: (v: boolean) => void;
  setVoiceError: (v: string | null) => void;
  setTtsStatus: (v: string) => void;
  setAudioLevel: (v: number) => void;
  setFrequencyData: (v: Uint8Array | null) => void;
  onStateChange: (s: AssistantState) => void;
}): Promise<{ ok: boolean; error?: string }> {
  const {
    text,
    sessionId,
    getSessionId,
    refs,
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
    onStateChange,
  } = params;

  const clipped = text.slice(0, 1200);
  const chunks = splitIntoSpeakableChunks(clipped);

  try {
    let nextFetchPromise = fetchChunkBlob(chunks[0], refs, sessionId, getSessionId);

    for (let idx = 0; idx < chunks.length; idx++) {
      const chunkRes = await nextFetchPromise;
      if (chunkRes.aborted || getSessionId() !== sessionId) return { ok: true };
      if (!chunkRes.ok || !chunkRes.blob) {
        return { ok: false, error: chunkRes.error || "ElevenLabs synthesis failed." };
      }

      // Immediately start prefetching the next sentence while current sentence plays
      if (idx + 1 < chunks.length) {
        nextFetchPromise = fetchChunkBlob(chunks[idx + 1], refs, sessionId, getSessionId);
      }

      releaseActiveAudioOnly(refs);
      const objectUrl = URL.createObjectURL(chunkRes.blob);
      refs.activeObjectUrl = objectUrl;

      const audio = new Audio(objectUrl);
      audio.preload = "auto";
      audio.playbackRate = Math.min(1.5, Math.max(0.7, Number(settings.voiceSpeed || 1.0)));
      refs.activeAudioEl = audio;

      let pulseTimer = 0;
      let rafId = 0;

      const ctx = refs.audioCtx;
      if (ctx && ctx.state === "running") {
        try {
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          analyser.connect(ctx.destination);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (!isSpeakingRef.current || getSessionId() !== sessionId) return;
            if (!isPausedRef.current) {
              analyser.getByteFrequencyData(buf);
              let sum = 0;
              for (let i = 0; i < buf.length; i++) sum += buf[i];
              setAudioLevel(Math.min(1, (sum / (buf.length * 255)) * 1.9));
              setFrequencyData(new Uint8Array(buf));
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        } catch {
          pulseTimer = window.setInterval(() => {
            if (isSpeakingRef.current && !isPausedRef.current) {
              setAudioLevel(0.32 + Math.random() * 0.46);
            }
          }, 85);
        }
      } else {
        pulseTimer = window.setInterval(() => {
          if (isSpeakingRef.current && !isPausedRef.current) {
            setAudioLevel(0.32 + Math.random() * 0.46);
          }
        }, 85);
      }

      isSpeakingRef.current = true;
      isPausedRef.current = false;
      setIsSpeaking(true);
      setIsPaused(false);
      setVoiceError(null);
      onStateChange("speaking");
      setTtsStatus(
        chunkRes.fromCache
          ? `ElevenLabs (${ELEVENLABS_VOICE_ID} · cached)`
          : `ElevenLabs (${ELEVENLABS_VOICE_ID})`
      );

      let playbackError: string | undefined;
      await new Promise<void>((resolve) => {
        const finish = (err?: string) => {
          if (err) playbackError = err;
          window.clearInterval(pulseTimer);
          if (rafId) cancelAnimationFrame(rafId);
          releaseActiveAudioOnly(refs);
          resolve();
        };
        audio.onended = () => finish();
        audio.onerror = () => finish("Audio playback failed for ElevenLabs stream.");
        audio.play().catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : "Autoplay blocked by browser.";
          finish(`Audio playback failed: ${msg}`);
        });
      });

      if (getSessionId() !== sessionId) return { ok: true };
      if (playbackError) {
        isSpeakingRef.current = false;
        isPausedRef.current = false;
        setIsSpeaking(false);
        setIsPaused(false);
        setAudioLevel(0);
        setFrequencyData(null);
        cleanupElevenLabsAudio(refs);
        onStateChange(micActiveRef.current ? "listening" : "idle");
        return { ok: false, error: playbackError };
      }
    }

    if (getSessionId() === sessionId) {
      isSpeakingRef.current = false;
      isPausedRef.current = false;
      setIsSpeaking(false);
      setIsPaused(false);
      setAudioLevel(0);
      setFrequencyData(null);
      cleanupElevenLabsAudio(refs);
      onStateChange(micActiveRef.current ? "listening" : "idle");
    }

    return { ok: true };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") return { ok: true };
    return { ok: false, error: "Network error reaching ElevenLabs TTS endpoint." };
  }
}

export async function speakOfflineFallback(params: {
  text: string;
  sessionId: number;
  getSessionId: () => number;
  reason: string;
  settings: AssistantSettings;
  speechVoices: SpeechSynthesisVoice[];
  isSpeakingRef: { current: boolean };
  isPausedRef: { current: boolean };
  micActiveRef: { current: boolean };
  nativeTtsResolverRef: { current: (() => void) | null };
  setIsSpeaking: (v: boolean) => void;
  setIsPaused: (v: boolean) => void;
  setTtsStatus: (v: string) => void;
  setAudioLevel: (v: number) => void;
  onStateChange: (s: AssistantState) => void;
}): Promise<void> {
  const {
    text,
    sessionId,
    getSessionId,
    reason,
    settings,
    speechVoices,
    isSpeakingRef,
    isPausedRef,
    micActiveRef,
    nativeTtsResolverRef,
    setIsSpeaking,
    setIsPaused,
    setTtsStatus,
    setAudioLevel,
    onStateChange,
  } = params;

  const speed = Math.min(1.6, Math.max(0.6, Number(settings.voiceSpeed || 1.0)));
  const pitch = Math.min(1.4, Math.max(0.6, Number(settings.voicePitch || 0.92)));

  if (isNativeAndroid() && window.JarvisAndroid?.isTtsReady()) {
    setTtsStatus(`Android Offline TTS (${reason})`);
    const res = window.JarvisAndroid.speak(text, speed, pitch);
    if (res.startsWith("OK:")) {
      await new Promise<void>((resolve) => {
        nativeTtsResolverRef.current = resolve;
        window.setTimeout(resolve, Math.max(10000, text.length * 100));
      });
      return;
    }
  }

  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  if (getSessionId() !== sessionId) return;

  const chunks = splitIntoSpeakableChunks(text);
  const voices =
    speechVoices.length > 0 ? speechVoices : window.speechSynthesis.getVoices();
  const preferred =
    voices.find((v) => v.lang.startsWith("en-GB")) ||
    voices.find((v) => v.lang.startsWith("en"));

  window.speechSynthesis.cancel();
  isSpeakingRef.current = true;
  setIsSpeaking(true);
  onStateChange("speaking");
  setTtsStatus(`Offline TTS (${reason})`);

  const pulseTimer = window.setInterval(() => {
    if (isSpeakingRef.current && !isPausedRef.current) {
      setAudioLevel(0.28 + Math.random() * 0.42);
    }
  }, 95);

  try {
    for (const chunk of chunks) {
      if (getSessionId() !== sessionId) break;
      await new Promise<void>((resolve) => {
        const utter = new SpeechSynthesisUtterance(chunk);
        if (preferred) utter.voice = preferred;
        utter.rate = speed;
        utter.pitch = pitch;
        let settled = false;
        const safetyTimer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve();
          }
        }, Math.max(8000, chunk.length * 110));
        const done = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          resolve();
        };
        utter.onend = done;
        utter.onerror = done;
        window.speechSynthesis.speak(utter);
      });
    }
  } finally {
    window.clearInterval(pulseTimer);
    if (getSessionId() === sessionId) {
      isSpeakingRef.current = false;
      isPausedRef.current = false;
      setIsSpeaking(false);
      setIsPaused(false);
      setAudioLevel(0);
      onStateChange(micActiveRef.current ? "listening" : "idle");
    }
  }
}
