import type {
  CommandExecutionResult,
  ContactItem,
  DeviceTelemetry,
} from "../types/jarvis";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "../modules/PermissionManager";

let activeTorchTrack: MediaStreamTrack | null = null;
let torchState = false;

export function isNativeAndroid(): boolean {
  return isNativeAndroidEnv();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    promise
      .then((res) => {
        window.clearTimeout(timer);
        resolve(res);
      })
      .catch(() => {
        window.clearTimeout(timer);
        resolve(null);
      });
  });
}

export async function collectDeviceTelemetry(): Promise<DeviceTelemetry> {
  const native = isNativeAndroid();
  const base: DeviceTelemetry = {
    isNativeAndroid: native,
    platform: native
      ? "Android Native APK"
      : navigator.userAgent.includes("Android")
        ? "Android Mobile Web"
        : navigator.platform || "Web",
    online: navigator.onLine,
    batteryLevel: null,
    isCharging: null,
    temperatureC: null,
    availRamMb: null,
    totalRamGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    freeStorageGb: null,
    totalStorageGb: null,
    networkType: "unknown",
    downlinkMbps: null,
    rttMs: null,
    flashlightSupported: native || Boolean(navigator.mediaDevices?.getUserMedia),
    flashlightOn: torchState,
  };

  if (native && window.JarvisAndroid) {
    try {
      const parsed = JSON.parse(window.JarvisAndroid.getDeviceTelemetry()) as {
        batteryPct?: number;
        isCharging?: boolean;
        temperatureC?: number;
        availRamMb?: number;
        totalRamMb?: number;
        freeStorageGb?: string;
        totalStorageGb?: string;
        networkType?: string;
        downlinkMbps?: number;
        flashlightSupported?: boolean;
        flashlightOn?: boolean;
      };
      base.batteryLevel = parsed.batteryPct ?? null;
      base.isCharging = typeof parsed.isCharging === "boolean" ? parsed.isCharging : null;
      base.temperatureC = parsed.temperatureC ?? null;
      base.availRamMb = parsed.availRamMb ?? null;
      base.totalRamGb = parsed.totalRamMb
        ? Math.round((parsed.totalRamMb / 1024) * 10) / 10
        : base.totalRamGb;
      base.freeStorageGb = parsed.freeStorageGb ? Number(parsed.freeStorageGb) : null;
      base.totalStorageGb = parsed.totalStorageGb ? Number(parsed.totalStorageGb) : null;
      if (parsed.networkType) base.networkType = parsed.networkType;
      if (typeof parsed.downlinkMbps === "number") base.downlinkMbps = parsed.downlinkMbps;
      if (typeof parsed.flashlightSupported === "boolean") {
        base.flashlightSupported = parsed.flashlightSupported;
      }
      if (typeof parsed.flashlightOn === "boolean") {
        torchState = parsed.flashlightOn;
        base.flashlightOn = parsed.flashlightOn;
      }
    } catch {
      // Fallback to browser APIs below
    }
  }

  try {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean }>;
    };
    if (nav.getBattery && base.batteryLevel === null) {
      const batt = await withTimeout(nav.getBattery(), 150);
      if (batt) {
        base.batteryLevel = Math.round(batt.level * 100);
        base.isCharging = batt.charging;
      }
    }
  } catch {
    // Battery API restricted on some browsers
  }

  try {
    if (navigator.storage?.estimate && base.freeStorageGb === null) {
      const est = await withTimeout(navigator.storage.estimate(), 150);
      if (est && est.quota && est.usage !== undefined) {
        base.totalStorageGb = Math.round((est.quota / 1e9) * 10) / 10;
        base.freeStorageGb = Math.round(((est.quota - est.usage) / 1e9) * 10) / 10;
      }
    }
  } catch {
    // Storage estimate unavailable
  }

  if (base.networkType === "unknown") {
    const conn = (
      navigator as Navigator & {
        connection?: { effectiveType?: string; downlink?: number; rtt?: number };
      }
    ).connection;
    if (conn) {
      base.networkType = conn.effectiveType || (navigator.onLine ? "online" : "offline");
      base.downlinkMbps = typeof conn.downlink === "number" ? conn.downlink : null;
      base.rttMs = typeof conn.rtt === "number" ? conn.rtt : null;
    } else {
      base.networkType = navigator.onLine ? "online" : "offline";
    }
  }

  return base;
}

export async function toggleDeviceFlashlight(enable: boolean): Promise<CommandExecutionResult> {
  if (isNativeAndroid() && window.JarvisAndroid) {
    const raw = window.JarvisAndroid.setFlashlight(enable);
    const parsed = parseNativeBridgeJson(raw);
    if (typeof parsed.enabled === "boolean") {
      torchState = parsed.enabled;
    } else if (parsed.ok) {
      torchState = enable;
    }
    return toBridgeExecutionResult(parsed);
  }

  try {
    if (!enable) {
      if (activeTorchTrack) {
        activeTorchTrack.stop();
        activeTorchTrack = null;
        torchState = false;
        return {
          ok: true,
          status: "executed",
          resultStatus: "success",
          message: "Flashlight turned off.",
          data: { enabled: false },
        };
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        return {
          ok: false,
          status: "restricted",
          resultStatus: "unsupported",
          message: "Android CameraManager flashlight control requires the J.A.R.V.I.S. Android APK.",
        };
      }
      torchState = false;
      return {
        ok: true,
        status: "executed",
        resultStatus: "success",
        message: "Flashlight is already off.",
        data: { enabled: false },
      };
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        status: "restricted",
        resultStatus: "unsupported",
        message: "Hardware flashlight control requires the J.A.R.V.I.S. Android APK (CameraManager API).",
      };
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
    });
    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
    if (!caps || !("torch" in caps) || !caps.torch) {
      track.stop();
      return {
        ok: false,
        status: "restricted",
        resultStatus: "unsupported",
        message:
          "This browser does not expose camera torch control. Run inside the J.A.R.V.I.S. Android APK for native CameraManager flashlight control.",
      };
    }
    await track.applyConstraints({
      advanced: [{ torch: true } as MediaTrackConstraintSet],
    });
    activeTorchTrack = track;
    torchState = true;
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: "Flashlight turned on.",
      data: { enabled: true },
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Camera permission was denied.";
    const isPerm = /permission|notallowed/i.test(msg);
    return {
      ok: false,
      status: isPerm ? "permission_denied" : "failed",
      resultStatus: isPerm ? "permission_required" : "failed",
      message: `Could not turn ${enable ? "on" : "off"} the flashlight: ${msg}`,
    };
  }
}

export { adjustDeviceBrightness } from "../modules/BrightnessController";
export {
  KNOWN_ANDROID_APPS,
  launchApplication,
  openPlayStoreSearch,
  refreshDeviceAppIndex,
} from "../modules/AppLauncher";
export {
  readDeviceNotifications,
  setDoNotDisturbMode,
} from "../modules/NotificationManager";

export function openAndroidSettingsSection(section: string): CommandExecutionResult {
  if (isNativeAndroid() && window.JarvisAndroid) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.openSystemSettings(section)));
  }
  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message: `Opening Android ${section.replace("_", " ")} settings requires the J.A.R.V.I.S. Android APK.`,
  };
}

export function lockDeviceScreen(): CommandExecutionResult {
  if (isNativeAndroid() && window.JarvisAndroid) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.lockDevice()));
  }
  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message:
      "Locking the phone screen requires Android Accessibility permission inside the J.A.R.V.I.S. APK.",
  };
}

export function triggerAndroidPowerMenu(): CommandExecutionResult {
  if (isNativeAndroid() && window.JarvisAndroid) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.triggerPowerMenu()));
  }
  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message:
      "Opening the Android power/restart menu requires Accessibility permission inside the J.A.R.V.I.S. APK.",
  };
}

export function searchDeviceContacts(
  query: string,
  savedContacts: ContactItem[]
): CommandExecutionResult {
  const cleanQ = query.trim().toLowerCase();
  const localMatches = savedContacts.filter((c) =>
    cleanQ ? c.name.toLowerCase().includes(cleanQ) || c.phone.includes(cleanQ) : true
  );

  if (isNativeAndroid() && window.JarvisAndroid?.searchContacts) {
    const parsed = parseNativeBridgeJson(window.JarvisAndroid.searchContacts(query));
    if (parsed.ok) {
      const nativeList = parsed.contacts || [];
      const merged = [
        ...nativeList,
        ...localMatches
          .filter((lc) => !nativeList.some((nc) => nc.name.toLowerCase() === lc.name.toLowerCase()))
          .map((lc) => ({ name: lc.name, phone: lc.phone })),
      ];
      if (merged.length === 0) {
        return {
          ok: true,
          status: "executed",
          resultStatus: "success",
          message: cleanQ ? `No contacts found matching "${query}".` : "Your contacts list is empty.",
          data: { contacts: [] },
        };
      }
      const preview = merged
        .slice(0, 4)
        .map((c) => `${c.name}${c.phone ? ` (${c.phone})` : ""}`)
        .join(", ");
      return {
        ok: true,
        status: "executed",
        resultStatus: "success",
        message: `Found ${merged.length} contact(s): ${preview}`,
        data: { contacts: merged },
      };
    }
    return toBridgeExecutionResult(parsed);
  }

  if (localMatches.length > 0) {
    const preview = localMatches
      .slice(0, 4)
      .map((c) => `${c.name}${c.phone ? ` (${c.phone})` : ""}`)
      .join(", ");
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `Found ${localMatches.length} saved contact(s): ${preview}`,
      data: { contacts: localMatches },
    };
  }
  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message: cleanQ
      ? `No contact matching "${query}" in saved J.A.R.V.I.S. contacts. Searching your phone's Android Contacts requires the J.A.R.V.I.S. APK.`
      : "No saved contacts found. Add contacts in Settings or install the J.A.R.V.I.S. Android APK for phone contact lookup.",
  };
}

export function executeCommunicationIntent(
  intent: string,
  recipient: string,
  body: string,
  phoneOrWhatsapp?: string
): CommandExecutionResult {
  const target = (phoneOrWhatsapp || recipient).trim();
  const cleanDigits = target.replace(/[^0-9+]/g, "");

  if (isNativeAndroid() && window.JarvisAndroid) {
    if (intent === "make_call" || intent === "video_call") {
      return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.placeCall(target)));
    }
    if (intent === "prepare_whatsapp") {
      return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.openWhatsApp(target, body)));
    }
    if (intent === "send_sms") {
      return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.sendSms(target, body)));
    }
  }

  if (intent === "make_call" || intent === "video_call") {
    if (!cleanDigits) {
      return {
        ok: false,
        status: "failed",
        resultStatus: "failed",
        message: `No phone number saved for "${recipient}". Add their number under Settings → Phone & Home or install the Android APK.`,
      };
    }
    window.location.href = `tel:${encodeURIComponent(cleanDigits)}`;
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `Handing call for ${recipient} (${cleanDigits}) to your dialer.`,
    };
  }

  if (intent === "prepare_whatsapp") {
    const encoded = encodeURIComponent(body);
    const waUrl = cleanDigits
      ? `https://wa.me/${cleanDigits.replace(/^\+/, "")}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
    const link = document.createElement("a");
    link.href = waUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.click();
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `Opened WhatsApp${recipient ? ` for ${recipient}` : ""}.`,
    };
  }

  if (intent === "send_sms") {
    const smsUri = `sms:${encodeURIComponent(cleanDigits)}?body=${encodeURIComponent(body)}`;
    window.location.href = smsUri;
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `Opened SMS composer for ${recipient}.`,
    };
  }

  return { ok: false, status: "failed", resultStatus: "unsupported", message: "Unsupported communication action." };
}
