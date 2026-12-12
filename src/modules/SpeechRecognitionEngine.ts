export interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onaudiostart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as unknown as Record<string, unknown>;
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

export function createBrowserRecognizer(): SpeechRecognitionLike {
  const win = window as unknown as Record<string, unknown>;
  const Ctor = (win.SpeechRecognition ||
    win.webkitSpeechRecognition) as new () => SpeechRecognitionLike;
  return new Ctor();
}

export async function ensureMicrophoneHardwareAccess(): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return { ok: true };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return { ok: true };
  } catch (err: unknown) {
    const msg =
      err instanceof Error && err.name === "NotFoundError"
        ? "No microphone hardware detected."
        : "Microphone permission denied. Allow microphone access in browser/device settings.";
    return { ok: false, error: msg };
  }
}

export function containsWakeWord(transcript: string): boolean {
  return /\b(hey|hi|ok|okay)?\s*j\.?a\.?r\.?v\.?i\.?s\b/i.test(transcript);
}
