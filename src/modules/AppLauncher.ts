import type { CommandExecutionResult } from "../types/jarvis";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "./PermissionManager";

export const KNOWN_ANDROID_APPS = [
  { name: "YouTube", packageName: "com.google.android.youtube", webFallbackUrl: "https://www.youtube.com" },
  { name: "Chrome", packageName: "com.android.chrome", webFallbackUrl: "https://www.google.com" },
  { name: "Instagram", packageName: "com.instagram.android", webFallbackUrl: "https://www.instagram.com" },
  { name: "Minecraft", packageName: "com.mojang.minecraftpe", webFallbackUrl: "" },
  { name: "Camera", packageName: "com.android.camera", webFallbackUrl: "" },
  { name: "Gallery", packageName: "com.google.android.apps.photos", webFallbackUrl: "https://photos.google.com" },
  { name: "Settings", packageName: "com.android.settings", webFallbackUrl: "" },
  { name: "Calculator", packageName: "com.google.android.calculator", webFallbackUrl: "" },
  { name: "WhatsApp", packageName: "com.whatsapp", webFallbackUrl: "https://wa.me/" },
  { name: "BGMI", packageName: "com.pubg.imobile", webFallbackUrl: "" },
  { name: "Genshin Impact", packageName: "com.HoYoverse.GenshinImpact", webFallbackUrl: "" },
  { name: "Spotify", packageName: "com.spotify.music", webFallbackUrl: "https://open.spotify.com" },
  { name: "Gmail", packageName: "com.google.android.gm", webFallbackUrl: "https://mail.google.com" },
  { name: "Google Maps", packageName: "com.google.android.apps.maps", webFallbackUrl: "https://maps.google.com" },
];

export function refreshDeviceAppIndex(): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.refreshAppIndex) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.refreshAppIndex()));
  }
  return {
    ok: false,
    status: "restricted",
    message: "Installed app indexing requires the J.A.R.V.I.S. Android APK.",
  };
}

export function launchApplication(appQuery: string): CommandExecutionResult {
  const cleanQuery = appQuery
    .trim()
    .replace(/^(?:can you|could you|please|i want to use|open|launch|start)\s+/i, "")
    .replace(/^(?:my|the|app)\s+/i, "")
    .replace(/\s+app$/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();

  if (!cleanQuery) {
    return {
      ok: false,
      status: "failed",
      resultStatus: "failed",
      message: "Please tell me which application to open.",
    };
  }

  if (isNativeAndroidEnv() && window.JarvisAndroid) {
    const res = parseNativeBridgeJson(window.JarvisAndroid.launchAppByNameOrPackage(cleanQuery));
    if (res.ok) {
      void fetch("/api/apps/usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appName: res.appName || cleanQuery,
          packageName: res.packageName || "",
        }),
      }).catch(() => undefined);
    }
    return toBridgeExecutionResult(res);
  }

  // Never construct Play Store `intent:#Intent;package=...;end` URIs on mobile browsers.
  const lower = cleanQuery.toLowerCase();
  const match = KNOWN_ANDROID_APPS.find(
    (a) => a.name.toLowerCase() === lower || a.name.toLowerCase().includes(lower)
  );

  if (match && match.webFallbackUrl.startsWith("http")) {
    const link = document.createElement("a");
    link.href = match.webFallbackUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.click();
    void fetch("/api/apps/usage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appName: match.name, packageName: match.packageName }),
    }).catch(() => undefined);
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `Opened ${match.name} in browser.`,
      data: { appName: match.name, packageName: match.packageName },
    };
  }

  return {
    ok: false,
    status: "restricted",
    resultStatus: "unsupported",
    message: `Launching installed app "${cleanQuery}" directly requires the J.A.R.V.I.S. Android APK (PackageManager).`,
  };
}

export function openDeepLinkOrWebsite(rawUrl: string): CommandExecutionResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      status: "failed",
      resultStatus: "failed",
      message: "No URL or deep link provided.",
    };
  }

  const normalized = /^https?:\/\//i.test(trimmed) || /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  if (isNativeAndroidEnv() && window.JarvisAndroid?.openDeepLink) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.openDeepLink(normalized)));
  }

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        ok: false,
        status: "restricted",
        resultStatus: "unsupported",
        message: `Deep link "${parsed.protocol}" requires the J.A.R.V.I.S. Android APK.`,
      };
    }
    const link = document.createElement("a");
    link.href = parsed.toString();
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.click();
    return {
      ok: true,
      status: "executed",
      resultStatus: "success",
      message: `Opened ${parsed.hostname}.`,
    };
  } catch {
    return {
      ok: false,
      status: "failed",
      resultStatus: "failed",
      message: `Invalid URL: "${rawUrl}".`,
    };
  }
}

export function openPlayStoreSearch(query: string): CommandExecutionResult {
  const clean = query.trim();
  if (isNativeAndroidEnv() && window.JarvisAndroid?.openPlayStore) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.openPlayStore(clean)));
  }
  const url = `https://play.google.com/store/search?q=${encodeURIComponent(clean)}&c=apps`;
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.click();
  return {
    ok: true,
    status: "executed",
    resultStatus: "success",
    message: `Opened Google Play Store search for "${clean}".`,
  };
}
