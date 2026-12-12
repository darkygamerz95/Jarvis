import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import JSZip from "jszip";
import {
  db,
  initDatabase,
  getSettingsMap,
  encryptSecret,
  decryptSecret,
  hashToken,
} from "./backend/database.ts";
import type { ParsedIntent } from "./intelligence/intent-engine.ts";
import { getAndroidProjectFiles } from "./backend/android-bundle.ts";
import {
  ELEVENLABS_FAST_MODEL,
  ELEVENLABS_VOICE_ID,
  ELEVENLABS_VOICE_NAME,
  extractElevenLabsDetail,
  fetchElevenLabsAudio,
  getCachedTtsAudio,
  getElevenLabsApiKey,
  getTtsCacheKey,
  getTtsCacheSize,
  normalizeTextForSpeech,
  resolveConfiguredVoice,
  setCachedTtsAudio,
  verifyElevenLabsAccount,
} from "./backend/modules/ElevenLabsEngine.ts";
import {
  getBrainContext,
  getFrequentApps,
  getProactiveBriefing,
  recordAppLaunch,
  updateMemory,
  updateNote,
} from "./backend/modules/MemoryManager.ts";
import {
  inferResearchMode,
  runWebResearch,
  validateExternalHttpUrl,
} from "./backend/modules/WebResearchEngine.ts";
import { executeTaskPlan } from "./backend/modules/TaskPlanner.ts";
import {
  applySafeIntentSideEffects,
  getGeminiClient,
  logCommand,
  parseGeminiError,
  processAssistantCommand,
  processAssistantCommandStream,
  withGeminiRetry,
} from "./backend/modules/JarvisBrain.ts";

initDatabase();

const PORT = 3000;
const app = express();
app.use(express.json({ limit: "15mb" }));



// Ephemeral pairing codes (in-memory, 5 min expiry)
interface PairingOffer {
  code: string;
  createdAt: number;
}
const activePairingCodes = new Map<string, PairingOffer>();

function cleanExpiredPairingCodes(): void {
  const now = Date.now();
  for (const [code, offer] of activePairingCodes.entries()) {
    if (now - offer.createdAt > 5 * 60 * 1000) {
      activePairingCodes.delete(code);
    }
  }
}

// Track live WebSocket connections keyed by deviceId
const connectedSockets = new Map<string, WebSocket>();

function broadcastCompanionUpdate(): void {
  const devices = db
    .prepare(
      "SELECT id, device_name, role, paired_at, last_seen_at, battery_level, is_charging, status FROM companion_devices ORDER BY paired_at DESC"
    )
    .all();
  const payload = JSON.stringify({ type: "devices:sync", devices });
  for (const ws of connectedSockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

// ---------------- AI & COMMAND ROUTES ----------------

app.post("/api/ai/command", async (req, res) => {
  try {
    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const offlineOnly = Boolean(req.body?.offlineOnly);
    const context = (req.body?.context && typeof req.body.context === "object" ? req.body.context : {}) as Record<
      string,
      unknown
    >;

    if (!rawText) {
      return res.status(400).json({ error: "Command text is required." });
    }

    const result = await processAssistantCommand({ rawText, offlineOnly, context });
    res.json(result);
  } catch (err: unknown) {
    const parsedErr = parseGeminiError(err);
    if (parsedErr.httpStatus === 429 || parsedErr.httpStatus === 403) {
      console.warn(`AI command notice (${parsedErr.code}):`, parsedErr.userMessage);
    } else {
      console.error("AI command error:", err);
    }
    res.status(parsedErr.httpStatus).json({ error: parsedErr.userMessage, code: parsedErr.code });
  }
});

app.post("/api/ai/command/stream", async (req, res) => {
  const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const offlineOnly = Boolean(req.body?.offlineOnly);
  const context = (req.body?.context && typeof req.body.context === "object" ? req.body.context : {}) as Record<
    string,
    unknown
  >;

  if (!rawText) {
    return res.status(400).json({ error: "Command text is required." });
  }

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.flushHeaders?.();

  try {
    await processAssistantCommandStream(
      { rawText, offlineOnly, context, signal: controller.signal },
      (ev) => {
        if (!res.destroyed && !controller.signal.aborted) {
          res.write(`${JSON.stringify(ev)}\n`);
        }
      }
    );
    if (!res.destroyed) res.end();
  } catch (err: unknown) {
    const parsedErr = parseGeminiError(err);
    if (!res.destroyed && !controller.signal.aborted) {
      res.write(
        `${JSON.stringify({ type: "error", error: parsedErr.userMessage, code: parsedErr.code, status: parsedErr.httpStatus })}\n`
      );
      res.end();
    }
  }
});

app.post("/api/planner/execute", async (req, res) => {
  try {
    const goal = typeof req.body?.goal === "string" ? req.body.goal.trim() : "";
    const offlineOnly = Boolean(req.body?.offlineOnly);
    if (!goal) {
      return res.status(400).json({ error: "Goal is required." });
    }
    const ai = offlineOnly ? null : getGeminiClient();
    const brainCtx = getBrainContext();
    const plan = await executeTaskPlan({
      ai,
      goal,
      contextSummary: JSON.stringify({
        pendingTasks: brainCtx.pendingTasks,
        recentNotes: brainCtx.recentNotes.map((n) => n.title),
        frequentApps: brainCtx.frequentApps.map((a) => a.app_name),
        memories: brainCtx.memories.slice(0, 8),
      }),
      withRetry: withGeminiRetry,
    });
    res.json({ ok: true, plan });
  } catch (err: unknown) {
    const parsedErr = parseGeminiError(err);
    res.status(parsedErr.httpStatus).json({ error: parsedErr.userMessage, code: parsedErr.code });
  }
});

app.patch("/api/conversations/:id", (req, res) => {
  const id = Number(req.params.id);
  const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!Number.isInteger(id) || !content) {
    return res.status(400).json({ error: "Invalid message update" });
  }
  db.prepare("UPDATE conversations SET content = ? WHERE id = ?").run(content, id);
  res.json({ ok: true });
});

app.post("/api/conversations/append", (req, res) => {
  const role = req.body?.role === "user" ? "user" : "assistant";
  const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  const intent = typeof req.body?.intent === "string" ? req.body.intent : "vision";
  const mode = typeof req.body?.mode === "string" ? req.body.mode : "gemini-cloud";
  if (!content) return res.status(400).json({ error: "Content is required" });
  const info = db
    .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
    .run(role, content, intent, mode);
  res.json({ id: Number(info.lastInsertRowid) });
});

app.post("/api/ai/confirm", (req, res) => {
  const commandId = Number(req.body?.commandId);
  const approved = Boolean(req.body?.approved);
  if (!Number.isInteger(commandId)) {
    return res.status(400).json({ error: "Invalid commandId" });
  }
  const row = db.prepare("SELECT * FROM command_history WHERE id = ?").get(commandId) as
    | { id: number; intent: string; target_module: string; metadata_json: string; status: string }
    | undefined;
  if (!row) {
    return res.status(404).json({ error: "Command not found" });
  }

  const nextStatus = approved ? "executed" : "cancelled";
  db.prepare("UPDATE command_history SET status = ? WHERE id = ?").run(nextStatus, commandId);

  let dispatchCount = 0;
  if (approved && row.target_module === "companion") {
    const meta = JSON.parse(row.metadata_json || "{}") as Record<string, string>;
    const devices = db.prepare("SELECT id FROM companion_devices").all() as Array<{ id: string }>;
    for (const d of devices) {
      db.prepare(
        "INSERT INTO companion_events (from_device_id, to_device_id, event_type, payload_json) VALUES (?, ?, ?, ?)"
      ).run("master", d.id, "announcement", JSON.stringify({ message: meta.message || "" }));
      const ws = connectedSockets.get(d.id);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "companion:event", eventType: "announcement", payload: meta }));
        dispatchCount++;
      }
    }
  }

  res.json({ ok: true, status: nextStatus, dispatchCount });
});

app.post("/api/commands/:id/result", (req, res) => {
  const commandId = Number(req.params.id);
  const status = typeof req.body?.status === "string" ? req.body.status.trim() : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const messageId = Number(req.body?.messageId);

  if (!Number.isInteger(commandId) || !status) {
    return res.status(400).json({ error: "Invalid command result payload." });
  }
  const allowedStatuses = new Set([
    "executed",
    "restricted",
    "permission_denied",
    "failed",
    "cancelled",
    "pending_confirmation",
  ]);
  const safeStatus = allowedStatuses.has(status) ? status : "failed";

  db.prepare("UPDATE command_history SET status = ? WHERE id = ?").run(safeStatus, commandId);
  if (Number.isInteger(messageId) && message) {
    db.prepare("UPDATE conversations SET content = ? WHERE id = ?").run(message, messageId);
  }
  res.json({ ok: true, status: safeStatus });
});

app.post("/api/commands/log-fast", (req, res) => {
  const rawText = typeof req.body?.rawText === "string" ? req.body.rawText.trim() : "";
  const parsed = req.body?.parsed as ParsedIntent | undefined;
  const resultStatus =
    typeof req.body?.resultStatus === "string" ? req.body.resultStatus.trim() : "executed";
  const finalText = typeof req.body?.finalText === "string" ? req.body.finalText.trim() : "";

  if (!rawText || !parsed || !parsed.intent || !finalText) {
    return res.status(400).json({ error: "Invalid fast log payload." });
  }

  const allowedStatuses = new Set([
    "executed",
    "restricted",
    "permission_denied",
    "failed",
    "cancelled",
  ]);
  const safeStatus = allowedStatuses.has(resultStatus) ? resultStatus : "executed";

  const userInsert = db
    .prepare("INSERT INTO conversations (role, content, mode) VALUES (?, ?, ?)")
    .run("user", rawText, "local-fast");

  const extra =
    safeStatus === "executed" && !parsed.requiresConfirmation
      ? applySafeIntentSideEffects(parsed)
      : {};

  const commandId = logCommand(parsed, rawText, safeStatus);
  const assistantInsert = db
    .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
    .run("assistant", finalText, parsed.intent, "local-fast");

  res.json({
    ok: true,
    commandId,
    userMessageId: Number(userInsert.lastInsertRowid),
    assistantMessageId: Number(assistantInsert.lastInsertRowid),
    extra,
  });
});

app.get("/api/ai/tts/status", async (_req, res) => {
  const apiKey = getElevenLabsApiKey();
  const resolved = apiKey
    ? await resolveConfiguredVoice(apiKey)
    : { voiceId: ELEVENLABS_VOICE_ID, voiceName: ELEVENLABS_VOICE_NAME, verified: false };
  res.json({
    provider: "elevenlabs",
    voiceName: resolved.voiceName,
    voiceId: resolved.voiceId,
    verifiedInAccount: resolved.verified,
    model: ELEVENLABS_FAST_MODEL,
    configured: Boolean(apiKey),
    cacheEntries: getTtsCacheSize(),
  });
});

app.get("/api/ai/tts/verify", async (_req, res) => {
  const result = await verifyElevenLabsAccount();
  res.status(result.httpStatus).json(result.body);
});

app.get("/api/ai/tts/stream", async (req, res) => {
  const rawText = typeof req.query?.text === "string" ? req.query.text : "";
  const normalized = normalizeTextForSpeech(rawText);
  if (!normalized) {
    return res.status(400).json({ error: "Text query parameter is required." });
  }

  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: "ElevenLabs API key (ELEVENLABS_API_KEY) is not configured on the server.",
      code: "TTS_KEY_MISSING",
    });
  }

  const voiceId = ELEVENLABS_VOICE_ID;
  const cacheKey = getTtsCacheKey(voiceId, normalized);
  const cached = getCachedTtsAudio(cacheKey);
  if (cached) {
    res.setHeader("Content-Type", cached.mimeType);
    res.setHeader("Content-Length", String(cached.buffer.length));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-TTS-Cache", "HIT");
    return res.send(cached.buffer);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 14000);
  req.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const elResponse = await fetchElevenLabsAudio(voiceId, normalized, apiKey, controller.signal, true);
    if (!elResponse.ok || !elResponse.body) {
      const errBody = await elResponse.text().catch(() => "");
      const detailMsg = extractElevenLabsDetail(errBody);
      console.warn(`ElevenLabs stream warning (HTTP ${elResponse.status}):`, errBody.slice(0, 200));
      return res
        .status(elResponse.status >= 400 && elResponse.status < 600 ? elResponse.status : 502)
        .json({
          error:
            elResponse.status === 401 || elResponse.status === 403
              ? detailMsg || "ElevenLabs API key was rejected or lacks permission."
              : elResponse.status === 402
                ? detailMsg || "ElevenLabs voice or plan requires credits/subscription upgrade (HTTP 402)."
                : elResponse.status === 429
                  ? "ElevenLabs rate limit or character quota exceeded."
                  : detailMsg
                    ? `ElevenLabs error (${elResponse.status}): ${detailMsg}`
                    : `ElevenLabs stream failed (HTTP ${elResponse.status}).`,
          code: `ELEVENLABS_${elResponse.status}`,
        });
    }

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Transfer-Encoding", "chunked");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-TTS-Cache", "MISS");

    const reader = elResponse.body.getReader();
    const collected: Buffer[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const buf = Buffer.from(value);
        collected.push(buf);
        if (!res.destroyed) {
          res.write(buf);
        }
      }
    }
    if (!res.destroyed) {
      res.end();
    }
    if (collected.length > 0) {
      setCachedTtsAudio(cacheKey, {
        buffer: Buffer.concat(collected),
        mimeType: "audio/mpeg",
        createdAt: Date.now(),
      });
    }
  } catch (err: unknown) {
    if (!res.headersSent) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      res.status(isAbort ? 504 : 502).json({
        error: isAbort ? "ElevenLabs stream timed out." : "ElevenLabs stream failed.",
      });
    } else if (!res.destroyed) {
      res.end();
    }
  } finally {
    clearTimeout(timeoutId);
  }
});

app.post("/api/ai/tts", async (req, res) => {
  try {
    const rawText = typeof req.body?.text === "string" ? req.body.text : "";
    const normalized = normalizeTextForSpeech(rawText);
    if (!normalized) return res.status(400).json({ error: "Text is required." });

    const apiKey = getElevenLabsApiKey();
    if (!apiKey) {
      return res.status(503).json({
        error: "ElevenLabs API key (ELEVENLABS_API_KEY) is not configured on the server.",
        code: "TTS_KEY_MISSING",
      });
    }

    const voiceId = ELEVENLABS_VOICE_ID;
    const cacheKey = getTtsCacheKey(voiceId, normalized);
    const cached = getCachedTtsAudio(cacheKey);
    if (cached) {
      return res.json({
        audioBase64: cached.buffer.toString("base64"),
        mimeType: cached.mimeType,
        provider: "elevenlabs",
        voiceId,
        cached: true,
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);

    let elResponse: Response;
    try {
      elResponse = await fetchElevenLabsAudio(voiceId, normalized, apiKey, controller.signal, false);
    } finally {
      clearTimeout(timeoutId);
    }

    if (!elResponse.ok) {
      const errBody = await elResponse.text().catch(() => "");
      const detailMsg = extractElevenLabsDetail(errBody);
      const status = elResponse.status;
      const errMsg =
        status === 401 || status === 403
          ? detailMsg || "ElevenLabs API key was rejected or lacks permission."
          : status === 402
            ? detailMsg || "ElevenLabs voice or plan requires credits/subscription upgrade (HTTP 402)."
            : status === 429
              ? "ElevenLabs rate limit or character quota exceeded."
              : detailMsg
                ? `ElevenLabs error (${status}): ${detailMsg}`
                : `ElevenLabs synthesis failed (HTTP ${status}).`;
      console.warn(`ElevenLabs TTS warning (HTTP ${status}):`, errBody.slice(0, 200));
      return res.status(status >= 400 && status < 600 ? status : 502).json({
        error: errMsg,
        code: `ELEVENLABS_${status}`,
      });
    }

    const arrayBuf = await elResponse.arrayBuffer();
    const audioBuf = Buffer.from(arrayBuf);
    const audioBase64 = audioBuf.toString("base64");
    if (!audioBase64) {
      return res.status(502).json({ error: "ElevenLabs returned an empty audio stream." });
    }

    setCachedTtsAudio(cacheKey, {
      buffer: audioBuf,
      mimeType: "audio/mpeg",
      createdAt: Date.now(),
    });

    res.json({
      audioBase64,
      mimeType: "audio/mpeg",
      provider: "elevenlabs",
      voiceId,
      cached: false,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    console.warn("ElevenLabs TTS request failed:", err instanceof Error ? err.message : err);
    res.status(isAbort ? 504 : 502).json({
      error: isAbort
        ? "ElevenLabs voice service timed out."
        : "Unable to reach ElevenLabs voice service.",
      code: isAbort ? "ELEVENLABS_TIMEOUT" : "ELEVENLABS_NETWORK_ERROR",
    });
  }
});

// ---------------- VISION ENGINE ----------------

app.post("/api/vision/analyze", async (req, res) => {
  try {
    const imageBase64 = typeof req.body?.imageBase64 === "string" ? req.body.imageBase64 : "";
    const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType : "image/jpeg";
    const prompt =
      typeof req.body?.prompt === "string" && req.body.prompt.trim()
        ? req.body.prompt.trim()
        : "Describe what you see clearly, extract any visible text, and highlight actionable items or errors.";
    const mode = typeof req.body?.mode === "string" ? req.body.mode : "camera";

    if (!imageBase64) {
      return res.status(400).json({ error: "Image frame payload is required." });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error:
          "Server Gemini API key is not set. Local QR decoding continues offline, while neural image/screen reasoning requires GEMINI_API_KEY.",
      });
    }

    const cleanBase64 = imageBase64.includes(",") ? imageBase64.split(",")[1] : imageBase64;
    const modeSystem =
      mode === "screen"
        ? "You are J.A.R.V.I.S. Screen Vision. Analyze the user's captured screen: summarize visible UI/articles, transcribe key text/errors accurately, and offer clear step-by-step help."
        : mode === "object_scanner"
          ? "You are J.A.R.V.I.S. MCU Object Scanner. Identify the physical object(s), material/purpose, visible labels/specs, and concise technical notes."
          : "You are J.A.R.V.I.S. Camera Vision. Describe the scene, identify objects or documents, extract readable text, and answer the user's question directly.";

    const callVision = async (model: string) =>
      ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          systemInstruction: modeSystem,
        },
      });

    let response;
    try {
      response = await withGeminiRetry(() => callVision("gemini-4-hydrogen"), 1);
    } catch (primaryErr: unknown) {
      const parsedPrimary = parseGeminiError(primaryErr);
      if (parsedPrimary.isQuotaOrRateLimit || parsedPrimary.httpStatus === 503) {
        response = await withGeminiRetry(() => callVision("gemini-3.5-flash-lite"), 1);
      } else {
        throw primaryErr;
      }
    }

    const analysis = response.text?.trim() || "No visual observations could be extracted.";
    db.prepare(
      `INSERT INTO command_history (raw_command, intent, target_module, status, requires_confirmation, metadata_json)
       VALUES (?, ?, 'vision', 'executed', 0, ?)`
    ).run(prompt, `${mode}_vision`, JSON.stringify({ mode }));

    res.json({ analysis, mode });
  } catch (err: unknown) {
    const parsedErr = parseGeminiError(err);
    if (parsedErr.httpStatus === 429 || parsedErr.httpStatus === 403) {
      console.warn(`Vision notice (${parsedErr.code}):`, parsedErr.userMessage);
    } else {
      console.error("Vision error:", err);
    }
    res.status(parsedErr.httpStatus).json({ error: parsedErr.userMessage, code: parsedErr.code });
  }
});

// ---------------- WEB RESEARCH ENGINE (SEARCH GROUNDING) ----------------

app.post("/api/toolkit/world", async (req, res) => {
  try {
    const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
    if (!query) return res.status(400).json({ error: "Query is required" });

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: "World Intelligence live web search requires server GEMINI_API_KEY.",
      });
    }

    const result = await runWebResearch({
      ai,
      query,
      mode: inferResearchMode(query),
      withRetry: withGeminiRetry,
    });

    res.json(result);
  } catch (err: unknown) {
    const parsedErr = parseGeminiError(err);
    if (parsedErr.httpStatus === 429 || parsedErr.httpStatus === 403) {
      console.warn(`World intelligence notice (${parsedErr.code}):`, parsedErr.userMessage);
    } else {
      console.error("World intelligence error:", err);
    }
    res.status(parsedErr.httpStatus).json({ error: parsedErr.userMessage, code: parsedErr.code });
  }
});

// ---------------- CONVERSATIONS, MEMORY, TASKS, NOTES, CONTACTS ----------------

app.get("/api/conversations", (_req, res) => {
  const rows = db.prepare("SELECT * FROM conversations ORDER BY id ASC LIMIT 120").all();
  res.json(rows);
});

app.delete("/api/conversations", (_req, res) => {
  db.prepare("DELETE FROM conversations").run();
  res.json({ ok: true });
});

app.get("/api/memories", (_req, res) => {
  const rows = db.prepare("SELECT * FROM memories ORDER BY importance DESC, updated_at DESC").all();
  res.json(rows);
});

app.post("/api/memories", (req, res) => {
  const category = String(req.body?.category || "fact");
  const key = String(req.body?.key || "").trim();
  const value = String(req.body?.value || "").trim();
  const importance = Math.min(5, Math.max(1, Number(req.body?.importance || 3)));
  if (!key || !value) return res.status(400).json({ error: "Key and value are required." });
  const info = db
    .prepare("INSERT INTO memories (category, key, value, importance) VALUES (?, ?, ?, ?)")
    .run(category, key, value, importance);
  res.json(db.prepare("SELECT * FROM memories WHERE id = ?").get(info.lastInsertRowid));
});

app.patch("/api/memories/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid memory id" });
  const updated = updateMemory(id, {
    category: typeof req.body?.category === "string" ? req.body.category : undefined,
    key: typeof req.body?.key === "string" ? req.body.key : undefined,
    value: typeof req.body?.value === "string" ? req.body.value : undefined,
    importance: typeof req.body?.importance === "number" ? req.body.importance : undefined,
  });
  if (!updated) return res.status(404).json({ error: "Memory not found" });
  res.json(updated);
});

app.delete("/api/memories/:id", (req, res) => {
  db.prepare("DELETE FROM memories WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/tasks", (_req, res) => {
  res.json(db.prepare("SELECT * FROM tasks ORDER BY completed ASC, id DESC").all());
});

app.post("/api/tasks", (req, res) => {
  const title = String(req.body?.title || "").trim();
  const type = String(req.body?.type || "task");
  const dueAt = req.body?.dueAt ? String(req.body.dueAt) : null;
  if (!title) return res.status(400).json({ error: "Title is required" });
  const info = db
    .prepare("INSERT INTO tasks (title, type, due_at) VALUES (?, ?, ?)")
    .run(title, type, dueAt);
  res.json(db.prepare("SELECT * FROM tasks WHERE id = ?").get(info.lastInsertRowid));
});

app.patch("/api/tasks/:id", (req, res) => {
  const id = Number(req.params.id);
  const completed = req.body?.completed ? 1 : 0;
  db.prepare("UPDATE tasks SET completed = ? WHERE id = ?").run(completed, id);
  res.json(db.prepare("SELECT * FROM tasks WHERE id = ?").get(id));
});

app.delete("/api/tasks/:id", (req, res) => {
  db.prepare("DELETE FROM tasks WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/notes", (_req, res) => {
  res.json(db.prepare("SELECT * FROM notes ORDER BY updated_at DESC").all());
});

app.post("/api/notes", (req, res) => {
  const title = String(req.body?.title || "Untitled Note").trim();
  const content = String(req.body?.content || "").trim();
  const tags = String(req.body?.tags || "").trim();
  if (!content) return res.status(400).json({ error: "Content is required" });
  const info = db
    .prepare("INSERT INTO notes (title, content, tags) VALUES (?, ?, ?)")
    .run(title, content, tags);
  res.json(db.prepare("SELECT * FROM notes WHERE id = ?").get(info.lastInsertRowid));
});

app.patch("/api/notes/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid note id" });
  const updated = updateNote(id, {
    title: typeof req.body?.title === "string" ? req.body.title : undefined,
    content: typeof req.body?.content === "string" ? req.body.content : undefined,
    tags: typeof req.body?.tags === "string" ? req.body.tags : undefined,
  });
  if (!updated) return res.status(404).json({ error: "Note not found" });
  res.json(updated);
});

app.delete("/api/notes/:id", (req, res) => {
  db.prepare("DELETE FROM notes WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

app.post("/api/apps/usage", (req, res) => {
  const appName = typeof req.body?.appName === "string" ? req.body.appName.trim() : "";
  const packageName = typeof req.body?.packageName === "string" ? req.body.packageName.trim() : "";
  if (!appName) return res.status(400).json({ error: "appName is required" });
  recordAppLaunch(appName, packageName);
  res.json({ ok: true, frequentApps: getFrequentApps(8) });
});

app.get("/api/apps/frequent", (_req, res) => {
  res.json(getFrequentApps(12));
});

app.get("/api/proactive/briefing", (_req, res) => {
  res.json(getProactiveBriefing({}));
});

app.post("/api/proactive/briefing", (req, res) => {
  const batteryLevel = typeof req.body?.batteryLevel === "number" ? req.body.batteryLevel : null;
  const isCharging = typeof req.body?.isCharging === "boolean" ? req.body.isCharging : null;
  const temperatureC = typeof req.body?.temperatureC === "number" ? req.body.temperatureC : null;
  res.json(getProactiveBriefing({ batteryLevel, isCharging, temperatureC }));
});

app.get("/api/contacts", (_req, res) => {
  res.json(db.prepare("SELECT * FROM contacts ORDER BY name ASC").all());
});

app.post("/api/contacts", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const phone = String(req.body?.phone || "").trim();
  const whatsapp = String(req.body?.whatsapp || phone).trim();
  const email = String(req.body?.email || "").trim();
  if (!name) return res.status(400).json({ error: "Contact name is required" });
  const info = db
    .prepare("INSERT INTO contacts (name, phone, whatsapp, email) VALUES (?, ?, ?, ?)")
    .run(name, phone, whatsapp, email);
  res.json(db.prepare("SELECT * FROM contacts WHERE id = ?").get(info.lastInsertRowid));
});

app.delete("/api/contacts/:id", (req, res) => {
  db.prepare("DELETE FROM contacts WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/commands/history", (_req, res) => {
  res.json(db.prepare("SELECT * FROM command_history ORDER BY id DESC LIMIT 80").all());
});

// ---------------- SMART HOME ----------------

app.get("/api/smarthome/devices", (_req, res) => {
  res.json(db.prepare("SELECT * FROM smart_devices ORDER BY room ASC, name ASC").all());
});

app.post("/api/smarthome/devices", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const room = String(req.body?.room || "Living Room").trim();
  const type = String(req.body?.type || "light").trim();
  const entityId =
    String(req.body?.entityId || "").trim() ||
    `${type}.${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36)}`;
  if (!name) return res.status(400).json({ error: "Device name is required" });
  const info = db
    .prepare(
      "INSERT INTO smart_devices (entity_id, name, room, type, state, brightness, source) VALUES (?, ?, ?, ?, 'off', 100, 'local')"
    )
    .run(entityId, name, room, type);
  res.json(db.prepare("SELECT * FROM smart_devices WHERE id = ?").get(info.lastInsertRowid));
});

app.patch("/api/smarthome/devices/:id", async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM smart_devices WHERE id = ?").get(id) as
    | { id: number; entity_id: string; type: string; state: string; brightness: number; source: string }
    | undefined;
  if (!existing) return res.status(404).json({ error: "Device not found" });

  const state = req.body?.state === "on" || req.body?.state === "off" ? req.body.state : existing.state;
  const brightness =
    typeof req.body?.brightness === "number"
      ? Math.min(100, Math.max(1, req.body.brightness))
      : existing.brightness;

  // If device is linked to Home Assistant, execute real Home Assistant service call!
  if (existing.source === "home_assistant") {
    const haConfig = db.prepare("SELECT * FROM smart_hub_config WHERE id = 1").get() as
      | { base_url: string; encrypted_token: string; connected: number }
      | undefined;
    if (haConfig && haConfig.base_url && haConfig.encrypted_token) {
      try {
        const validated = validateExternalHttpUrl(haConfig.base_url);
        const token = decryptSecret(haConfig.encrypted_token);
        if (token) {
          const domain = existing.entity_id.split(".")[0] || "homeassistant";
          const service = state === "on" ? "turn_on" : "turn_off";
          const endpoint = new URL(`/api/services/${domain}/${service}`, validated).toString();
          const bodyPayload: Record<string, unknown> = { entity_id: existing.entity_id };
          if (state === "on" && domain === "light") {
            bodyPayload.brightness_pct = brightness;
          }
          const haResp = await fetch(endpoint, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(bodyPayload),
          });
          if (!haResp.ok) {
            return res.status(502).json({ error: `Home Assistant returned HTTP ${haResp.status}` });
          }
        }
      } catch (err: unknown) {
        return res
          .status(400)
          .json({ error: err instanceof Error ? err.message : "Home Assistant call failed" });
      }
    }
  }

  db.prepare(
    "UPDATE smart_devices SET state = ?, brightness = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(state, brightness, id);
  res.json(db.prepare("SELECT * FROM smart_devices WHERE id = ?").get(id));
});

app.delete("/api/smarthome/devices/:id", (req, res) => {
  db.prepare("DELETE FROM smart_devices WHERE id = ?").run(Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/smarthome/routines", (_req, res) => {
  res.json(db.prepare("SELECT * FROM smart_routines ORDER BY id DESC").all());
});

app.post("/api/smarthome/routines", (req, res) => {
  const name = String(req.body?.name || "").trim();
  const triggerPhrase = String(req.body?.triggerPhrase || "").trim();
  const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
  if (!name || !triggerPhrase) {
    return res.status(400).json({ error: "Routine name and trigger phrase are required." });
  }
  const info = db
    .prepare("INSERT INTO smart_routines (name, trigger_phrase, actions_json) VALUES (?, ?, ?)")
    .run(name, triggerPhrase, JSON.stringify(actions));
  res.json(db.prepare("SELECT * FROM smart_routines WHERE id = ?").get(info.lastInsertRowid));
});

app.post("/api/smarthome/routines/:id/run", (req, res) => {
  const routine = db.prepare("SELECT * FROM smart_routines WHERE id = ?").get(Number(req.params.id)) as
    | { id: number; name: string; actions_json: string }
    | undefined;
  if (!routine) return res.status(404).json({ error: "Routine not found" });
  const actions = JSON.parse(routine.actions_json || "[]") as Array<{
    deviceId: number;
    state: "on" | "off";
  }>;
  for (const act of actions) {
    db.prepare("UPDATE smart_devices SET state = ?, updated_at = datetime('now') WHERE id = ?").run(
      act.state,
      act.deviceId
    );
  }
  res.json({ ok: true, applied: actions.length });
});

app.get("/api/smarthome/hub", (_req, res) => {
  const row = db
    .prepare("SELECT base_url, connected, updated_at FROM smart_hub_config WHERE id = 1")
    .get() as { base_url: string; connected: number; updated_at: string } | undefined;
  res.json(row || { base_url: "", connected: 0, updated_at: null });
});

app.post("/api/smarthome/hub/connect", async (req, res) => {
  try {
    const baseUrl = String(req.body?.baseUrl || "").trim();
    const token = String(req.body?.token || "").trim();
    if (!baseUrl || !token) {
      return res.status(400).json({ error: "Home Assistant URL and access token are required." });
    }
    const validated = validateExternalHttpUrl(baseUrl);
    const statesUrl = new URL("/api/states", validated).toString();
    const haResp = await fetch(statesUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!haResp.ok) {
      return res.status(502).json({ error: `Home Assistant verification failed (HTTP ${haResp.status}).` });
    }
    const entities = (await haResp.json()) as Array<{
      entity_id: string;
      state: string;
      attributes?: { friendly_name?: string; brightness?: number };
    }>;

    const encrypted = encryptSecret(token);
    db.prepare(
      `INSERT INTO smart_hub_config (id, base_url, encrypted_token, connected, updated_at)
       VALUES (1, ?, ?, 1, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET base_url = excluded.base_url, encrypted_token = excluded.encrypted_token, connected = 1, updated_at = datetime('now')`
    ).run(validated.origin, encrypted);

    let imported = 0;
    const upsertDevice = db.prepare(
      `INSERT INTO smart_devices (entity_id, name, room, type, state, brightness, source)
       VALUES (?, ?, 'Home Assistant', ?, ?, ?, 'home_assistant')
       ON CONFLICT(entity_id) DO UPDATE SET state = excluded.state, brightness = excluded.brightness, source = 'home_assistant', updated_at = datetime('now')`
    );

    for (const ent of entities) {
      const domain = ent.entity_id.split(".")[0];
      if (domain === "light" || domain === "switch" || domain === "fan" || domain === "climate") {
        const name = ent.attributes?.friendly_name || ent.entity_id;
        const type = domain === "switch" ? "plug" : domain === "light" ? "light" : "appliance";
        const state = ent.state === "on" ? "on" : "off";
        const brightness =
          typeof ent.attributes?.brightness === "number"
            ? Math.round((ent.attributes.brightness / 255) * 100)
            : 100;
        upsertDevice.run(ent.entity_id, name, type, state, brightness);
        imported++;
      }
    }

    res.json({ connected: true, imported });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to connect hub." });
  }
});

// ---------------- GAMING INTELLIGENCE ----------------

app.get("/api/gaming/profiles", (_req, res) => {
  res.json(db.prepare("SELECT * FROM gaming_profiles ORDER BY game_name ASC").all());
});

app.post("/api/gaming/profiles", (req, res) => {
  const gameName = String(req.body?.gameName || "").trim();
  const packageName =
    String(req.body?.packageName || "").trim() ||
    `com.android.${gameName.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const targetProfile = String(req.body?.targetProfile || "performance");
  const dndAuto = req.body?.dndAuto !== false ? 1 : 0;
  const brightnessLock = Number(req.body?.brightnessLock || 85);
  const refreshRateTarget = Number(req.body?.refreshRateTarget || 90);
  const notes = String(req.body?.notes || "");
  if (!gameName) return res.status(400).json({ error: "Game name is required" });
  const info = db
    .prepare(
      `INSERT INTO gaming_profiles (package_name, game_name, target_profile, dnd_auto, brightness_lock, refresh_rate_target, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(packageName, gameName, targetProfile, dndAuto, brightnessLock, refreshRateTarget, notes);
  res.json(db.prepare("SELECT * FROM gaming_profiles WHERE id = ?").get(info.lastInsertRowid));
});

app.patch("/api/gaming/profiles/:id", (req, res) => {
  const id = Number(req.params.id);
  const targetProfile = String(req.body?.targetProfile || "performance");
  const dndAuto = req.body?.dndAuto ? 1 : 0;
  const brightnessLock = Number(req.body?.brightnessLock || 85);
  const refreshRateTarget = Number(req.body?.refreshRateTarget || 90);
  db.prepare(
    `UPDATE gaming_profiles
     SET target_profile = ?, dnd_auto = ?, brightness_lock = ?, refresh_rate_target = ?
     WHERE id = ?`
  ).run(targetProfile, dndAuto, brightnessLock, refreshRateTarget, id);
  res.json(db.prepare("SELECT * FROM gaming_profiles WHERE id = ?").get(id));
});

app.get("/api/gaming/sessions", (_req, res) => {
  res.json(db.prepare("SELECT * FROM gaming_sessions ORDER BY id DESC LIMIT 30").all());
});

app.post("/api/gaming/sessions", (req, res) => {
  const gameName = String(req.body?.gameName || "Unknown Game").trim();
  const durationMinutes = Math.max(0, Number(req.body?.durationMinutes || 0));
  const avgBatteryDrop = Math.max(0, Number(req.body?.avgBatteryDrop || 0));
  const peakThermalState = String(req.body?.peakThermalState || "Nominal");
  const networkRttMs = Math.max(0, Number(req.body?.networkRttMs || 0));
  const notes = String(req.body?.notes || "");
  const info = db
    .prepare(
      `INSERT INTO gaming_sessions (game_name, duration_minutes, avg_battery_drop, peak_thermal_state, network_rtt_ms, notes, ended_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .run(gameName, durationMinutes, avgBatteryDrop, peakThermalState, networkRttMs, notes);

  db.prepare(
    "UPDATE gaming_profiles SET total_minutes = total_minutes + ?, last_played_at = datetime('now') WHERE LOWER(game_name) = LOWER(?)"
  ).run(durationMinutes, gameName);

  res.json(db.prepare("SELECT * FROM gaming_sessions WHERE id = ?").get(info.lastInsertRowid));
});

// ---------------- COMPANION DEVICES ----------------

app.get("/api/companion/devices", (_req, res) => {
  const rows = db
    .prepare(
      "SELECT id, device_name, role, paired_at, last_seen_at, battery_level, is_charging, status FROM companion_devices ORDER BY paired_at DESC"
    )
    .all();
  res.json(rows);
});

app.get("/api/companion/events", (_req, res) => {
  res.json(db.prepare("SELECT * FROM companion_events ORDER BY id DESC LIMIT 50").all());
});

app.post("/api/companion/pairing-code", (_req, res) => {
  cleanExpiredPairingCodes();
  const code = String(crypto.randomInt(100000, 999999));
  activePairingCodes.set(code, { code, createdAt: Date.now() });
  res.json({ code, expiresInSeconds: 300 });
});

app.post("/api/companion/pair", (req, res) => {
  cleanExpiredPairingCodes();
  const code = String(req.body?.code || "").trim();
  const deviceName = String(req.body?.deviceName || "Android Device").trim();
  const role = req.body?.role === "master" ? "master" : "companion";

  const offer = activePairingCodes.get(code);
  if (!offer) {
    return res.status(401).json({ error: "Invalid or expired pairing code." });
  }
  activePairingCodes.delete(code);

  const deviceId = `dev_${crypto.randomBytes(6).toString("hex")}`;
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);

  db.prepare(
    `INSERT INTO companion_devices (id, device_name, role, token_hash, status)
     VALUES (?, ?, ?, ?, 'online')`
  ).run(deviceId, deviceName, role, tokenHash);

  broadcastCompanionUpdate();
  res.json({ deviceId, deviceToken: rawToken, deviceName, role });
});

app.post("/api/companion/dispatch", (req, res) => {
  const targetDeviceId = String(req.body?.targetDeviceId || "").trim();
  const eventType = String(req.body?.eventType || "note");
  const payload = req.body?.payload || {};
  if (!targetDeviceId) {
    return res.status(400).json({ error: "Target device ID is required." });
  }
  const target = db
    .prepare("SELECT id, device_name FROM companion_devices WHERE id = ?")
    .get(targetDeviceId) as { id: string; device_name: string } | undefined;
  if (!target) {
    return res.status(404).json({ error: "Paired device not found." });
  }

  db.prepare(
    "INSERT INTO companion_events (from_device_id, to_device_id, event_type, payload_json) VALUES (?, ?, ?, ?)"
  ).run("master", target.id, eventType, JSON.stringify(payload));

  const ws = connectedSockets.get(target.id);
  const deliveredLive = Boolean(ws && ws.readyState === WebSocket.OPEN);
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "companion:event", eventType, payload }));
  }

  res.json({ ok: true, deliveredLive, targetDeviceName: target.device_name });
});

app.delete("/api/companion/devices/:id", (req, res) => {
  const id = req.params.id;
  const ws = connectedSockets.get(id);
  if (ws) {
    ws.close(4001, "Access revoked by master device");
    connectedSockets.delete(id);
  }
  db.prepare("DELETE FROM companion_devices WHERE id = ?").run(id);
  broadcastCompanionUpdate();
  res.json({ ok: true });
});

// ---------------- SETTINGS ----------------

app.get("/api/settings", (_req, res) => {
  res.json(getSettingsMap());
});

app.patch("/api/settings", (req, res) => {
  const updates = req.body as Record<string, unknown>;
  const upsert = db.prepare(
    `INSERT INTO assistant_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  for (const [k, v] of Object.entries(updates)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      upsert.run(k, String(v));
    }
  }
  res.json(getSettingsMap());
});

// ---------------- NETWORK PING DIAGNOSTIC ----------------

app.get("/api/network/ping", (_req, res) => {
  res.json({ ok: true, serverTime: Date.now() });
});

// ---------------- ANDROID APK SOURCE & ZIP EXPORT ----------------

app.get("/api/android/files", (req, res) => {
  const origin = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
  res.json(getAndroidProjectFiles(origin));
});

app.get("/api/android/download.zip", async (req, res) => {
  try {
    const origin = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
    const files = getAndroidProjectFiles(origin);
    const zip = new JSZip();
    for (const file of files) {
      zip.file(file.path, file.content);
    }
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="jarvis-android-apk-project.zip"');
    res.send(buffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to build ZIP" });
  }
});

// ---------------- HTTP + WEBSOCKET SERVER ----------------

async function startServer(): Promise<void> {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws/companion" });

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const deviceId = url.searchParams.get("deviceId") || "";
    const token = url.searchParams.get("token") || "";

    if (!deviceId || !token) {
      ws.close(4000, "Authentication required");
      return;
    }

    const row = db
      .prepare("SELECT id, token_hash, device_name, role FROM companion_devices WHERE id = ?")
      .get(deviceId) as
      | { id: string; token_hash: string; device_name: string; role: string }
      | undefined;

    if (!row) {
      ws.close(4003, "Unknown device");
      return;
    }

    const presentedHash = Buffer.from(hashToken(token), "hex");
    const storedHash = Buffer.from(row.token_hash, "hex");
    if (
      presentedHash.length !== storedHash.length ||
      !crypto.timingSafeEqual(presentedHash, storedHash)
    ) {
      ws.close(4003, "Invalid device token");
      return;
    }

    connectedSockets.set(deviceId, ws);
    db.prepare(
      "UPDATE companion_devices SET status = 'online', last_seen_at = datetime('now') WHERE id = ?"
    ).run(deviceId);
    broadcastCompanionUpdate();

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          batteryLevel?: number;
          isCharging?: boolean;
          targetDeviceId?: string;
          eventType?: string;
          payload?: Record<string, unknown>;
        };
        if (msg.type === "telemetry:update") {
          db.prepare(
            "UPDATE companion_devices SET battery_level = ?, is_charging = ?, last_seen_at = datetime('now') WHERE id = ?"
          ).run(
            typeof msg.batteryLevel === "number" ? msg.batteryLevel : null,
            msg.isCharging ? 1 : 0,
            deviceId
          );
          broadcastCompanionUpdate();
        } else if (msg.type === "companion:send" && msg.targetDeviceId) {
          const targetWs = connectedSockets.get(msg.targetDeviceId);
          db.prepare(
            "INSERT INTO companion_events (from_device_id, to_device_id, event_type, payload_json) VALUES (?, ?, ?, ?)"
          ).run(deviceId, msg.targetDeviceId, msg.eventType || "note", JSON.stringify(msg.payload || {}));
          if (targetWs && targetWs.readyState === WebSocket.OPEN) {
            targetWs.send(
              JSON.stringify({
                type: "companion:event",
                fromDeviceId: deviceId,
                fromDeviceName: row.device_name,
                eventType: msg.eventType || "note",
                payload: msg.payload || {},
              })
            );
          }
        }
      } catch {
        // Ignore malformed websocket frames
      }
    });

    ws.on("close", () => {
      connectedSockets.delete(deviceId);
      db.prepare("UPDATE companion_devices SET status = 'offline' WHERE id = ?").run(deviceId);
      broadcastCompanionUpdate();
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`J.A.R.V.I.S. AI OS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
