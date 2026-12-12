export {
  ELEVENLABS_VOICE_ID,
  cleanupElevenLabsAudio,
  createElevenLabsPlaybackRefs,
  playElevenLabsStream,
  speakOfflineFallback,
  splitIntoSpeakableChunks,
} from "./ElevenLabsEngine";

export {
  containsWakeWord,
  createBrowserRecognizer,
  ensureMicrophoneHardwareAccess,
  isBrowserSpeechRecognitionSupported,
  type SpeechRecognitionEventLike,
  type SpeechRecognitionLike,
} from "./SpeechRecognitionEngine";
