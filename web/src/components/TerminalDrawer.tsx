import { useEffect, useRef, useState } from "react";
import { RotateCw, TerminalSquare, X } from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

interface Props {
  height: number;
  projectId?: string;
  projectTitle?: string;
  projectDir?: string;
  onClose: () => void;
}

export function TerminalDrawer({ height, projectId, projectTitle, projectDir, onClose }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<"connecting" | "open" | "closed">("connecting");
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      theme: { background: "#09090b", foreground: "#e4e4e7", cursor: "#38bdf8", selectionBackground: "#0284c755" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const qs = new URLSearchParams({ cols: String(term.cols || 100), rows: String(term.rows || 20) });
    if (projectId) qs.set("project_id", projectId);
    const ws = new WebSocket(`${proto}//${window.location.host}/api/terminal/ws?${qs.toString()}`);
    wsRef.current = ws;
    setStatus("connecting");

    ws.onopen = () => {
      setStatus("open");
      fit.fit();
      ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      term.focus();
    };
    ws.onmessage = (ev) => term.write(ev.data);
    ws.onclose = () => { setStatus("closed"); term.writeln("\r\n\x1b[90m[Terminal disconnected — click Reconnect to resume]\x1b[0m"); };
    const sub = term.onData((data) => { if (ws.readyState === WebSocket.OPEN) ws.send(data); });

    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      } catch { /* ignore resize race */ }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      sub.dispose();
      ws.close();
      term.dispose();
    };
  }, [projectId, seq]);

  return (
    <div style={{ height }} className="flex shrink-0 flex-col border-t border-zinc-800 bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-900/80 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2 text-zinc-300">
          <TerminalSquare className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span className="font-semibold">Terminal</span>
          <span className={`h-2 w-2 rounded-full ${status === "open" ? "bg-emerald-400" : status === "connecting" ? "bg-amber-400" : "bg-zinc-500"}`} />
          <span className="mono truncate text-zinc-400">{projectDir || projectTitle || "~"}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setSeq((s) => s + 1)} className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-zinc-300 hover:bg-zinc-800" title="Reconnect shell">
            <RotateCw className="h-3 w-3" /> Reconnect
          </button>
          <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white" title="Hide terminal (Ctrl + `)">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden px-2 py-1" />
    </div>
  );
}
