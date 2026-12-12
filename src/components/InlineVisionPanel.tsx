import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import jsQR from "jsqr";
import { Camera, Monitor, QrCode, RefreshCw, Scan, Upload, X } from "lucide-react";
import { isNativeAndroid } from "../services/deviceBridge";

export type InlineVisionMode = "camera" | "screen" | "qr";

interface InlineVisionPanelProps {
  mode: InlineVisionMode;
  prompt: string;
  onClose: () => void;
  onVisionResult: (userPrompt: string, analysis: string, imagePreview?: string) => Promise<void>;
  onError: (msg: string) => Promise<void>;
}

export function InlineVisionPanel({
  mode,
  prompt,
  onClose,
  onVisionResult,
  onError,
}: InlineVisionPanelProps) {
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [streamReady, setStreamReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qrDecoded, setQrDecoded] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState(prompt);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const qrTimerRef = useRef<number | null>(null);

  const stopTracks = useCallback(() => {
    if (qrTimerRef.current) {
      window.clearInterval(qrTimerRef.current);
      qrTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStreamReady(false);
  }, []);

  const startCameraStream = useCallback(
    async (facing: "environment" | "user") => {
      stopTracks();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStreamReady(true);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? `Camera access failed: ${err.message}`
            : "Camera permission was denied.";
        await onError(msg);
      }
    },
    [onError, stopTracks]
  );

  const startScreenStream = useCallback(async () => {
    stopTracks();
    if (isNativeAndroid() && window.JarvisAndroid) {
      window.JarvisAndroid.startScreenVision();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      await onError(
        "Live screen sharing is restricted in mobile webviews. Upload a screenshot below or use the Android APK MediaProjection bridge."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      streamRef.current = stream;
      stream.getVideoTracks()[0].onended = () => {
        stopTracks();
      };
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setStreamReady(true);
    } catch (err: unknown) {
      await onError(
        err instanceof Error
          ? `Screen capture was not approved: ${err.message}`
          : "Screen capture cancelled."
      );
    }
  }, [onError, stopTracks]);

  useEffect(() => {
    setCustomPrompt(prompt);
    if (mode === "screen") {
      void startScreenStream();
    } else {
      void startCameraStream(facingMode);
    }
    return () => stopTracks();
  }, [mode, prompt, facingMode, startCameraStream, startScreenStream, stopTracks]);

  // Listen for native Android ScreenCaptureService OCR result
  useEffect(() => {
    window.__jarvisScreenCapture = async (payload) => {
      const ocrText = payload.ocrText || "";
      const img = payload.imageBase64 || "";
      if (img) {
        await analyzeFrame(img, customPrompt || "Explain what is on my screen.");
      } else if (ocrText) {
        await onVisionResult(customPrompt, `Screen text detected: ${ocrText}`);
      }
      onClose();
    };
    return () => {
      delete window.__jarvisScreenCapture;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customPrompt]);

  // Offline QR scanner loop
  useEffect(() => {
    if (mode !== "qr" || !streamReady) return;
    qrTimerRef.current = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0) return;
      const canvas = canvasRef.current || document.createElement("canvas");
      canvasRef.current = canvas;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(data.data, data.width, data.height);
      if (code?.data) {
        setQrDecoded(code.data);
        stopTracks();
        void onVisionResult("Scan QR code", `QR code decoded: ${code.data}`);
      }
    }, 280);
    return () => {
      if (qrTimerRef.current) window.clearInterval(qrTimerRef.current);
    };
  }, [mode, streamReady, onVisionResult, stopTracks]);

  const captureFrameDataUrl = (): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
    const canvas = canvasRef.current || document.createElement("canvas");
    canvasRef.current = canvas;
    const scale = Math.min(1, 960 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  };

  const analyzeFrame = async (dataUrl: string, queryText: string) => {
    setBusy(true);
    try {
      const resp = await fetch("/api/vision/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: "image/jpeg",
          mode: mode === "screen" ? "screen" : "camera",
          prompt: queryText,
        }),
      });
      const data = (await resp.json()) as { analysis?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || "Vision analysis failed.");
      stopTracks();
      await onVisionResult(queryText, data.analysis || "No details detected.", dataUrl);
      onClose();
    } catch (err: unknown) {
      await onError(err instanceof Error ? err.message : "Vision analysis failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void analyzeFrame(reader.result, customPrompt);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="rounded-2xl bg-[#070f23]/95 border border-cyan-500/35 p-4 space-y-3 shadow-xl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-cyan-200">
          {mode === "screen" ? (
            <Monitor className="h-4 w-4 text-indigo-300" />
          ) : mode === "qr" ? (
            <QrCode className="h-4 w-4 text-emerald-300" />
          ) : (
            <Camera className="h-4 w-4 text-cyan-300" />
          )}
          <span>
            {mode === "screen"
              ? "Screen Vision Active (User Approved)"
              : mode === "qr"
                ? "Camera QR Scanner Active"
                : "Camera Vision Active"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            stopTracks();
            onClose();
          }}
          aria-label="Close vision capture"
          className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-white flex items-center justify-center"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="relative aspect-video w-full max-h-[220px] overflow-hidden rounded-xl bg-[#030610] border border-slate-800 flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-contain ${streamReady ? "block" : "hidden"}`}
        />
        {!streamReady && (
          <p className="text-xs text-slate-400 px-4 text-center">
            {mode === "screen"
              ? "Waiting for screen approval, or upload a screenshot below."
              : "Initializing camera sensor…"}
          </p>
        )}
      </div>

      {qrDecoded && (
        <p className="text-xs font-mono text-emerald-300 break-all">
          Decoded: {qrDecoded}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          placeholder="What should J.A.R.V.I.S. look for?"
          className="flex-1 min-w-[160px] min-h-[40px] rounded-xl bg-[#040917] border border-slate-700 px-3 text-xs text-white"
        />

        {mode !== "screen" && streamReady && (
          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
            className="min-h-[40px] px-3 rounded-xl border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Flip
          </button>
        )}

        {streamReady && mode !== "qr" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const frame = captureFrameDataUrl();
              if (frame) void analyzeFrame(frame, customPrompt);
            }}
            className="min-h-[40px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
          >
            <Scan className="h-3.5 w-3.5" />
            {busy ? "Analyzing…" : "Capture & Analyze"}
          </button>
        )}

        <label className="min-h-[40px] px-3 rounded-xl border border-slate-700 hover:bg-slate-800/60 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer">
          <Upload className="h-3.5 w-3.5" />
          Upload Image
          <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
        </label>
      </div>
    </div>
  );
}
