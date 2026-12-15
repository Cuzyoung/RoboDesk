import { useEffect, useState } from "react";
import { FileText, PanelRight, Save, Sparkles } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";
import { AssetFileExplorer, type AssetFileItem } from "./DataHubView";

interface Props {
  papers: Asset[];
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
  onQuickAsk?: (prompt: string) => void;
}

export function PapersView({ papers, viewport, onUpdateViewport, onRefreshAssets, onQuickAsk }: Props) {
  const activePaperId = viewport.paperId || papers[0]?.id;
  const [content, setContent] = useState<{
    paper: Asset;
    is_dir: boolean;
    is_pdf: boolean;
    primary_pdf: string | null;
    files: AssetFileItem[];
    pages: Array<{ page: number; text: string }>;
    card_schema: [string, string][];
  } | null>(null);
  const [card, setCard] = useState<Record<string, any>>({ template: "Robotics", fields: {} });
  const [showCard, setShowCard] = useState(false);
  const [mode, setMode] = useState<"pdf" | "text">("pdf");
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!activePaperId) return;
    setErr("");
    api.paperContent(activePaperId)
      .then((res) => {
        setContent(res);
        setCard(res.paper.meta?.card || { template: "Robotics", fields: {} });
        setMode(res.is_pdf ? "pdf" : "text");
        onUpdateViewport({ paperId: activePaperId, page: 1, selection: undefined });
      })
      .catch((e) => { setContent(null); setErr(e.message || "Failed to load paper"); });
  }, [activePaperId]);

  if (!activePaperId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-400">
        No papers added yet. Click “Papers → + Add” in the sidebar to mount a PDF, Markdown, or Overleaf / LaTeX folder.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <select value={activePaperId} onChange={(e) => onUpdateViewport({ paperId: e.target.value, page: 1, selection: undefined })} className="max-w-md rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm font-medium text-zinc-100">
            {papers.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
          {content && !content.is_dir && content.is_pdf && (
            <div className="flex rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 text-xs">
              <button onClick={() => setMode("pdf")} className={`rounded px-2.5 py-1 ${mode === "pdf" ? "bg-zinc-700 text-white" : "text-zinc-400"}`}>PDF</button>
              <button onClick={() => setMode("text")} className={`rounded px-2.5 py-1 ${mode === "text" ? "bg-zinc-700 text-white" : "text-zinc-400"}`}>Text</button>
            </div>
          )}
          {content?.is_dir && (
            <span className="rounded-md bg-zinc-900 px-2 py-1 text-xs text-zinc-400">
              Folder · {content.files.filter((f) => f.kind === "video").length} movies · {content.files.filter((f) => f.kind === "pdf").length} PDFs · {content.files.filter((f) => f.kind === "tex").length} TeX
            </span>
          )}
        </div>
        <button
          onClick={() => setShowCard((s) => !s)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${showCard ? "border-violet-500/50 bg-violet-500/15 text-violet-200" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700"}`}
        >
          <PanelRight className="h-3.5 w-3.5" /> Paper Card
        </button>
      </div>

      {err ? (
        <div className="p-6 text-sm text-rose-300">{err}</div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {content?.is_dir ? (
            <AssetFileExplorer
              assetId={activePaperId}
              assetTitle={content.paper.title}
              files={content.files}
              initialPath={content.files.find((f) => f.kind === "video")?.path || content.primary_pdf}
              requestedPath={viewport.filePath}
              onQuickAsk={onQuickAsk}
              onSelectFile={(rel) => onUpdateViewport({ filePath: rel })}
            />
          ) : (
            <div
              className="flex-1 overflow-y-auto p-5"
              onMouseUp={() => {
                const sel = window.getSelection()?.toString().trim();
                if (sel && sel.length > 8) onUpdateViewport({ selection: sel.slice(0, 600) });
              }}
            >
              {mode === "pdf" && content?.is_pdf ? (
                <iframe src={`/api/papers/${activePaperId}/pdf`} className="h-full min-h-[75vh] w-full rounded-xl border border-zinc-800 bg-white" title="PDF Viewer" />
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-1.5 text-xs text-zinc-500"><FileText className="h-3.5 w-3.5" /> Highlight any passage to pass it as context to the agent.</div>
                  {content?.pages.map((pg) => (
                    <div key={pg.page} className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
                      <div className="mono mb-2 text-xs text-zinc-500">Page {pg.page}</div>
                      <pre className="whitespace-pre-wrap font-sans text-sm leading-7 text-zinc-200">{pg.text}</pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {showCard && content && (
            <div className="flex w-80 shrink-0 flex-col border-l border-zinc-800 bg-zinc-950/90">
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
                <span className="text-xs font-semibold text-violet-300">Paper Notes Card</span>
                <div className="flex gap-1.5">
                  <button
                    onClick={async () => {
                      setExtracting(true);
                      const run = await api.runWorkflow("paper_extract_card", activePaperId);
                      if (run.result?.card) setCard(run.result.card);
                      onRefreshAssets();
                      setExtracting(false);
                    }}
                    disabled={extracting}
                    className="inline-flex items-center gap-1 rounded bg-violet-500/20 px-2 py-1 text-[11px] font-medium text-violet-200 hover:bg-violet-500/30"
                  >
                    <Sparkles className="h-3 w-3" /> {extracting ? "..." : "Auto-Fill"}
                  </button>
                  <button
                    onClick={async () => { setSaving(true); await api.savePaperCard(activePaperId, card); onRefreshAssets(); setSaving(false); }}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
                  >
                    <Save className="h-3 w-3" /> {saving ? "..." : "Save"}
                  </button>
                </div>
              </div>
              <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
                {content.card_schema.map(([key, label]) => (
                  <div key={key}>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">{label}</label>
                    <textarea
                      rows={2}
                      value={card.fields?.[key] || ""}
                      onChange={(e) => setCard((c) => ({ ...c, fields: { ...(c.fields || {}), [key]: e.target.value } }))}
                      placeholder={`Enter ${label}...`}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
