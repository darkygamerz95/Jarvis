import { useEffect, useState, type FormEvent } from "react";
import { X, Volume2, Download, Trash2, ShieldCheck, Smartphone, Brain, Home, Gamepad2, Users, Play, Mic } from "lucide-react";
import type {
  AssistantSettings,
  CommandExecutionResult,
  ContactItem,
  MemoryItem,
  SmartDevice,
} from "../types/jarvis";
import { isNativeAndroid } from "../services/deviceBridge";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: AssistantSettings;
  ttsStatus: string;
  canInstallPwa: boolean;
  contacts: ContactItem[];
  memories: MemoryItem[];
  smartDevices: SmartDevice[];
  onInstallPwa: () => void;
  onUpdateSettings: (patch: Partial<AssistantSettings>) => Promise<void>;
  onTestSpeech: () => Promise<void>;
  onRunCommandTest: (command: string) => Promise<CommandExecutionResult | null>;
  onStartVoiceTest: () => void;
  onClearChat: () => Promise<void>;
  onRefreshData: () => Promise<void>;
}

const VERIFICATION_TESTS = [
  { id: 1, label: "TEST 1: Open YouTube", command: "Open YouTube." },
  { id: 2, label: "TEST 2: Open Instagram", command: "Open Instagram." },
  { id: 3, label: "TEST 3: Open Chrome", command: "Open Chrome." },
  { id: 4, label: "TEST 4: Open Minecraft", command: "Open Minecraft." },
  { id: 5, label: "TEST 5: Open Camera", command: "Open my camera." },
  { id: 6, label: "TEST 6: Open Gallery", command: "Open Gallery." },
  { id: 7, label: "TEST 7: Open Settings", command: "Open Settings." },
  { id: 8, label: "TEST 8: Turn on flashlight", command: "Turn on flashlight." },
  { id: 9, label: "TEST 9: Turn off flashlight", command: "Turn off flashlight." },
  { id: 10, label: "TEST 10: Set brightness to 50%", command: "Set brightness to 50%." },
  { id: 11, label: "TEST 11: Increase brightness", command: "Increase brightness." },
  { id: 12, label: "TEST 12: Check my battery", command: "Check my battery." },
  { id: 13, label: "TEST 13: Ask a question (ElevenLabs)", command: "Why is a blue sky brighter at noon?" },
];

type SettingsSection = "voice" | "integrations" | "memory" | "android";

export function SettingsDrawer({
  open,
  onClose,
  settings,
  ttsStatus,
  canInstallPwa,
  contacts,
  memories,
  smartDevices,
  onInstallPwa,
  onUpdateSettings,
  onTestSpeech,
  onRunCommandTest,
  onStartVoiceTest,
  onClearChat,
  onRefreshData,
}: SettingsDrawerProps) {
  const [section, setSection] = useState<SettingsSection>("voice");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [deviceRoom, setDeviceRoom] = useState("Bedroom");
  const [haUrl, setHaUrl] = useState("");
  const [haToken, setHaToken] = useState("");
  const [hubStatus, setHubStatus] = useState<string | null>(null);
  const [memKey, setMemKey] = useState("");
  const [memValue, setMemValue] = useState("");
  const [testResults, setTestResults] = useState<Record<number, CommandExecutionResult | null>>({});
  const [runningTestId, setRunningTestId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch("/api/smarthome/hub")
      .then((r) => r.json())
      .then((d: { base_url?: string; connected?: number }) => {
        if (d.connected && d.base_url) setHubStatus(`Connected to ${d.base_url}`);
      })
      .catch(() => undefined);
  }, [open]);

  if (!open) return null;

  const toggle = (key: keyof AssistantSettings) => {
    void onUpdateSettings({ [key]: settings[key] === "true" ? "false" : "true" });
  };

  const addContact = async (e: FormEvent) => {
    e.preventDefault();
    if (!contactName.trim()) return;
    await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: contactName.trim(), phone: contactPhone.trim() }),
    });
    setContactName("");
    setContactPhone("");
    await onRefreshData();
  };

  const addSmartDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (!deviceName.trim()) return;
    await fetch("/api/smarthome/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: deviceName.trim(), room: deviceRoom.trim(), type: "light" }),
    });
    setDeviceName("");
    await onRefreshData();
  };

  const connectHomeAssistant = async (e: FormEvent) => {
    e.preventDefault();
    setHubStatus(null);
    const resp = await fetch("/api/smarthome/hub/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: haUrl.trim(), token: haToken.trim() }),
    });
    const data = (await resp.json()) as { imported?: number; error?: string };
    if (!resp.ok) {
      setHubStatus(data.error || "Connection failed");
      return;
    }
    setHaToken("");
    setHubStatus(`Synced ${data.imported ?? 0} Home Assistant entities.`);
    await onRefreshData();
  };

  const addMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memValue.trim()) return;
    await fetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: "preference", key: memKey.trim(), value: memValue.trim(), importance: 4 }),
    });
    setMemKey("");
    setMemValue("");
    await onRefreshData();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="J.A.R.V.I.S. Settings"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg h-full bg-[#060d20] border-l border-cyan-500/25 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Settings</h2>
            <p className="text-xs text-slate-400">
              Voice, speech synthesis, integrations, and Android APK
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-white flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-800 flex gap-1.5 overflow-x-auto">
          {(
            [
              { id: "voice", label: "Voice & Safety" },
              { id: "integrations", label: "Phone & Home" },
              { id: "memory", label: "Memory" },
              { id: "android", label: "Android APK" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                section === t.id
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-400/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {section === "voice" && (
            <>
              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">Speech Engine</p>
                    <p className="text-xs font-mono text-cyan-300 mt-0.5">{ttsStatus}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onTestSpeech()}
                    className="min-h-[38px] px-3.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Test Voice
                  </button>
                </div>

                <label className="block pt-2">
                  <div className="flex justify-between text-xs text-slate-300 mb-1">
                    <span>Voice Speed</span>
                    <span className="font-mono">{Number(settings.voiceSpeed || 1).toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.7"
                    max="1.4"
                    step="0.05"
                    value={Number(settings.voiceSpeed || 1)}
                    onChange={(e) => void onUpdateSettings({ voiceSpeed: e.target.value })}
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-xs text-slate-300 mb-1">
                    <span>Voice Pitch</span>
                    <span className="font-mono">{Number(settings.voicePitch || 0.92).toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.7"
                    max="1.3"
                    step="0.02"
                    value={Number(settings.voicePitch || 0.92)}
                    onChange={(e) => void onUpdateSettings({ voicePitch: e.target.value })}
                    className="w-full accent-cyan-400"
                  />
                </label>

                <div className="flex items-center justify-between pt-2 border-t border-slate-800 gap-2">
                  <span className="text-xs text-slate-300">TTS Synthesis Source</span>
                  <div className="flex gap-1 bg-[#081024] p-1 rounded-lg">
                    {(
                      [
                        { id: "auto", label: "Auto (11Labs)" },
                        { id: "elevenlabs", label: "ElevenLabs" },
                        { id: "local", label: "Local TTS" },
                      ] as const
                    ).map((eng) => {
                      const active =
                        settings.ttsEngine === eng.id ||
                        (eng.id === "elevenlabs" && settings.ttsEngine === "neural");
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          onClick={() => void onUpdateSettings({ ttsEngine: eng.id })}
                          className={`px-2.5 py-1 rounded text-xs whitespace-nowrap ${
                            active ? "bg-cyan-500/20 text-cyan-200" : "text-slate-400"
                          }`}
                        >
                          {eng.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 divide-y divide-slate-800/80">
                {(
                  [
                    {
                      key: "voiceAutoSpeak",
                      title: "Auto-Speak Responses",
                      desc: "Automatically read J.A.R.V.I.S. replies aloud",
                    },
                    {
                      key: "continuousMode",
                      title: "Continuous Conversation",
                      desc: "Keep listening after each command",
                    },
                    {
                      key: "offlinePriority",
                      title: "Offline-First Mode",
                      desc: "Use only local intent & device engine",
                    },
                    {
                      key: "confirmMessages",
                      title: "Confirm SMS & WhatsApp",
                      desc: "Verify recipient and body before sending",
                    },
                    {
                      key: "confirmCalls",
                      title: "Confirm Phone Calls",
                      desc: "Ask before dialing contacts",
                    },
                    {
                      key: "confirmPower",
                      title: "Confirm Power Menu",
                      desc: "Verify before invoking Android power dialog",
                    },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-200">{item.title}</p>
                      <p className="text-[11px] text-slate-400">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggle(item.key)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-medium ${
                        settings[item.key] === "true"
                          ? "bg-cyan-500 text-slate-950"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {settings[item.key] === "true" ? "On" : "Off"}
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={async () => {
                  await onClearChat();
                  onClose();
                }}
                className="w-full min-h-[42px] rounded-xl border border-rose-500/35 text-rose-200 hover:bg-rose-500/15 text-xs font-medium flex items-center justify-center gap-2"
              >
                <Trash2 className="h-4 w-4" />
                Clear Conversation History
              </button>
            </>
          )}

          {section === "integrations" && (
            <div className="space-y-5">
              {/* Contacts */}
              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Users className="h-4 w-4 text-cyan-400" />
                  <span>Contacts ({contacts.length})</span>
                </div>
                <form onSubmit={addContact} className="flex gap-2">
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Name (e.g. Prasoon)"
                    className="flex-1 min-h-[38px] rounded-lg bg-[#081024] border border-slate-700 px-3 text-xs text-white"
                  />
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="Phone"
                    className="w-32 min-h-[38px] rounded-lg bg-[#081024] border border-slate-700 px-3 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="min-h-[38px] px-3 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold"
                  >
                    Save
                  </button>
                </form>
                <div className="space-y-1.5 max-h-[120px] overflow-y-auto">
                  {contacts.map((c) => (
                    <div key={c.id} className="flex justify-between text-xs text-slate-300">
                      <span>
                        {c.name} <span className="font-mono text-slate-400">{c.phone}</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/contacts/${c.id}`, { method: "DELETE" });
                          await onRefreshData();
                        }}
                        className="text-slate-500 hover:text-rose-300"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Smart Home */}
              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Home className="h-4 w-4 text-cyan-400" />
                  <span>Smart Home ({smartDevices.length} devices)</span>
                </div>
                <form onSubmit={connectHomeAssistant} className="space-y-2">
                  <input
                    type="url"
                    value={haUrl}
                    onChange={(e) => setHaUrl(e.target.value)}
                    placeholder="Home Assistant HTTPS URL"
                    className="w-full min-h-[38px] rounded-lg bg-[#081024] border border-slate-700 px-3 text-xs text-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={haToken}
                      onChange={(e) => setHaToken(e.target.value)}
                      placeholder="Long-Lived Access Token"
                      className="flex-1 min-h-[38px] rounded-lg bg-[#081024] border border-slate-700 px-3 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] px-3 rounded-lg bg-indigo-500 text-white text-xs font-semibold"
                    >
                      Sync Hub
                    </button>
                  </div>
                </form>
                {hubStatus && <p className="text-xs text-cyan-300">{hubStatus}</p>}

                <form onSubmit={addSmartDevice} className="flex gap-2 pt-2 border-t border-slate-800">
                  <input
                    type="text"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="Add local device (e.g. Bedroom Light)"
                    className="flex-1 min-h-[38px] rounded-lg bg-[#081024] border border-slate-700 px-3 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={deviceRoom}
                    onChange={(e) => setDeviceRoom(e.target.value)}
                    placeholder="Room"
                    className="w-24 min-h-[38px] rounded-lg bg-[#081024] border border-slate-700 px-3 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="min-h-[38px] px-3 rounded-lg bg-slate-800 text-white text-xs font-semibold"
                  >
                    Add
                  </button>
                </form>
              </div>

              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 text-xs text-slate-300 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-medium text-white mb-1">
                  <Gamepad2 className="h-4 w-4 text-cyan-400" />
                  <span>Gaming Optimization Profiles</span>
                </div>
                <p>
                  Say “Optimize Minecraft”, “Check my phone temperature”, or “Launch BGMI” directly in the conversation.
                </p>
              </div>
            </div>
          )}

          {section === "memory" && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <Brain className="h-4 w-4 text-cyan-400" />
                <span>Persistent Memories ({memories.length})</span>
              </div>
              <form onSubmit={addMemory} className="space-y-2">
                <input
                  type="text"
                  value={memKey}
                  onChange={(e) => setMemKey(e.target.value)}
                  placeholder="Label (e.g. Preferred Wake Time)"
                  className="w-full min-h-[38px] rounded-lg bg-[#040917] border border-slate-700 px-3 text-xs text-white"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={memValue}
                    onChange={(e) => setMemValue(e.target.value)}
                    placeholder="Detail to remember..."
                    className="flex-1 min-h-[38px] rounded-lg bg-[#040917] border border-slate-700 px-3 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="min-h-[38px] px-3 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold"
                  >
                    Save
                  </button>
                </div>
              </form>
              <div className="space-y-2">
                {memories.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl bg-[#040917] border border-slate-800 p-3 flex items-start justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">{m.key}</p>
                      <p className="text-slate-300 mt-0.5">{m.value}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/memories/${m.id}`, { method: "DELETE" });
                        await onRefreshData();
                      }}
                      className="text-slate-500 hover:text-rose-300 shrink-0"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === "android" && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 space-y-2 text-xs text-slate-300">
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Smartphone className="h-4 w-4 text-cyan-400" />
                  <span>
                    {isNativeAndroid() ? "Running inside Android APK" : "Browser / WebView Mode"}
                  </span>
                </div>
                <p>
                  The Android Kotlin project includes native Android TextToSpeech, SpeechRecognizer, Camera Torch, PackageManager app launcher, MediaProjection Screen Vision, Notification Listener, and Accessibility Power Menu.
                </p>
              </div>

              {isNativeAndroid() && (
                <button
                  type="button"
                  onClick={() => window.JarvisAndroid?.requestPermissions()}
                  className="w-full min-h-[42px] rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Request Android 13 Permissions
                </button>
              )}

              {canInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  className="w-full min-h-[42px] rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold"
                >
                  Install Web App on Phone
                </button>
              )}

              <a
                href="/api/android/download.zip"
                download="jarvis-android-apk-project.zip"
                className="w-full min-h-[44px] rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Download className="h-4 w-4" />
                Download Android Kotlin APK Project (.zip)
              </a>

              {/* Real 10-Command Android Verification Suite */}
              <div className="rounded-xl bg-[#040917] border border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-white">Device Command Verification</p>
                    <p className="text-[11px] text-slate-400">
                      Executes the real central command router on this device
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onStartVoiceTest}
                    className="min-h-[34px] px-2.5 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-xs font-medium flex items-center gap-1 shrink-0"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    Test 14 (Voice)
                  </button>
                </div>

                <div className="space-y-2">
                  {VERIFICATION_TESTS.map((t) => {
                    const res = testResults[t.id];
                    return (
                      <div
                        key={t.id}
                        className="rounded-lg bg-[#081024] border border-slate-800 px-3 py-2 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-slate-200 font-medium">{t.label}</span>
                          <button
                            type="button"
                            disabled={runningTestId !== null}
                            onClick={async () => {
                              setRunningTestId(t.id);
                              try {
                                const out = await onRunCommandTest(t.command);
                                setTestResults((prev) => ({ ...prev, [t.id]: out }));
                              } finally {
                                setRunningTestId(null);
                              }
                            }}
                            className="min-h-[28px] px-2.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 disabled:opacity-40 text-cyan-200 text-[11px] font-medium flex items-center gap-1 shrink-0"
                          >
                            <Play className="h-3 w-3" />
                            {runningTestId === t.id ? "Running…" : "Run"}
                          </button>
                        </div>
                        {res && (
                          <p
                            className={`text-[11px] font-mono ${
                              res.ok ? "text-emerald-300" : "text-amber-300"
                            }`}
                          >
                            [{res.status}] {res.message}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
