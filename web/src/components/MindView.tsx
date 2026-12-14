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
      if (viewport.noteId !== activeNote.id) {
        onUpdateViewport({ noteId: activeNote.id });
      }
    }
  }, [activeNote?.id]);

  useEffect(() => {
    api.getMemory().then((r) => setMemoryText(r.content));
  }, []);

  const saveNote = async () => {
    if (!activeNote) return;
    setSaving(true);
    try {
      await api.patchAsset(activeNote.id, { title, body, summary: body.slice(0, 160) });
      onRefreshAssets();
    } finally {
      setSaving(false);
    }
  };

  const createNote = async () => {
    const created = await api.createAsset({
      kind: "note",
      title: "New Research Idea",
      tags: ["idea"],
      body: "## Idea\n\nDescribe your hypothesis and link assets with `@asset_id`.\n",
    });
    onRefreshAssets();
    onUpdateViewport({ noteId: created.id });
  };

  const handlePropose = async () => {
    if (!sessionId) return;
    const res = await api.proposeMemory(sessionId);
    setProposals(res.proposals.map((p) => ({ ...p, checked: true })));
  };

  const handleApplyProposals = async () => {
    const chosen = proposals.filter((p) => p.checked);
    if (!chosen.length) return;
    const res = await api.applyMemory(chosen);
    if (res.memory) setMemoryText(res.memory);
    setProposals([]);
    onRefreshAssets();
  };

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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
            <button
              onClick={() => setTab("notes")}
              className={`rounded-md px-2.5 py-1 ${tab === "notes" ? "bg-zinc-800 text-zinc-100" : "text-zinc-400"}`}
            >
              Idea Cards ({notes.length})
            </button>
            <button
              onClick={() => setTab("memory")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${tab === "memory" ? "bg-zinc-800 text-zinc-100" : "text-zinc-400"}`}
            >
              <BookMarked className="h-3.5 w-3.5" /> MEMORY.md
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handlePropose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/30"
          >
            <Sparkles className="h-3.5 w-3.5" /> Consolidate Chat → Memory
          </button>
          {tab === "notes" && (
            <button
              onClick={createNote}
              className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700"
            >
              <Plus className="h-3.5 w-3.5" /> New Idea
            </button>
          )}
        </div>
      </div>

      {proposals.length > 0 && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300">
              Proposed Memory Consolidation (approve before writing)
            </span>
            <div className="flex gap-2">
              <button onClick={() => setProposals([])} className="text-xs text-zinc-400 hover:text-zinc-200">
                Dismiss
              </button>
              <button
                onClick={handleApplyProposals}
                className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-medium text-zinc-950"
              >
                <Check className="h-3.5 w-3.5" /> Apply Selected
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            {proposals.map((p, idx) => (
              <label key={idx} className="flex items-start gap-2 rounded bg-zinc-950/70 p-2 text-xs">
                <input
                  type="checkbox"
                  checked={!!p.checked}
                  onChange={(e) =>
                    setProposals(proposals.map((x, i) => (i === idx ? { ...x, checked: e.target.checked } : x)))
                  }
                  className="mt-0.5"
                />
                <div>
                  <span className="mono mr-1.5 rounded bg-zinc-800 px-1 text-[10px] text-amber-300">{p.category}</span>
                  <span className="font-medium text-zinc-100">{p.title}</span>
                  <p className="mt-0.5 text-zinc-400">{p.detail}</p>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {tab === "memory" ? (
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-400">
              Durable Markdown memory automatically included in Agent context.
            </span>
            <button
              onClick={async () => {
                setSaving(true);
                await api.saveMemory(memoryText);
                setSaving(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-700"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save MEMORY.md"}
            </button>
          </div>
          <textarea
            value={memoryText}
            onChange={(e) => setMemoryText(e.target.value)}
            className="mono flex-1 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-200 focus:border-amber-500 focus:outline-none"
          />
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden">
          <div className="w-60 shrink-0 space-y-1 overflow-y-auto border-r border-zinc-800 p-2">
            {notes.map((n) => (
              <button
                key={n.id}
                onClick={() => onUpdateViewport({ noteId: n.id })}
                className={`block w-full rounded-lg p-2.5 text-left ${
                  activeNote?.id === n.id
                    ? "bg-amber-500/15 text-zinc-100 ring-1 ring-amber-500/40"
                    : "bg-zinc-900/50 text-zinc-400 hover:bg-zinc-900"
                }`}
              >
                <div className="truncate text-xs font-medium">{n.title}</div>
                <div className="mt-0.5 truncate text-[11px] text-zinc-500">{n.summary}</div>
              </button>
            ))}
          </div>

          {activeNote ? (
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
              <div className="flex items-center gap-2">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
                <button
                  onClick={saveNote}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                  <Link2 className="h-3.5 w-3.5" /> Insert @ref:
                </span>
                {assets
                  .filter((a) => a.kind !== "note" && a.kind !== "project")
                  .slice(0, 6)
                  .map((a) => (
                    <button
                      key={a.id}
                      onClick={() => setBody((b) => `${b}\n@${a.id} `)}
                      className="mono rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-amber-500/50"
                    >
                      +{a.kind}:{a.title.slice(0, 18)}
                    </button>
                  ))}
              </div>

              {linkedIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {linkedIds.map((id) => {
                    const target = assetMap[id];
                    if (!target) return null;
                    return (
                      <button
                        key={id}
                        onClick={() => jumpToAsset(target)}
                        className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] text-sky-300 hover:bg-sky-500/25"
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
                className="mono min-h-[320px] flex-1 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-200 focus:border-amber-500 focus:outline-none"
              />
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">
              Create your first Research Idea card.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
