import type { CommandExecutionResult } from "../types/jarvis";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "./PermissionManager";

export function listAccessibleFiles(query = ""): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.listAccessibleFiles) {
    const parsed = parseNativeBridgeJson(window.JarvisAndroid.listAccessibleFiles(query));
    return toBridgeExecutionResult(parsed);
  }
  return {
    ok: false,
    status: "restricted",
    message:
      "Listing device MediaStore documents requires the J.A.R.V.I.S. Android APK. Use 'Open file picker' to select a file in browser.",
  };
}

export async function openDocumentPicker(mimeType = "*/*"): Promise<CommandExecutionResult> {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.openDocumentPicker) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.openDocumentPicker(mimeType))
    );
  }

  if (typeof document !== "undefined") {
    return new Promise<CommandExecutionResult>((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = mimeType === "*/*" ? "" : mimeType;
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          resolve({ ok: false, status: "failed", message: "No file selected." });
          return;
        }
        resolve({
          ok: true,
          status: "executed",
          message: `Selected file "${file.name}" (${Math.max(1, Math.round(file.size / 1024))} KB).`,
          data: { fileName: file.name, sizeBytes: file.size, mimeType: file.type },
        });
      };
      input.click();
    });
  }

  return { ok: false, status: "restricted", message: "File picker unavailable." };
}

export async function shareTextContent(
  title: string,
  text: string
): Promise<CommandExecutionResult> {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.shareContent) {
    return toBridgeExecutionResult(
      parseNativeBridgeJson(window.JarvisAndroid.shareContent(title, text))
    );
  }

  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({ title, text });
      return { ok: true, status: "executed", message: "Shared content via system share sheet." };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Share cancelled";
      return { ok: false, status: "failed", message: msg };
    }
  }

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return {
      ok: true,
      status: "executed",
      message: "System share sheet unavailable in this browser; copied content to clipboard.",
    };
  }

  return {
    ok: false,
    status: "restricted",
    message: "Sharing requires the J.A.R.V.I.S. Android APK or a browser supporting Web Share.",
  };
}
