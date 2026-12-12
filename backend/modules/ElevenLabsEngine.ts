import crypto from "node:crypto";

export const ELEVENLABS_VOICE_ID = "IKne3meq5aSn9XLyUdCD";
export const ELEVENLABS_VOICE_NAME = "ElevenLabs";
export const ELEVENLABS_FAST_MODEL = "eleven_flash_v2_5";
export const ELEVENLABS_FALLBACK_MODEL = "eleven_multilingual_v2";
const MAX_TTS_CACHE_ENTRIES = 60;

export interface CachedTtsAudio {
  buffer: Buffer;
  mimeType: string;
  createdAt: number;
}

const ttsAudioCache = new Map<string, CachedTtsAudio>();

let verifiedVoiceState: {
  keyHash: string;
  voiceId: string;
  voiceName: string;
  verified: boolean;
  checkedAt: number;
} | null = null;

export function getElevenLabsApiKey(): string | null {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key || key === "MY_ELEVENLABS_API_KEY") return null;
  return key;
}

export function normalizeTextForSpeech(raw: string): string {
  return raw
    .replace(/J\.A\.R\.V\.I\.S\.?/gi, "Jarvis")
    .replace(/\*\*/g, "")
    .replace(/[`*_#]/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

export function getTtsCacheKey(voiceId: string, normalizedText: string): string {
  return crypto
    .createHash("sha256")
    .update(`${voiceId}:${ELEVENLABS_FAST_MODEL}:${normalizedText}`)
    .digest("hex");
}

export function getCachedTtsAudio(cacheKey: string): CachedTtsAudio | null {
  const hit = ttsAudioCache.get(cacheKey);
  if (!hit) return null;
  ttsAudioCache.delete(cacheKey);
  ttsAudioCache.set(cacheKey, hit);
  return hit;
}

export function setCachedTtsAudio(cacheKey: string, value: CachedTtsAudio): void {
  if (ttsAudioCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const oldestKey = ttsAudioCache.keys().next().value;
    if (oldestKey) ttsAudioCache.delete(oldestKey);
  }
  ttsAudioCache.set(cacheKey, value);
}

export function getTtsCacheSize(): number {
  return ttsAudioCache.size;
}

export async function resolveConfiguredVoice(apiKey: string): Promise<{
  voiceId: string;
  voiceName: string;
  verified: boolean;
}> {
  const keyHash = crypto.createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
  const now = Date.now();
  if (
    verifiedVoiceState &&
    verifiedVoiceState.keyHash === keyHash &&
    verifiedVoiceState.voiceId === ELEVENLABS_VOICE_ID &&
    (verifiedVoiceState.verified || now - verifiedVoiceState.checkedAt < 60_000)
  ) {
    return {
      voiceId: verifiedVoiceState.voiceId,
      voiceName: verifiedVoiceState.voiceName,
      verified: verifiedVoiceState.verified,
    };
  }

  try {
    const voiceRes = await fetch(`https://api.elevenlabs.io/v1/voices/${ELEVENLABS_VOICE_ID}`, {
      headers: { "xi-api-key": apiKey },
    });
    if (voiceRes.ok) {
      const data = (await voiceRes.json()) as { voice_id?: string; name?: string };
      const name = data.name?.trim() || ELEVENLABS_VOICE_NAME;
      verifiedVoiceState = {
        keyHash,
        voiceId: ELEVENLABS_VOICE_ID,
        voiceName: name,
        verified: true,
        checkedAt: now,
      };
      return { voiceId: ELEVENLABS_VOICE_ID, voiceName: name, verified: true };
    }
  } catch {
    // Keep configured voice ID without substituting another voice
  }

  verifiedVoiceState = {
    keyHash,
    voiceId: ELEVENLABS_VOICE_ID,
    voiceName: ELEVENLABS_VOICE_NAME,
    verified: false,
    checkedAt: now,
  };
  return { voiceId: ELEVENLABS_VOICE_ID, voiceName: ELEVENLABS_VOICE_NAME, verified: false };
}

export async function fetchElevenLabsAudio(
  voiceId: string,
  normalizedText: string,
  apiKey: string,
  signal: AbortSignal,
  streaming = true
): Promise<Response> {
  const endpoint = streaming
    ? `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?optimize_streaming_latency=3&output_format=mp3_44100_128`
    : `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`;

  const callModel = (modelId: string) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: normalizedText,
        model_id: modelId,
        voice_settings: {
          stability: 0.46,
          similarity_boost: 0.8,
          style: 0.18,
          use_speaker_boost: true,
        },
      }),
      signal,
    });

  let resp = await callModel(ELEVENLABS_FAST_MODEL);
  if (!resp.ok && (resp.status === 400 || resp.status === 404 || resp.status === 422)) {
    resp = await callModel(ELEVENLABS_FALLBACK_MODEL);
  }
  return resp;
}

export function extractElevenLabsDetail(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { detail?: { message?: string } | string };
    return typeof parsed.detail === "string" ? parsed.detail : parsed.detail?.message || raw;
  } catch {
    return raw;
  }
}

export async function verifyElevenLabsAccount(): Promise<{
  httpStatus: number;
  body: Record<string, unknown>;
}> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    return {
      httpStatus: 503,
      body: {
        ok: false,
        configuredVoiceId: ELEVENLABS_VOICE_ID,
        error: "ELEVENLABS_API_KEY is missing in backend environment variables.",
      },
    };
  }

  try {
    const [userRes, voiceRes, voicesRes] = await Promise.all([
      fetch("https://api.elevenlabs.io/v1/user", {
        headers: { "xi-api-key": apiKey },
      }),
      fetch(`https://api.elevenlabs.io/v1/voices/${ELEVENLABS_VOICE_ID}`, {
        headers: { "xi-api-key": apiKey },
      }),
      fetch("https://api.elevenlabs.io/v1/voices", {
        headers: { "xi-api-key": apiKey },
      }),
    ]);

    const userJson = userRes.ok
      ? ((await userRes.json()) as {
          subscription?: {
            tier?: string;
            status?: string;
            character_count?: number;
            character_limit?: number;
          };
        })
      : null;
    const userError = userRes.ok ? null : extractElevenLabsDetail(await userRes.text().catch(() => ""));

    const voiceJson = voiceRes.ok
      ? ((await voiceRes.json()) as { voice_id?: string; name?: string; category?: string })
      : null;
    const voiceError = voiceRes.ok ? null : extractElevenLabsDetail(await voiceRes.text().catch(() => ""));

    const voicesJson = voicesRes.ok
      ? ((await voicesRes.json()) as {
          voices?: Array<{ voice_id: string; name: string; category?: string }>;
        })
      : null;
    const voicesError = voicesRes.ok ? null : extractElevenLabsDetail(await voicesRes.text().catch(() => ""));

    const accountVoices = voicesJson?.voices || [];
    const matchedVoice =
      voiceJson ||
      accountVoices.find((v) => v.voice_id === ELEVENLABS_VOICE_ID) ||
      null;

    return {
      httpStatus: voiceRes.ok || voicesRes.ok ? 200 : voiceRes.status,
      body: {
        ok: Boolean(matchedVoice),
        accountAuthStatus: userRes.status,
        accountAuthError: userError,
        subscription: userJson?.subscription
          ? {
              tier: userJson.subscription.tier || null,
              status: userJson.subscription.status || null,
              characterCount: userJson.subscription.character_count ?? null,
              characterLimit: userJson.subscription.character_limit ?? null,
            }
          : null,
        voiceLookupStatus: voiceRes.status,
        voiceLookupError: voiceError,
        voicesEndpointStatus: voicesRes.status,
        voicesError,
        configuredVoiceId: ELEVENLABS_VOICE_ID,
        matchedVoice: matchedVoice
          ? {
              voice_id: matchedVoice.voice_id || ELEVENLABS_VOICE_ID,
              name: matchedVoice.name || null,
              category: matchedVoice.category || null,
            }
          : null,
      },
    };
  } catch (err: unknown) {
    return {
      httpStatus: 502,
      body: {
        ok: false,
        configuredVoiceId: ELEVENLABS_VOICE_ID,
        error: err instanceof Error ? err.message : "Failed to verify ElevenLabs account.",
      },
    };
  }
}
