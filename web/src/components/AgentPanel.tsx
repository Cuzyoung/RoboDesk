import { useEffect, useMemo, useRef, useState } from "react";
// @ts-ignore transitive dep from markmap-lib
import MarkdownIt from "markdown-it";
// @ts-ignore transitive dep from markmap-lib
import katex from "katex";
import { Activity, BookMarked, Bot, Brain, ChevronDown, ChevronRight, Code2, Eye, FileEdit, ImagePlus, Moon, Search, Send, Settings, Sparkles, Square, Star, Terminal, ThumbsDown, ThumbsUp, Wrench, X } from "lucide-react";
import { api } from "../api";
import type { ChatMessage, CliSlashCmd, MemoryHit, PublicConfig, SkillInfo, TraceStep, UIAction, ViewportContext } from "../types";

interface Props {
  mode: "full" | "side";
  sideWidth?: number;
  sessionId?: string;
  sessionTitle?: string;
  viewport: ViewportContext;
  config: PublicConfig | null;
  skills: SkillInfo[];
  providerLabel: string;
  isOfflineMode: boolean;
  externalPrompt?: { text: string; seq: number } | null;
  onSessionChange: (id: string) => void;
  onNewSession: () => Promise<void>;
  onQuickConfig: (patch: Record<string, any>) => Promise<PublicConfig>;
  onUIAction: (action: UIAction) => void;
  onOpenFilePath?: (path: string) => void;
  onRefreshAll: () => void;
  onOpenSettings: () => void;
  onOpenMind: () => void;
  onOpenSleep: () => void;
}

// Original frameless flat geometric duotone icons crafted for RoboDesk
const IdeaFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-6 w-6 shrink-0" fill="none">
    <path d="M18 4L20.8 13.2L30 16L20.8 18.8L18 28L15.2 18.8L6 16L15.2 13.2L18 4Z" fill="#F59E0B" />
    <circle cx="29" cy="8" r="3" fill="#FDE68A" />
    <circle cx="8" cy="27" r="2.5" fill="#FBBF24" fillOpacity="0.7" />
    <path d="M21 26L28 30" stroke="#FCD34D" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

const TrajectoryFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-6 w-6 shrink-0" fill="none">
    <path d="M4 25C9 25 10 10 16 10C21 10 21 23 26 23C29 23 30 16 32 13" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
    <path d="M5 29H31" stroke="#0EA5E9" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
    <circle cx="16" cy="10" r="3.5" fill="#0284C7" />
    <circle cx="32" cy="13" r="3" fill="#7DD3FC" />
  </svg>
);

const CodeFlowFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-6 w-6 shrink-0" fill="none">
    <rect x="4" y="8" width="11" height="8" rx="2.5" fill="#10B981" />
    <rect x="21" y="8" width="11" height="8" rx="2.5" fill="#6EE7B7" />
    <rect x="12" y="21" width="12" height="8" rx="2.5" fill="#059669" />
    <path d="M15 12H21M26 16V19C26 20.5 25 22 24 22.5M10 16V19C10 20.5 11 22 12 22.5" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

const PaperFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-6 w-6 shrink-0" fill="none">
    <path d="M8 6C8 4.9 8.9 4 10 4H21L28 11V30C28 31.1 27.1 32 26 32H10C8.9 32 8 31.1 8 30V6Z" fill="#7C3AED" />
    <path d="M21 4V11H28L21 4Z" fill="#C4B5FD" />
    <rect x="12" y="16" width="12" height="2.4" rx="1.2" fill="#EDE9FE" />
    <rect x="12" y="21" width="8" height="2.4" rx="1.2" fill="#DDD6FE" />
    <circle cx="24" cy="25" r="2.6" fill="#38BDF8" />
  </svg>
);

const STARTER_CARDS = [
  { icon: IdeaFlatIcon, title: "Brainstorm Ideas", subtitle: "VLA & manipulation hypotheses", prompt: "Brainstorm 3 publishable research ideas in Manipulation / VLA and outline the hardest experimental bottleneck for each." },
  { icon: TrajectoryFlatIcon, title: "Inspect Trajectories", subtitle: "Format, episodes & anomalies", prompt: "Find my local robot trajectory / dataset folders, inspect their format and episode counts, and mount them onto the RoboDesk sidebar via MCP." },
  { icon: CodeFlowFlatIcon, title: "Map Robotics Code", subtitle: "Trace obs -> policy -> action", prompt: "Walk through my local robotics repository, trace the Observation -> Policy -> Action dataflow, and mount the repo onto my desk." },
  { icon: PaperFlatIcon, title: "Dissect a Paper", subtitle: "12-dim card & next experiments", prompt: "Break down the active paper by Backbone, Action Space, Action Horizon, Real-World Eval, and Limitations, then suggest concrete follow-up experiments." },
];

const SIDE_PROMPTS: Record<string, string[]> = {
  data: ["Inspect the active dataset layout and schema", "Audit this dataset for anomalies and spikes"],
  papers: ["Summarize core contributions and limitations", "Compare this paper against our local dataset"],
  code: ["Trace the Policy / Data pipeline in this repo", "Explain the key logic in the active file"],
  mind: ["Propose 2 testable hypotheses from this note", "Turn this note into an actionable experiment plan"],
};

const mdEngine = new MarkdownIt({ html: false, linkify: true, breaks: true });
const FILE_CODE_RE = /^(?:file:\/\/|\/|~\/|[A-Za-z0-9_.-]+\/)[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8}(?::\d+|#L\d+(?:[-–]\d+)?)?$|^[A-Za-z0-9_.-]+\.(?:mp4|mov|webm|pdf|tex|bib|py|ts|tsx|yaml|yml|json|md|png|jpg|jpeg|svg|csv|hdf5|h5|npz|parquet)(?::\d+|#L\d+)?$/;
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const defaultLinkOpen = mdEngine.renderer.rules.link_open || ((t: any, i: number, o: any, _e: any, s: any) => s.renderToken(t, i, o));
mdEngine.renderer.rules.link_open = (tokens: any, idx: number, options: any, env: any, self: any) => {
  const href = tokens[idx].attrGet("href") || "";
  if (href.startsWith("file://") || href.startsWith("/") || (!href.startsWith("http") && !href.startsWith("mailto:") && FILE_CODE_RE.test(href))) {
    tokens[idx].attrSet("href", "#");
    tokens[idx].attrSet("data-rd-path", href);
    tokens[idx].attrSet("class", "rd-file-link px-1.5 py-0.5 rounded");
  } else {
    tokens[idx].attrSet("target", "_blank");
    tokens[idx].attrSet("rel", "noreferrer");
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};
mdEngine.renderer.rules.code_inline = (tokens: any, idx: number) => {
  const raw = tokens[idx].content || "";
  if (FILE_CODE_RE.test(raw)) return `<code class="rd-file-link" data-rd-path="${escAttr(raw)}" title="Open in RoboDesk">${mdEngine.utils.escapeHtml(raw)}</code>`;
  return `<code>${mdEngine.utils.escapeHtml(raw)}</code>`;
};
mdEngine.renderer.rules.table_open = () => '<div class="rd-table-wrap"><table>';
mdEngine.renderer.rules.table_close = () => "</table></div>";

function renderMarkdownWithMath(text: string): string {
  const placeholders: string[] = [];
  const hold = (html: string) => { const k = `RDMATHPLACEHOLDER${placeholders.length}END`; placeholders.push(html); return k; };
  // Protect fenced & inline code before extracting LaTeX math
  const protectedSrc = text.replace(/(```[\s\S]*?```|`[^`\n]+`)/g, (m) => hold(m));
  const withMath = protectedSrc
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => hold(katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false })))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, expr) => hold(katex.renderToString(expr.trim(), { displayMode: true, throwOnError: false })))
    .replace(/\\\((.+?)\\\)/g, (_, expr) => hold(katex.renderToString(expr.trim(), { displayMode: false, throwOnError: false })))
    .replace(/(?<![\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\w)/g, (_, expr) => hold(katex.renderToString(expr.trim(), { displayMode: false, throwOnError: false })));
  // Restore code spans before mdEngine parses them, keep KaTeX tokens for post-restore
  const restoredCode = withMath.replace(/RDMATHPLACEHOLDER(\d+)END/g, (full, n) => (placeholders[+n].startsWith("`") ? placeholders[+n] : full));
  const rendered: string = mdEngine.render(restoredCode);
  return rendered.replace(/RDMATHPLACEHOLDER(\d+)END/g, (_: string, n: string) => placeholders[+n] || "");
}

function FormattedText({ text, onOpenFilePath }: { text: string; onOpenFilePath?: (path: string) => void }) {
  const html = useMemo(() => renderMarkdownWithMath(text), [text]);
  return (
    <div
      className="rd-md break-words"
      onClick={(e) => {
        const el = (e.target as HTMLElement).closest("[data-rd-path]") as HTMLElement | null;
        if (el?.dataset.rdPath && onOpenFilePath) {
          e.preventDefault();
          onOpenFilePath(el.dataset.rdPath);
        }
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

type RoutedSkill = { name: string; reason: string };

function normalizeStep(raw: TraceStep | string, idx = 0): TraceStep {
  if (typeof raw === "string") {
    const kind = raw.startsWith("thought:") ? "thought" : raw.startsWith("edit:") ? "edit" : raw.startsWith("mcp:") ? "mcp" : "shell";
    const path = raw.startsWith("edit: ") ? raw.slice(6).replace(/\s*\([^)]+\)\s*$/, "").trim() : "";
    return { id: `legacy_${idx}`, kind, summary: raw.replace(/^(?:thought|shell|mcp|edit):\s*/, ""), code: kind === "shell" ? raw : "", path, status: "ok" };
  }
  const summary = raw.summary || raw.name || raw.tool || "Step";
  const kind = raw.kind || (summary.startsWith("thought:") ? "thought" : summary.startsWith("edit:") ? "edit" : summary.startsWith("mcp:") ? "mcp" : "tool");
  const code = raw.code || (raw.args && Object.keys(raw.args).length ? JSON.stringify(raw.args, null, 2) : "");
  const output = raw.output || (raw.result && typeof raw.result === "object" && Object.keys(raw.result).length > 1 ? JSON.stringify(raw.result, null, 2).slice(0, 2000) : "");
  return { ...raw, id: raw.id || `st_${idx}`, kind, summary, code, output };
}

const STEP_META: Record<string, { label: string; cls: string; Icon: any }> = {
  thought: { label: "Thought", cls: "bg-violet-500/15 text-violet-300 border-violet-500/30", Icon: Sparkles },
  code: { label: "Code", cls: "bg-sky-500/15 text-sky-300 border-sky-500/30", Icon: Code2 },
  search: { label: "Search", cls: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30", Icon: Search },
  mcp: { label: "MCP", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30", Icon: Wrench },
  edit: { label: "Edit", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", Icon: FileEdit },
  shell: { label: "Shell", cls: "bg-zinc-800 text-zinc-300 border-zinc-700", Icon: Terminal },
  tool: { label: "Tool", cls: "bg-zinc-800 text-zinc-300 border-zinc-700", Icon: Wrench },
};

function ActivityRail({ tools, hits, skills, running, onOpenFilePath, onClose }: { tools: TraceStep[]; hits: MemoryHit[]; skills: RoutedSkill[]; running: boolean; onOpenFilePath?: (path: string) => void; onClose: () => void }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState(false);
  const [voted, setVoted] = useState<Record<string, number>>({});
  const traceEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { traceEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [tools.length]);
  const vote = async (id: string, delta: number) => { await api.feedbackMemoryEntry(id, delta); setVoted((v) => ({ ...v, [id]: delta })); };
  const toggleStep = (k: string) => setOpenSteps((prev) => ({ ...prev, [k]: !(prev[k] ?? expandAll) }));

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-zinc-800/80 bg-zinc-950/90 xl:w-96">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-3.5 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
          <Activity className={`h-3.5 w-3.5 ${running ? "animate-pulse text-sky-400" : "text-zinc-400"}`} />
          Activity {running && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">Live</span>}
        </span>
        <button onClick={onClose} title="Hide activity rail" className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"><X className="h-3.5 w-3.5" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3 text-xs">
        {skills.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300/90"><Bot className="h-3.5 w-3.5" /> Routed Skills ({skills.length})</div>
            <div className="space-y-1.5">
              {skills.map((s) => (
                <div key={s.name} className="rounded-lg border border-sky-500/25 bg-sky-500/5 px-2.5 py-1.5">
                  <div className="mono font-medium text-sky-200">{s.name}</div>
                  {s.reason && <div className="mt-0.5 text-[11px] text-zinc-400">{s.reason}</div>}
                </div>
              ))}
            </div>
          </div>
        )}
        {hits.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300/90"><Brain className="h-3.5 w-3.5" /> Matched Priors ({hits.length})</div>
            <div className="space-y-1.5">
              {hits.map((h) => (
                <div key={h.id} className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2">
                  <button onClick={() => setExpanded(expanded === h.id ? null : h.id)} className="flex w-full items-center justify-between gap-1 text-left font-medium text-amber-100">
                    <span className="truncate">[{h.domain}] {h.title}</span><span className="mono shrink-0 text-[10px] text-amber-400">×{h.hit_count}</span>
                  </button>
                  {expanded === h.id && (
                    <div className="mt-2 space-y-1.5 border-t border-amber-500/20 pt-2 text-[11px] text-zinc-300">
                      <div className="leading-relaxed">{h.content}</div>
                      {h.fix && <div className="text-emerald-300">Fix: {h.fix}</div>}
                      <div className="mono text-[10px] text-zinc-500">Matched: {(h.matched_terms || []).join(", ")}</div>
                      <div className="flex gap-1.5 pt-0.5">
                        <button onClick={() => vote(h.id, 1)} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voted[h.id] === 1 ? "bg-emerald-500/30 text-emerald-200" : "bg-zinc-800 text-zinc-300 hover:text-white"}`}><ThumbsUp className="h-3 w-3" /> Helpful</button>
                        <button onClick={() => vote(h.id, -2)} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voted[h.id] === -2 ? "bg-rose-500/30 text-rose-200" : "bg-zinc-800 text-zinc-300 hover:text-white"}`}><ThumbsDown className="h-3 w-3" /> False Hit</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400"><Terminal className="h-3.5 w-3.5 text-sky-400" /> Execution Trace ({tools.length})</span>
            {tools.length > 0 && <button onClick={() => { setExpandAll((v) => !v); setOpenSteps({}); }} className="text-[10px] text-zinc-400 hover:text-sky-300">{expandAll ? "Collapse all" : "Expand all"}</button>}
          </div>
          {tools.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 px-3 py-4 text-center text-[11px] text-zinc-500">Step summaries, commands, code, and outputs for the active turn appear here.</div>
          ) : (
            <ol className="space-y-1.5">
              {tools.map((raw, i) => {
                const st = normalizeStep(raw, i);
                const k = `${st.id}_${i}`;
                const meta = STEP_META[st.kind || "tool"] || STEP_META.tool;
                const Icon = meta.Icon;
                const isRunning = st.status === "running" || (running && i === tools.length - 1 && !st.output && st.kind !== "thought");
                const hasDetails = Boolean(st.code || st.output || st.path);
                const isOpen = openSteps[k] ?? expandAll;
                return (
                  <li key={k} className={`rounded-lg border ${st.status === "error" ? "border-rose-500/40 bg-rose-500/5" : isRunning ? "border-sky-500/40 bg-sky-500/10" : "border-zinc-800/90 bg-zinc-900/60"}`}>
                    <button type="button" onClick={() => hasDetails && toggleStep(k)} className="flex w-full items-start gap-2 px-2.5 py-2 text-left">
                      <span className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.cls}`}>
                        <Icon className="h-2.5 w-2.5" /> {meta.label}
                      </span>
                      <span className="min-w-0 flex-1 text-[11px] font-medium leading-snug text-zinc-200">{st.summary}</span>
                      <span className="mt-1 flex shrink-0 items-center gap-1">
                        {isRunning && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />}
                        {hasDetails && (isOpen ? <ChevronDown className="h-3 w-3 text-zinc-500" /> : <ChevronRight className="h-3 w-3 text-zinc-500" />)}
                      </span>
                    </button>
                    {isOpen && hasDetails && (
                      <div className="space-y-2 border-t border-zinc-800/80 px-2.5 py-2 text-[11px]">
                        {st.path && onOpenFilePath && (
                          <button type="button" onClick={() => onOpenFilePath(st.path!)} className="mono inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/25">Open {st.path.split("/").pop()}</button>
                        )}
                        {st.code && (
                          <div>
                            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{st.kind === "code" ? "Code / Script" : st.kind === "mcp" ? "Tool Arguments" : st.kind === "edit" ? "Diff" : "Command"}</div>
                            <pre className="mono max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-zinc-950 p-2 text-[10px] leading-relaxed text-sky-200">{st.code}</pre>
                          </div>
                        )}
                        {st.output && (
                          <div>
                            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{st.kind === "thought" ? "Reasoning" : "Output"}</div>
                            <pre className={`max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-zinc-950 p-2 text-[10px] leading-relaxed ${st.kind === "thought" ? "font-sans text-zinc-300" : "mono text-zinc-300"}`}>{st.output}</pre>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <div ref={traceEndRef} />
        </div>
      </div>
    </aside>
  );
}

function MessageRatingBar({ msg, onRated }: { msg: ChatMessage; onRated: (rating: number, note: string) => void }) {
  const [rating, setRating] = useState(msg.rating || 0);
  const [note, setNote] = useState(msg.feedback_note || "");
  const [showNote, setShowNote] = useState(false);
  const pick = async (r: number) => { setRating(r); setShowNote(r <= 2); await api.rateMessage(msg.id, r, note); onRated(r, note); };
  const saveNote = async (e: React.FormEvent) => { e.preventDefault(); await api.rateMessage(msg.id, rating || 2, note); onRated(rating || 2, note); setShowNote(false); };
  return (
    <div className="mt-3 border-t border-zinc-800/80 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="inline-flex items-center gap-1">
          <span className="mr-1 text-zinc-500">Rate reply:</span>
          {[1, 2, 3, 4, 5].map((s) => (
            <button key={s} onClick={() => pick(s)} title={`${s} star${s > 1 ? "s" : ""}`} className="p-0.5 hover:scale-110">
              <Star className={`h-3.5 w-3.5 ${s <= rating ? "fill-amber-400 text-amber-400" : "text-zinc-600 hover:text-zinc-300"}`} />
            </button>
          ))}
          {rating > 0 && <span className="ml-1.5 text-amber-300">{rating <= 2 ? "Flagged for correction on next consolidation" : rating >= 4 ? "Prioritized for memory consolidation" : `${rating}★`}</span>}
        </div>
        {rating > 0 && !showNote && <button onClick={() => setShowNote(true)} className="text-zinc-500 hover:text-zinc-200">{note ? `Note: ${note.slice(0, 24)}` : "+ Add feedback"}</button>}
      </div>
      {showNote && (
        <form onSubmit={saveNote} className="mt-2 flex gap-2">
          <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should the agent do differently next time? (Enter to save)" className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none" />
          <button type="submit" className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-zinc-950">Save</button>
        </form>
      )}
    </div>
  );
}

export function AgentPanel({
  mode, sideWidth = 430, sessionId, sessionTitle, viewport, config, skills, providerLabel, isOfflineMode,
  externalPrompt, onSessionChange, onNewSession, onQuickConfig, onUIAction, onOpenFilePath, onRefreshAll, onOpenSettings, onOpenMind, onOpenSleep,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashNotice, setSlashNotice] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [liveTools, setLiveTools] = useState<TraceStep[]>([]);
  const [liveHits, setLiveHits] = useState<MemoryHit[]>([]);
  const [liveSkills, setLiveSkills] = useState<RoutedSkill[]>([]);
  const [turnSkills, setTurnSkills] = useState<Record<string, RoutedSkill[]>>({});
  const [openTraceMsg, setOpenTraceMsg] = useState<Record<string, boolean>>({});
  const [railOpen, setRailOpen] = useState(false);
  const [railDismissed, setRailDismissed] = useState(false);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [images, setImages] = useState<Array<{ path: string; name: string; preview: string }>>([]);
  const abortRef = useRef<AbortController | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const attachImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl.startsWith("data:image/")) return;
      try {
        const up = await api.uploadChatImage(dataUrl, file.name || "paste.png");
        setImages((prev) => [...prev.slice(-3), { path: up.path, name: up.name, preview: dataUrl }]);
      } catch { /* ignore upload error */ }
    };
    reader.readAsDataURL(file);
  };

  const stopRun = () => {
    abortRef.current?.abort();
    if (sessionId) api.stopChat(sessionId).catch(() => {});
  };

  const activeProvider = config?.model.provider || "codex_cli";
  const cliKey = activeProvider === "codex_cli" || activeProvider === "claude_cli" ? activeProvider : "api";
  const cliProfile = config?.cli?.[cliKey];

  // Two-level native "/" autocomplete: command list OR argument values (/effort, /model, /sandbox, /cli)
  const slashItems = useMemo(() => {
    if (!input.startsWith("/") || input.includes("\n")) return [];
    const parts = input.slice(1).split(/\s+/);
    const head = "/" + (parts[0] || "").toLowerCase();
    const argQ = (parts[1] || "").toLowerCase();
    if (parts.length >= 2) {
      let opts: Array<{ label: string; insert: string; desc: string; exec: boolean }> = [];
      if (head === "/effort") opts = ["default", ...(cliProfile?.efforts || ["low", "medium", "high", "xhigh"])].map((e) => ({ label: e, insert: `/effort ${e}`, desc: `Set reasoning effort to ${e}`, exec: true }));
      else if (head === "/model") opts = ["default", ...(cliProfile?.models || [])].map((m) => ({ label: m, insert: `/model ${m}`, desc: `Switch active model to ${m}`, exec: true }));
      else if (head === "/sandbox") opts = ["read-only", "workspace-write", "danger-full-access"].map((s) => ({ label: s, insert: `/sandbox ${s}`, desc: `Set sandbox to ${s}`, exec: true }));
      else if (head === "/cli") opts = ["codex", "claude", "openai", "ollama"].map((c) => ({ label: c, insert: `/cli ${c}`, desc: `Switch provider to ${c}`, exec: true }));
      return opts.filter((o) => o.label.toLowerCase().includes(argQ));
    }
    const base: CliSlashCmd[] = [
      ...(cliProfile?.commands || []),
      ...skills.map((s) => ({ cmd: `/${s.name}`, args: "", desc: s.description.slice(0, 64), kind: "prompt" as const })),
    ];
    return base
      .filter((c) => c.cmd.toLowerCase().includes(head) || c.desc.toLowerCase().includes(head.slice(1)))
      .map((c) => ({ label: c.args ? `${c.cmd} ${c.args}` : c.cmd, insert: c.args ? `${c.cmd} ` : c.cmd, desc: c.desc, exec: !c.args }));
  }, [input, cliProfile, skills]);

  useEffect(() => { setSlashIdx(0); }, [slashItems.length, input]);

  useEffect(() => {
    if (!sessionId) return;
    api.sessionMessages(sessionId).then((r) => setMessages(r.items));
  }, [sessionId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveText, liveTools]);

  const handleSlashCommand = async (raw: string): Promise<string | null> => {
    const [cmd, ...rest] = raw.trim().split(/\s+/);
    const arg = rest.join(" ").trim();
    const low = cmd.toLowerCase();
    const flash = (msg: string) => { setSlashNotice(msg); setTimeout(() => setSlashNotice(""), 4000); };
    if (low === "/effort") {
      const val = arg === "default" ? "" : arg;
      await onQuickConfig({ reasoning_effort: val });
      flash(`Reasoning effort set to ${val || "default"}`);
      return null;
    }
    if (low === "/model") {
      const val = arg === "default" ? "" : arg;
      await onQuickConfig({ model: val });
      flash(`Active model set to ${val || "default"}`);
      return null;
    }
    if (low === "/sandbox" && ["read-only", "workspace-write", "danger-full-access"].includes(arg)) {
      await onQuickConfig({ codex_sandbox: arg });
      flash(`Sandbox mode set to ${arg}`);
      return null;
    }
    if (low === "/cli") {
      const map: Record<string, string> = { codex: "codex_cli", codex_cli: "codex_cli", claude: "claude_cli", claude_cli: "claude_cli", openai: "openai", api: "openai", anthropic: "anthropic", gemini: "gemini", ollama: "ollama" };
      const target = map[arg.toLowerCase()];
      if (target) {
        await onQuickConfig({ provider: target, model: "" });
        flash(`Switched CLI provider to ${target}`);
      } else flash("Usage: /cli codex | claude | openai | ollama");
      return null;
    }
    if (low === "/new" || low === "/clear") { await onNewSession(); flash("Started a fresh chat session"); return null; }
    if (low === "/compact") { const r = await api.sleepConsolidateNow(); flash(r.summary || "Consolidation complete"); return null; }
    if (low === "/status") {
      flash(`${activeProvider} · model=${config?.model.model || cliProfile?.default_model || "default"} · effort=${config?.model.reasoning_effort || cliProfile?.default_effort || "default"} · sandbox=${config?.model.codex_sandbox || "read-only"}`);
      return null;
    }
    if (low === "/mindmap") return "Summarize our recent discussion into a concise Markdown mind map (using #/##/### and short bullets) and save it via MCP tool robodesk_create_note (open_as_mindmap=true).";
    if (low === "/audit") return "Audit the active dataset for timestamp drops, static stalls, and velocity spikes, and highlight any anomalies.";
    if (low === "/review") return `Run a thorough engineering review of the active robotics repository${arg ? ` focusing on: ${arg}` : ""}.`;
    if (low === "/plan") return `Create a step-by-step plan (without editing files) for: ${arg || "the current research task"}.`;
    return raw;
  };

  const send = async (textOverride?: string) => {
    const rawPrompt = (textOverride ?? input).trim();
    if (!rawPrompt || streaming) return;
    setInput("");
    let prompt = rawPrompt;
    if (rawPrompt.startsWith("/")) {
      const expanded = await handleSlashCommand(rawPrompt);
      if (expanded === null) return;
      prompt = expanded;
    }
    const attachedPaths = images.map((im) => im.path);
    const displayPrompt = attachedPaths.length ? `${prompt}\n\n[Attached ${attachedPaths.length} image${attachedPaths.length > 1 ? "s" : ""}]` : prompt;
    setImages([]);
    setStreaming(true); setLiveText(""); setLiveTools([]); setLiveHits([]); setLiveSkills([]); setInspectedId(null);
    const ac = new AbortController();
    abortRef.current = ac;
    setMessages((prev) => [...prev, { id: `tmp_${Date.now()}`, session_id: sessionId || "", role: "user", content: displayPrompt, viewport, created_at: new Date().toISOString() }]);

    try {
      await api.streamChat(sessionId, prompt, viewport, (ev) => {
        if (ev.type === "session" && ev.session_id && ev.session_id !== sessionId) onSessionChange(ev.session_id);
        else if (ev.type === "routed_skills" && ev.skills) setLiveSkills(ev.skills);
        else if (ev.type === "memory_hits" && ev.hits) setLiveHits(ev.hits);
        else if (ev.type === "delta") setLiveText((t) => t + ev.text);
        else if (ev.type === "tool_start" || ev.type === "tool_result") {
          const st = normalizeStep(ev.step || { name: ev.name, args: ev.args, result: ev.result, status: ev.type === "tool_start" ? "running" : "ok" });
          setLiveTools((ts) => {
            const idx = st.id ? ts.findIndex((x) => x.id === st.id) : -1;
            return idx >= 0 ? ts.map((x, j) => (j === idx ? { ...x, ...st } : x)) : [...ts, st];
          });
        }
        else if (ev.type === "ui_action" && ev.ui_action) onUIAction(ev.ui_action);
        else if (ev.type === "done" && ev.message) {
          setMessages((prev) => [...prev, ev.message]);
          if (ev.routed_skills?.length) setTurnSkills((m) => ({ ...m, [ev.message.id]: ev.routed_skills }));
          setLiveText(""); setLiveTools([]); setLiveHits([]); setLiveSkills([]);
          onRefreshAll();
        }
      }, { images: attachedPaths, signal: ac.signal });
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        setMessages((prev) => [...prev, { id: `err_${Date.now()}`, session_id: sessionId || "", role: "assistant", content: `Error: ${err.message}`, created_at: new Date().toISOString() }]);
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  useEffect(() => {
    if (externalPrompt?.text) send(externalPrompt.text);
  }, [externalPrompt?.seq]);

  const contextSummary = [
    viewport.view !== "chat" ? viewport.view : null,
    viewport.episodeId,
    viewport.timeRange ? `${viewport.timeRange[0]}s–${viewport.timeRange[1]}s` : null,
    viewport.filePath ? viewport.filePath.split("/").pop() : null,
    viewport.line ? `L${viewport.line}` : null,
    viewport.selection ? "Paper excerpt selected" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const isFull = mode === "full";
  useEffect(() => {
    if (isFull && !railDismissed && (liveTools.length > 0 || liveHits.length > 0 || liveSkills.length > 0)) setRailOpen(true);
  }, [isFull, railDismissed, liveTools.length, liveHits.length, liveSkills.length]);

  const inspectedMsg = inspectedId ? messages.find((m) => m.id === inspectedId) : null;
  const fallbackMsg = [...messages].reverse().find((m) => m.role === "assistant" && ((m.tool_calls?.length || 0) > 0 || (m.memory_hits?.length || 0) > 0 || (turnSkills[m.id]?.length || 0) > 0));
  const railTools: TraceStep[] = inspectedMsg ? (inspectedMsg.tool_calls || []) : streaming ? liveTools : (fallbackMsg?.tool_calls || []);
  const railHits = inspectedMsg ? (inspectedMsg.memory_hits || []) : streaming ? liveHits : (fallbackMsg?.memory_hits || []);
  const railSkills = inspectedMsg ? (turnSkills[inspectedMsg.id] || []) : streaming ? liveSkills : (fallbackMsg ? turnSkills[fallbackMsg.id] || [] : []);
  const railCount = railTools.length + railHits.length + railSkills.length;
  const inspectTurn = (msgId: string | null) => { setInspectedId(msgId); setRailOpen(true); setRailDismissed(false); };

  return (
    <section
      style={isFull ? undefined : { width: sideWidth }}
      className={`flex h-full flex-col bg-zinc-950 ${isFull ? "min-w-0 flex-1" : "shrink-0"}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Bot className="h-5 w-5 shrink-0 text-sky-400" />
          <span className="truncate text-base font-semibold text-white">{sessionTitle || "Research Chat"}</span>
          {contextSummary && (
            <span className="mono hidden items-center gap-1 rounded-md bg-sky-500/15 px-2 py-0.5 text-xs text-sky-200 sm:inline-flex">
              <Eye className="h-3.5 w-3.5" /> {contextSummary}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => { setRailOpen((o) => { if (o) setRailDismissed(true); else setRailDismissed(false); return !o; }); }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${railOpen ? "border-sky-500/50 bg-sky-500/10 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"}`}
          >
            <Activity className={`h-3.5 w-3.5 ${streaming ? "animate-pulse text-sky-400" : ""}`} />
            Activity{railCount > 0 ? ` (${railCount})` : ""}
          </button>
          <button onClick={onOpenSleep} title="Run interactive DeepSeek Sleep-Time Summary" className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20">
            <Moon className="h-3.5 w-3.5" /> Sleep
          </button>
          <button onClick={onOpenMind} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-amber-500/50 hover:text-amber-200">
            <BookMarked className="h-3.5 w-3.5" /> Memory
          </button>
          <button onClick={onOpenSettings} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-sky-500/50">
            <Settings className="h-3.5 w-3.5" /> {providerLabel}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 py-6">
            <div className={`mx-auto space-y-5 ${isFull ? "max-w-3xl" : "max-w-full"}`}>
          {messages.length === 0 && !streaming && (
            <div className="space-y-6 pt-4">
              <div className="space-y-1.5">
                <h1 className={`${isFull ? "text-2xl" : "text-lg"} font-bold tracking-tight text-white`}>
                  What are we working on today?
                </h1>
                <p className="text-sm text-zinc-400">
                  {isOfflineMode
                    ? "Offline mode · Connect Codex CLI or an API in Settings."
                    : "Codex CLI connected · Ideas, trajectories, repos, and papers in one desk."}
                </p>
              </div>
              <div className={`grid gap-2.5 ${isFull ? "sm:grid-cols-2" : "grid-cols-1"}`}>
                {STARTER_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      onClick={() => send(card.prompt)}
                      className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-left transition hover:border-sky-500/50 hover:bg-zinc-900"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon />
                        <span className="text-sm font-semibold text-white">{card.title}</span>
                      </div>
                      <div className="mt-1.5 pl-8.5 text-xs text-zinc-400">{card.subtitle}</div>
                    </button>
                  );
                })}
                <button
                  onClick={onOpenSleep}
                  className={`${isFull ? "sm:col-span-2" : ""} flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-3 text-left transition hover:border-amber-400/60 hover:bg-amber-500/10`}
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300"><Moon className="h-4 w-4" /></div>
                    <div>
                      <div className="text-sm font-semibold text-amber-100">Sleep-Time Summary</div>
                      <div className="text-xs text-zinc-400">One-click bedtime DeepSeek recap · distill today's priors, screen arXiv, and steer live with prompts</div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-amber-400/15 px-2.5 py-1 text-xs font-medium text-amber-200">Start →</span>
                </button>
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
              <div
                className={
                  m.role === "user"
                    ? "max-w-[85%] rounded-2xl bg-sky-500/20 px-4 py-3 text-[15px] leading-relaxed text-white"
                    : "rounded-2xl border border-zinc-800/90 bg-zinc-900/60 px-5 py-4 text-zinc-100"
                }
              >
                {m.role === "assistant" && ((m.tool_calls?.length || 0) > 0 || (m.memory_hits?.length || 0) > 0) && (() => {
                  const steps = (m.tool_calls || []).map((t, idx) => normalizeStep(t, idx));
                  const isOpen = !!openTraceMsg[m.id];
                  return (
                    <div className="mb-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {steps.length > 0 && (
                          <button onClick={() => setOpenTraceMsg((o) => ({ ...o, [m.id]: !o[m.id] }))} className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950/70 px-2.5 py-0.5 text-[11px] text-zinc-300 hover:border-sky-500/40 hover:text-sky-200">
                            {isOpen ? <ChevronDown className="h-3 w-3 text-sky-400" /> : <ChevronRight className="h-3 w-3 text-emerald-400" />}
                            {steps.length} step{steps.length > 1 ? "s" : ""} · {steps[steps.length - 1]?.summary?.slice(0, 42)}
                          </button>
                        )}
                        {steps.length > 0 && (
                          <button onClick={() => inspectTurn(m.id)} className="rounded-full border border-zinc-800/80 px-2 py-0.5 text-[10px] text-zinc-400 hover:border-sky-500/40 hover:text-sky-300">Code & Output →</button>
                        )}
                        {(m.memory_hits?.length || 0) > 0 && (
                          <button onClick={() => inspectTurn(m.id)} className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] text-amber-200 hover:border-amber-400">
                            <Brain className="h-3 w-3" /> {m.memory_hits!.length} prior{m.memory_hits!.length > 1 ? "s" : ""}
                          </button>
                        )}
                      </div>
                      {isOpen && (
                        <ol className="space-y-1 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2.5 text-[11px]">
                          {steps.map((st, idx) => {
                            const meta = STEP_META[st.kind || "tool"] || STEP_META.tool;
                            return (
                              <li key={`${st.id}_${idx}`} onClick={() => inspectTurn(m.id)} className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 hover:bg-zinc-900">
                                <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${meta.cls}`}>{meta.label}</span>
                                <span className="min-w-0 flex-1 text-zinc-300">{st.summary}</span>
                                {(st.code || st.output) && <span className="shrink-0 text-[10px] text-zinc-500">inspect</span>}
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </div>
                  );
                })()}
                {m.role === "user" ? (
                  <div className="whitespace-pre-wrap">{m.content}</div>
                ) : (
                  <>
                    <FormattedText text={m.content} onOpenFilePath={onOpenFilePath} />
                    <MessageRatingBar msg={m} onRated={(r, n) => setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, rating: r, feedback_note: n } : x)))} />
                  </>
                )}
              </div>
            </div>
          ))}

          {streaming && (
            <div className="rounded-2xl border border-sky-500/40 bg-zinc-900/80 px-5 py-4 text-zinc-100">
              {(liveTools.length > 0 || liveHits.length > 0) && (() => {
                const last = liveTools[liveTools.length - 1];
                const lastThought = [...liveTools].reverse().find((x) => x.kind === "thought");
                const meta = last ? (STEP_META[last.kind || "tool"] || STEP_META.tool) : null;
                return (
                  <div className="mb-3 space-y-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 text-sky-200">
                        <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-400" />
                        {meta && <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${meta.cls}`}>{meta.label}</span>}
                        <span className="truncate font-medium">
                          {last ? `Step ${liveTools.length} · ${last.summary}` : `${liveHits.length} prior${liveHits.length > 1 ? "s" : ""} matched`}
                        </span>
                      </span>
                      <button onClick={() => inspectTurn(null)} className="shrink-0 text-[11px] font-medium text-zinc-400 hover:text-sky-300">
                        {railOpen ? "Viewing Trace" : "Inspect Code →"}
                      </button>
                    </div>
                    {lastThought && lastThought.id !== last?.id && (
                      <div className="truncate pl-3.5 text-[11px] text-zinc-400">Thought: {lastThought.summary}</div>
                    )}
                  </div>
                );
              })()}
              {liveText ? <FormattedText text={liveText} onOpenFilePath={onOpenFilePath} /> : <span className="text-sm text-zinc-400">Codex is working — step summaries & code appear live above and in Activity...</span>}
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="border-t border-zinc-800 px-5 py-3">
        <div className={`relative mx-auto ${isFull ? "max-w-3xl" : "max-w-full"}`}>
          {slashNotice && (
            <div className="mb-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-200">{slashNotice}</div>
          )}
          {slashItems.length > 0 && (
            <div className="absolute bottom-full left-0 right-0 z-30 mb-2 max-h-64 overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900/98 p-1.5 shadow-2xl">
              {slashItems.map((it, idx) => (
                <button
                  key={it.label}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (it.exec) send(it.insert);
                    else setInput(it.insert);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-xs ${
                    idx === slashIdx ? "bg-sky-500/20 text-white" : "text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <span className="mono font-semibold text-sky-300">{it.label}</span>
                  <span className="truncate text-zinc-400">{it.desc}</span>
                </button>
              ))}
            </div>
          )}
          {!isFull && SIDE_PROMPTS[viewport.view] && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {SIDE_PROMPTS[viewport.view].map((q) => (
                <button key={q} onClick={() => send(q)} disabled={streaming} className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:border-sky-500/60">{q}</button>
              ))}
            </div>
          )}
          {images.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {images.map((im) => (
                <div key={im.path} className="relative flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 p-1 pr-6">
                  <img src={im.preview} alt={im.name} className="h-10 w-10 rounded object-cover" />
                  <span className="mono max-w-[120px] truncate text-[11px] text-zinc-300">{im.name}</span>
                  <button type="button" onClick={() => setImages((prev) => prev.filter((x) => x.path !== im.path))} className="absolute right-1 top-1 rounded p-0.5 text-zinc-400 hover:text-white"><X className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2">
            <input ref={imgInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) attachImageFile(f); e.target.value = ""; }} />
            <button type="button" onClick={() => imgInputRef.current?.click()} title="Attach image (or Ctrl+V paste)" className="rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-zinc-300 hover:border-sky-500/60 hover:text-white">
              <ImagePlus className="h-4 w-4" />
            </button>
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                for (const item of Array.from(e.clipboardData.items)) {
                  if (item.type.startsWith("image/")) { const f = item.getAsFile(); if (f) { e.preventDefault(); attachImageFile(f); } }
                }
              }}
              onKeyDown={(e) => {
                if (slashItems.length > 0) {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashItems.length); return; }
                  if (e.key === "ArrowUp") { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashItems.length) % slashItems.length); return; }
                  if (e.key === "Escape") { e.preventDefault(); setInput(""); return; }
                  if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                    e.preventDefault();
                    const picked = slashItems[slashIdx];
                    if (picked) { if (picked.exec && e.key === "Enter") send(picked.insert); else setInput(picked.insert); }
                    return;
                  }
                }
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
              }}
              placeholder="Ask anything, Ctrl+V an image, or type / for commands..."
              className="flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
            />
            {streaming ? (
              <button type="button" onClick={stopRun} title="Stop running turn" className="rounded-xl bg-rose-500 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-400">
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} className="rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40">
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>
          {/* Inline CLI / Model / Effort / Sandbox switcher */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
            <select value={activeProvider} onChange={(e) => onQuickConfig({ provider: e.target.value, model: "" })} title="Switch CLI / Model Provider" className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-200 hover:border-zinc-700">
              <option value="codex_cli">Codex CLI{config?.model.codex_available ? " ✓" : ""}</option>
              <option value="claude_cli">Claude CLI{config?.model.claude_available ? " ✓" : ""}</option>
              <option value="openai">OpenAI API</option>
              <option value="anthropic">Claude API</option>
              <option value="gemini">Gemini API</option>
              <option value="ollama">Ollama</option>
              <option value="local_heuristic">Offline</option>
            </select>
            {cliProfile && cliProfile.models.length > 0 && (
              <select value={config?.model.model || ""} onChange={(e) => onQuickConfig({ model: e.target.value })} title="Switch active model" className="mono rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-200 hover:border-zinc-700">
                <option value="">Model: {cliProfile.default_model || "default"}</option>
                {cliProfile.models.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            )}
            {cliProfile && cliProfile.efforts.length > 0 && (
              <select value={config?.model.reasoning_effort || ""} onChange={(e) => onQuickConfig({ reasoning_effort: e.target.value })} title="Reasoning effort" className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-amber-300 hover:border-zinc-700">
                <option value="">Effort: {cliProfile.default_effort || "default"}</option>
                {cliProfile.efforts.map((ef) => <option key={ef} value={ef}>Effort: {ef}</option>)}
              </select>
            )}
            {(activeProvider === "codex_cli" || activeProvider === "claude_cli") && (
              <select value={config?.model.codex_sandbox || "read-only"} onChange={(e) => onQuickConfig({ codex_sandbox: e.target.value })} title="Sandbox permission mode" className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-300 hover:border-zinc-700">
                <option value="read-only">read-only</option>
                <option value="workspace-write">workspace-write</option>
                <option value="danger-full-access">full-access</option>
              </select>
            )}
            <span className="ml-auto hidden text-zinc-500 sm:inline">Type <kbd className="mono text-zinc-400">/</kbd> for commands</span>
          </div>
        </div>
      </div>
        </div>
        {railOpen && <ActivityRail tools={railTools} hits={railHits} skills={railSkills} running={streaming && !inspectedId} onOpenFilePath={onOpenFilePath} onClose={() => { setRailOpen(false); setRailDismissed(true); }} />}
      </div>
    </section>
  );
}
