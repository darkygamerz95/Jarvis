export type AssistantState =
  | "idle"
  | "listening"
  | "processing"
  | "speaking"
  | "vision"
  | "error";

export interface PlannedStepClient {
  stepIndex: number;
  title: string;
  tool: string;
  module: string;
  phase: "server" | "device";
  requiresPermission: string | null;
  requiresConfirmation: boolean;
  params: Record<string, string | number | boolean>;
}

export interface ParsedIntentClient {
  intent: string;
  targetModule: string;
  confidence: number;
  params: Record<string, string | number | boolean>;
  requiresConfirmation: boolean;
  confirmationCategory?: string;
  confirmationSummary?: string;
  spokenResponse: string;
  needsClarification?: boolean;
  clarificationPrompt?: string;
  source: "local-offline" | "gemini-cloud";
  planSteps?: PlannedStepClient[];
  deviceSteps?: PlannedStepClient[];
}

export interface PendingConfirmation {
  commandId: number;
  rawCommand: string;
  parsed: ParsedIntentClient;
}

export type ActionResultStatus =
  | "success"
  | "failed"
  | "permission_required"
  | "unsupported"
  | "application_not_found";

export interface CommandExecutionResult {
  ok: boolean;
  status: "executed" | "restricted" | "permission_denied" | "failed" | "pending_confirmation";
  resultStatus?: ActionResultStatus;
  message: string;
  data?: Record<string, unknown>;
}

export interface ConversationMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  intent?: string | null;
  mode?: string | null;
  created_at: string;
  imagePreview?: string;
}

export interface MemoryItem {
  id: number;
  category: string;
  key: string;
  value: string;
  importance: number;
  created_at: string;
  updated_at: string;
}

export interface TaskItem {
  id: number;
  title: string;
  type: string;
  due_at: string | null;
  completed: number;
  created_at: string;
}

export interface NoteItem {
  id: number;
  title: string;
  content: string;
  tags: string;
  created_at: string;
  updated_at: string;
}

export interface ContactItem {
  id: number;
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
  notes: string;
}

export interface SmartDevice {
  id: number;
  entity_id: string;
  name: string;
  room: string;
  type: "light" | "plug" | "appliance" | "climate";
  state: "on" | "off";
  brightness: number;
  source: string;
  updated_at: string;
}

export interface DeviceTelemetry {
  isNativeAndroid: boolean;
  platform: string;
  online: boolean;
  batteryLevel: number | null;
  isCharging: boolean | null;
  temperatureC: number | null;
  availRamMb: number | null;
  totalRamGb: number | null;
  freeStorageGb: number | null;
  totalStorageGb: number | null;
  networkType: string;
  downlinkMbps: number | null;
  rttMs: number | null;
  flashlightSupported: boolean;
  flashlightOn: boolean;
}

export interface AssistantSettings {
  voiceSpeed: string;
  voicePitch: string;
  voiceAutoSpeak: string;
  wakeWordEnabled: string;
  continuousMode: string;
  ttsEngine: string;
  offlinePriority: string;
  deviceMode: string;
  confirmMessages: string;
  confirmCalls: string;
  confirmPower: string;
  confirmCompanion: string;
  confirmSmartHome: string;
  proactiveBriefing?: string;
}

export interface JarvisAndroidInterface {
  isNativeAndroid: () => boolean;
  isTtsReady: () => boolean;
  getTtsStatus: () => string;
  speak: (text: string, speed: number, pitch: number) => string;
  stopSpeaking: () => void;
  isSpeechRecognitionAvailable?: () => boolean;
  startListening: (preferOffline: boolean) => void;
  stopListening: () => void;
  requestPermissions: () => void;
  getPermissionStatus?: () => string;
  startScreenVision: () => void;
  setFlashlight: (enabled: boolean) => string;
  getFlashlightState: () => string;
  setAutoBrightness?: (enabled: boolean) => string;
  getBrightnessState?: () => string;
  setBrightness: (percent: number) => string;
  adjustBrightness?: (delta: number) => string;
  getDeviceTelemetry: () => string;
  refreshAppIndex?: () => string;
  listInstalledApps: () => string;
  launchAppByNameOrPackage: (query: string) => string;
  openDeepLink?: (url: string) => string;
  openPlayStore?: (query: string) => string;
  openSystemSettings: (section: string) => string;
  mediaControl?: (action: string) => string;
  getRecentNotifications: () => string;
  enableDoNotDisturb: (enabled: boolean) => string;
  postLocalNotification?: (title: string, body: string) => string;
  scheduleReminderNotification?: (title: string, body: string, delaySeconds: number) => string;
  searchContacts?: (query: string) => string;
  openContactDetails?: (query: string) => string;
  draftEmail?: (to: string, subject: string, body: string) => string;
  shareContent?: (title: string, text: string) => string;
  createCalendarEvent?: (title: string, description: string, startMs: number, endMs: number) => string;
  listAccessibleFiles?: (query: string) => string;
  openDocumentPicker?: (mimeType: string) => string;
  placeCall: (phoneNumber: string) => string;
  sendSms: (phoneNumber: string, message: string) => string;
  openWhatsApp: (phoneOrQuery: string, message: string) => string;
  setAlarm: (hour: number, minute: number, label: string) => string;
  triggerPowerMenu: () => string;
  lockDevice: () => string;
}

declare global {
  interface Window {
    JarvisAndroid?: JarvisAndroidInterface;
    __jarvisNativeEvent?: (event: string, detail: Record<string, unknown>) => void;
    __jarvisScreenCapture?: (payload: { ocrText?: string; imageBase64?: string }) => void;
  }
}
