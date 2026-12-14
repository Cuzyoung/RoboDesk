import { useEffect, useRef, useState } from "react";
import { Bot, Eye, Send, Settings, Sparkles, Terminal } from "lucide-react";
import { api } from "../api";
import type { ChatMessage, UIAction, ViewportContext } from "../types";

interface Props {
  sessionId?: string;
  viewport: ViewportContext;
  providerLabel: string;
  isOfflineMode: boolean;
  externalPrompt?: { text: string; seq: number } | null;
  onSessionChange: (id: string) => void;
  onUIAction: (action: UIAction) => void;
  onRefreshAssets: () => void;
  onOpenSettings: () => void;
}

const QUICK_PROMPTS: Record<string, string[]> = {
  overview: ["探查当前数据集的文件结构与格式", "体检当前数据集的异常轨迹"],
  data: ["探查当前数据集的文件结构与格式", "体检并分析当前数据集的速度异常"],
  papers: ["总结这篇论文的 Action Space 和局限", "这篇论文和我的数据集怎么对齐？"],
  code: ["梳理当前代码仓的 Policy/Data 数据流", "解释当前文件的核心类与函数"],
  mind: ["基于当前笔记提出 2 个实验假设", "检索工作区里的异常发现"],
};

export function AgentPanel({
  sessionId,
  viewport,
  providerLabel,
  isOfflineMode,
  externalPrompt,
  onSessionChange,
  onUIAction,
  onRefreshAssets,
  onOpenSettings,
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
          content: `错误：${err.message}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setStreaming(false);
    }
  };

  useEffect(() => {
    if (externalPrompt?.text) send(externalPrompt.text);
  }, [externalPrompt?.seq]);

  const contextSummary = [
    viewport.view,
    viewport.episodeId,
    viewport.timeRange ? `${viewport.timeRange[0]}s–${viewport.timeRange[1]}s` : null,
    viewport.filePath ? viewport.filePath.split("/").pop() : null,
    viewport.line ? `L${viewport.line}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside className="flex h-full w-[420px] shrink-0 flex-col border-l border-zinc-800 bg-zinc-950">
      <div className="border-b border-zinc-800 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-base font-semibold text-white">
            <Bot className="h-5 w-5 text-sky-400" /> Robotics Agent
          </div>
          <button
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-sky-500/60"
          >
            <Settings className="h-3.5 w-3.5" /> {providerLabel}
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2 truncate rounded-lg bg-sky-500/15 px-2.5 py-1.5 text-xs text-sky-200">
          <Eye className="h-3.5 w-3.5 shrink-0" />
          <span className="mono truncate">当前已同步视口：{contextSummary}</span>
        </div>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
        {isOfflineMode && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm leading-relaxed text-amber-100">
            当前为<strong>本地离线模式</strong>（可直接探查目录结构、做轨迹体检、跑 Python 统计）。
            <button onClick={onOpenSettings} className="ml-1 underline hover:text-white">
              点此填入大模型 API Key
            </button>
            即可开启完整自由对话、读论文与头脑风暴。
          </div>
        )}

        {messages.length === 0 && !liveText && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-sm leading-relaxed text-zinc-300">
            <div className="mb-1.5 inline-flex items-center gap-1.5 font-semibold text-white">
              <Sparkles className="h-4 w-4 text-sky-400" /> 你可以直接这样问我
            </div>
            你在中间点开哪个轨迹、划选哪段论文、看到哪行代码，我都会自动感知。点下方快捷按钮即可体验。
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-xl px-4 py-3 text-sm leading-relaxed ${
              m.role === "user"
                ? "ml-6 bg-sky-500/20 text-white"
                : "mr-1 border border-zinc-800 bg-zinc-900/70 text-zinc-100"
            }`}
          >
            {m.tool_calls && m.tool_calls.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {m.tool_calls.map((tc, i) => (
                  <span
                    key={i}
                    className="mono inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-xs text-emerald-300"
                  >
                    <Terminal className="h-3 w-3" /> {tc.name}
                  </span>
                ))}
              </div>
            )}
            <div className="whitespace-pre-wrap break-words">{m.content}</div>
          </div>
        ))}

        {streaming && (
          <div className="mr-1 rounded-xl border border-sky-500/40 bg-zinc-900 px-4 py-3 text-sm text-zinc-100">
            {liveTools.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {liveTools.map((t, i) => (
                  <span key={i} className="mono rounded bg-sky-500/20 px-2 py-0.5 text-xs text-sky-300">
                    正在执行 {t}...
                  </span>
                ))}
              </div>
            )}
            <div className="whitespace-pre-wrap">{liveText || "思考中..."}</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-zinc-800 p-3.5">
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {(QUICK_PROMPTS[viewport.view] || QUICK_PROMPTS.overview).map((q) => (
            <button
              key={q}
              onClick={() => send(q)}
              disabled={streaming}
              className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:border-sky-500/60 hover:text-sky-300"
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
            placeholder="输入问题，按 Enter 发送..."
            className="flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="rounded-xl bg-sky-500 p-2.5 text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
