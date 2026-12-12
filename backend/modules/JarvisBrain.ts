import { GoogleGenAI, ThinkingLevel, Type, type FunctionDeclaration } from "@google/genai";
import { parseLocalIntent, type ParsedIntent } from "../../intelligence/intent-engine.ts";
import { db, getSettingsMap } from "../database.ts";
import { getBrainContext, getProactiveBriefing } from "./MemoryManager.ts";
import { executeTaskPlan, needsTaskPlan } from "./TaskPlanner.ts";
import { inferResearchMode, runWebResearch } from "./WebResearchEngine.ts";

export function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: { "User-Agent": "aistudio-build" },
    },
  });
}

export interface ParsedGeminiError {
  httpStatus: number;
  code: string;
  userMessage: string;
  isQuotaOrRateLimit: boolean;
}

export function parseGeminiError(err: unknown): ParsedGeminiError {
  const rawMsg = err instanceof Error ? err.message : String(err || "AI processing failed");
  const statusProp =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  const is429 =
    statusProp === 429 ||
    /"code"\s*:\s*429/.test(rawMsg) ||
    /RESOURCE_EXHAUSTED/i.test(rawMsg) ||
    /quota|rate.?limit/i.test(rawMsg);

  if (is429) {
    return {
      httpStatus: 429,
      code: "RESOURCE_EXHAUSTED",
      userMessage:
        "Gemini API quota or rate limit exceeded (429). Please wait a moment and try again, or select a billing-enabled API key in Settings > Secrets. Local offline device controls remain operational.",
      isQuotaOrRateLimit: true,
    };
  }

  const is403or400 =
    statusProp === 403 ||
    statusProp === 400 ||
    /"code"\s*:\s*(400|403)/.test(rawMsg) ||
    /PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMsg);

  if (is403or400) {
    const isPerm = statusProp === 403 || /PERMISSION_DENIED/i.test(rawMsg);
    return {
      httpStatus: isPerm ? 403 : 400,
      code: isPerm ? "PERMISSION_DENIED" : "API_KEY_INVALID",
      userMessage:
        "Gemini API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.",
      isQuotaOrRateLimit: false,
    };
  }

  const is404 =
    statusProp === 404 ||
    /"code"\s*:\s*404/.test(rawMsg) ||
    /NOT_FOUND/i.test(rawMsg);

  if (is404) {
    return {
      httpStatus: 404,
      code: "NOT_FOUND",
      userMessage: "The configured Gemini model is unavailable or unsupported.",
      isQuotaOrRateLimit: false,
    };
  }

  if (statusProp === 504 || /timed out|timeout|ETIMEDOUT|ABORT_ERR/i.test(rawMsg)) {
    return {
      httpStatus: 504,
      code: "TIMEOUT",
      userMessage: "The AI service took too long to respond. Please try again.",
      isQuotaOrRateLimit: false,
    };
  }

  if (statusProp === 503 || /UNAVAILABLE|overloaded/i.test(rawMsg)) {
    return {
      httpStatus: 503,
      code: "UNAVAILABLE",
      userMessage: "Gemini service is temporarily busy. Please try again shortly.",
      isQuotaOrRateLimit: false,
    };
  }

  return {
    httpStatus: 500,
    code: "INTERNAL",
    userMessage: rawMsg.length > 240 ? `${rawMsg.slice(0, 240)}…` : rawMsg,
    isQuotaOrRateLimit: false,
  };
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 15000,
  label = "Gemini request timed out"
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const parsed = parseGeminiError(err);
      const retryable = parsed.isQuotaOrRateLimit || parsed.httpStatus === 503;
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

export function needsWebSearch(text: string): boolean {
  return /\b(weather|forecast|temperature outside|news|headlines|latest|today'?s|current|live score|stock price|bitcoin|crypto|exchange rate|who won|what happened|search online|look up|fact check|verify whether)\b/i.test(
    text
  );
}

export function logCommand(parsed: ParsedIntent, rawCommand: string, status: string): number {
  const info = db
    .prepare(
      `INSERT INTO command_history (raw_command, intent, target_module, status, requires_confirmation, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      rawCommand,
      parsed.intent,
      parsed.targetModule,
      status,
      parsed.requiresConfirmation ? 1 : 0,
      JSON.stringify(parsed.params || {})
    );
  return Number(info.lastInsertRowid);
}

export function applySafeIntentSideEffects(parsed: ParsedIntent): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  if (parsed.intent === "create_reminder" || parsed.intent === "set_alarm") {
    const title = String(parsed.params.title || "Reminder");
    const type = parsed.intent === "set_alarm" ? "alarm" : "reminder";
    const dueAt = parsed.params.dueAt ? String(parsed.params.dueAt) : null;
    const res = db
      .prepare("INSERT INTO tasks (title, type, due_at) VALUES (?, ?, ?)")
      .run(title, type, dueAt);
    extra.createdTaskId = Number(res.lastInsertRowid);
  } else if (parsed.intent === "create_note") {
    const content = String(parsed.params.content || "");
    const title = content.slice(0, 40) + (content.length > 40 ? "..." : "");
    const res = db
      .prepare("INSERT INTO notes (title, content, tags) VALUES (?, ?, ?)")
      .run(title, content, "voice");
    extra.createdNoteId = Number(res.lastInsertRowid);
  } else if (parsed.intent === "save_memory") {
    const val = String(parsed.params.content || parsed.params.value || "");
    const key = String(parsed.params.key || "User Memory");
    const category = String(parsed.params.category || "preference");
    const res = db
      .prepare("INSERT INTO memories (category, key, value, importance) VALUES (?, ?, ?, ?)")
      .run(category, key, val, 4);
    extra.createdMemoryId = Number(res.lastInsertRowid);
  } else if (parsed.intent === "smart_home_toggle") {
    const query = String(parsed.params.deviceQuery || "").toLowerCase();
    const state = String(parsed.params.state || "off");
    const device = db
      .prepare("SELECT * FROM smart_devices WHERE LOWER(name) LIKE ? OR LOWER(room) LIKE ? LIMIT 1")
      .get(`%${query}%`, `%${query}%`) as { id: number; name: string; entity_id: string } | undefined;
    if (device) {
      db.prepare("UPDATE smart_devices SET state = ?, updated_at = datetime('now') WHERE id = ?").run(
        state,
        device.id
      );
      extra.matchedDevice = device;
    } else {
      extra.deviceNotFound = true;
    }
  }
  return extra;
}

export const routeActionDeclaration: FunctionDeclaration = {
  name: "route_jarvis_action",
  description:
    "Route a natural language user request into a structured J.A.R.V.I.S. Android OS command, productivity tool, communication draft, file action, or memory update. Only use open_play_store when the user explicitly asks to install/download/search Play Store.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      intent: {
        type: Type.STRING,
        description:
          "Action: flashlight, open_app, open_website, open_deep_link, open_play_store, open_device_settings, brightness_control, lock_screen, dnd_mode, battery_saver, check_battery, check_storage, check_memory, check_network, check_device_info, media_control, search_contacts, open_contact_details, draft_email, share_content, create_calendar_event, open_file_picker, list_files, post_notification, send_sms, prepare_whatsapp, make_call, video_call, power_restart, power_shutdown, create_reminder, set_alarm, create_note, save_memory, daily_briefing, smart_home_toggle, optimize_game, screen_vision, camera_vision, or conversation.",
      },
      targetModule: {
        type: Type.STRING,
        description:
          "Module: communication, apps, device, power, productivity, files, companion, smarthome, gaming, vision, memory, or conversation.",
      },
      requiresConfirmation: {
        type: Type.BOOLEAN,
        description:
          "True for sending SMS/WhatsApp, placing calls, setting alarms, power actions, open_play_store, or companion remote actions.",
      },
      recipient: { type: Type.STRING, description: "Contact name, email, or phone number." },
      contactQuery: { type: Type.STRING, description: "Search query for contacts lookup." },
      messageBody: { type: Type.STRING, description: "Message, email body, or shared text." },
      subject: { type: Type.STRING, description: "Email subject or share title." },
      appName: { type: Type.STRING, description: "Target application name." },
      url: { type: Type.STRING, description: "Website URL or deep link." },
      deviceQuery: { type: Type.STRING, description: "Smart home device or room name." },
      targetState: { type: Type.STRING, description: "on or off." },
      mediaAction: { type: Type.STRING, description: "play, pause, next, previous, stop." },
      enabled: { type: Type.BOOLEAN, description: "Boolean toggle for flashlight or DND." },
      autoBrightness: { type: Type.BOOLEAN, description: "True/false for adaptive screen brightness." },
      percent: { type: Type.NUMBER, description: "Percentage (5-100) for screen brightness." },
      delta: { type: Type.NUMBER, description: "Step change (+20 or -20) for brightness." },
      setting: { type: Type.STRING, description: "Settings section: settings, bluetooth, wifi, battery_saver, notifications, display, sound." },
      itemTitle: { type: Type.STRING, description: "Reminder, alarm, note, calendar event, or memory text." },
      dueAt: { type: Type.STRING, description: "Due time or alarm time (e.g. '07:30', '6pm')." },
      memoryKey: { type: Type.STRING, description: "Short label for saved memory." },
      memoryCategory: { type: Type.STRING, description: "preference, project, routine, or fact." },
      spokenReply: {
        type: Type.STRING,
        description: "Calm, concise, natural conversational response to speak aloud (1-3 short sentences).",
      },
    },
    required: ["intent", "targetModule", "requiresConfirmation", "spokenReply"],
  },
};

export async function processAssistantCommand(params: {
  rawText: string;
  offlineOnly: boolean;
  context: Record<string, unknown>;
}): Promise<{
  commandId: number;
  messageId: number;
  parsed: ParsedIntent & Record<string, unknown>;
  extra: Record<string, unknown>;
  status: string;
}> {
  const { rawText, offlineOnly, context } = params;

  db.prepare("INSERT INTO conversations (role, content, mode) VALUES (?, ?, ?)").run(
    "user",
    rawText,
    offlineOnly ? "local-offline" : "cloud"
  );

  // 1. Fast local intent engine (instant & works 100% offline)
  const localMatch = parseLocalIntent(rawText, {
    batteryLevel: typeof context.batteryLevel === "number" ? context.batteryLevel : null,
    isCharging: typeof context.isCharging === "boolean" ? context.isCharging : null,
    temperatureC: typeof context.temperatureC === "number" ? context.temperatureC : null,
    availRamMb: typeof context.availRamMb === "number" ? context.availRamMb : null,
    totalRamGb: typeof context.totalRamGb === "number" ? context.totalRamGb : null,
    freeStorageGb: typeof context.freeStorageGb === "number" ? context.freeStorageGb : null,
    totalStorageGb: typeof context.totalStorageGb === "number" ? context.totalStorageGb : null,
    networkType: typeof context.networkType === "string" ? context.networkType : undefined,
    downlinkMbps: typeof context.downlinkMbps === "number" ? context.downlinkMbps : null,
    online: typeof context.online === "boolean" ? context.online : true,
    isNativeAndroid: Boolean(context.isNativeAndroid),
  });

  if (localMatch) {
    const settings = getSettingsMap();
    if (localMatch.confirmationCategory === "send_message" && settings.confirmMessages === "false") {
      localMatch.requiresConfirmation = false;
    } else if (localMatch.confirmationCategory === "make_call" && settings.confirmCalls === "false") {
      localMatch.requiresConfirmation = false;
    } else if (localMatch.confirmationCategory === "power_action" && settings.confirmPower === "false") {
      localMatch.requiresConfirmation = false;
    } else if (localMatch.confirmationCategory === "companion_action" && settings.confirmCompanion === "false") {
      localMatch.requiresConfirmation = false;
    }

    if (localMatch.intent === "daily_briefing") {
      const briefing = getProactiveBriefing({
        batteryLevel: typeof context.batteryLevel === "number" ? context.batteryLevel : null,
        isCharging: typeof context.isCharging === "boolean" ? context.isCharging : null,
        temperatureC: typeof context.temperatureC === "number" ? context.temperatureC : null,
      });
      localMatch.spokenResponse = briefing.summary;
    }

    const status = localMatch.requiresConfirmation ? "pending_confirmation" : "executed";
    const extra = localMatch.requiresConfirmation ? {} : applySafeIntentSideEffects(localMatch);

    if (localMatch.intent === "smart_home_toggle" && extra.deviceNotFound) {
      localMatch.spokenResponse = `I couldn't find a smart-home device matching "${localMatch.params.deviceQuery}". Add or sync devices in Settings.`;
    } else if (localMatch.intent === "optimize_game" || localMatch.intent === "gaming_diagnostics") {
      const game = String(localMatch.params.game || "");
      const prof = game
        ? (db
            .prepare("SELECT * FROM gaming_profiles WHERE LOWER(game_name) LIKE ? LIMIT 1")
            .get(`%${game.toLowerCase()}%`) as
            | { game_name: string; target_profile: string; notes: string; refresh_rate_target: number }
            | undefined)
        : undefined;
      const ramStr =
        typeof context.availRamMb === "number"
          ? `${context.availRamMb} MB free RAM`
          : typeof context.totalRamGb === "number"
            ? `${context.totalRamGb} GB total RAM`
            : "RAM telemetry restricted";
      const battStr =
        typeof context.batteryLevel === "number" ? `${context.batteryLevel}% battery` : "battery N/A";
      const tempStr =
        typeof context.temperatureC === "number" ? `, ${context.temperatureC}°C` : "";
      if (prof) {
        localMatch.spokenResponse = `${prof.game_name} is set to ${prof.target_profile} (${prof.refresh_rate_target} Hz). Current device state: ${ramStr}, ${battStr}${tempStr}. Tip: ${prof.notes}`;
      } else {
        localMatch.spokenResponse = `Diagnostics: ${ramStr}, ${battStr}${tempStr}. Close background apps and prefer 5 GHz Wi-Fi to minimize frame drops.`;
      }
    }

    const commandId = logCommand(localMatch, rawText, status);
    const msgInsert = db
      .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
      .run("assistant", localMatch.spokenResponse, localMatch.intent, "local-offline");

    return {
      commandId,
      messageId: Number(msgInsert.lastInsertRowid),
      parsed: localMatch as ParsedIntent & Record<string, unknown>,
      extra,
      status,
    };
  }

  const ai = getGeminiClient();

  // 2. Multi-step Task Planner (works online with Gemini and gracefully offline for study/task templates)
  if (needsTaskPlan(rawText)) {
    const brainCtx = getBrainContext();
    const plan = await executeTaskPlan({
      ai: offlineOnly ? null : ai,
      goal: rawText,
      contextSummary: JSON.stringify({
        pendingTasks: brainCtx.pendingTasks,
        recentNotes: brainCtx.recentNotes.map((n) => n.title),
        frequentApps: brainCtx.frequentApps.map((a) => a.app_name),
        memories: brainCtx.memories.slice(0, 8),
      }),
      withRetry: withGeminiRetry,
    });

    const summaryLines = [plan.spokenIntro];
    for (const r of plan.serverResults) {
      summaryLines.push(`• ${r.title}: ${r.status === "executed" ? "Done" : "Failed"} — ${r.output}`);
    }
    const fullText = plan.studyOutput
      ? `${summaryLines.join("\n")}\n\n${plan.studyOutput}`
      : summaryLines.join("\n");

    const parsedPlan: ParsedIntent & Record<string, unknown> = {
      intent: "task_plan",
      targetModule: "productivity",
      confidence: 0.94,
      params: { goal: plan.goal },
      requiresConfirmation: false,
      spokenResponse: fullText,
      source: offlineOnly || !ai ? "local-offline" : "gemini-cloud",
      planSteps: plan.steps,
      serverStepResults: plan.serverResults,
      deviceSteps: plan.deviceSteps,
    };

    const commandId = logCommand(parsedPlan, rawText, "executed");
    const msgInsert = db
      .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
      .run("assistant", fullText, "task_plan", parsedPlan.source);

    return {
      commandId,
      messageId: Number(msgInsert.lastInsertRowid),
      parsed: parsedPlan,
      extra: { plan },
      status: "executed",
    };
  }

  // 3. Offline fallback notice if AI key unavailable or offlineOnly enabled
  if (offlineOnly || !ai) {
    const offlineMsg = offlineOnly
      ? "Offline mode is active. Device controls, math, reminders, notes, timers, and app launches work locally, while web research and complex conversation need online access."
      : "Server Gemini API key is not configured yet. Local device controls, reminders, notes, and calculations remain active.";
    const fallbackParsed: ParsedIntent & Record<string, unknown> = {
      intent: "offline_notice",
      targetModule: "conversation",
      confidence: 1,
      params: {},
      requiresConfirmation: false,
      spokenResponse: offlineMsg,
      source: "local-offline",
    };
    const commandId = logCommand(fallbackParsed, rawText, "executed");
    const msgInsert = db
      .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
      .run("assistant", offlineMsg, "offline_notice", "local-offline");
    return {
      commandId,
      messageId: Number(msgInsert.lastInsertRowid),
      parsed: fallbackParsed,
      extra: {},
      status: "executed",
    };
  }

  // 4. Web Intelligence direct path for explicit live search / news / weather / fact-check queries
  const useSearch = needsWebSearch(rawText);
  if (
    /\b(fact check|latest news|headlines|weather forecast|search online for|look up online)\b/i.test(
      rawText
    )
  ) {
    const research = await runWebResearch({
      ai,
      query: rawText,
      mode: inferResearchMode(rawText),
      withRetry: withGeminiRetry,
    });
    const sourceLine =
      research.sources.length > 0
        ? `\n\nSources: ${research.sources
            .slice(0, 3)
            .map((s) => s.title || s.uri)
            .join(" · ")}`
        : "";
    const parsedResearch: ParsedIntent & Record<string, unknown> = {
      intent: "web_research",
      targetModule: "conversation",
      confidence: 0.95,
      params: {
        mode: research.mode,
        verifiedWithSearch: research.verifiedWithSearch,
      },
      requiresConfirmation: false,
      spokenResponse: `${research.answer}${sourceLine}`,
      source: "gemini-cloud",
      researchSources: research.sources,
    };
    const commandId = logCommand(parsedResearch, rawText, "executed");
    const msgInsert = db
      .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
      .run("assistant", parsedResearch.spokenResponse, "web_research", "gemini-cloud");
    return {
      commandId,
      messageId: Number(msgInsert.lastInsertRowid),
      parsed: parsedResearch,
      extra: { research },
      status: "executed",
    };
  }

  // 5. Central Gemini 4 Hydrogen Brain with full context & crisp J.A.R.V.I.S. personality
  const { systemInstruction, contents } = buildBrainPrompt(context);

  const callCommandModel = async (model: string, withSearch: boolean) =>
    withTimeout(
      ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          ...(model === "gemini-4-hydrogen"
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          tools: withSearch
            ? [{ googleSearch: {} }, { functionDeclarations: [routeActionDeclaration] }]
            : [{ functionDeclarations: [routeActionDeclaration] }],
          ...(withSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
        },
      }),
      15000,
      "Gemini AI request timed out."
    );

  let response;
  try {
    response = await withGeminiRetry(() => callCommandModel("gemini-4-hydrogen", useSearch), 1);
  } catch (primaryErr: unknown) {
    const parsedPrimary = parseGeminiError(primaryErr);
    if (parsedPrimary.isQuotaOrRateLimit || parsedPrimary.httpStatus === 503) {
      try {
        if (useSearch) {
          response = await withGeminiRetry(() => callCommandModel("gemini-4-hydrogen", false), 0);
        } else {
          response = await withGeminiRetry(() => callCommandModel("gemini-3.5-flash-lite", false), 1);
        }
      } catch (secondaryErr: unknown) {
        const parsedSecondary = parseGeminiError(secondaryErr);
        if (useSearch && (parsedSecondary.isQuotaOrRateLimit || parsedSecondary.httpStatus === 503)) {
          response = await withGeminiRetry(() => callCommandModel("gemini-3.5-flash-lite", false), 0);
        } else {
          throw secondaryErr;
        }
      }
    } else {
      throw primaryErr;
    }
  }

  return finalizeModelOutcome({
    rawText,
    context,
    fnCall: response.functionCalls?.[0],
    replyText: response.text?.trim(),
  });
}

function buildBrainPrompt(context: Record<string, unknown>) {
  const brainCtx = getBrainContext();
  const compactNotes = brainCtx.recentNotes.map((n) => ({
    title: n.title,
    preview: n.content.slice(0, 120),
  }));

  const systemInstruction = `You are J.A.R.V.I.S., a calm, confident, intelligent personal AI assistant for Android.
Personality & Speech Rules:
- Respond in crisp, natural spoken English (typically 1 to 2 short sentences for direct answers; structured & clear for complex explanations).
- Do not repeat greetings, use robotic filler ("Certainly! As an AI..."), or echo the user's command back verbatim.
- Understand casual speech, imperfect grammar, and follow-up questions from recent conversation turns.
- For direct device confirmations, keep replies brief ("Opening YouTube.", "Brightness set to 50%.").
- Clearly distinguish verified live data from general estimates, and never fabricate capabilities or execute sensitive actions without confirmation.

Action Routing Rules:
- Device or productivity actions ("Open Chrome", "Email Alex about...", "Dim the screen", "Draft a note", "Save that my exam is Friday", "Set an alarm for 6:30") MUST invoke \`route_jarvis_action\`.
- Pure questions ("How do black holes form?", "Why is my battery draining?") should be answered directly without calling a device tool.
- Never route an installed app to Play Store unless the user explicitly asks to install or search Play Store.

Live device telemetry: ${JSON.stringify(context)}
User memories: ${JSON.stringify(brainCtx.memories.slice(0, 10))}
Pending tasks: ${JSON.stringify(brainCtx.pendingTasks.slice(0, 6))}
Recent notes: ${JSON.stringify(compactNotes.slice(0, 4))}
Frequent apps: ${JSON.stringify(brainCtx.frequentApps.slice(0, 6))}
Contacts: ${JSON.stringify(brainCtx.contacts.slice(0, 15))}
Smart home: ${JSON.stringify(brainCtx.smartDevices.slice(0, 10))}`;

  const contents = brainCtx.recentTurns.map((t) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: [{ text: t.content }],
  }));

  return { systemInstruction, contents };
}

function finalizeModelOutcome(params: {
  rawText: string;
  context: Record<string, unknown>;
  fnCall?: { name?: string; args?: unknown };
  replyText?: string;
}) {
  const { rawText, context, fnCall, replyText } = params;
  let parsed: ParsedIntent & Record<string, unknown>;

  if (fnCall && fnCall.name === "route_jarvis_action") {
    const args = (fnCall.args || {}) as Record<string, unknown>;
    const intent = String(args.intent || "conversation");
    const targetModule = String(args.targetModule || "conversation") as ParsedIntent["targetModule"];
    const requiresConfirmation =
      Boolean(args.requiresConfirmation) || intent === "set_alarm";
    let spokenResponse = String(args.spokenReply || replyText || "Ready to proceed.");

    if (intent === "daily_briefing") {
      const briefing = getProactiveBriefing({
        batteryLevel: typeof context.batteryLevel === "number" ? context.batteryLevel : null,
        isCharging: typeof context.isCharging === "boolean" ? context.isCharging : null,
        temperatureC: typeof context.temperatureC === "number" ? context.temperatureC : null,
      });
      spokenResponse = briefing.summary;
    }

    let confirmationCategory: ParsedIntent["confirmationCategory"];
    if (intent === "send_sms" || intent === "prepare_whatsapp") confirmationCategory = "send_message";
    else if (intent === "make_call" || intent === "video_call") confirmationCategory = "make_call";
    else if (intent === "power_restart" || intent === "power_shutdown") confirmationCategory = "power_action";
    else if (targetModule === "companion" || intent === "set_alarm") confirmationCategory = "companion_action";

    const actionParams: Record<string, string | number | boolean> = {
      recipient: String(args.recipient || ""),
      query: String(args.contactQuery || args.recipient || args.appName || ""),
      body: String(args.messageBody || ""),
      subject: String(args.subject || ""),
      appName: String(args.appName || ""),
      url: String(args.url || ""),
      deviceQuery: String(args.deviceQuery || ""),
      state: String(args.targetState || ""),
      action: String(args.mediaAction || ""),
      setting: String(args.setting || ""),
      title: String(args.itemTitle || ""),
      dueAt: String(args.dueAt || ""),
      key: String(args.memoryKey || args.itemTitle || "User Memory"),
      category: String(args.memoryCategory || "preference"),
      content: String(args.itemTitle || args.messageBody || ""),
      channel: intent === "prepare_whatsapp" ? "whatsapp" : "sms",
    };
    if (typeof args.enabled === "boolean") {
      actionParams.enabled = args.enabled;
    } else if (intent === "flashlight" || intent === "dnd_mode") {
      actionParams.enabled = String(args.targetState || "").toLowerCase() !== "off";
    }
    if (typeof args.autoBrightness === "boolean") actionParams.auto = args.autoBrightness;
    if (typeof args.percent === "number") actionParams.percent = args.percent;
    if (typeof args.delta === "number") actionParams.delta = args.delta;

    parsed = {
      intent,
      targetModule,
      confidence: 0.93,
      params: actionParams,
      requiresConfirmation,
      confirmationCategory,
      confirmationSummary: requiresConfirmation ? spokenResponse : undefined,
      spokenResponse,
      source: "gemini-cloud",
    };
  } else {
    const finalReply =
      replyText?.trim() || "I processed your request, though no verbal output was returned.";
    parsed = {
      intent: "conversation",
      targetModule: "conversation",
      confidence: 0.95,
      params: {},
      requiresConfirmation: false,
      spokenResponse: finalReply,
      source: "gemini-cloud",
    };
  }

  const status = parsed.requiresConfirmation ? "pending_confirmation" : "executed";
  const extra = parsed.requiresConfirmation ? {} : applySafeIntentSideEffects(parsed);
  const commandId = logCommand(parsed, rawText, status);

  const msgInsert = db
    .prepare("INSERT INTO conversations (role, content, intent, mode) VALUES (?, ?, ?, ?)")
    .run("assistant", parsed.spokenResponse, parsed.intent, "gemini-cloud");

  return {
    commandId,
    messageId: Number(msgInsert.lastInsertRowid),
    parsed,
    extra,
    status,
  };
}

export type CommandStreamEvent =
  | { type: "ack"; text: string }
  | { type: "delta"; text: string; fullText: string }
  | {
      type: "done";
      commandId: number;
      messageId: number;
      parsed: ParsedIntent & Record<string, unknown>;
      extra: Record<string, unknown>;
      status: string;
    };

export async function processAssistantCommandStream(
  params: {
    rawText: string;
    offlineOnly: boolean;
    context: Record<string, unknown>;
    signal?: AbortSignal;
  },
  emit: (ev: CommandStreamEvent) => void
): Promise<void> {
  const { rawText, offlineOnly, context, signal } = params;

  // Instant local fast path, task planner with immediate ack, or web research
  const localCheck = parseLocalIntent(rawText);
  if (localCheck || offlineOnly || needsTaskPlan(rawText) || /\b(fact check|latest news|headlines|weather forecast|search online for|look up online)\b/i.test(rawText)) {
    if (!localCheck && !offlineOnly) {
      emit({
        type: "ack",
        text: needsTaskPlan(rawText)
          ? "Working on that now."
          : "Checking live sources.",
      });
    }
    const result = await processAssistantCommand({ rawText, offlineOnly, context });
    if (!signal?.aborted) {
      emit({ type: "done", ...result });
    }
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    const result = await processAssistantCommand({ rawText, offlineOnly: true, context });
    if (!signal?.aborted) {
      emit({ type: "done", ...result });
    }
    return;
  }

  db.prepare("INSERT INTO conversations (role, content, mode) VALUES (?, ?, ?)").run(
    "user",
    rawText,
    "cloud"
  );

  const useSearch = needsWebSearch(rawText);
  const { systemInstruction, contents } = buildBrainPrompt(context);

  const streamModel = async (model: string, withSearch: boolean) =>
    withTimeout(
      ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
          ...(model === "gemini-4-hydrogen"
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          tools: withSearch
            ? [{ googleSearch: {} }, { functionDeclarations: [routeActionDeclaration] }]
            : [{ functionDeclarations: [routeActionDeclaration] }],
          ...(withSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
        },
      }),
      15000,
      "Gemini stream timed out."
    );

  let streamResp;
  try {
    streamResp = await withGeminiRetry(() => streamModel("gemini-4-hydrogen", useSearch), 1);
  } catch (primaryErr: unknown) {
    const parsedPrimary = parseGeminiError(primaryErr);
    if (parsedPrimary.isQuotaOrRateLimit || parsedPrimary.httpStatus === 503) {
      try {
        streamResp = await withGeminiRetry(
          () => streamModel(useSearch ? "gemini-4-hydrogen" : "gemini-3.5-flash-lite", false),
          0
        );
      } catch {
        streamResp = await withGeminiRetry(() => streamModel("gemini-3.5-flash-lite", false), 0);
      }
    } else {
      throw primaryErr;
    }
  }

  let accumulated = "";
  let firstFnCall: { name?: string; args?: unknown } | undefined;

  for await (const chunk of streamResp) {
    if (signal?.aborted) return;
    if (!firstFnCall && chunk.functionCalls && chunk.functionCalls.length > 0) {
      firstFnCall = chunk.functionCalls[0];
    }
    const piece = chunk.text || "";
    if (piece && !firstFnCall) {
      accumulated += piece;
      emit({ type: "delta", text: piece, fullText: accumulated });
    }
  }

  if (signal?.aborted) return;

  const outcome = finalizeModelOutcome({
    rawText,
    context,
    fnCall: firstFnCall,
    replyText: accumulated,
  });
  emit({ type: "done", ...outcome });
}
