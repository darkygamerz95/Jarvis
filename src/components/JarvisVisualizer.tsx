import { useEffect, useRef } from "react";
import type { AssistantState } from "../types/jarvis";

interface JarvisVisualizerProps {
  state: AssistantState;
  audioLevel: number;
  frequencyData: Uint8Array | null;
  onToggleVoice: () => void;
  size?: "compact" | "hero";
}

const STATE_PALETTE: Record<
  AssistantState,
  { primary: string; secondary: string; glow: string; label: string }
> = {
  idle: {
    primary: "#22d3ee",
    secondary: "#3b82f6",
    glow: "rgba(34, 211, 238, 0.28)",
    label: "Standby",
  },
  listening: {
    primary: "#38bdf8",
    secondary: "#818cf8",
    glow: "rgba(56, 189, 248, 0.55)",
    label: "Listening",
  },
  processing: {
    primary: "#818cf8",
    secondary: "#c084fc",
    glow: "rgba(129, 140, 248, 0.5)",
    label: "Processing",
  },
  speaking: {
    primary: "#06b6d4",
    secondary: "#60a5fa",
    glow: "rgba(6, 182, 212, 0.55)",
    label: "Speaking",
  },
  vision: {
    primary: "#34d399",
    secondary: "#22d3ee",
    glow: "rgba(52, 211, 153, 0.48)",
    label: "Vision Active",
  },
  error: {
    primary: "#f87171",
    secondary: "#fb923c",
    glow: "rgba(248, 113, 113, 0.45)",
    label: "Attention Required",
  },
};

export function JarvisVisualizer({
  state,
  audioLevel,
  frequencyData,
  onToggleVoice,
  size = "hero",
}: JarvisVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const palette = STATE_PALETTE[state];
  const dim = size === "hero" ? 260 : 180;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let phase = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const targetW = dim * dpr;
      if (canvas.width !== targetW) {
        canvas.width = targetW;
        canvas.height = targetW;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, dim, dim);

      const cx = dim / 2;
      const cy = dim / 2;
      const baseRadius = size === "hero" ? 72 : 50;
      const speed =
        state === "processing" ? 0.065 : state === "listening" || state === "speaking" ? 0.04 : 0.015;
      phase += speed;

      // Subtle radial core aura
      const grad = ctx.createRadialGradient(cx, cy, baseRadius * 0.15, cx, cy, baseRadius * 1.45);
      grad.addColorStop(0, palette.glow);
      grad.addColorStop(1, "rgba(4, 8, 20, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Segmented outer HUD arc
      const arcSegments = 3;
      for (let i = 0; i < arcSegments; i++) {
        const start = phase + (i * Math.PI * 2) / arcSegments;
        ctx.strokeStyle = i % 2 === 0 ? palette.primary : palette.secondary;
        ctx.lineWidth = 2.2;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius + 24, start, start + Math.PI * 0.42);
        ctx.stroke();
      }

      // Counter-rotating inner precision tick ring
      const ticks = 36;
      for (let i = 0; i < ticks; i++) {
        const angle = -phase * 0.6 + (i * Math.PI * 2) / ticks;
        const freqSample =
          frequencyData && frequencyData.length > 0
            ? frequencyData[i % frequencyData.length] / 255
            : audioLevel * (0.4 + 0.6 * Math.abs(Math.sin(phase * 3 + i)));
        const barLen =
          state === "listening" || state === "speaking"
            ? 4 + freqSample * (size === "hero" ? 26 : 18)
            : state === "processing"
              ? 4 + Math.abs(Math.sin(phase * 2 + i * 0.5)) * 12
              : 4;

        const r1 = baseRadius + 4;
        const r2 = r1 + barLen;
        ctx.strokeStyle = i % 3 === 0 ? palette.secondary : palette.primary;
        ctx.globalAlpha = state === "idle" ? 0.4 : 0.88;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
        ctx.stroke();
      }

      // Core iris ring
      const pulseOffset =
        state === "speaking" || state === "listening"
          ? audioLevel * 9
          : Math.sin(phase * 2) * 2;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius - 12 + pulseOffset * 0.35, 0, Math.PI * 2);
      ctx.stroke();

      // Inner crystal core circle
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = palette.primary;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius - 22 + pulseOffset * 0.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [state, audioLevel, frequencyData, palette, dim, size]);

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={`Toggle J.A.R.V.I.S. voice assistant (${palette.label})`}
        className="relative group flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-transform active:scale-[0.98]"
        style={{ width: dim, height: dim }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: dim, height: dim }}
          className="block pointer-events-none"
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="font-display text-xs tracking-[0.22em] text-cyan-200/90 font-semibold">
            J.A.R.V.I.S.
          </span>
          <span className="mt-1 text-[11px] font-medium text-slate-300/90">
            {palette.label}
          </span>
        </div>
      </button>
    </div>
  );
}
