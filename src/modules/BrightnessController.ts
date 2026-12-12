import type { CommandExecutionResult } from "../types/jarvis";
import {
  isNativeAndroidEnv,
  parseNativeBridgeJson,
  toBridgeExecutionResult,
} from "./PermissionManager";

export function adjustDeviceBrightness(params: {
  percent?: number;
  delta?: number;
  auto?: boolean;
}): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid) {
    if (typeof params.auto === "boolean" && window.JarvisAndroid.setAutoBrightness) {
      return toBridgeExecutionResult(
        parseNativeBridgeJson(window.JarvisAndroid.setAutoBrightness(params.auto))
      );
    }
    if (typeof params.percent === "number") {
      return toBridgeExecutionResult(
        parseNativeBridgeJson(window.JarvisAndroid.setBrightness(params.percent))
      );
    }
    if (typeof params.delta === "number" && window.JarvisAndroid.adjustBrightness) {
      return toBridgeExecutionResult(
        parseNativeBridgeJson(window.JarvisAndroid.adjustBrightness(params.delta))
      );
    }
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.setBrightness(75)));
  }
  return {
    ok: false,
    status: "restricted",
    message:
      "Screen brightness control requires Android WRITE_SETTINGS permission inside the J.A.R.V.I.S. APK.",
  };
}

export function getDeviceBrightnessState(): CommandExecutionResult {
  if (isNativeAndroidEnv() && window.JarvisAndroid?.getBrightnessState) {
    return toBridgeExecutionResult(parseNativeBridgeJson(window.JarvisAndroid.getBrightnessState()));
  }
  return {
    ok: false,
    status: "restricted",
    message: "Reading system screen brightness requires the J.A.R.V.I.S. Android APK.",
  };
}
