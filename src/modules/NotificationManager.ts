import type { CommandExecutionResult } from "../types/jarvis";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "./PermissionManager";

export function readDeviceNotifications(): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid) {
    const raw = window.JarvisAndroid.getRecentNotifications();
    try {
      const data = JSON.parse(raw) as {
        permitted: boolean;
        items: Array<{ title: string; text: string }>;
      };
      if (!data.permitted) {
        window.JarvisAndroid.openSystemSettings("notifications");
        return {
          ok: false,
          status: "permission_denied",
          message:
            "Notification Listener access is not enabled yet. Opened Android Notification Listener settings.",
        };
      }
      if (data.items.length === 0) {
        return { ok: true, status: "executed", message: "You have no recent notifications." };
      }
      return {
        ok: true,
        status: "executed",
        message: data.items
          .slice(0, 4)
          .map((n) => `${n.title}: ${n.text}`)
          .join(". "),
      };
    } catch {
      return { ok: false, status: "failed", message: "Could not read Android notifications." };
    }
  }
  return {
    ok: false,
    status: "restricted",
    message:
      "Reading phone notifications requires Notification Listener access in the J.A.R.V.I.S. APK.",
  };
}

export function setDoNotDisturbMode(enabled: boolean): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.enableDoNotDisturb(enabled))
    );
  }
  return {
    ok: false,
    status: "restricted",
    message:
      "Do Not Disturb control requires Notification Policy access inside the J.A.R.V.I.S. Android APK.",
  };
}

export async function postLocalNotification(
  title: string,
  body: string
): Promise<CommandExecutionResult> {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.postLocalNotification) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.postLocalNotification(title, body))
    );
  }

  if (typeof window !== "undefined" && "Notification" in window) {
    if (Notification.permission === "granted") {
      new Notification(title, { body });
      return { ok: true, status: "executed", message: `Notification shown: ${title}.` };
    }
    if (Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        new Notification(title, { body });
        return { ok: true, status: "executed", message: `Notification shown: ${title}.` };
      }
    }
    return {
      ok: false,
      status: "permission_denied",
      message: "Notification permission denied in browser.",
    };
  }

  return {
    ok: false,
    status: "restricted",
    message: "Local notifications are unavailable in this runtime.",
  };
}
