import { useEffect, useState } from "react";
import { BookMarked, Check, Link2, Plus, Save, Sparkles } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";

interface Props {
  assets: Asset[];
  notes: Asset[];
  sessionId?: string;
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
}

export function MindView({
  assets,
  notes,
  sessionId,
  viewport,
  onUpdateViewport,
  onRefreshAssets,
}: Props) {
  const [tab, setTab] = useState<"notes" | "memory">("notes");
  const activeNote = notes.find((n) => n.id === viewport.noteId) || notes[0];
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [memoryText, setMemoryText] = useState("");
  const [saving, setSaving] = useState(false);
  const [proposals, setProposals] = useState<Array<{ category: string; title: string; detail: string; checked?: boolean }>>([]);

  useEffect(() => {
    if (activeNote) {
      setTitle(activeNote.title);
      setBody(activeNote.body);
      if (viewport.noteId !== activeNote.id) onUpdateViewport({ noteId: activeNote.id });
    }
  }, [activeNote?.id]);

  useEffect(() => {
    api.getMemory().then((r) => setMemoryText(r.content));
  }, []);

  const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));
  const linkedIds = Array.from(new Set((body.match(/@([a-z]{3}_[0-9a-f]{6,12})/g) || []).map((s) => s.slice(1))));

  const jumpToAsset = (a: Asset) => {
    if (a.kind === "dataset") onUpdateViewport({ view: "data", datasetId: a.id });
    else if (a.kind === "paper") onUpdateViewport({ view: "papers", paperId: a.id });
    else if (a.kind === "repo") onUpdateViewport({ view: "code", repoId: a.id });
    else if (a.kind === "note") onUpdateViewport({ view: "mind", noteId: a.id });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 text-sm">
          <button
            onClick={() => setTab("notes")}
            className={`rounded-md px-3 py-1 ${tab === "notes" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}
          >
            灵感卡片 ({notes.length})
          </button>
          <button
            onClick={() => setTab("memory")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 ${tab === "memory" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}
          >
            <BookMarked className="h-4 w-4" /> 长期记忆 MEMORY.md
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              if (!sessionId) return;
              const res = await api.proposeMemory(sessionId);
              setProposals(res.proposals.map((p) => ({ ...p, checked: true })));
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3.5 py-1.5 text-sm font-medium text-amber-300 hover:bg-amber-500/30"
          >
            <Sparkles className="h-4 w-4" /> 从对话沉淀科研记忆
          </button>
          {tab === "notes" && (
            <button
              onClick={async () => {
                const created = await api.createAsset({
                  kind: "note",
                  title: "新的科研想法",
                  tags: ["idea"],
                  body: "## 想法与假设\n\n点击上方按钮可用 `@` 关联本地数据集、论文或代码。\n",
                });
                onRefreshAssets();
                onUpdateViewport({ noteId: created.id });
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-3.5 py-1.5 text-sm text-zinc-100 hover:bg-zinc-700"
            >
              <Plus className="h-4 w-4" /> 新建灵感
            </button>
          )}
        </div>
      </div>

      {proposals.length > 0 && (
        <div className="border-b border-amber-500/40 bg-amber-500/10 p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-sm font-semibold text-amber-200">候选科研记忆（勾选确认后再写入）</span>
            <div className="flex gap-2">
              <button onClick={() => setProposals([])} className="text-sm text-zinc-300 hover:text-white">
                忽略
              </button>
              <button
                onClick={async () => {
                  const chosen = proposals.filter((p) => p.checked);
                  if (!chosen.length) return;
                  const res = await api.applyMemory(chosen);
                  if (res.memory) setMemoryText(res.memory);
                  setProposals([]);
                  onRefreshAssets();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-zinc-950"
              >
                <Check className="h-4 w-4" /> 写入记忆
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {proposals.map((p, idx) => (
              <label key={idx} className="flex items-start gap-2.5 rounded-lg bg-zinc-950 p-3 text-sm">
                <input
                  type="checkbox"
                  checked={!!p.checked}
                  onChange={(e) =>
                    setProposals(proposals.map((x, i) => (i === idx ? { ...x, checked: e.target.checked } : x)))
                  }
                  className="mt-1"
                />
                <div>
                  <span className="mono mr-2 rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-amber-300">{p.category}</span>
                  <span className="font-medium text-white">{p.title}</span>
                  <p className="mt-1 text-zinc-300">{p.detail}</p>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {tab === "memory" ? (
        <div className="flex flex-1 flex-col gap-3 p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-zinc-300">长期 Markdown 科研记忆，会自动注入右侧 Agent 上下文。</span>
            <button
              onClick={async () => {
                setSaving(true);
                await api.saveMemory(memoryText);
                setSaving(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3.5 py-1.5 text-sm text-zinc-100 hover:bg-zinc-700"
            >
              <Save className="h-4 w-4" /> {saving ? "保存中..." : "保存 MEMORY.md"}
            </button>
          </div>
          <textarea
            value={memoryText}
            onChange={(e) => setMemoryText(e.target.value)}
            className="mono flex-1 rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-sm leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
          />
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden">
          <div className="w-68 shrink-0 space-y-1.5 overflow-y-auto border-r border-zinc-800 p-3">
            {notes.map((n) => (
              <button
                key={n.id}
                onClick={() => onUpdateViewport({ noteId: n.id })}
                className={`block w-full rounded-xl p-3 text-left ${
                  activeNote?.id === n.id
                    ? "bg-amber-500/15 text-white ring-1 ring-amber-500/50"
                    : "bg-zinc-900/60 text-zinc-300 hover:bg-zinc-900"
                }`}
              >
                <div className="truncate text-sm font-medium">{n.title}</div>
                <div className="mt-1 truncate text-xs text-zinc-400">{n.summary}</div>
              </button>
            ))}
          </div>

          {activeNote ? (
            <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-5">
              <div className="flex items-center gap-2.5">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-base font-semibold text-white focus:border-amber-500 focus:outline-none"
                />
                <button
                  onClick={async () => {
                    setSaving(true);
                    await api.patchAsset(activeNote.id, { title, body, summary: body.slice(0, 160) });
                    onRefreshAssets();
                    setSaving(false);
                  }}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  <Save className="h-4 w-4" /> {saving ? "保存中..." : "保存"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Link2 className="h-3.5 w-3.5" /> 插入资产引用：
                </span>
                {assets
                  .filter((a) => a.kind !== "note" && a.kind !== "project")
                  .slice(0, 6)
                  .map((a) => (
                    <button
                      key={a.id}
                      onClick={() => setBody((b) => `${b}\n@${a.id} `)}
                      className="mono rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-amber-500/60"
                    >
                      +{a.title.slice(0, 20)}
                    </button>
                  ))}
              </div>

              {linkedIds.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {linkedIds.map((id) => {
                    const target = assetMap[id];
                    if (!target) return null;
                    return (
                      <button
                        key={id}
                        onClick={() => jumpToAsset(target)}
                        className="rounded-full bg-sky-500/20 px-3 py-1 text-xs text-sky-200 hover:bg-sky-500/30"
                      >
                        ↗ [{target.kind}] {target.title}
                      </button>
                    );
                  })}
                </div>
              )}

              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="mono min-h-[340px] flex-1 rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-sm leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-base text-zinc-400">
              点击右上角「新建灵感」开始记录研究想法。
            </div>
          )}
        </div>
      )}
    </div>
  );
}
