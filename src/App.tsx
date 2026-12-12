import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  Mic,
  MicOff,
  Monitor,
  Radio,
  Send,
  Settings,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { JarvisVisualizer } from "./components/JarvisVisualizer";
import { ConfirmationModal } from "./components/ConfirmationModal";
import { InlineVisionPanel, type InlineVisionMode } from "./components/InlineVisionPanel";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { useJarvisVoice } from "./hooks/useJarvisVoice";
import { collectDeviceTelemetry } from "./services/deviceBridge";
import { routeAndExecuteCommand } from "./services/commandRouter";
import { executeDevicePlanSteps } from "./modules/AndroidActionEngine";
import { postLocalNotification } from "./modules/NotificationManager";
import { parseLocalIntent } from "../intelligence/intent-engine";
import type {
  AssistantSettings,
  AssistantState,
  CommandExecutionResult,
  ContactItem,
  ConversationMessage,
  DeviceTelemetry,
  MemoryItem,
  ParsedIntentClient,
  PendingConfirmation,
  SmartDevice,
} from "./types/jarvis";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

const DEFAULT_SETTINGS: AssistantSettings = {
  voiceSpeed: "1.0",
  voicePitch: "0.92",
  voiceAutoSpeak: "true",
  wakeWordEnabled: "true",
  continuousMode: "false",
  ttsEngine: "auto",
  offlinePriority: "false",
  deviceMode: "master",
  confirmMessages: "true",
  confirmCalls: "true",
  confirmPower: "true",
  confirmCompanion: "true",
  confirmSmartHome: "false",
  proactiveBriefing: "true",
};

export default function App() {
  const [assistantState, setAssistantState] = useState<AssistantState>("idle");
  const [isProcessing, setIsProcessing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AssistantSettings>(DEFAULT_SETTINGS);
  const [telemetry, setTelemetry] = useState<DeviceTelemetry>({
    isNativeAndroid: false,
    platform: "Web",
    online: true,
    batteryLevel: null,
    isCharging: null,
    temperatureC: null,
    availRamMb: null,
    totalRamGb: null,
    freeStorageGb: null,
    totalStorageGb: null,
    networkType: "online",
    downlinkMbps: null,
    rttMs: null,
    flashlightSupported: false,
    flashlightOn: false,
  });

  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [smartDevices, setSmartDevices] = useState<SmartDevice[]>([]);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [inlineVision, setInlineVision] = useState<{
    mode: InlineVisionMode;
    prompt: string;
  } | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const voiceRef = useRef<ReturnType<typeof useJarvisVoice> | null>(null);
  const telemetryRef = useRef<DeviceTelemetry>(telemetry);
  const lowBatteryAlertedRef = useRef(false);
  const aiAbortRef = useRef<AbortController | null>(null);
  const activeTurnIdRef = useRef(0);
  telemetryRef.current = telemetry;

  const refreshTelemetry = useCallback(async () => {
    const t = await collectDeviceTelemetry();
    telemetryRef.current = t;
    setTelemetry(t);
    return t;
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [convRes, contactRes, memRes, devRes, setRes] = await Promise.all([
        fetch("/api/conversations"),
        fetch("/api/contacts"),
        fetch("/api/memories"),
        fetch("/api/smarthome/devices"),
        fetch("/api/settings"),
      ]);
      if (convRes.ok) setMessages((await convRes.json()) as ConversationMessage[]);
      if (contactRes.ok) setContacts((await contactRes.json()) as ContactItem[]);
      if (memRes.ok) setMemories((await memRes.json()) as MemoryItem[]);
      if (devRes.ok) setSmartDevices((await devRes.json()) as SmartDevice[]);
      if (setRes.ok) {
        const s = (await setRes.json()) as Partial<AssistantSettings>;
        setSettings((prev) => ({ ...prev, ...s }));
      }
    } catch {
      // Retain local state when offline
    }
  }, []);

  useEffect(() => {
    void refreshData();
    void refreshTelemetry();
    const timer = window.setInterval(() => void refreshTelemetry(), 15000);
    const onOnline = () => void refreshTelemetry();
    const onInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOnline);
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOnline);
      window.removeEventListener("beforeinstallprompt", onInstall);
    };
  }, [refreshData, refreshTelemetry]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, inlineVision]);

  useEffect(() => {
    if (settings.proactiveBriefing === "false") return;
    if (telemetry.batteryLevel === null) return;
    if (telemetry.batteryLevel <= 20 && telemetry.isCharging === false) {
      if (!lowBatteryAlertedRef.current) {
        lowBatteryAlertedRef.current = true;
        void postLocalNotification(
          "J.A.R.V.I.S. Battery Alert",
          `Battery is at ${telemetry.batteryLevel}%. Connect power or enable battery saver when ready.`
        );
      }
    } else if (telemetry.batteryLevel > 25 || telemetry.isCharging === true) {
      lowBatteryAlertedRef.current = false;
    }
  }, [settings.proactiveBriefing, telemetry.batteryLevel, telemetry.isCharging]);

  const updateSettings = useCallback(async (patch: Partial<AssistantSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  }, []);

  const speakIfEnabled = useCallback(
    async (text: string, forceSpeak = false) => {
      if (!text.trim()) return;
      if (forceSpeak || settings.voiceAutoSpeak === "true") {
        await voiceRef.current?.speak(text);
      }
    },
    [settings.voiceAutoSpeak]
  );

  const executeDeviceAction = useCallback(
    async (parsed: ParsedIntentClient): Promise<CommandExecutionResult> => {
      return routeAndExecuteCommand(parsed, {
        settings,
        contacts,
        onStopSpeaking: () => voiceRef.current?.stopSpeaking(),
        onRefreshTelemetry: refreshTelemetry,
        onUpdateSettings: updateSettings,
        onOpenVision: setInlineVision,
      });
    },
    [contacts, refreshTelemetry, settings, updateSettings]
  );

  const handleAssistantTurn = useCallback(
    async (text: string, fromVoice = false): Promise<CommandExecutionResult | null> => {
      const clean = text.trim();
      if (!clean) return null;

      // Cancel any prior in-flight AI request, interrupt ongoing speech, and unlock audio immediately
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
      }
      const turnId = ++activeTurnIdRef.current;
      voiceRef.current?.stopSpeaking();
      voiceRef.current?.unlockAudio();

      try {
        // PATH 1: FAST ACTION ENGINE (<5ms local execution without server/Gemini wait)
        let localParsed = parseLocalIntent(clean, telemetryRef.current);

        if (
          localParsed &&
          ["check_battery", "check_storage", "check_memory", "check_network", "check_device_info"].includes(
            localParsed.intent
          )
        ) {
          const freshTel = await refreshTelemetry();
          localParsed = parseLocalIntent(clean, freshTel);
        }

        if (localParsed) {
          if (
            localParsed.confirmationCategory === "send_message" &&
            settings.confirmMessages === "false"
          ) {
            localParsed.requiresConfirmation = false;
          } else if (
            localParsed.confirmationCategory === "make_call" &&
            settings.confirmCalls === "false"
          ) {
            localParsed.requiresConfirmation = false;
          } else if (
            localParsed.confirmationCategory === "power_action" &&
            settings.confirmPower === "false"
          ) {
            localParsed.requiresConfirmation = false;
          } else if (
            localParsed.confirmationCategory === "companion_action" &&
            settings.confirmCompanion === "false"
          ) {
            localParsed.requiresConfirmation = false;
          }

          const requiresDbLookup =
            localParsed.intent === "smart_home_toggle" ||
            localParsed.intent === "optimize_game" ||
            localParsed.intent === "gaming_diagnostics";

          if (!localParsed.requiresConfirmation && !requiresDbLookup) {
            const tempUserId = Date.now();
            const tempBotId = tempUserId + 1;
            const nowIso = new Date().toISOString();

            const execResult = await executeDeviceAction(localParsed as ParsedIntentClient);
            const finalText = execResult.message || localParsed.spokenResponse;

            setMessages((prev) => [
              ...prev,
              {
                id: tempUserId,
                role: "user",
                content: clean,
                mode: "local-fast",
                created_at: nowIso,
              },
              {
                id: tempBotId,
                role: "assistant",
                content: finalText,
                intent: localParsed.intent,
                mode: "local-fast",
                created_at: nowIso,
              },
            ]);

            setIsProcessing(false);
            if (localParsed.intent === "cancel_action") {
              voiceRef.current?.stopSpeaking();
              setAssistantState("idle");
            } else {
              const willSpeak = fromVoice || settings.voiceAutoSpeak === "true";
              if (willSpeak) {
                void speakIfEnabled(finalText, fromVoice);
              } else {
                setAssistantState(execResult.ok ? "idle" : "error");
              }
            }

            // Async background persistence to SQLite without blocking action speed
            void fetch("/api/commands/log-fast", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                rawText: clean,
                parsed: localParsed,
                resultStatus: execResult.status,
                finalText,
              }),
            })
              .then(async (r) => {
                if (r.ok && localParsed?.intent === "save_memory") {
                  const mRes = await fetch("/api/memories");
                  if (mRes.ok) setMemories((await mRes.json()) as MemoryItem[]);
                }
              })
              .catch(() => undefined);

            return execResult;
          }
        }

        // PATH 2: STREAMING AI INTELLIGENCE / CONFIRMATION / DB ENGINE
        setIsProcessing(true);
        setAssistantState("processing");

        const controller = new AbortController();
        aiAbortRef.current = controller;

        const optUserId = Date.now();
        const streamBotId = optUserId + 1;
        let streamBubbleInserted = false;
        const nowIso = new Date().toISOString();

        setMessages((prev) => [
          ...prev,
          {
            id: optUserId,
            role: "user",
            content: clean,
            mode: "cloud",
            created_at: nowIso,
          },
        ]);

        const liveTel = telemetryRef.current;
        void refreshTelemetry();

        const resp = await fetch("/api/ai/command/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            text: clean,
            offlineOnly: settings.offlinePriority === "true" || !liveTel.online,
            context: liveTel,
          }),
        });

        if (turnId !== activeTurnIdRef.current) {
          return { ok: false, status: "failed", message: "Cancelled." };
        }

        if (!resp.ok) {
          let errText = `Assistant request failed (HTTP ${resp.status}).`;
          try {
            const errJson = (await resp.json()) as { error?: string };
            if (errJson.error) errText = errJson.error;
          } catch {
            // Non-JSON error response
          }
          throw new Error(errText);
        }

        type StreamDonePayload = {
          commandId?: number;
          messageId?: number;
          parsed?: ParsedIntentClient;
          error?: string;
        };

        let doneData: StreamDonePayload = {};
        let streamedText = "";

        if (resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          const upsertStreamBubble = (textContent: string) => {
            if (!textContent) return;
            if (!streamBubbleInserted) {
              streamBubbleInserted = true;
              setMessages((prev) => [
                ...prev,
                {
                  id: streamBotId,
                  role: "assistant",
                  content: textContent,
                  intent: "general_conversation",
                  mode: "gemini-cloud",
                  created_at: new Date().toISOString(),
                },
              ]);
            } else {
              setMessages((prev) =>
                prev.map((m) => (m.id === streamBotId ? { ...m, content: textContent } : m))
              );
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (turnId !== activeTurnIdRef.current) {
              void reader.cancel().catch(() => undefined);
              return { ok: false, status: "failed", message: "Cancelled." };
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmedLine = line.trim();
              if (!trimmedLine) continue;
              let event: {
                type?: string;
                text?: string;
                error?: string;
                commandId?: number;
                messageId?: number;
                parsed?: ParsedIntentClient;
              };
              try {
                event = JSON.parse(trimmedLine) as typeof event;
              } catch {
                continue;
              }

              if (event.type === "ack" && event.text && !streamedText) {
                upsertStreamBubble(event.text);
              } else if (event.type === "delta" && event.text) {
                streamedText += event.text;
                upsertStreamBubble(streamedText);
              } else if (event.type === "error") {
                throw new Error(event.error || "Assistant streaming failed.");
              } else if (event.type === "done") {
                doneData = {
                  commandId: event.commandId,
                  messageId: event.messageId,
                  parsed: event.parsed,
                };
              }
            }
          }

          if (buffer.trim()) {
            try {
              const tail = JSON.parse(buffer.trim()) as {
                type?: string;
                error?: string;
                commandId?: number;
                messageId?: number;
                parsed?: ParsedIntentClient;
              };
              if (tail.type === "error") {
                throw new Error(tail.error || "Assistant streaming failed.");
              }
              if (tail.type === "done") {
                doneData = {
                  commandId: tail.commandId,
                  messageId: tail.messageId,
                  parsed: tail.parsed,
                };
              }
            } catch (tailErr) {
              if (tailErr instanceof Error && tailErr.message !== "Unexpected end of JSON input") {
                throw tailErr;
              }
            }
          }
        } else {
          doneData = (await resp.json()) as StreamDonePayload;
        }

        if (turnId !== activeTurnIdRef.current) {
          return { ok: false, status: "failed", message: "Cancelled." };
        }
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null;
        }

        if (!doneData.parsed) {
          throw new Error(doneData.error || "Assistant response was incomplete.");
        }

        const parsed = doneData.parsed;

        if (parsed.requiresConfirmation && doneData.commandId) {
          if (streamBubbleInserted) {
            setMessages((prev) => prev.filter((m) => m.id !== streamBotId));
          }
          void refreshData();
          setPendingConfirmation({
            commandId: doneData.commandId,
            rawCommand: clean,
            parsed,
          });
          setIsProcessing(false);
          setAssistantState("idle");
          void speakIfEnabled(parsed.spokenResponse, fromVoice);
          return {
            ok: true,
            status: "pending_confirmation",
            message: parsed.spokenResponse,
          };
        }

        // Route through Central Command Router to obtain REAL Android/hardware outcome
        let execResult: CommandExecutionResult;
        let finalText: string;
        let spokenText: string;

        if (
          parsed.intent === "task_plan" &&
          Array.isArray(parsed.deviceSteps) &&
          parsed.deviceSteps.length > 0
        ) {
          const planExec = await executeDevicePlanSteps(parsed.deviceSteps, {
            settings,
            contacts,
            onStopSpeaking: () => voiceRef.current?.stopSpeaking(),
            onRefreshTelemetry: refreshTelemetry,
            onUpdateSettings: updateSettings,
            onOpenVision: setInlineVision,
          });
          const status: CommandExecutionResult["status"] =
            planExec.completedCount === 0 && planExec.failedCount > 0 ? "failed" : "executed";
          finalText = `${parsed.spokenResponse}\n\nDevice Steps:\n${planExec.reportLines.join("\n")}`;
          spokenText =
            planExec.failedCount > 0 && planExec.completedCount === 0
              ? `${parsed.spokenResponse} Some device steps require Android permissions or the APK.`
              : parsed.spokenResponse;
          execResult = {
            ok: status === "executed",
            status,
            resultStatus: status === "executed" ? "success" : "failed",
            message: finalText,
          };
        } else {
          execResult = await executeDeviceAction(parsed);
          finalText = execResult.message || parsed.spokenResponse;
          spokenText = finalText;
        }

        if (turnId !== activeTurnIdRef.current) {
          return { ok: false, status: "failed", message: "Cancelled." };
        }

        setMessages((prev) => {
          const nextMsg: ConversationMessage = {
            id: doneData.messageId || streamBotId,
            role: "assistant",
            content: finalText,
            intent: parsed.intent,
            mode: parsed.source,
            created_at: new Date().toISOString(),
          };
          if (streamBubbleInserted) {
            return prev.map((m) => (m.id === streamBotId ? nextMsg : m));
          }
          return [...prev, nextMsg];
        });

        setIsProcessing(false);
        const willSpeak = fromVoice || settings.voiceAutoSpeak === "true";
        if (willSpeak) {
          void speakIfEnabled(spokenText, fromVoice);
        } else {
          setAssistantState(execResult.ok ? "idle" : "error");
        }

        if (doneData.commandId) {
          void fetch(`/api/commands/${doneData.commandId}/result`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: execResult.status,
              message: finalText,
              messageId: doneData.messageId,
            }),
          })
            .then(() => refreshData())
            .catch(() => undefined);
        } else {
          void refreshData();
        }

        return execResult;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          setIsProcessing(false);
          if (turnId === activeTurnIdRef.current) {
            setAssistantState("idle");
          }
          return { ok: false, status: "failed", message: "Cancelled." };
        }
        const errMsg = err instanceof Error ? err.message : "An error occurred.";
        setIsProcessing(false);
        setAssistantState("error");
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now() + 2,
            role: "assistant",
            content: errMsg,
            intent: "error",
            mode: "system",
            created_at: new Date().toISOString(),
          },
        ]);
        void fetch("/api/conversations/append", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: "assistant",
            content: errMsg,
            intent: "error",
            mode: "system",
          }),
        })
          .then(() => refreshData())
          .catch(() => undefined);
        void speakIfEnabled(errMsg, fromVoice);
        return { ok: false, status: "failed", resultStatus: "failed", message: errMsg };
      }
    },
    [
      contacts,
      executeDeviceAction,
      refreshData,
      refreshTelemetry,
      settings,
      speakIfEnabled,
      updateSettings,
    ]
  );

  const voice = useJarvisVoice({
    settings,
    onCommandDetected: async (transcript) => {
      await handleAssistantTurn(transcript, true);
    },
    onStateChange: setAssistantState,
  });
  voiceRef.current = voice;

  const handleConfirm = async () => {
    if (!pendingConfirmation) return;
    const { commandId, parsed } = pendingConfirmation;
    setPendingConfirmation(null);

    const execResult = await executeDeviceAction(parsed);
    const outcome = execResult.message;

    await fetch("/api/ai/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commandId, approved: true }),
    });
    await fetch(`/api/commands/${commandId}/result`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: execResult.status }),
    }).catch(() => undefined);

    await fetch("/api/conversations/append", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "assistant",
        content: outcome,
        intent: parsed.intent,
        mode: "system",
      }),
    });
    await refreshData();
    await speakIfEnabled(outcome, true);
  };

  const handleCancel = async () => {
    if (!pendingConfirmation) return;
    const { commandId } = pendingConfirmation;
    setPendingConfirmation(null);
    await fetch("/api/ai/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commandId, approved: false }),
    });
    await refreshData();
    await speakIfEnabled("Cancelled.", true);
  };

  const handleSendForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isProcessing) return;
    const txt = chatInput.trim();
    setChatInput("");
    await handleAssistantTurn(txt, false);
  };

  const handleVisionResult = async (
    userPrompt: string,
    analysis: string,
    imagePreview?: string
  ) => {
    await fetch("/api/conversations/append", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "user",
        content: userPrompt,
        intent: "vision",
        mode: "vision",
      }),
    });
    await fetch("/api/conversations/append", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "assistant",
        content: analysis,
        intent: "vision",
        mode: "gemini-cloud",
      }),
    });
    await refreshData();
    if (imagePreview) {
      setMessages((prev) => {
        const copy = [...prev];
        for (let i = copy.length - 1; i >= 0; i--) {
          if (copy[i].role === "user") {
            copy[i] = { ...copy[i], imagePreview };
            break;
          }
        }
        return copy;
      });
    }
    await speakIfEnabled(analysis, true);
  };

  const handleVisionError = async (errMsg: string) => {
    setInlineVision(null);
    setAssistantState("error");
    await fetch("/api/conversations/append", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "assistant",
        content: errMsg,
        intent: "vision_error",
        mode: "system",
      }),
    });
    await refreshData();
    await speakIfEnabled(errMsg, true);
  };

  const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const statusText = voice.micActive
    ? voice.wakeWordArmed
      ? 'Listening for "Hey JARVIS"'
      : "Microphone Listening"
    : voice.isSpeaking
      ? "Speaking"
      : isProcessing
        ? "Thinking"
        : inlineVision
          ? "Vision Active"
          : assistantState === "error"
            ? "Attention Needed"
            : "Ready";

  return (
    <div className="min-h-screen bg-[#040814] text-slate-100 flex flex-col">
      {/* Subtle Ambient Blue/Cyan/Violet Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(34,211,238,0.10),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(129,140,248,0.09),transparent_50%)]"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-20 h-14 px-4 sm:px-6 border-b border-cyan-500/15 bg-[#050b1c]/80 backdrop-blur-md flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-base sm:text-lg font-bold tracking-[0.22em] text-white whitespace-nowrap shrink-0">
            J.A.R.V.I.S.
          </span>
          <span className="text-xs font-mono text-cyan-300/80 truncate">
            · {statusText}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              voice.unlockAudio();
              const next = settings.voiceAutoSpeak === "true" ? "false" : "true";
              if (next === "false") voice.stopSpeaking();
              void updateSettings({ voiceAutoSpeak: next });
            }}
            aria-label={settings.voiceAutoSpeak === "true" ? "Mute voice output" : "Enable voice output"}
            className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              settings.voiceAutoSpeak === "true"
                ? "bg-cyan-500/15 border-cyan-400/35 text-cyan-200"
                : "border-slate-700 text-slate-400 hover:text-white"
            }`}
          >
            {settings.voiceAutoSpeak === "true" ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {settings.voiceAutoSpeak === "true" ? "Voice On" : "Muted"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (voice.wakeWordArmed) voice.stopListening();
              else void voice.startListening("wakeword");
            }}
            className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              voice.wakeWordArmed
                ? "bg-indigo-500/25 border-indigo-400/50 text-indigo-200"
                : "border-slate-700 text-slate-300 hover:text-white"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {voice.wakeWordArmed ? '"Hey JARVIS" On' : "Wake Word"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open Settings"
            className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:border-cyan-500/40 flex items-center justify-center shrink-0"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* ONE Unified Assistant Workspace */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-0">
        {/* Left: Visualizer, Mic Indicator, One Assistant Response Area & Mic Button */}
        <section className="lg:col-span-5 rounded-2xl bg-[#081024]/75 backdrop-blur-md border border-cyan-500/20 p-5 flex flex-col items-center justify-between gap-4">
          <div className="w-full flex items-center justify-between text-xs font-mono text-slate-400">
            <span>
              {telemetry.batteryLevel !== null ? `Battery ${telemetry.batteryLevel}%` : telemetry.platform}
            </span>
            <span>{telemetry.online ? "Hybrid AI" : "Offline Engine"}</span>
          </div>

          <JarvisVisualizer
            state={inlineVision ? "vision" : assistantState}
            audioLevel={voice.audioLevel}
            frequencyData={voice.frequencyData}
            onToggleVoice={() => {
              if (voice.micActive) voice.stopListening();
              else void voice.startListening("direct");
            }}
            size="hero"
          />

          {/* Clear Microphone & Assistant Response Area */}
          <div className="w-full space-y-3 text-center">
            {(voice.micActive || voice.interimTranscript) && (
              <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/30 px-3.5 py-2 text-xs text-cyan-200">
                {voice.interimTranscript
                  ? `“${voice.interimTranscript}”`
                  : voice.wakeWordArmed
                    ? 'Microphone active · Say "Hey JARVIS..."'
                    : "Microphone listening… speak now"}
              </div>
            )}

            {voice.voiceError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 px-3.5 py-2 text-xs text-rose-200">
                {voice.voiceError}
              </div>
            )}

            <div className="rounded-xl bg-[#040917]/90 border border-slate-800 px-4 py-3.5 text-left min-h-[76px] flex flex-col justify-between gap-2">
              <p className="text-sm text-slate-100 leading-relaxed line-clamp-4">
                {latestAssistant
                  ? latestAssistant.content
                  : 'All systems operational. Tap Speak or type a command such as "Check my battery" or "Look at my screen".'}
              </p>

              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 pt-1 border-t border-slate-800/80">
                <span>{voice.ttsStatus}</span>
                {latestAssistant && !voice.isSpeaking && (
                  <button
                    type="button"
                    onClick={() => {
                      voice.unlockAudio();
                      void voice.speak(latestAssistant.content);
                    }}
                    className="text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                  >
                    <Volume2 className="h-3 w-3" />
                    Replay
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Primary Microphone Button + Stop Speaking Button */}
          <div className="w-full flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (voice.micActive) voice.stopListening();
                else void voice.startListening("direct");
              }}
              className={`flex-1 min-h-[48px] px-5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                voice.micActive
                  ? "bg-rose-500/25 border border-rose-400/50 text-rose-100 hover:bg-rose-500/35"
                  : "bg-cyan-500 hover:bg-cyan-400 text-slate-950"
              }`}
            >
              {voice.micActive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {voice.micActive ? "Stop Mic" : "Speak to J.A.R.V.I.S."}
            </button>

            {voice.isSpeaking && (
              <button
                type="button"
                onClick={voice.stopSpeaking}
                className="min-h-[48px] px-4 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 text-sm font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Speaking
              </button>
            )}
          </div>
        </section>

        {/* Right: Unified Conversation History, Inline Vision, and Single Chat Input */}
        <section className="lg:col-span-7 rounded-2xl bg-[#081024]/75 backdrop-blur-md border border-cyan-500/20 flex flex-col min-h-[460px] lg:h-[calc(100vh-6.5rem)] overflow-hidden">
          {/* Scrollable Conversation History */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
            {messages.length === 0 && !inlineVision && (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8 space-y-3">
                <p className="font-display text-base text-slate-200">
                  One unified conversation for voice, device control, and vision.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    "Check my battery",
                    "Open Minecraft",
                    "Look at my screen",
                    "What is this?",
                    "Remind me to charge my headset",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void handleAssistantTurn(sample, false)}
                      className="px-3 py-1.5 rounded-lg bg-[#050b1c] border border-slate-800 hover:border-cyan-500/40 text-xs text-slate-300 transition-colors"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-cyan-500/20 border border-cyan-400/35 text-cyan-50"
                      : "bg-[#050b1c] border border-slate-800 text-slate-200"
                  }`}
                >
                  {msg.imagePreview && (
                    <img
                      src={msg.imagePreview}
                      alt="Captured visual frame"
                      className="mb-2.5 rounded-xl max-h-44 w-auto object-contain border border-slate-700"
                    />
                  )}
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                  {msg.role === "assistant" && (
                    <div className="mt-2 flex items-center justify-between gap-4 text-[11px] font-mono text-slate-500">
                      <span>{msg.intent || "conversation"}</span>
                      <button
                        type="button"
                        onClick={() => {
                          voice.unlockAudio();
                          void voice.speak(msg.content);
                        }}
                        className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                      >
                        <Volume2 className="h-3 w-3" />
                        Speak
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isProcessing && (
              <div className="text-xs font-mono text-cyan-300 px-1">
                J.A.R.V.I.S. is thinking…
              </div>
            )}

            {/* Inline Camera or Screen Vision inside the same conversation */}
            {inlineVision && (
              <InlineVisionPanel
                mode={inlineVision.mode}
                prompt={inlineVision.prompt}
                onClose={() => {
                  setInlineVision(null);
                  setAssistantState("idle");
                }}
                onVisionResult={handleVisionResult}
                onError={handleVisionError}
              />
            )}

            <div ref={chatEndRef} />
          </div>

          {/* One Chat Input Bar with Inline Camera & Screen Vision Triggers */}
          <form
            onSubmit={handleSendForm}
            className="p-3 sm:p-4 border-t border-slate-800 bg-[#050b1c]/80 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={() => {
                voice.unlockAudio();
                setInlineVision({
                  mode: "camera",
                  prompt: "What am I looking at? Identify objects or read text.",
                });
              }}
              aria-label="Camera Vision"
              title="Camera Vision"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-cyan-500/40 flex items-center justify-center shrink-0"
            >
              <Camera className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                voice.unlockAudio();
                setInlineVision({
                  mode: "screen",
                  prompt: "Explain what is on my screen.",
                });
              }}
              aria-label="Screen Vision"
              title="Screen Vision"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 text-slate-300 hover:text-indigo-200 hover:border-indigo-400/40 flex items-center justify-center shrink-0"
            >
              <Monitor className="h-4 w-4" />
            </button>

            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask J.A.R.V.I.S. anything or issue a command…"
              className="flex-1 min-h-[44px] rounded-xl bg-[#040917] border border-slate-700 px-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />

            <button
              type="submit"
              disabled={isProcessing}
              aria-label="Send message"
              className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-sm font-semibold flex items-center gap-2 shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>
      </main>

      {/* Confirmation Gate Modal */}
      <ConfirmationModal
        pending={pendingConfirmation}
        onConfirm={() => void handleConfirm()}
        onCancel={() => void handleCancel()}
      />

      {/* Compact Settings Slide-Over */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        ttsStatus={voice.ttsStatus}
        canInstallPwa={Boolean(deferredInstallPrompt)}
        contacts={contacts}
        memories={memories}
        smartDevices={smartDevices}
        onInstallPwa={() => {
          if (!deferredInstallPrompt) return;
          void deferredInstallPrompt.prompt();
          setDeferredInstallPrompt(null);
        }}
        onUpdateSettings={updateSettings}
        onTestSpeech={async () => {
          voice.unlockAudio();
          await voice.speak("All systems operational. ElevenLabs voice output is ready.");
        }}
        onRunCommandTest={(cmd) => handleAssistantTurn(cmd, false)}
        onStartVoiceTest={() => {
          setSettingsOpen(false);
          void voice.startListening("direct");
        }}
        onClearChat={async () => {
          await fetch("/api/conversations", { method: "DELETE" });
          await refreshData();
        }}
        onRefreshData={refreshData}
      />
    </div>
  );
}
