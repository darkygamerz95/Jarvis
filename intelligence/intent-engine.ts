export type ConfirmationCategory =
  | "send_message"
  | "make_call"
  | "power_action"
  | "companion_action"
  | "smart_home_sensitive";

export interface TelemetrySnapshot {
  batteryLevel?: number | null;
  isCharging?: boolean | null;
  temperatureC?: number | null;
  availRamMb?: number | null;
  totalRamGb?: number | null;
  freeStorageGb?: number | null;
  totalStorageGb?: number | null;
  networkType?: string;
  downlinkMbps?: number | null;
  online?: boolean;
  isNativeAndroid?: boolean;
  flashlightOn?: boolean;
}

export interface ParsedIntent {
  intent: string;
  targetModule:
    | "communication"
    | "apps"
    | "device"
    | "power"
    | "productivity"
    | "files"
    | "companion"
    | "smarthome"
    | "gaming"
    | "vision"
    | "memory"
    | "conversation";
  confidence: number;
  params: Record<string, string | number | boolean>;
  requiresConfirmation: boolean;
  confirmationCategory?: ConfirmationCategory;
  confirmationSummary?: string;
  spokenResponse: string;
  needsClarification?: boolean;
  clarificationPrompt?: string;
  source: "local-offline" | "gemini-cloud";
}

// Safe recursive-descent math parser (never uses eval)
export function evaluateMathExpression(expr: string): number | null {
  const sanitized = expr
    .toLowerCase()
    .replace(/\bplus\b/g, "+")
    .replace(/\bminus\b/g, "-")
    .replace(/\btimes\b|\bmultiplied by\b/g, "*")
    .replace(/\bdivided by\b|\bover\b/g, "/")
    .replace(/x/g, "*")
    .replace(/[^0-9+\-*/().%\s]/g, "")
    .trim();

  if (!sanitized || !/[0-9]/.test(sanitized)) return null;

  let pos = 0;
  const peek = () => {
    while (pos < sanitized.length && sanitized[pos] === " ") pos++;
    return sanitized[pos];
  };
  const consume = () => {
    const ch = peek();
    pos++;
    return ch;
  };

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = consume();
      const right = parseFactor();
      if (op === "*") left *= right;
      else if (op === "/") {
        if (right === 0) throw new Error("Division by zero");
        left /= right;
      } else {
        left %= right;
      }
    }
    return left;
  }

  function parseFactor(): number {
    if (peek() === "+") {
      consume();
      return parseFactor();
    }
    if (peek() === "-") {
      consume();
      return -parseFactor();
    }
    if (peek() === "(") {
      consume();
      const val = parseExpression();
      if (consume() !== ")") throw new Error("Mismatched parentheses");
      return val;
    }
    while (pos < sanitized.length && sanitized[pos] === " ") pos++;
    const start = pos;
    while (pos < sanitized.length && /[0-9.]/.test(sanitized[pos])) pos++;
    if (start === pos) throw new Error("Unexpected token");
    const num = Number(sanitized.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error("Invalid number");
    return num;
  }

  try {
    const result = parseExpression();
    if (pos < sanitized.length && sanitized.slice(pos).trim().length > 0) return null;
    return Number.isFinite(result) ? Math.round(result * 1e6) / 1e6 : null;
  } catch {
    return null;
  }
}

export function stripConversationalFillers(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:hey|hi|hello|ok|okay|yo)\s+j\.?a\.?r\.?v\.?i\.?s\.?[,:\s]*/i, "")
    .replace(/^j\.?a\.?r\.?v\.?i\.?s\.?[,:\s]*/i, "")
    .replace(/[,:\s]+(?:hey|ok|okay)?\s*j\.?a\.?r\.?v\.?i\.?s\.?[.!?]*$/i, "")
    .replace(
      /^(?:actually|wait|now|then|also|so|please|kindly|can you|could you|would you|will you|go ahead and|i need you to|i want you to)\s*,?\s*/i,
      ""
    )
    .replace(/[.!?]+$/g, "")
    .replace(/\s+(?:first|please|now|right now|for me)$/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
}

const CANONICAL_APP_NAMES: Record<string, string> = {
  youtube: "YouTube",
  yt: "YouTube",
  instagram: "Instagram",
  ig: "Instagram",
  insta: "Instagram",
  chrome: "Chrome",
  camera: "Camera",
  gallery: "Gallery",
  photos: "Photos",
  settings: "Settings",
  whatsapp: "WhatsApp",
  spotify: "Spotify",
  gmail: "Gmail",
  maps: "Google Maps",
  telegram: "Telegram",
  calculator: "Calculator",
  messages: "Messages",
  phone: "Phone",
  clock: "Clock",
  files: "Files",
  minecraft: "Minecraft",
  bgmi: "BGMI",
};

function formatAppDisplayName(rawApp: string): string {
  const lower = rawApp.trim().toLowerCase();
  return CANONICAL_APP_NAMES[lower] || rawApp.trim();
}

function normalizeAppQuery(rawApp: string): string {
  return rawApp
    .trim()
    .replace(/^(?:the|my|app|application)\s+/i, "")
    .replace(/\s+(?:app|application)$/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
}

export function parseLocalIntent(
  rawInput: string,
  telemetry: TelemetrySnapshot = {}
): ParsedIntent | null {
  const rawTrimmed = rawInput.trim();

  // Pure wake word greeting ("Hey JARVIS" / "JARVIS")
  if (/^(?:hey|hi|ok|okay|yo)?\s*j\.?a\.?r\.?v\.?i\.?s\.?[.!?]*$/i.test(rawTrimmed)) {
    return {
      intent: "wake_acknowledge",
      targetModule: "conversation",
      confidence: 0.99,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Yes. Listening.",
      source: "local-offline",
    };
  }

  const cleaned = stripConversationalFillers(rawTrimmed);
  const lower = cleaned.toLowerCase();

  if (!cleaned) {
    return {
      intent: "wake_acknowledge",
      targetModule: "conversation",
      confidence: 0.99,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Yes. Listening.",
      source: "local-offline",
    };
  }

  // Cancel / stop speaking (immediate interruption)
  if (/^(cancel|stop|abort|never\s*mind|cancel that|stop speaking|stop talking|pause speaking|be quiet|quiet|silence|hush|shut up)$/i.test(lower)) {
    return {
      intent: "cancel_action",
      targetModule: "power",
      confidence: 0.99,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Stopped.",
      source: "local-offline",
    };
  }

  // Greetings & voice checks ("Good morning, JARVIS.", "Hello", "How are you")
  const greetingMatch = lower.match(
    /^(good morning|good afternoon|good evening|say\s+(?:hello|hi)|hello|hi|hey|how are you|systems check|are you there)$/i
  );
  if (greetingMatch) {
    const g = greetingMatch[1].toLowerCase();
    const reply =
      g === "good morning"
        ? "Good morning. I'm ready. What would you like me to take care of?"
        : g === "good afternoon"
          ? "Good afternoon. I'm ready. What would you like me to take care of?"
          : g === "good evening"
            ? "Good evening. I'm ready. What would you like me to take care of?"
            : "I'm ready. What would you like me to take care of?";
    return {
      intent: "greeting_status",
      targetModule: "conversation",
      confidence: 0.96,
      params: {},
      requiresConfirmation: false,
      spokenResponse: reply,
      source: "local-offline",
    };
  }

  // ---------------- PROACTIVE DAILY BRIEFING ----------------
  if (
    /^(?:give me my |show |read |what'?s my )?(?:daily|morning|evening)\s+briefing$/i.test(lower) ||
    /^(?:brief me on my day|what'?s on my schedule|my daily summary)$/i.test(lower)
  ) {
    return {
      intent: "daily_briefing",
      targetModule: "memory",
      confidence: 0.97,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Preparing your daily briefing.",
      source: "local-offline",
    };
  }

  // ---------------- MEDIA PLAYBACK CONTROLS ----------------
  const mediaMatch = lower.match(
    /^(?:(pause|stop|resume|play|skip|next|previous|rewind)\s+(?:the\s+|my\s+)?(?:music|media|audio|song|track|playback)|(?:next|skip)\s+(?:song|track)|previous\s+(?:song|track)|(?:pause|resume)\s+playback)$/i
  );
  if (mediaMatch || /^(?:next song|next track|previous song|previous track|pause music|play music|resume music|stop music)$/i.test(lower)) {
    let action = "play";
    if (/pause/i.test(lower)) action = "pause";
    else if (/stop/i.test(lower)) action = "stop";
    else if (/next|skip/i.test(lower)) action = "next";
    else if (/previous|rewind/i.test(lower)) action = "previous";
    return {
      intent: "media_control",
      targetModule: "device",
      confidence: 0.96,
      params: { action },
      requiresConfirmation: false,
      spokenResponse:
        action === "next"
          ? "Skipping to the next track."
          : action === "previous"
            ? "Going back to the previous track."
            : action === "pause"
              ? "Pausing media playback."
              : action === "stop"
                ? "Stopping media playback."
                : "Resuming media playback.",
      source: "local-offline",
    };
  }

  // ---------------- FLASHLIGHT / TORCH ----------------
  const torchVerbPrefixOn =
    /^(?:turn\s+on|switch\s+on|enable|activate|put\s+on|open|start|power\s+on)\s+(?:the\s+|my\s+)?(?:(?:phone|camera|device|back|rear)\s+)?(flashlight|torch|flash\s*light|light)$/i;
  const torchVerbSplitOn =
    /^(?:turn|switch|put)\s+(?:the\s+|my\s+)?(?:(?:phone|camera|device|back|rear)\s+)?(flashlight|torch|flash\s*light|light)\s+on$/i;
  const torchNounOn =
    /^(?:(?:phone|camera|device)\s+)?(flashlight|torch|flash\s*light)\s+on$/i;

  if (
    torchVerbPrefixOn.test(lower) ||
    torchVerbSplitOn.test(lower) ||
    torchNounOn.test(lower)
  ) {
    return {
      intent: "flashlight",
      targetModule: "device",
      confidence: 0.99,
      params: { enabled: true },
      requiresConfirmation: false,
      spokenResponse: "Flashlight on.",
      source: "local-offline",
    };
  }

  const torchVerbPrefixOff =
    /^(?:turn\s+off|switch\s+off|shut\s+off|disable|deactivate|kill|close|stop|power\s+off)\s+(?:the\s+|my\s+)?(?:(?:phone|camera|device|back|rear)\s+)?(flashlight|torch|flash\s*light|light)$/i;
  const torchVerbSplitOff =
    /^(?:turn|switch|shut|put)\s+(?:the\s+|my\s+)?(?:(?:phone|camera|device|back|rear)\s+)?(flashlight|torch|flash\s*light|light)\s+off$/i;
  const torchNounOff =
    /^(?:(?:phone|camera|device)\s+)?(flashlight|torch|flash\s*light)\s+off$/i;

  if (
    torchVerbPrefixOff.test(lower) ||
    torchVerbSplitOff.test(lower) ||
    torchNounOff.test(lower)
  ) {
    return {
      intent: "flashlight",
      targetModule: "device",
      confidence: 0.99,
      params: { enabled: false },
      requiresConfirmation: false,
      spokenResponse: "Flashlight off.",
      source: "local-offline",
    };
  }

  // ---------------- BRIGHTNESS CONTROL (REPLACES VOLUME) ----------------
  const isInformationalQuestion =
    /^(?:why|how\s+do|how\s+to|how\s+does|what\s+does|what\s+are|explain|tell me about|difference between)\b/i.test(lower);

  if (
    !isInformationalQuestion &&
    (/^(?:turn\s+on|enable|activate|use|set)\s+(?:the\s+)?(?:auto(?:matic)?|adaptive)\s+brightness$/i.test(lower) ||
      /^(?:auto(?:matic)?|adaptive)\s+brightness\s+on$/i.test(lower))
  ) {
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.97,
      params: { auto: true },
      requiresConfirmation: false,
      spokenResponse: "Enabling automatic brightness.",
      source: "local-offline",
    };
  }

  if (
    !isInformationalQuestion &&
    (/^(?:turn\s+off|disable)\s+(?:the\s+)?(?:auto(?:matic)?|adaptive)\s+brightness$/i.test(lower) ||
      /^(?:auto(?:matic)?|adaptive)\s+brightness\s+off$/i.test(lower))
  ) {
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.97,
      params: { auto: false },
      requiresConfirmation: false,
      spokenResponse: "Turning off automatic brightness.",
      source: "local-offline",
    };
  }

  if (
    !isInformationalQuestion &&
    (/(?:set|turn|put|make)\s+(?:the\s+|my\s+)?(?:screen\s+)?brightness\s+(?:to\s+)?(?:max|maximum|full|100\s*%?)/i.test(lower) ||
      /^(?:max|maximum|full)\s+brightness$/i.test(lower))
  ) {
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.98,
      params: { percent: 100 },
      requiresConfirmation: false,
      spokenResponse: "Setting brightness to maximum.",
      source: "local-offline",
    };
  }

  if (
    !isInformationalQuestion &&
    (/(?:set|turn|put|make)\s+(?:the\s+|my\s+)?(?:screen\s+)?brightness\s+(?:to\s+)?(?:min|minimum|lowest)/i.test(lower) ||
      /^(?:min|minimum|lowest)\s+brightness$/i.test(lower))
  ) {
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.98,
      params: { percent: 5 },
      requiresConfirmation: false,
      spokenResponse: "Setting brightness to minimum.",
      source: "local-offline",
    };
  }

  const brightMatch = !isInformationalQuestion
    ? lower.match(
        /(?:set|change|adjust|turn|put|make|lower|raise|turn up|turn down)\s+(?:the\s+|my\s+)?(?:screen\s+)?brightness\s+(?:to\s+|at\s+)?(\d{1,3})\s*%?|^brightness\s+(?:to\s+)?(\d{1,3})\s*%?$/i
      )
    : null;
  if (brightMatch) {
    const rawPct = Number(brightMatch[1] || brightMatch[2]);
    const pct = Math.min(100, Math.max(5, rawPct));
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.98,
      params: { percent: pct },
      requiresConfirmation: false,
      spokenResponse: `Setting brightness to ${pct}%.`,
      source: "local-offline",
    };
  }

  if (
    !isInformationalQuestion &&
    (/(?:increase|raise|turn up|boost|more)\s+(?:the\s+|my\s+)?(?:screen\s+)?brightness|(?:brighten|make)\s+(?:the\s+|my\s+)?screen\s+(?:brighter)|(?:turn\s+)?brightness\s+up/i.test(lower))
  ) {
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.97,
      params: { delta: 20 },
      requiresConfirmation: false,
      spokenResponse: "Increasing brightness.",
      source: "local-offline",
    };
  }

  if (
    !isInformationalQuestion &&
    (/(?:decrease|lower|turn down|reduce|less|dim)\s+(?:the\s+|my\s+)?(?:screen\s+)?brightness|(?:dim|make)\s+(?:the\s+|my\s+)?screen(?:\s+dimmer)?|(?:turn\s+)?brightness\s+down/i.test(lower))
  ) {
    return {
      intent: "brightness_control",
      targetModule: "device",
      confidence: 0.97,
      params: { delta: -20 },
      requiresConfirmation: false,
      spokenResponse: "Lowering brightness.",
      source: "local-offline",
    };
  }

  // ---------------- POWER & LOCK SCREEN ----------------
  if (
    /(restart|reboot)\s*(my\s+|the\s+)?(phone|device|system)/i.test(lower) ||
    /(?:open|show)\s+(?:the\s+)?(?:android\s+)?(restart|reboot)\s+menu/i.test(lower)
  ) {
    return {
      intent: "power_restart",
      targetModule: "power",
      confidence: 0.96,
      params: { action: "restart" },
      requiresConfirmation: true,
      confirmationCategory: "power_action",
      confirmationSummary:
        "Open the Android system power menu to restart this device.",
      spokenResponse:
        "Confirm if you want me to open the Android power menu to restart.",
      source: "local-offline",
    };
  }

  if (
    /(shut\s*down|turn\s*off|power\s*off)\s*(my\s+|the\s+)?(phone|device|system)/i.test(lower) ||
    /(?:open|show)\s+(?:the\s+)?(?:android\s+)?(shutdown|shut\s*down|power)\s+menu/i.test(lower)
  ) {
    return {
      intent: "power_shutdown",
      targetModule: "power",
      confidence: 0.96,
      params: { action: "shutdown" },
      requiresConfirmation: true,
      confirmationCategory: "power_action",
      confirmationSummary:
        "Open the Android system power menu to power off this device.",
      spokenResponse:
        "Confirm if you want me to open the Android power menu to shut down.",
      source: "local-offline",
    };
  }

  if (/(?:lock\s+(?:my\s+|the\s+)?(?:phone|screen|device)|screen\s+lock)/i.test(lower)) {
    return {
      intent: "lock_screen",
      targetModule: "device",
      confidence: 0.97,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Locking the screen.",
      source: "local-offline",
    };
  }

  // ---------------- COMMUNICATION & CONTACTS ----------------
  const contactDetailsMatch = cleaned.match(
    /^(?:open\s+contact(?:\s+details)?\s+(?:for\s+)?|view\s+contact\s+|show\s+(.+?)'s\s+contact(?:\s+details)?)(.+)?$/i
  );
  if (contactDetailsMatch) {
    const query = (contactDetailsMatch[1] || contactDetailsMatch[2] || "").trim();
    if (query) {
      return {
        intent: "open_contact_details",
        targetModule: "communication",
        confidence: 0.95,
        params: { query },
        requiresConfirmation: false,
        spokenResponse: `Opening contact details for ${query}.`,
        source: "local-offline",
      };
    }
  }

  const emailMatch = cleaned.match(
    /^(?:draft|write|compose|send)\s+(?:an?\s+)?email\s+(?:to\s+)?([^\s,]+(?:\s+[^\s,]+)?)(?:\s+(?:about|with\s+subject)\s+(.+?))?(?:\s+(?:saying|body)\s+(.+))?$/i
  );
  if (emailMatch) {
    const recipient = emailMatch[1].trim();
    const subject = (emailMatch[2] || "").trim();
    const body = (emailMatch[3] || "").trim();
    return {
      intent: "draft_email",
      targetModule: "communication",
      confidence: 0.94,
      params: { recipient, subject, body },
      requiresConfirmation: false,
      spokenResponse: `Opening an email draft to ${recipient}.`,
      source: "local-offline",
    };
  }

  const shareMatch = cleaned.match(/^share\s+(?:this|note|text|message)?[:\s]+(.+)$/i);
  if (shareMatch && shareMatch[1].trim().length > 2) {
    const text = shareMatch[1].trim();
    return {
      intent: "share_content",
      targetModule: "communication",
      confidence: 0.93,
      params: { title: "Shared from J.A.R.V.I.S.", content: text },
      requiresConfirmation: false,
      spokenResponse: "Opening Android share sheet.",
      source: "local-offline",
    };
  }

  const contactSearchMatch = cleaned.match(
    /^(?:search\s+contacts?\s+(?:for\s+)?|find\s+contact\s+|look\s*up\s+contact\s+|find\s+)(.+?)(?:'s\s+(?:phone|number|contact))?$/i
  );
  if (
    contactSearchMatch &&
    /(?:contact|number|phone)/i.test(cleaned) &&
    !/battery|storage|ram|memory|wifi|wi-fi|bluetooth|settings/i.test(lower)
  ) {
    const query = contactSearchMatch[1]
      .replace(/^(?:for|contact)\s+/i, "")
      .replace(/\s+(?:in\s+contacts?|contact)$/i, "")
      .trim();
    if (query) {
      return {
        intent: "search_contacts",
        targetModule: "communication",
        confidence: 0.94,
        params: { query },
        requiresConfirmation: false,
        spokenResponse: `Searching contacts for ${query}.`,
        source: "local-offline",
      };
    }
  }

  if (/^(?:search|find|show|list)\s+(?:my\s+)?contacts(?:\s+(?:for\s+)?(.+))?$/i.test(lower)) {
    const m = cleaned.match(/^(?:search|find|show|list)\s+(?:my\s+)?contacts(?:\s+(?:for\s+)?(.+))?$/i);
    const query = (m?.[1] || "").trim();
    return {
      intent: "search_contacts",
      targetModule: "communication",
      confidence: 0.95,
      params: { query },
      requiresConfirmation: false,
      spokenResponse: query ? `Searching contacts for ${query}.` : "Checking saved contacts.",
      source: "local-offline",
    };
  }

  const openWaChatMatch = cleaned.match(
    /^(?:open|launch|start)\s+(?:a\s+)?whatsapp\s+(?:conversation|chat|messages?)\s+(?:with\s+)?(.+)$/i
  );
  if (openWaChatMatch) {
    const recipient = openWaChatMatch[1].trim();
    return {
      intent: "prepare_whatsapp",
      targetModule: "communication",
      confidence: 0.95,
      params: { channel: "whatsapp", recipient, body: "" },
      requiresConfirmation: false,
      spokenResponse: `Opening WhatsApp with ${recipient}.`,
      source: "local-offline",
    };
  }

  const msgMatch =
    cleaned.match(
      /^(?:send|write|prepare|compose|shoot|text)\s+(?:a\s+)?(?:(whatsapp|sms|text)\s+)?(?:message\s+)?(?:to\s+)?([a-z0-9\s.'+_-]+?)\s+(?:saying|that|with\s+text|:)\s+(.+)$/i
    ) ||
    cleaned.match(
      /^(?:whatsapp|sms|text)\s+([a-z0-9\s.'+_-]+?)\s+(?:saying|that|:)\s+(.+)$/i
    );

  if (msgMatch) {
    let channel = "sms";
    let recipient = "";
    let body = "";
    if (msgMatch.length === 4) {
      channel = (msgMatch[1] || (lower.includes("whatsapp") ? "whatsapp" : "sms")).toLowerCase();
      recipient = msgMatch[2].trim();
      body = msgMatch[3].trim();
    } else {
      channel = lower.includes("whatsapp") ? "whatsapp" : "sms";
      recipient = msgMatch[1].trim();
      body = msgMatch[2].trim();
    }
    return {
      intent: channel === "whatsapp" ? "prepare_whatsapp" : "send_sms",
      targetModule: "communication",
      confidence: 0.94,
      params: { channel, recipient, body },
      requiresConfirmation: true,
      confirmationCategory: "send_message",
      confirmationSummary: `Prepare ${channel.toUpperCase()} to ${recipient}: "${body}"`,
      spokenResponse: `Prepared a ${channel === "whatsapp" ? "WhatsApp" : "text"} message to ${recipient}: "${body}". Confirm to proceed.`,
      source: "local-offline",
    };
  }

  if (/^(?:send|write|prepare|compose)\s+(?:a\s+)?(message|sms|whatsapp|text)$/i.test(lower)) {
    return {
      intent: "clarify_message",
      targetModule: "communication",
      confidence: 0.9,
      params: {},
      requiresConfirmation: false,
      needsClarification: true,
      clarificationPrompt: "Who should I message, and what should I say?",
      spokenResponse: "Who should I message, and what would you like it to say?",
      source: "local-offline",
    };
  }

  const videoCallMatch = cleaned.match(/^(?:start\s+a\s+|make\s+a\s+)?video\s*call\s+(?:with\s+|to\s+)?(.+)$/i);
  if (videoCallMatch) {
    const recipient = videoCallMatch[1].trim();
    return {
      intent: "video_call",
      targetModule: "communication",
      confidence: 0.93,
      params: { recipient },
      requiresConfirmation: true,
      confirmationCategory: "make_call",
      confirmationSummary: `Start a video call with ${recipient}`,
      spokenResponse: `Confirm to start a video call with ${recipient}.`,
      source: "local-offline",
    };
  }

  const callMatch = cleaned.match(/^(?:call|dial|phone|ring)\s+(.+)$/i);
  if (callMatch && !/light|screen|battery|brightness/i.test(callMatch[1])) {
    const recipient = callMatch[1].trim();
    return {
      intent: "make_call",
      targetModule: "communication",
      confidence: 0.94,
      params: { recipient },
      requiresConfirmation: true,
      confirmationCategory: "make_call",
      confirmationSummary: `Call ${recipient}`,
      spokenResponse: `Confirm to call ${recipient}.`,
      source: "local-offline",
    };
  }

  if (/(?:read|check|show)\s+(?:my\s+)?notifications/i.test(lower)) {
    return {
      intent: "read_notifications",
      targetModule: "communication",
      confidence: 0.93,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Checking your notifications.",
      source: "local-offline",
    };
  }

  // ---------------- VISION ----------------
  if (/(look at my screen|what'?s on my screen|explain what'?s on my screen|read this page|summarize this article|explain this error|what is displayed here|help me with this setting|analyze my screen)/i.test(lower)) {
    return {
      intent: "screen_vision",
      targetModule: "vision",
      confidence: 0.96,
      params: { prompt: cleaned, mode: "screen" },
      requiresConfirmation: false,
      spokenResponse: "Starting screen vision.",
      source: "local-offline",
    };
  }

  if (/(what is this|what am i looking at|activate camera|open camera vision|identify this object|read this document|describe this image|scan this qr|scan qr|explain this device)/i.test(lower)) {
    const isQr = /qr/i.test(lower);
    return {
      intent: isQr ? "scan_qr" : "camera_vision",
      targetModule: "vision",
      confidence: 0.96,
      params: { prompt: cleaned, mode: isQr ? "qr" : "camera" },
      requiresConfirmation: false,
      spokenResponse: isQr ? "Opening QR scanner." : "Opening camera vision.",
      source: "local-offline",
    };
  }

  // ---------------- DEVICE TELEMETRY ----------------
  if (
    !isInformationalQuestion &&
    (/(?:check|what'?s|what is|show|how is|how much|tell me|get)\s+(?:my\s+|the\s+)?battery(?:\s+level|\s+percentage|\s+status|\s+left|\s+do i have|\s+info(?:rmation)?)?/i.test(lower) ||
      /^battery(?:\s+level|\s+status|\s+percentage|\s+info)?$/i.test(lower))
  ) {
    const pct = telemetry.batteryLevel;
    const charging = telemetry.isCharging;
    const reply =
      typeof pct === "number"
        ? `Your battery is currently at ${pct}%${charging ? " and charging" : ""}.`
        : "Battery percentage is unavailable in this browser. Run inside the J.A.R.V.I.S. Android APK for live battery stats.";
    return {
      intent: "check_battery",
      targetModule: "device",
      confidence: 0.98,
      params: { batteryLevel: pct ?? -1 },
      requiresConfirmation: false,
      spokenResponse: reply,
      source: "local-offline",
    };
  }

  if (/(?:enable|turn on|open|show)\s+(?:the\s+)?battery\s*saver(?:\s+settings)?/i.test(lower) || /^battery\s*saver(?:\s+settings)?$/i.test(lower)) {
    return {
      intent: "battery_saver",
      targetModule: "device",
      confidence: 0.96,
      params: { setting: "battery_saver" },
      requiresConfirmation: false,
      spokenResponse: "Opening battery saver settings.",
      source: "local-offline",
    };
  }

  if (/(?:check|what'?s|what is|show|tell me|get)\s+(?:my\s+|the\s+)?(?:storage|disk space|free space)(?:\s+info(?:rmation)?)?/i.test(lower) || /^storage(?:\s+info)?$/i.test(lower)) {
    const free = telemetry.freeStorageGb;
    const total = telemetry.totalStorageGb;
    const reply =
      typeof free === "number" && typeof total === "number"
        ? `You have ${free} gigabytes free out of ${total} gigabytes.`
        : "Storage details are unavailable in this browser.";
    return {
      intent: "check_storage",
      targetModule: "device",
      confidence: 0.96,
      params: {},
      requiresConfirmation: false,
      spokenResponse: reply,
      source: "local-offline",
    };
  }

  if (/(?:check|what'?s|what is|show|tell me|get)\s+(?:my\s+|the\s+)?(?:available\s+)?(?:memory|ram)(?:\s+info(?:rmation)?)?/i.test(lower)) {
    const availMb = telemetry.availRamMb;
    const totalGb = telemetry.totalRamGb;
    const reply =
      typeof availMb === "number"
        ? `${availMb} megabytes of RAM free out of ${totalGb ?? "your"} gigabytes.`
        : typeof totalGb === "number"
          ? `Your device has ${totalGb} gigabytes of RAM. Live free megabytes require the Android APK.`
          : "RAM telemetry is unavailable in this browser.";
    return {
      intent: "check_memory",
      targetModule: "device",
      confidence: 0.96,
      params: {},
      requiresConfirmation: false,
      spokenResponse: reply,
      source: "local-offline",
    };
  }

  if (/(?:check|what'?s|what is|show|tell me|get)\s+(?:my\s+|the\s+)?(?:network|wi-?fi|internet|connection)(?:\s+status|\s+info(?:rmation)?)?/i.test(lower) || /^network(?:\s+info|\s+status)?$/i.test(lower)) {
    const reply =
      telemetry.online === false
        ? "You are currently offline."
        : `Connected${telemetry.networkType ? ` via ${telemetry.networkType}` : ""}${telemetry.downlinkMbps ? ` at ${telemetry.downlinkMbps} megabits per second` : ""}.`;
    return {
      intent: "check_network",
      targetModule: "device",
      confidence: 0.96,
      params: {},
      requiresConfirmation: false,
      spokenResponse: reply,
      source: "local-offline",
    };
  }

  if (/(?:check|show|get|what is)\s+(?:my\s+|the\s+)?device\s+(?:info|information|model|specs)|^device\s+info$/i.test(lower)) {
    return {
      intent: "check_device_info",
      targetModule: "device",
      confidence: 0.96,
      params: {},
      requiresConfirmation: false,
      spokenResponse: "Reading device hardware and Android status.",
      source: "local-offline",
    };
  }

  // ---------------- FILES & DOCUMENTS ----------------
  if (/^(?:open|pick|choose|select|browse)\s+(?:a\s+|an\s+)?(?:file|document|pdf)$/i.test(lower)) {
    return {
      intent: "open_file_picker",
      targetModule: "files",
      confidence: 0.96,
      params: { mimeType: "*/*" },
      requiresConfirmation: false,
      spokenResponse: "Opening file picker.",
      source: "local-offline",
    };
  }

  if (/^(?:show|list|find)\s+(?:my\s+)?(?:recent\s+|accessible\s+)?(?:files|documents)(?:\s+(?:named|matching|for)\s+(.+))?$/i.test(lower)) {
    const m = cleaned.match(/^(?:show|list|find)\s+(?:my\s+)?(?:recent\s+|accessible\s+)?(?:files|documents)(?:\s+(?:named|matching|for)\s+(.+))?$/i);
    const query = (m?.[1] || "").trim();
    return {
      intent: "list_files",
      targetModule: "files",
      confidence: 0.95,
      params: { query },
      requiresConfirmation: false,
      spokenResponse: query ? `Searching accessible files for ${query}.` : "Checking accessible files.",
      source: "local-offline",
    };
  }

  // ---------------- DND & SYSTEM SETTINGS ----------------
  if (/(enable|turn on|disable|turn off)\s+(do not disturb|dnd)/i.test(lower)) {
    const enable = /(enable|turn on)/i.test(lower);
    return {
      intent: "dnd_mode",
      targetModule: "device",
      confidence: 0.95,
      params: { enabled: enable },
      requiresConfirmation: false,
      spokenResponse: enable ? "Do Not Disturb enabled." : "Do Not Disturb disabled.",
      source: "local-offline",
    };
  }

  const settingsMatch = !isInformationalQuestion
    ? lower.match(
        /^(?:open|show|go to|take me to)?\s*(?:the\s+|my\s+)?(?:android\s+|phone\s+|device\s+)?(bluetooth|wi-?fi|battery\s*saver|battery|notifications?|display|sound)?\s*settings$/i
      )
    : null;
  if (settingsMatch) {
    const rawSection = (settingsMatch[1] || "settings").toLowerCase().replace(/\s+/g, "_");
    const setting =
      rawSection === "wi-fi"
        ? "wifi"
        : rawSection === "notification" || rawSection === "notifications"
          ? "notifications"
          : rawSection;
    return {
      intent: "open_device_settings",
      targetModule: "device",
      confidence: 0.97,
      params: { setting },
      requiresConfirmation: false,
      spokenResponse:
        setting === "settings" ? "Opening Settings." : `Opening ${setting.replace("_", " ")} settings.`,
      source: "local-offline",
    };
  }

  if (/^(?:turn on|enable|toggle|turn off|disable)\s+(bluetooth|wi-?fi)$/i.test(lower)) {
    const setting = /bluetooth/i.test(lower) ? "bluetooth" : "wifi";
    return {
      intent: "open_device_settings",
      targetModule: "device",
      confidence: 0.94,
      params: { setting },
      requiresConfirmation: false,
      spokenResponse: `Android requires opening ${setting} settings directly.`,
      source: "local-offline",
    };
  }

  // ---------------- EXPLICIT PLAY STORE SEARCH ONLY ----------------
  const playStoreMatch = cleaned.match(
    /^(?:install|download|find\s+.+?\s+on\s+play\s+store|search\s+play\s+store\s+for)\s+(.+)$/i
  );
  if (playStoreMatch) {
    const query = playStoreMatch[1].replace(/\s+on\s+play\s+store$/i, "").trim();
    return {
      intent: "open_play_store",
      targetModule: "apps",
      confidence: 0.95,
      params: { query },
      requiresConfirmation: true,
      confirmationCategory: "companion_action",
      confirmationSummary: `Search Google Play Store for "${query}"`,
      spokenResponse: `Confirm if you'd like me to open Google Play Store for ${query}.`,
      source: "local-offline",
    };
  }

  // ---------------- GAMING ----------------
  const optGame = cleaned.match(/^(?:optimize|boost)\s+([a-z0-9\s._-]+)$/i);
  if (optGame) {
    const game = optGame[1].trim();
    return {
      intent: "optimize_game",
      targetModule: "gaming",
      confidence: 0.95,
      params: { game },
      requiresConfirmation: false,
      spokenResponse: `Applying optimization profile for ${game}.`,
      source: "local-offline",
    };
  }

  if (/(start gaming mode|enable gaming mode|gaming report|phone temperature|check temperature|why am i experiencing lag)/i.test(lower)) {
    return {
      intent: "gaming_diagnostics",
      targetModule: "gaming",
      confidence: 0.94,
      params: { query: cleaned },
      requiresConfirmation: false,
      spokenResponse: "Checking gaming diagnostics.",
      source: "local-offline",
    };
  }

  // ---------------- SMART HOME ----------------
  const lightMatch = cleaned.match(
    /^(?:turn|switch)\s+(on|off)\s+(?:the\s+)?(.+?)(?:\s+lights?)?$/i
  );
  if (
    lightMatch &&
    !/^(?:the\s+|my\s+)?(?:flashlight|torch|light|phone|device|screen|auto\s*brightness|automatic\s*brightness|adaptive\s*brightness)$/i.test(
      lightMatch[2].trim()
    )
  ) {
    const targetState = lightMatch[1].toLowerCase();
    const deviceQuery = lightMatch[2].trim();
    return {
      intent: "smart_home_toggle",
      targetModule: "smarthome",
      confidence: 0.92,
      params: { deviceQuery, state: targetState },
      requiresConfirmation: false,
      spokenResponse: `Turning ${targetState} ${deviceQuery}.`,
      source: "local-offline",
    };
  }

  // ---------------- WEBSITE OPENING ----------------
  const websiteMatch = cleaned.match(
    /^(?:open|visit|go to|load)\s+(?:website\s+)?((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?)$/i
  );
  if (websiteMatch) {
    let url = websiteMatch[1].trim();
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    return {
      intent: "open_website",
      targetModule: "apps",
      confidence: 0.97,
      params: { url },
      requiresConfirmation: false,
      spokenResponse: `Opening ${websiteMatch[1].trim()}.`,
      source: "local-offline",
    };
  }

  // ---------------- NATURAL APP LAUNCHING ("open X", "I want to use X", "take me to X") ----------------
  const openMatch = !isInformationalQuestion
    ? cleaned.match(/^(?:open(?:\s+up)?|launch|start|run|fire\s+up|switch\s+to|pull\s+up|bring\s+up|take\s+me\s+to|go\s+to)\s+([a-z0-9\s._+-]+)$/i) ||
      cleaned.match(/^(?:i\s+want\s+to\s+(?:use|open)|i'?d\s+like\s+to\s+(?:use|open)|let'?s\s+open)\s+([a-z0-9\s._+-]+)$/i)
    : null;

  if (openMatch) {
    const rawApp = normalizeAppQuery(openMatch[1]);
    if (
      rawApp &&
      !/^(?:a\s+new|something|everything|sleep|bed|home|work|school)$/i.test(rawApp)
    ) {
      const displayApp = formatAppDisplayName(rawApp);
      if (/^settings$/i.test(rawApp)) {
        return {
          intent: "open_device_settings",
          targetModule: "device",
          confidence: 0.98,
          params: { setting: "settings" },
          requiresConfirmation: false,
          spokenResponse: "Opening Settings.",
          source: "local-offline",
        };
      }
      return {
        intent: "open_app",
        targetModule: "apps",
        confidence: 0.97,
        params: { appName: displayApp },
        requiresConfirmation: false,
        spokenResponse: `Opening ${displayApp}.`,
        source: "local-offline",
      };
    }
  }

  // ---------------- PRODUCTIVITY: TIME, DATE, MATH, REMINDERS, ALARMS, NOTES ----------------
  if (/(?:what time is it|what is the time|current time|tell me (?:the )?(?:current )?time|what'?s the time|what is the date|what'?s the date|today'?s date|date and time)/i.test(lower)) {
    const now = new Date();
    const wantsDate = /date/i.test(lower);
    const formatted = wantsDate
      ? now.toLocaleString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : now.toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
        });
    return {
      intent: "get_datetime",
      targetModule: "productivity",
      confidence: 0.98,
      params: { formatted },
      requiresConfirmation: false,
      spokenResponse: `It's ${formatted}.`,
      source: "local-offline",
    };
  }

  const calcMatch = cleaned.match(
    /^(?:calculate|compute|what is|evaluate)\s+([0-9+\-*/().%\s]+|.+?(?:plus|minus|times|multiplied by|divided by).+)$/i
  );
  if (calcMatch) {
    const val = evaluateMathExpression(calcMatch[1]);
    if (val !== null) {
      return {
        intent: "calculate",
        targetModule: "productivity",
        confidence: 0.97,
        params: { expression: calcMatch[1].trim(), result: val },
        requiresConfirmation: false,
        spokenResponse: `That's ${val}.`,
        source: "local-offline",
      };
    }
  }

  const remindMatch = cleaned.match(/^(?:remind me to|create a reminder to|set a reminder to|add task)\s+(.+)$/i);
  if (remindMatch) {
    return {
      intent: "create_reminder",
      targetModule: "productivity",
      confidence: 0.94,
      params: { title: remindMatch[1].trim(), type: "reminder" },
      requiresConfirmation: false,
      spokenResponse: `Saved reminder: ${remindMatch[1].trim()}.`,
      source: "local-offline",
    };
  }

  const calendarMatch = cleaned.match(
    /^(?:add|create|schedule)\s+(?:a\s+)?calendar\s+event\s+(?:called\s+|titled\s+|for\s+)?(.+)$/i
  );
  if (calendarMatch) {
    const title = calendarMatch[1].trim();
    return {
      intent: "create_calendar_event",
      targetModule: "productivity",
      confidence: 0.94,
      params: { title },
      requiresConfirmation: false,
      spokenResponse: `Opening calendar to add "${title}".`,
      source: "local-offline",
    };
  }

  const alarmMatch = cleaned.match(/^(?:set an alarm for|wake me up at|alarm for)\s+(.+)$/i);
  if (alarmMatch) {
    const timeText = alarmMatch[1].trim();
    return {
      intent: "set_alarm",
      targetModule: "productivity",
      confidence: 0.95,
      params: { title: `Alarm: ${timeText}`, dueAt: timeText, type: "alarm" },
      requiresConfirmation: true,
      confirmationCategory: "companion_action",
      confirmationSummary: `Set an Android alarm for ${timeText}`,
      spokenResponse: `Confirm to set an alarm for ${timeText}.`,
      source: "local-offline",
    };
  }

  const noteMatch = cleaned.match(/^(?:create a note|take a note|note that|remember that)\s+(.+)$/i);
  if (noteMatch) {
    const isMemory = /^remember/i.test(cleaned);
    return {
      intent: isMemory ? "save_memory" : "create_note",
      targetModule: isMemory ? "memory" : "productivity",
      confidence: 0.93,
      params: { content: noteMatch[1].trim() },
      requiresConfirmation: false,
      spokenResponse: isMemory
        ? `Got it, I'll remember that: ${noteMatch[1].trim()}.`
        : `Note saved: ${noteMatch[1].trim()}.`,
      source: "local-offline",
    };
  }

  return null;
}
