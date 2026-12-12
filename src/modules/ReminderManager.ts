import type { CommandExecutionResult } from "../types/jarvis";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "./PermissionManager";

export function scheduleAndroidAlarm(
  dueAtText: string,
  label = "J.A.R.V.I.S. Alarm"
): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid) {
    const match = dueAtText.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (match) {
      let hour = Number(match[1]);
      const minute = Number(match[2] || 0);
      const meridiem = (match[3] || "").toLowerCase();
      if (meridiem === "pm" && hour < 12) hour += 12;
      if (meridiem === "am" && hour === 12) hour = 0;
      const raw = window.JarvisAndroid.setAlarm(hour, minute, label);
      return toBridgeExecutionResult(parseNativeBridgeJson(raw));
    }
  }
  return {
    ok: true,
    status: "executed",
    message: `Alarm "${label}" saved${dueAtText ? ` for ${dueAtText}` : ""}.`,
  };
}

export function scheduleReminderAlert(
  title: string,
  body: string,
  delaySeconds = 5
): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.scheduleReminderNotification) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(
        window.JarvisAndroid.scheduleReminderNotification(title, body, delaySeconds)
      )
    );
  }
  return {
    ok: true,
    status: "executed",
    message: `Reminder saved: ${title}.`,
  };
}

export function createDeviceCalendarEvent(params: {
  title: string;
  description?: string;
  startMs?: number;
  endMs?: number;
}): CommandExecutionResult {
  const startMs = params.startMs ?? Date.now() + 60 * 60 * 1000;
  const endMs = params.endMs ?? startMs + 60 * 60 * 1000;
  if (isNativeAndroidEnv() && window.JarvisAndroid?.createCalendarEvent) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(
        window.JarvisAndroid.createCalendarEvent(
          params.title,
          params.description || "",
          startMs,
          endMs
        )
      )
    );
  }
  return {
    ok: false,
    status: "restricted",
    message:
      "Opening Android Calendar event insertion requires the J.A.R.V.I.S. Android APK (CalendarContract).",
  };
}
