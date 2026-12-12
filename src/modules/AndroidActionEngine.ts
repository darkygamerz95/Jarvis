import type {
  AssistantSettings,
  CommandExecutionResult,
  ContactItem,
  ParsedIntentClient,
  PlannedStepClient,
} from "../types/jarvis";
import type { InlineVisionMode } from "../components/InlineVisionPanel";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "./PermissionManager";
import {
  launchApplication,
  openDeepLinkOrWebsite,
  openPlayStoreSearch,
} from "./AppLauncher";
import { adjustDeviceBrightness } from "./BrightnessController";
import {
  postLocalNotification,
  readDeviceNotifications,
  setDoNotDisturbMode,
} from "./NotificationManager";
import {
  createDeviceCalendarEvent,
  scheduleAndroidAlarm,
} from "./ReminderManager";
import {
  listAccessibleFiles,
  openDocumentPicker,
  shareTextContent,
} from "./FileManager";
import {
  collectDeviceTelemetry,
  executeCommunicationIntent,
  lockDeviceScreen,
  openAndroidSettingsSection,
  searchDeviceContacts,
  toggleDeviceFlashlight,
  triggerAndroidPowerMenu,
} from "../services/deviceBridge";

export interface ActionEngineDeps {
  settings: AssistantSettings;
  contacts: ContactItem[];
  onStopSpeaking: () => void;
  onRefreshTelemetry: () => Promise<unknown>;
  onUpdateSettings: (patch: Partial<AssistantSettings>) => Promise<void>;
  onOpenVision: (vision: { mode: InlineVisionMode; prompt: string } | null) => void;
}

export function triggerMediaPlaybackControl(action: string): CommandExecutionResult {
  const cleanAction = action.toLowerCase().trim() || "play";
  if (isNativeAndroidEnv() && window.JarvisAndroid?.mediaControl) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.mediaControl(cleanAction))
    );
  }
  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message:
      "Controlling background media playback (play/pause/next/previous) requires the J.A.R.V.I.S. Android APK.",
  };
}

export function openDeviceContactDetails(
  query: string,
  contacts: ContactItem[]
): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.openContactDetails) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.openContactDetails(query))
    );
  }
  const matched = contacts.find((c) =>
    query ? c.name.toLowerCase().includes(query.toLowerCase()) : false
  );
  if (matched) {
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `${matched.name}: phone ${matched.phone || "none"}, email ${matched.email || "none"}.`,
      data: { contact: matched },
    };
  }
  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message:
      "Opening Android system contact cards requires the J.A.R.V.I.S. Android APK (ContactsContract).",
  };
}

export function openEmailDraft(params: {
  recipient: string;
  subject?: string;
  body?: string;
  contacts: ContactItem[];
}): CommandExecutionResult {
  const matched = params.contacts.find((c) =>
    params.recipient && c.name.toLowerCase().includes(params.recipient.toLowerCase())
  );
  const to = matched?.email || params.recipient;
  const subject = params.subject || "";
  const body = params.body || "";

  if (isNativeAndroidEnv() && window.JarvisAndroid?.draftEmail) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.draftEmail(to, subject, body))
    );
  }

  const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
  window.location.href = mailto;
  return {
    ok: true,
    status: "executed",
    resultStatus: "success",
    message: `Opened email draft${to ? ` to ${to}` : ""}.`,
  };
}

export async function executeSingleIntent(
  parsed: ParsedIntentClient,
  deps: ActionEngineDeps
): Promise<CommandExecutionResult> {
  switch (parsed.intent) {
    case "cancel_action": {
      deps.onStopSpeaking();
      deps.onOpenVision(null);
      return { ok: true, status: "executed", resultStatus: "success", message: "Stopped." };
    }

    case "flashlight": {
      const enabled = Boolean(parsed.params.enabled);
      const res = await toggleDeviceFlashlight(enabled);
      void deps.onRefreshTelemetry();
      return res;
    }

    case "brightness_control": {
      const params: { percent?: number; delta?: number; auto?: boolean } = {};
      if (typeof parsed.params.auto === "boolean") params.auto = parsed.params.auto;
      else if (typeof parsed.params.percent === "number") params.percent = parsed.params.percent;
      else if (typeof parsed.params.delta === "number") params.delta = parsed.params.delta;
      else params.percent = 75;
      return adjustDeviceBrightness(params);
    }

    case "dnd_mode":
      return setDoNotDisturbMode(Boolean(parsed.params.enabled));

    case "battery_saver":
      return openAndroidSettingsSection("battery_saver");

    case "open_device_settings":
      return openAndroidSettingsSection(String(parsed.params.setting || "settings"));

    case "lock_screen":
      return lockDeviceScreen();

    case "power_restart":
    case "power_shutdown":
      return triggerAndroidPowerMenu();

    case "media_control":
      return triggerMediaPlaybackControl(String(parsed.params.action || "play"));

    case "read_notifications":
      return readDeviceNotifications();

    case "post_notification":
      return postLocalNotification(
        String(parsed.params.title || "J.A.R.V.I.S."),
        String(parsed.params.content || parsed.params.body || "Reminder alert")
      );

    case "search_contacts":
      return searchDeviceContacts(String(parsed.params.query || ""), deps.contacts);

    case "open_contact_details":
      return openDeviceContactDetails(String(parsed.params.query || ""), deps.contacts);

    case "draft_email":
      return openEmailDraft({
        recipient: String(parsed.params.recipient || ""),
        subject: String(parsed.params.subject || ""),
        body: String(parsed.params.body || ""),
        contacts: deps.contacts,
      });

    case "share_content":
      return shareTextContent(
        String(parsed.params.title || "Shared from J.A.R.V.I.S."),
        String(parsed.params.content || parsed.params.body || "")
      );

    case "create_calendar_event":
      return createDeviceCalendarEvent({
        title: String(parsed.params.title || "Event"),
        description: String(parsed.params.content || ""),
      });

    case "list_files":
      return listAccessibleFiles(String(parsed.params.query || ""));

    case "open_file_picker":
      return openDocumentPicker(String(parsed.params.mimeType || "*/*"));

    case "check_device_info": {
      const t = await collectDeviceTelemetry();
      const parts = [
        `Platform: ${t.platform}`,
        t.batteryLevel !== null ? `Battery: ${t.batteryLevel}%${t.isCharging ? " (charging)" : ""}` : null,
        t.totalRamGb !== null ? `RAM: ${t.availRamMb ? `${t.availRamMb} MB free / ` : ""}${t.totalRamGb} GB` : null,
        t.freeStorageGb !== null && t.totalStorageGb !== null
          ? `Storage: ${t.freeStorageGb} GB free / ${t.totalStorageGb} GB`
          : null,
        `Network: ${t.networkType}`,
      ].filter(Boolean);
      return { ok: true, status: "executed", message: parts.join(" · ") };
    }

    case "prepare_whatsapp":
    case "send_sms":
    case "make_call":
    case "video_call": {
      const recipient = String(parsed.params.recipient || "");
      const body = String(parsed.params.body || "");
      const matched = deps.contacts.find(
        (c) => recipient && c.name.toLowerCase().includes(recipient.toLowerCase())
      );
      return executeCommunicationIntent(
        parsed.intent,
        recipient,
        body,
        parsed.intent === "prepare_whatsapp" ? matched?.whatsapp || matched?.phone : matched?.phone
      );
    }

    case "open_app": {
      const appName = String(parsed.params.appName || "");
      if (!appName) {
        return { ok: false, status: "failed", message: "Please specify which application to open." };
      }
      return launchApplication(appName);
    }

    case "open_website":
    case "open_deep_link":
      return openDeepLinkOrWebsite(String(parsed.params.url || ""));

    case "open_play_store":
      return openPlayStoreSearch(String(parsed.params.query || ""));

    case "set_alarm":
      return scheduleAndroidAlarm(
        String(parsed.params.dueAt || ""),
        String(parsed.params.title || "J.A.R.V.I.S. Alarm")
      );

    case "screen_vision": {
      deps.onOpenVision({
        mode: "screen",
        prompt: String(parsed.params.prompt || "Explain what is on my screen."),
      });
      return { ok: true, status: "executed", message: parsed.spokenResponse };
    }

    case "camera_vision": {
      deps.onOpenVision({
        mode: "camera",
        prompt: String(parsed.params.prompt || "What am I looking at?"),
      });
      return { ok: true, status: "executed", message: parsed.spokenResponse };
    }

    case "scan_qr": {
      deps.onOpenVision({
        mode: "qr",
        prompt: "Scan QR code",
      });
      return { ok: true, status: "executed", message: parsed.spokenResponse };
    }

    default:
      return {
        ok: true,
        status: "executed",
        message: parsed.spokenResponse,
      };
  }
}

export async function executeDevicePlanSteps(
  deviceSteps: PlannedStepClient[],
  deps: ActionEngineDeps
): Promise<{
  completedCount: number;
  failedCount: number;
  reportLines: string[];
}> {
  const reportLines: string[] = [];
  let completedCount = 0;
  let failedCount = 0;

  for (const step of deviceSteps) {
    if (step.requiresConfirmation) {
      reportLines.push(
        `• ${step.title}: Needs confirmation (${step.tool.replace("_", " ")} skipped for safety).`
      );
      failedCount++;
      continue;
    }

    const syntheticIntent: ParsedIntentClient = {
      intent: step.tool,
      targetModule: step.module,
      confidence: 0.9,
      params: step.params || {},
      requiresConfirmation: false,
      spokenResponse: step.title,
      source: "gemini-cloud",
    };

    const res = await executeSingleIntent(syntheticIntent, deps);
    if (res.ok) {
      completedCount++;
      reportLines.push(`• ${step.title}: Done — ${res.message}`);
    } else {
      failedCount++;
      const prefix = res.status === "permission_denied" ? "Permission needed" : "Not completed";
      reportLines.push(`• ${step.title}: ${prefix} — ${res.message}`);
    }
  }

  return { completedCount, failedCount, reportLines };
}
