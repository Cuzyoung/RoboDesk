import { useEffect, useMemo, useState } from "react";
import { Database, FileCode, FileText, Film, FolderOpen, Image as ImageIcon, MessageSquare, Search } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";

export interface AssetFileItem {
  path: string;
  ext: string;
  kind: string;
  size: number;
  is_text: boolean;
}

const fmtBytes = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);

function FileIcon({ kind }: { kind: string }) {
  if (kind === "video") return <Film className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  if (kind === "pdf") return <FileText className="h-3.5 w-3.5 shrink-0 text-rose-400" />;
  if (kind === "image") return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  if (kind === "data") return <Database className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  return <FileCode className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
}

export function AssetFileExplorer({
  assetId,
  assetTitle,
  files,
  initialPath,
  onQuickAsk,
  onSelectFile,
}: {
  assetId: string;
  assetTitle: string;
  files: AssetFileItem[];
  initialPath?: string | null;
  onQuickAsk?: (prompt: string) => void;
  onSelectFile?: (rel: string) => void;
}) {
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string>("");
  const [textData, setTextData] = useState<string>("");
  const [loadingText, setLoadingText] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: files.length };
    for (const f of files) c[f.kind] = (c[f.kind] || 0) + 1;
    return c;
  }, [files]);

  useEffect(() => {
    const pick = (initialPath && files.some((f) => f.path === initialPath) ? initialPath : null)
      || files.find((f) => f.kind === "video")?.path
      || files.find((f) => f.kind === "pdf")?.path
      || files[0]?.path || "";
    setSelected(pick);
    setFilter("all");
    setSearch("");
  }, [assetId, files, initialPath]);

  const activeFile = files.find((f) => f.path === selected) || null;

  useEffect(() => {
    if (!activeFile) { setTextData(""); return; }
    onSelectFile?.(activeFile.path);
    if (activeFile.is_text && activeFile.kind !== "pdf" && activeFile.kind !== "video" && activeFile.kind !== "image") {
      setLoadingText(true);
      api.assetText(assetId, activeFile.path).then((r) => setTextData(r.content)).catch(() => setTextData("Unable to read file.")).finally(() => setLoadingText(false));
    } else setTextData("");
  }, [assetId, activeFile?.path]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => (filter === "all" || f.kind === filter) && (!q || f.path.toLowerCase().includes(q)));
  }, [files, filter, search]);

  const tabs: Array<[string, string]> = [
    ["all", "All"], ["video", "Movies"], ["pdf", "PDFs"], ["tex", "TeX"], ["image", "Images"], ["data", "Data"], ["code", "Code"],
  ];

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex w-72 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950/80">
        <div className="space-y-2 border-b border-zinc-800 p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter files..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {tabs.filter(([k]) => k === "all" || (counts[k] || 0) > 0).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${filter === k ? "bg-sky-500/20 text-sky-200" : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"}`}
              >
                {lbl} ({counts[k] || 0})
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 space-y-0.5 overflow-y-auto p-1.5">
          {visible.length === 0 ? (
            <div className="p-4 text-center text-xs text-zinc-500">No matching files</div>
          ) : (
            visible.map((f) => (
              <button
                key={f.path}
                onClick={() => setSelected(f.path)}
                title={f.path}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  selected === f.path ? "bg-sky-500/15 text-white ring-1 ring-sky-500/40" : "text-zinc-300 hover:bg-zinc-900"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <FileIcon kind={f.kind} />
                  <span className="truncate">{f.path}</span>
                </span>
                <span className="mono shrink-0 text-[10px] text-zinc-500">{fmtBytes(f.size)}</span>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-950">
        {!activeFile ? (
          <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Select a file on the left to preview.</div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileIcon kind={activeFile.kind} />
                <span className="mono truncate font-medium text-zinc-200">{activeFile.path}</span>
                <span className="mono text-zinc-500">({fmtBytes(activeFile.size)})</span>
              </div>
              {onQuickAsk && (
                <button
                  onClick={() => onQuickAsk(`Inspect and analyze "${activeFile.path}" inside "${assetTitle}".`)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/20"
                >
                  <MessageSquare className="h-3.5 w-3.5" /> Ask Agent
                </button>
              )}
            </div>
            <div className="flex-1 overflow-auto p-4">
              {activeFile.kind === "video" && (
                <div className="flex h-full flex-col items-center justify-center gap-3">
                  <video key={activeFile.path} src={api.assetRawUrl(assetId, activeFile.path)} controls playsInline className="max-h-[78vh] w-full max-w-4xl rounded-xl border border-zinc-800 bg-black shadow-2xl" />
                </div>
              )}
              {activeFile.kind === "pdf" && (
                <iframe key={activeFile.path} src={api.assetRawUrl(assetId, activeFile.path)} className="h-full min-h-[75vh] w-full rounded-xl border border-zinc-800 bg-white" title={activeFile.path} />
              )}
              {activeFile.kind === "image" && (
                <div className="flex h-full items-center justify-center">
                  <img src={api.assetRawUrl(assetId, activeFile.path)} alt={activeFile.path} className="max-h-[78vh] max-w-full rounded-xl border border-zinc-800 bg-zinc-900 object-contain" />
                </div>
              )}
              {activeFile.is_text && !["video", "pdf", "image"].includes(activeFile.kind) && (
                <pre className="mono whitespace-pre-wrap break-words rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-xs leading-6 text-zinc-200">
                  {loadingText ? "Loading..." : textData}
                </pre>
              )}
              {!activeFile.is_text && !["video", "pdf", "image"].includes(activeFile.kind) && (
                <div className="mx-auto mt-16 max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center">
                  <Database className="mx-auto h-8 w-8 text-amber-400" />
                  <div className="mt-3 text-sm font-semibold text-white">{activeFile.path}</div>
                  <div className="mt-1 text-xs text-zinc-400">Binary data file ({fmtBytes(activeFile.size)}). Let the Agent write a tailored Python script to inspect keys, shapes, or plots on demand.</div>
                  {onQuickAsk && (
                    <button
                      onClick={() => onQuickAsk(`Write and run a quick Python script to inspect the structure, keys, shapes, and summary stats of "${activeFile.path}" inside "${assetTitle}".`)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400"
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> Inspect / Plot with Agent
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface Props {
  datasets: Asset[];
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
  onOpenCreate: () => void;
  onQuickAsk: (prompt: string) => void;
}

export function DataHubView({ datasets, viewport, onUpdateViewport, onOpenCreate, onQuickAsk }: Props) {
  const activeId = viewport.datasetId || datasets[0]?.id;
  const activeDs = datasets.find((d) => d.id === activeId);
  const [files, setFiles] = useState<AssetFileItem[]>([]);
  const [rootPath, setRootPath] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!activeId) return;
    setErr("");
    api.assetFiles(activeId)
      .then((res) => { setFiles(res.files); setRootPath(res.root); })
      .catch((e) => { setFiles([]); setErr(e.message || "Failed to load folder"); });
  }, [activeId]);

  if (!activeId || !activeDs) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <FolderOpen className="h-10 w-10 text-zinc-600" />
        <div className="text-base font-medium text-zinc-200">No dataset folders mounted yet</div>
        <p className="max-w-md text-xs text-zinc-400">Mount any local folder to browse videos, images, configs, or binary trajectory files — and let the Agent plot or analyze them on demand.</p>
        <button onClick={onOpenCreate} className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400">+ Mount Local Folder</button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <select value={activeId} onChange={(e) => onUpdateViewport({ datasetId: e.target.value })} className="max-w-md rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm font-medium text-zinc-100">
            {datasets.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
          {rootPath && <span className="mono hidden truncate text-xs text-zinc-500 xl:inline">{rootPath}</span>}
        </div>
        <button onClick={onOpenCreate} className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-sky-500/50">+ Mount Folder</button>
      </div>
      {err ? (
        <div className="p-6 text-sm text-rose-300">{err}</div>
      ) : (
        <AssetFileExplorer assetId={activeId} assetTitle={activeDs.title} files={files} onQuickAsk={onQuickAsk} />
      )}
    </div>
  );
}
