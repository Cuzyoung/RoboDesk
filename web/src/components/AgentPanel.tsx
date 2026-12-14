import { useEffect, useRef, useState } from "react";
import { Bot, Eye, Send, Sparkles, Terminal } from "lucide-react";
import { api } from "../api";
import type { ChatMessage, UIAction, ViewportContext } from "../types";

interface Props {
  sessionId?: string;
  viewport: ViewportContext;
  providerLabel: string;
  onSessionChange: (id: string) => void;
  onUIAction: (action: UIAction) => void;
  onRefreshAssets: () => void;
}

const QUICK_PROMPTS: Record<string, string[]> = {
  overview: ["总结当前工作区资产和关联", "体检当前数据集的异常轨迹"],
  data: ["体检并分析当前数据集的速度异常", "对比失败轨迹和正常轨迹的夹爪行为"],
  papers: ["总结这篇论文的 Action Space 和局限", "这篇论文和我们本地数据集怎么对齐？"],
  code: ["梳理当前代码仓的 Obs→Policy→Action 数据流", "解释当前文件的关键符号"],
  mind: ["基于当前笔记和论文，提出 2 个可验证实验假设", "检索工作区相关异常发现"],
};

export function AgentPanel({
  sessionId,
  viewport,
  providerLabel,
  onSessionChange,
  onUIAction,
  onRefreshAssets,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    api.sessionMessages(sessionId).then((r) => setMessages(r.items));
  }, [sessionId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveText]);

  const send = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || streaming) return;
    setInput("");
    setStreaming(true);
    setLiveText("");
    setLiveTools([]);

    const optimistic: ChatMessage = {
      id: `tmp_${Date.now()}`,
      session_id: sessionId || "",
      role: "user",
      content: prompt,
      viewport,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      await api.streamChat(sessionId, prompt, viewport, (ev) => {
        if (ev.type === "session" && ev.session_id && ev.session_id !== sessionId) {
          onSessionChange(ev.session_id);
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
          onRefreshAssets();
        }
      });
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          session_id: sessionId || "",
          role: "assistant",
          content: `Error: ${err.message}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setStreaming(false);
    }
  };

  const contextSummary = [
    viewport.view,
    viewport.episodeId,
    viewport.timeRange ? `${viewport.timeRange[0]}s–${viewport.timeRange[1]}s` : null,
    viewport.filePath ? viewport.filePath.split("/").pop() : null,
    viewport.line ? `L${viewport.line}` : null,
    viewport.selection ? `"${viewport.selection.slice(0, 22)}..."` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside className="flex h-full w-96 shrink-0 flex-col border-l border-zinc-800/80 bg-zinc-950">
      <div className="border-b border-zinc-800/80 px-3.5 py-2.5">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <Bot className="h-4 w-4 text-sky-400" /> Robotics Agent
          </div>
          <span className="mono rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400">
            {providerLabel}
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 truncate rounded-md bg-sky-500/10 px-2 py-1 text-[11px] text-sky-300">
          <Eye className="h-3 w-3 shrink-0" />
          <span className="mono truncate">Viewport: {contextSummary}</span>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.length === 0 && !liveText && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs text-zinc-400">
            <div className="mb-1.5 inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" /> Context-Aware Assistant
            </div>
            I automatically see your active dataset, episode, time window, paper passage, or code line.
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed ${
              m.role === "user"
                ? "ml-6 bg-sky-500/15 text-zinc-100"
                : "mr-2 border border-zinc-800/90 bg-zinc-900/60 text-zinc-200"
            }`}
          >
            {m.tool_calls && m.tool_calls.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1">
                {m.tool_calls.map((tc, i) => (
                  <span
                    key={i}
                    className="mono inline-flex items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-emerald-300"
                  >
                    <Terminal className="h-2.5 w-2.5" /> {tc.name}
                  </span>
                ))}
              </div>
            )}
            <div className="whitespace-pre-wrap break-words">{m.content}</div>
          </div>
        ))}

        {streaming && (
          <div className="mr-2 rounded-xl border border-sky-500/30 bg-zinc-900/70 px-3 py-2.5 text-xs text-zinc-200">
            {liveTools.length > 0 && (
              <div className="mb-1.5 flex flex-wrap gap-1">
                {liveTools.map((t, i) => (
                  <span key={i} className="mono rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                    Running {t}...
                  </span>
                ))}
              </div>
            )}
            <div className="whitespace-pre-wrap">{liveText || "Thinking..."}</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-zinc-800/80 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {(QUICK_PROMPTS[viewport.view] || QUICK_PROMPTS.overview).map((q) => (
            <button
              key={q}
              onClick={() => send(q)}
              disabled={streaming}
              className="truncate rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-sky-500/50 hover:text-sky-300"
            >
              {q}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="flex items-end gap-2"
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
            placeholder="Ask about this episode, paper, code, or brainstorm..."
            className="flex-1 resize-none rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="rounded-lg bg-sky-500 p-2 text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
