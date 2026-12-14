import { useEffect, useRef, useState } from "react";
import { BookMarked, Bot, Brain, Eye, Send, Settings, Star, Terminal, ThumbsDown, ThumbsUp } from "lucide-react";
import { api } from "../api";
import type { ChatMessage, MemoryHit, UIAction, ViewportContext } from "../types";

interface Props {
  mode: "full" | "side";
  sideWidth?: number;
  sessionId?: string;
  sessionTitle?: string;
  viewport: ViewportContext;
  providerLabel: string;
  isOfflineMode: boolean;
  externalPrompt?: { text: string; seq: number } | null;
  onSessionChange: (id: string) => void;
  onUIAction: (action: UIAction) => void;
  onRefreshAll: () => void;
  onOpenSettings: () => void;
  onOpenMind: () => void;
}

// Original frameless flat geometric duotone icons crafted for RoboDesk
const IdeaFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-9 w-9" fill="none">
    <path d="M18 4L20.8 13.2L30 16L20.8 18.8L18 28L15.2 18.8L6 16L15.2 13.2L18 4Z" fill="#F59E0B" />
    <circle cx="29" cy="8" r="3" fill="#FDE68A" />
    <circle cx="8" cy="27" r="2.5" fill="#FBBF24" fillOpacity="0.7" />
    <path d="M21 26L28 30" stroke="#FCD34D" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

const TrajectoryFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-9 w-9" fill="none">
    <path d="M4 25C9 25 10 10 16 10C21 10 21 23 26 23C29 23 30 16 32 13" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
    <path d="M5 29H31" stroke="#0EA5E9" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
    <circle cx="16" cy="10" r="3.5" fill="#0284C7" />
    <circle cx="32" cy="13" r="3" fill="#7DD3FC" />
  </svg>
);

const CodeFlowFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-9 w-9" fill="none">
    <rect x="4" y="8" width="11" height="8" rx="2.5" fill="#10B981" />
    <rect x="21" y="8" width="11" height="8" rx="2.5" fill="#6EE7B7" />
    <rect x="12" y="21" width="12" height="8" rx="2.5" fill="#059669" />
    <path d="M15 12H21M26 16V19C26 20.5 25 22 24 22.5M10 16V19C10 20.5 11 22 12 22.5" stroke="#34D399" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

const PaperFlatIcon = () => (
  <svg viewBox="0 0 36 36" className="h-9 w-9" fill="none">
    <path d="M8 6C8 4.9 8.9 4 10 4H21L28 11V30C28 31.1 27.1 32 26 32H10C8.9 32 8 31.1 8 30V6Z" fill="#7C3AED" />
    <path d="M21 4V11H28L21 4Z" fill="#C4B5FD" />
    <rect x="12" y="16" width="12" height="2.4" rx="1.2" fill="#EDE9FE" />
    <rect x="12" y="21" width="8" height="2.4" rx="1.2" fill="#DDD6FE" />
    <circle cx="24" cy="25" r="2.6" fill="#38BDF8" />
  </svg>
);

const STARTER_CARDS = [
  {
    icon: IdeaFlatIcon,
    title: "头脑风暴新 Idea",
    prompt: "结合具身智能 Manipulation / VLA 方向，帮我头脑风暴 3 个有发表潜力的新研究问题，并分析各自最难的实验瓶颈。",
  },
  {
    icon: TrajectoryFlatIcon,
    title: "整理并分析本地 ManiMux 轨迹",
    prompt: "帮我找一下电脑里我的 ManiMux 轨迹或数据目录，看看里面是什么格式、有多少条轨迹，并调用 MCP 挂载到 RoboDesk 桌面上。",
  },
  {
    icon: CodeFlowFlatIcon,
    title: "陪我看本地具身代码仓",
    prompt: "帮我看看我本地已有的机器人项目代码结构，梳清 Observation → Policy → Action 的完整数据流，并挂载到桌面。",
  },
  {
    icon: PaperFlatIcon,
    title: "精读并拆解一篇论文",
    prompt: "帮我按 Backbone、Action Space、Action Horizon、真机评测和主要局限，拆解桌面上当前这篇论文，并提出可改进的研究点。",
  },
];

const SIDE_PROMPTS: Record<string, string[]> = {
  data: ["探查当前数据集的文件结构与格式", "体检并分析当前数据集的异常轨迹"],
  papers: ["拆解这篇论文的核心创新与局限", "对比这篇论文和我们本地数据的差异"],
  code: ["梳理这个仓库的 Policy/Data 数据流", "解释当前文件的关键实现"],
  mind: ["基于当前笔记提出 2 个可验证实验假设", "帮我整理成更清晰的实验计划"],
};

function FormattedText({ text }: { text: string }) {
  const blocks = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-2.5 text-[15px] leading-7">
      {blocks.map((blk, i) => {
        if (blk.startsWith("```") && blk.endsWith("```")) {
          const inner = blk.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, "");
          return (
            <pre key={i} className="mono overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs leading-6 text-zinc-200">
              {inner}
            </pre>
          );
        }
        return (
          <div key={i} className="whitespace-pre-wrap break-words">
            {blk.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, j) => {
              if (seg.startsWith("**") && seg.endsWith("**")) {
                return <strong key={j} className="font-semibold text-white">{seg.slice(2, -2)}</strong>;
              }
              if (seg.startsWith("`") && seg.endsWith("`")) {
                return <code key={j} className="mono rounded bg-zinc-800 px-1.5 py-0.5 text-[13px] text-sky-300">{seg.slice(1, -1)}</code>;
              }
              return <span key={j}>{seg}</span>;
            })}
          </div>
        );
      })}
    </div>
  );
}

function MemoryHitBar({ hits }: { hits: MemoryHit[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [voted, setVoted] = useState<Record<string, number>>({});
  if (!hits.length) return null;

  const vote = async (id: string, delta: number) => {
    await api.feedbackMemoryEntry(id, delta);
    setVoted((v) => ({ ...v, [id]: delta }));
  };

  return (
    <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
          <Brain className="h-3.5 w-3.5" /> 命中 {hits.length} 条个人先验:
        </span>
        {hits.map((h) => (
          <button
            key={h.id}
            onClick={() => setExpanded(expanded === h.id ? null : h.id)}
            className="rounded-md bg-zinc-950/80 px-2 py-0.5 text-xs text-amber-100 ring-1 ring-amber-500/30 hover:ring-amber-400"
          >
            [{h.domain}] {h.title} <span className="mono text-amber-400">×{h.hit_count}</span>
          </button>
        ))}
      </div>
      {expanded &&
        hits
          .filter((h) => h.id === expanded)
          .map((h) => (
            <div key={h.id} className="mt-2 rounded-lg bg-zinc-950/90 p-2.5 text-xs text-zinc-200">
              <div className="leading-relaxed">{h.content}</div>
              {h.fix && <div className="mt-1 text-emerald-300">已验证解法：{h.fix}</div>}
              <div className="mt-2 flex items-center justify-between text-zinc-400">
                <span className="mono">命中词: {(h.matched_terms || []).join(", ")}</span>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => vote(h.id, 1)}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voted[h.id] === 1 ? "bg-emerald-500/30 text-emerald-200" : "bg-zinc-800 hover:text-white"}`}
                  >
                    <ThumbsUp className="h-3 w-3" /> 有用
                  </button>
                  <button
                    onClick={() => vote(h.id, -2)}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${voted[h.id] === -2 ? "bg-rose-500/30 text-rose-200" : "bg-zinc-800 hover:text-white"}`}
                  >
                    <ThumbsDown className="h-3 w-3" /> 误命中
                  </button>
                </div>
              </div>
            </div>
          ))}
    </div>
  );
}

function MessageRatingBar({ msg, onRated }: { msg: ChatMessage; onRated: (rating: number, note: string) => void }) {
  const [rating, setRating] = useState(msg.rating || 0);
  const [note, setNote] = useState(msg.feedback_note || "");
  const [showNote, setShowNote] = useState(false);

  const pick = async (r: number) => {
    setRating(r);
    setShowNote(r <= 2);
    await api.rateMessage(msg.id, r, note);
    onRated(r, note);
  };

  const saveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.rateMessage(msg.id, rating || 2, note);
    onRated(rating || 2, note);
    setShowNote(false);
  };

  return (
    <div className="mt-3 border-t border-zinc-800/80 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="inline-flex items-center gap-1">
          <span className="mr-1 text-zinc-500">给回答打分:</span>
          {[1, 2, 3, 4, 5].map((s) => (
            <button key={s} onClick={() => pick(s)} title={`${s} 星`} className="p-0.5 hover:scale-110">
              <Star className={`h-3.5 w-3.5 ${s <= rating ? "fill-amber-400 text-amber-400" : "text-zinc-600 hover:text-zinc-300"}`} />
            </button>
          ))}
          {rating > 0 && (
            <span className="ml-1.5 text-amber-300">
              {rating <= 2 ? "已标低分（闲时总结将学习纠偏）" : rating >= 4 ? "已标高分（优先沉淀）" : `${rating}★`}
            </span>
          )}
        </div>
        {rating > 0 && !showNote && (
          <button onClick={() => setShowNote(true)} className="text-zinc-500 hover:text-zinc-200">
            {note ? `纠偏：${note.slice(0, 24)}` : "+ 写一句原因"}
          </button>
        )}
      </div>
      {showNote && (
        <form onSubmit={saveNote} className="mt-2 flex gap-2">
          <input
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="哪里不好？写一句让今晚 DeepSeek 记住（回车保存）..."
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
          />
          <button type="submit" className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-semibold text-zinc-950">
            保存
          </button>
        </form>
      )}
    </div>
  );
}

export function AgentPanel({
  mode,
  sideWidth = 430,
  sessionId,
  sessionTitle,
  viewport,
  providerLabel,
  isOfflineMode,
  externalPrompt,
  onSessionChange,
  onUIAction,
  onRefreshAll,
  onOpenSettings,
  onOpenMind,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [liveHits, setLiveHits] = useState<MemoryHit[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    api.sessionMessages(sessionId).then((r) => setMessages(r.items));
  }, [sessionId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveText, liveTools]);

  const send = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || streaming) return;
    setInput("");
    setStreaming(true);
    setLiveText("");
    setLiveTools([]);
    setLiveHits([]);

    setMessages((prev) => [
      ...prev,
      {
        id: `tmp_${Date.now()}`,
        session_id: sessionId || "",
        role: "user",
        content: prompt,
        viewport,
        created_at: new Date().toISOString(),
      },
    ]);

    try {
      await api.streamChat(sessionId, prompt, viewport, (ev) => {
        if (ev.type === "session" && ev.session_id && ev.session_id !== sessionId) {
          onSessionChange(ev.session_id);
        } else if (ev.type === "memory_hits" && ev.hits) {
          setLiveHits(ev.hits);
        } else if (ev.type === "delta") {
          setLiveText((t) => t + ev.text);
        } else if (ev.type === "tool_start") {
          setLiveTools((ts) => [...ts, ev.name]);
        } else if (ev.type === "ui_action" && ev.ui_action) {
          onUIAction(ev.ui_action);
        } else if (ev.type === "done" && ev.message) {
          setMessages((prev) => [...prev, ev.message]);
          setLiveText("");
          setLiveTools([]);
          setLiveHits([]);
          onRefreshAll();
        }
      });
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        { id: `err_${Date.now()}`, session_id: sessionId || "", role: "assistant", content: `错误：${err.message}`, created_at: new Date().toISOString() },
      ]);
    } finally {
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
    viewport.selection ? "已划选论文段落" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const isFull = mode === "full";

  return (
    <section
      style={isFull ? undefined : { width: sideWidth }}
      className={`flex h-full flex-col bg-zinc-950 ${
        isFull ? "min-w-0 flex-1" : "shrink-0"
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Bot className="h-5 w-5 shrink-0 text-sky-400" />
          <span className="truncate text-base font-semibold text-white">
            {sessionTitle || "具身科研对话"}
          </span>
          {contextSummary && (
            <span className="mono hidden items-center gap-1 rounded-md bg-sky-500/15 px-2 py-0.5 text-xs text-sky-200 sm:inline-flex">
              <Eye className="h-3.5 w-3.5" /> {contextSummary}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={onOpenMind}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-amber-500/50 hover:text-amber-200"
          >
            <BookMarked className="h-3.5 w-3.5" /> 记忆
          </button>
          <button
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-sky-500/50"
          >
            <Settings className="h-3.5 w-3.5" /> {providerLabel}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-6">
        <div className={`mx-auto space-y-5 ${isFull ? "max-w-3xl" : "max-w-full"}`}>
          {messages.length === 0 && !streaming && (
            <div className="space-y-6 pt-4">
              <div className="space-y-2">
                <h1 className={`${isFull ? "text-2xl" : "text-lg"} font-bold tracking-tight text-white`}>
                  你好，今天推进哪块具身科研？
                </h1>
                <p className="text-sm leading-relaxed text-zinc-300">
                  {isOfflineMode
                    ? "当前处于离线模式，点右上角设置可接入 Codex CLI 或大模型 API。"
                    : "已连接本机 Codex 大脑：你可以直接聊 Idea、拆论文、让我看你电脑里的代码仓和 ManiMux 轨迹，我会自动帮你整理到左侧科研桌面。"}
                </p>
              </div>
              <div className={`grid gap-3 ${isFull ? "sm:grid-cols-2" : "grid-cols-1"}`}>
                {STARTER_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      onClick={() => send(card.prompt)}
                      className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 text-left transition hover:border-sky-500/50 hover:bg-zinc-900"
                    >
                      <div className="mb-1"><Icon /></div>
                      <div className="mt-2 text-sm font-semibold text-white">{card.title}</div>
                      <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                        {card.prompt}
                      </div>
                    </button>
                  );
                })}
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
                {m.role === "assistant" && m.memory_hits && m.memory_hits.length > 0 && (
                  <MemoryHitBar hits={m.memory_hits} />
                )}
                {m.tool_calls && m.tool_calls.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {m.tool_calls.map((tc, i) => (
                      <span
                        key={i}
                        className="mono inline-flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-0.5 text-xs text-emerald-300"
                      >
                        <Terminal className="h-3 w-3" /> {tc.name}
                      </span>
                    ))}
                  </div>
                )}
                {m.role === "user" ? (
                  <div className="whitespace-pre-wrap">{m.content}</div>
                ) : (
                  <>
                    <FormattedText text={m.content} />
                    <MessageRatingBar
                      msg={m}
                      onRated={(r, n) =>
                        setMessages((prev) =>
                          prev.map((x) => (x.id === m.id ? { ...x, rating: r, feedback_note: n } : x))
                        )
                      }
                    />
                  </>
                )}
              </div>
            </div>
          ))}

          {streaming && (
            <div className="rounded-2xl border border-sky-500/40 bg-zinc-900/80 px-5 py-4 text-zinc-100">
              {liveHits.length > 0 && <MemoryHitBar hits={liveHits} />}
              {liveTools.length > 0 && (
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {liveTools.map((t, i) => (
                    <span key={i} className="mono rounded-md bg-sky-500/20 px-2 py-0.5 text-xs text-sky-300">
                      正在执行：{t}
                    </span>
                  ))}
                </div>
              )}
              {liveText ? <FormattedText text={liveText} /> : <span className="text-sm text-zinc-400">Codex 正在思考与检查本地环境...</span>}
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="border-t border-zinc-800 px-5 py-3.5">
        <div className={`mx-auto ${isFull ? "max-w-3xl" : "max-w-full"}`}>
          {!isFull && SIDE_PROMPTS[viewport.view] && (
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {SIDE_PROMPTS[viewport.view].map((q) => (
                <button
                  key={q}
                  onClick={() => send(q)}
                  disabled={streaming}
                  className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:border-sky-500/60"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-end gap-2.5"
          >
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="直接聊 Idea、问论文、让我看你的本地代码或 ManiMux 轨迹... (Enter 发送，Shift+Enter 换行)"
              className="flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
