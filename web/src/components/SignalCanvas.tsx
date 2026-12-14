import { useEffect, useRef, useState } from "react";
import type { SignalPayload } from "../types";

const PALETTE = ["#38bdf8", "#a78bfa", "#34d399", "#fb923c", "#f472b6", "#facc15"];

interface Props {
  data: SignalPayload | null;
  activeChannels: string[];
  highlightRange?: [number, number];
  onSelectRange?: (range: [number, number] | undefined) => void;
  onCursorTime?: (t: number | null) => void;
}

export function SignalCanvas({
  data,
  activeChannels,
  highlightRange,
  onSelectRange,
  onCursorTime,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [dragStart, setDragStart] = useState<number | null>(null);
  const [dragEnd, setDragEnd] = useState<number | null>(null);

  const tMin = data?.t_min ?? 0;
  const tMax = data && data.t_max > data.t_min ? data.t_max : 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    const padL = 44;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);

    const toX = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * plotW;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, w, h);

    // Grid
    ctx.strokeStyle = "rgba(63,63,70,0.45)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#71717a";
    ctx.font = "11px ui-monospace, monospace";
    for (let i = 0; i <= 5; i++) {
      const t = tMin + ((tMax - tMin) * i) / 5;
      const x = toX(t);
      ctx.fillText(`${t.toFixed(1)}s`, x - 14, h - 8);
    }

    // Highlight anomaly window (e.g. from Quality Audit or Agent UI action)
    if (highlightRange) {
      const x1 = toX(Math.max(tMin, highlightRange[0]));
      const x2 = toX(Math.min(tMax, highlightRange[1]));
      ctx.fillStyle = "rgba(249, 115, 22, 0.2)";
      ctx.fillRect(x1, padT, Math.max(4, x2 - x1), plotH);
      ctx.strokeStyle = "rgba(249, 115, 22, 0.85)";
      ctx.strokeRect(x1, padT, Math.max(4, x2 - x1), plotH);
    }

    // Active drag brush
    if (dragStart !== null && dragEnd !== null) {
      const x1 = toX(Math.min(dragStart, dragEnd));
      const x2 = toX(Math.max(dragStart, dragEnd));
      ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
      ctx.fillRect(x1, padT, x2 - x1, plotH);
    }

    // Draw each selected channel normalized cleanly into [0, 1] for multi-unit comparison
    const channels = activeChannels.filter((c) => data.series[c]);
    channels.forEach((ch, idx) => {
      const s = data.series[ch];
      if (!s || s.t.length < 2) return;
      let vMin = Infinity;
      let vMax = -Infinity;
      for (const v of s.v) {
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
      const span = vMax - vMin || 1;
      ctx.strokeStyle = PALETTE[idx % PALETTE.length];
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < s.t.length; i++) {
        const x = toX(s.t[i]);
        const norm = (s.v[i] - vMin) / span;
        const y = padT + plotH - norm * (plotH - 8) - 4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });

    // Crosshair
    if (hoverT !== null) {
      const cx = toX(hoverT);
      ctx.strokeStyle = "rgba(228,228,231,0.5)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [data, activeChannels, highlightRange, hoverT, dragStart, dragEnd, tMin, tMax]);

  const xToTime = (clientX: number): number => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return tMin;
    const plotW = Math.max(10, rect.width - 58);
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left - 44) / plotW));
    return tMin + ratio * (tMax - tMin);
  };

  const sampleAt = (ch: string, t: number): string => {
    const s = data?.series[ch];
    if (!s || !s.t.length) return "-";
    let lo = 0;
    let hi = s.t.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (s.t[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return s.v[lo]?.toFixed(3) ?? "-";
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-3 mono">
          {activeChannels.map((ch, idx) => (
            <span key={ch} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
              />
              <span className="text-zinc-200">{ch}</span>
              {hoverT !== null && <span className="text-zinc-400">{sampleAt(ch, hoverT)}</span>}
            </span>
          ))}
        </div>
        <span className="mono text-[11px] text-zinc-500">
          {hoverT !== null ? `t = ${hoverT.toFixed(3)}s` : "Drag to select window · 60fps LTTB Canvas"}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="h-56 w-full cursor-crosshair rounded-lg border border-zinc-800"
        onMouseMove={(e) => {
          const t = xToTime(e.clientX);
          setHoverT(t);
          onCursorTime?.(t);
          if (dragStart !== null) setDragEnd(t);
        }}
        onMouseLeave={() => {
          setHoverT(null);
          onCursorTime?.(null);
        }}
        onMouseDown={(e) => {
          const t = xToTime(e.clientX);
          setDragStart(t);
          setDragEnd(t);
        }}
        onMouseUp={() => {
          if (dragStart !== null && dragEnd !== null) {
            const a = Math.min(dragStart, dragEnd);
            const b = Math.max(dragStart, dragEnd);
            onSelectRange?.(b - a > 0.05 ? [Number(a.toFixed(3)), Number(b.toFixed(3))] : undefined);
          }
          setDragStart(null);
          setDragEnd(null);
        }}
      />
    </div>
  );
}
