import type { ActionResultStatus, CommandExecutionResult } from "../types/jarvis";

export function isNativeAndroidEnv(): boolean {
  return Boolean(typeof window !== "undefined" && window.JarvisAndroid?.isNativeAndroid?.());
}

export interface NativeJsonResponse {
  ok: boolean;
  message: string;
  errorCode?: string;
  resultStatus?: ActionResultStatus;
  enabled?: boolean;
  percent?: number;
  auto?: boolean;
  permitted?: boolean;
  packageName?: string;
  appName?: string;
  contacts?: Array<{ name: string; phone: string }>;
  files?: Array<{ name: string; mimeType: string; sizeBytes: number; uri?: string }>;
}

export function mapErrorCodeToResultStatus(
  ok: boolean,
  errorCode?: string,
  explicit?: ActionResultStatus
): ActionResultStatus {
  if (explicit) return explicit;
  if (ok) return "success";
  switch (errorCode) {
    case "PERMISSION_DENIED":
      return "permission_required";
    case "APP_NOT_FOUND":
      return "application_not_found";
    case "NO_FLASH_HARDWARE":
    case "NO_FLASH_CAMERA":
    case "RESTRICTED":
    case "UNSUPPORTED":
      return "unsupported";
    default:
      return "failed";
  }
}

export function parseNativeBridgeJson(raw: string): NativeJsonResponse {
  try {
    const parsed = JSON.parse(raw) as Partial<NativeJsonResponse>;
    if (typeof parsed.ok === "boolean" && typeof parsed.message === "string") {
      return {
        ok: parsed.ok,
        message: parsed.message,
        errorCode: parsed.errorCode,
        resultStatus: parsed.resultStatus,
        enabled: parsed.enabled,
        percent: parsed.percent,
        auto: parsed.auto,
        permitted: parsed.permitted,
        packageName: parsed.packageName,
        appName: parsed.appName,
        contacts: parsed.contacts,
        files: parsed.files,
      };
    }
  } catch {
    // Legacy string fallback
  }
  const lower = raw.toLowerCase();
  const isErr =
    lower.includes("error") ||
    lower.includes("denied") ||
    lower.includes("not installed") ||
    lower.includes("required") ||
    lower.includes("no camera");
  return {
    ok: !isErr,
    message: raw,
    errorCode: isErr ? "ACTION_FAILED" : undefined,
    resultStatus: isErr ? "failed" : "success",
  };
}

export function toBridgeExecutionResult(res: NativeJsonResponse): CommandExecutionResult {
  const resultStatus = mapErrorCodeToResultStatus(res.ok, res.errorCode, res.resultStatus);
  if (res.ok) {
    return {
      ok: true,
      status: "executed",
      resultStatus,
      message: res.message,
      data: res as unknown as Record<string, unknown>,
    };
  }
  const status =
    resultStatus === "permission_required"
      ? "permission_denied"
      : resultStatus === "unsupported"
        ? "restricted"
        : "failed";
  return {
    ok: false,
    status,
    resultStatus,
    message: res.message,
    data: res as unknown as Record<string, unknown>,
  };
}

export interface PermissionSummary {
  nativeAndroid: boolean;
  permissions: Record<string, boolean | string>;
}

export async function getPermissionStatus(): Promise<PermissionSummary> {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.getPermissionStatus) {
    try {
      const raw = JSON.parse(window.JarvisAndroid.getPermissionStatus()) as Record<
        string,
        boolean | string
      >;
      return { nativeAndroid: true, permissions: raw };
    } catch {
      return { nativeAndroid: true, permissions: { status: "unknown" } };
    }
  }

  const perms: Record<string, boolean | string> = {};
  if (typeof navigator !== "undefined" && navigator.permissions?.query) {
    for (const name of ["microphone", "camera", "notifications"] as const) {
      try {
        const res = await navigator.permissions.query({ name: name as PermissionName });
        perms[name] = res.state;
      } catch {
        perms[name] = "unknown";
      }
    }
  }
  return { nativeAndroid: false, permissions: perms };
}

export function requestNativePermissions(): void {
  if (isNativeAndroidEnv() && window.JarvisAndroid) {
    window.JarvisAndroid.requestPermissions();
  }
}
