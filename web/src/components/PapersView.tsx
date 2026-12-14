import { useEffect, useState } from "react";
import { Save, Sparkles } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";

interface Props {
  papers: Asset[];
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
}

export function PapersView({ papers, viewport, onUpdateViewport, onRefreshAssets }: Props) {
  const activePaperId = viewport.paperId || papers[0]?.id;
  const [content, setContent] = useState<{
    paper: Asset;
    is_pdf: boolean;
    pages: Array<{ page: number; text: string }>;
    card_schema: [string, string][];
  } | null>(null);
  const [card, setCard] = useState<Record<string, any>>({ template: "VLA", fields: {} });
  const [mode, setMode] = useState<"text" | "pdf">("text");
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!activePaperId) return;
    api.paperContent(activePaperId).then((res) => {
      setContent(res);
      setCard(res.paper.meta?.card || { template: "VLA", fields: {} });
      setMode(res.is_pdf ? "pdf" : "text");
      onUpdateViewport({ paperId: activePaperId, page: 1, selection: undefined });
    });
  }, [activePaperId]);

  const handleExtract = async () => {
    if (!activePaperId) return;
    setExtracting(true);
    try {
      const run = await api.runWorkflow("paper_extract_card", activePaperId);
      if (run.result?.card) setCard(run.result.card);
      onRefreshAssets();
    } finally {
      setExtracting(false);
    }
  };

  const handleSave = async () => {
    if (!activePaperId) return;
    setSaving(true);
    try {
      await api.savePaperCard(activePaperId, card);
      onRefreshAssets();
    } finally {
      setSaving(false);
    }
  };

  if (!activePaperId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        No papers registered yet. Click &ldquo;+ Papers&rdquo; in the sidebar to add a local PDF or notes file.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <select
            value={activePaperId}
            onChange={(e) => onUpdateViewport({ paperId: e.target.value, page: 1, selection: undefined })}
            className="max-w-md rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-100"
          >
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          {content?.is_pdf && (
            <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
              <button
                onClick={() => setMode("pdf")}
                className={`rounded px-2 py-0.5 ${mode === "pdf" ? "bg-zinc-700 text-zinc-100" : "text-zinc-400"}`}
              >
                PDF
              </button>
              <button
                onClick={() => setMode("text")}
                className={`rounded px-2 py-0.5 ${mode === "text" ? "bg-zinc-700 text-zinc-100" : "text-zinc-400"}`}
              >
                Extracted Text
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleExtract}
            disabled={extracting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500/20 px-3 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-500/30 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {extracting ? "Extracting..." : "Auto-Extract 12-Dim Card"}
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Card"}
          </button>
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* Left: Paper Viewer */}
        <div
          className="overflow-y-auto border-r border-zinc-800 p-4 lg:col-span-7"
          onMouseUp={() => {
            const sel = window.getSelection()?.toString().trim();
            if (sel && sel.length >= 6) {
              onUpdateViewport({ selection: sel.slice(0, 400) });
            }
          }}
        >
          {mode === "pdf" && content?.is_pdf ? (
            <iframe
              src={`/api/papers/${activePaperId}/pdf`}
              title={content.paper.title}
              className="h-full min-h-[540px] w-full rounded-lg border border-zinc-800 bg-zinc-900"
            />
          ) : (
            <div className="space-y-4">
              <div className="text-[11px] text-zinc-500">
                Tip: Highlight any passage to sync it directly into the Robotics Agent context.
              </div>
              {(content?.pages || []).map((pg) => (
                <article
                  key={pg.page}
                  onClick={() => onUpdateViewport({ page: pg.page })}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4"
                >
                  <div className="mono mb-2 text-[10px] uppercase tracking-wider text-zinc-500">
                    Page {pg.page}
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">
                    {pg.text}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* Right: Structured 12-Dimension Robotics Card */}
        <div className="overflow-y-auto p-4 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
              Robotics Structured Card ({card.template || "VLA"})
            </h3>
            <span className="mono text-[11px] text-zinc-500">{card.arxiv_id || ""}</span>
          </div>
          <div className="space-y-2.5">
            {(content?.card_schema || []).map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <span className="text-[11px] font-medium text-zinc-400">{label}</span>
                <textarea
                  rows={2}
                  value={card.fields?.[key] ?? ""}
                  onChange={(e) =>
                    setCard({
                      ...card,
                      fields: { ...(card.fields || {}), [key]: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                />
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
