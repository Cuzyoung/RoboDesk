import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Moon, Radar, RefreshCw, Send, Sparkles, Trash2, X } from "lucide-react";
import { api } from "../api";
import type { MemoryEntry } from "../types";

interface Props { projectId?: string; onClose: () => void; onCompleted: () => void; onOpenMind: () => void; }
type StepState = { status: "idle" | "running" | "done"; detail: string };
type LogItem = { kind: "steer" | "applied" | "deleted" | "error"; text: string };

export function SleepSummaryModal({ projectId, onClose, onCompleted, onOpenMind }: Props) {
  const [running, setRunning] = useState(false);
  const [includeRadar, setIncludeRadar] = useState(true);
  const [steps, setSteps] = useState<Record<string, StepState>>({
    scan: { status: "idle", detail: "Waiting to scan chats" },
    distill: { status: "idle", detail: "Waiting for DeepSeek" },
    radar: { status: "idle", detail: "Optional daily arXiv cs.RO screen" },
  });
  const [priors, setPriors] = useState<MemoryEntry[]>([]);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [summary, setSummary] = useState("");
  const [steerInput, setSteerInput] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const startedRef = useRef(false);

  const runStream = async (prompt = "", withRadar = includeRadar, reset = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    if (reset) {
      setPriors([]); setLogs([]); setSummary("");
      setSteps({
        scan: { status: "idle", detail: "Waiting to scan chats" },
        distill: { status: "idle", detail: "Waiting for DeepSeek" },
        radar: { status: "idle", detail: withRadar ? "Queued after consolidation" : "Skipped" },
      });
    }
    try {
      await api.streamSleep(prompt, withRadar, (ev) => {
        if (ev.type === "step") setSteps((prev) => ({ ...prev, [ev.step]: { status: ev.status, detail: ev.detail } }));
        else if (ev.type === "prior" && ev.entry) setPriors((prev) => [ev.entry, ...prev.filter((x) => x.id !== ev.entry.id)]);
        else if (ev.type === "prior_deleted") setLogs((prev) => [...prev, { kind: "deleted", text: `Removed prior: ${ev.title}` }]);
        else if (ev.type === "steer_applied") setLogs((prev) => [...prev, { kind: "applied", text: `DeepSeek applying: ${(ev.prompts || []).join(" / ")}` }]);
        else if (ev.type === "summary") setSummary(ev.text || "");
        else if (ev.type === "error") setLogs((prev) => [...prev, { kind: "error", text: ev.message || "Sleep summary error" }]);
        else if (ev.type === "done") { if (ev.summary) setSummary(ev.summary); onCompleted(); }
      }, ctrl.signal, projectId);
    } catch (e: any) {
      if (e?.name !== "AbortError") setLogs((prev) => [...prev, { kind: "error", text: e?.message || "Stream disconnected" }]);
    } finally { setRunning(false); }
  };

  useEffect(() => {
    if (!startedRef.current) { startedRef.current = true; runStream("", true, true); }
    return () => { abortRef.current?.abort(); };
  }, []);

  const submitSteer = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = steerInput.trim();
    if (!text) return;
    setSteerInput("");
    if (running) {
      setLogs((prev) => [...prev, { kind: "steer", text: `Queued live prompt: "${text}"` }]);
      try { await api.steerSleep(text); } catch (err: any) { setLogs((prev) => [...prev, { kind: "error", text: err?.message || "Failed to queue prompt" }]); }
    } else {
      setLogs((prev) => [...prev, { kind: "steer", text: `Follow-up prompt: "${text}"` }]);
      runStream(text, false, false);
    }
  };

  const stepIcon = (st: StepState["status"]) => st === "running" ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" /> : st === "done" ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <span className="h-4 w-4 shrink-0 rounded-full border border-zinc-700" />;

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div onClick={(e) => e.stopPropagation()} className="apple-modal flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-400/15 text-amber-300"><Moon className="h-4 w-4" /></div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-[#F5F5F7]">Sleep-Time Summary</h2>
              <p className="text-[11px] text-[#98989D]">DeepSeek live bedtime consolidation · steer anytime with a prompt</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="apple-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] text-[#D1D1D6]">
              <input type="checkbox" checked={includeRadar} onChange={(e) => setIncludeRadar(e.target.checked)} disabled={running} />
              <Radar className="h-3 w-3 text-[#64D2FF]" /> arXiv Radar
            </label>
            <button onClick={() => runStream("", includeRadar, true)} disabled={running} title="Re-run full bedtime summary" className="apple-btn rounded-full p-1.5 text-[#D1D1D6] disabled:opacity-40"><RefreshCw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} /></button>
            <button onClick={onClose} className="apple-btn rounded-full p-1.5 text-[#98989D] hover:text-white"><X className="h-3.5 w-3.5" /></button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
            {([["scan", "1. Scan Unconsolidated Chats"], ["distill", "2. DeepSeek Prior Distillation"], ["radar", "3. Daily arXiv cs.RO Radar"]] as const).map(([k, title]) => (
              <div key={k} className="flex items-start gap-2.5 text-xs">
                {stepIcon(steps[k].status)}
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-zinc-100">{title}</div>
                  <div className="text-zinc-400">{steps[k].detail}</div>
                </div>
              </div>
            ))}
          </div>

          {summary && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-200"><Sparkles className="h-3.5 w-3.5" /> Bedtime Recap</div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">{summary}</div>
            </div>
          )}

          {logs.length > 0 && (
            <div className="space-y-1.5">
              {logs.map((l, idx) => (
                <div key={idx} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs ${l.kind === "error" ? "bg-rose-500/15 text-rose-200" : l.kind === "deleted" ? "bg-zinc-900 text-zinc-400" : l.kind === "applied" ? "bg-emerald-500/15 text-emerald-200" : "bg-sky-500/15 text-sky-200"}`}>
                  {l.kind === "deleted" && <Trash2 className="h-3 w-3 shrink-0" />}
                  <span>{l.text}</span>
                </div>
              ))}
            </div>
          )}

          {priors.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
                <span>Saved / Updated Priors ({priors.length})</span>
                <button onClick={() => { onClose(); onOpenMind(); }} className="text-sky-400 hover:underline">Open Memory Pack →</button>
              </div>
              {priors.map((p) => (
                <div key={p.id} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
                  <div className="flex items-center gap-2">
                    <span className={`mono rounded px-1.5 py-0.5 text-[10px] ${p.scope === "project" ? "bg-sky-500/20 text-sky-300" : "bg-amber-500/15 text-amber-300"}`}>{p.scope === "project" ? "project" : "global"}</span>
                    <span className="mono rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">{p.domain}</span>
                    <span className="text-xs font-semibold text-white">{p.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-300">{p.content}</p>
                  {p.fix && <p className="mt-1 text-[11px] text-emerald-300">Fix: {p.fix}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={submitSteer} className="border-t border-zinc-800 bg-zinc-900/40 p-3.5">
          <div className="flex items-center gap-2">
            <input value={steerInput} onChange={(e) => setSteerInput(e.target.value)}
              placeholder={running ? "Steer DeepSeek live while it runs (e.g. 'Focus on Franka latency & remember tomorrow's ablation')..." : "Send a follow-up prompt to refine summary, add a prior, or remove one..."}
              className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none" />
            <button type="submit" disabled={!steerInput.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-40">
              <Send className="h-3.5 w-3.5" /> {running ? "Steer Live" : "Refine"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
