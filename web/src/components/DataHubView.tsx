import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Database, FileCode, FileText, Film, Folder, FolderOpen, Image as ImageIcon, MessageSquare, Search } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";

export interface AssetFileItem {
  name?: string;
  path: string;
  ext: string;
  kind: string;
  size: number;
  is_text: boolean;
}

type DirListing = { dirs: Array<{ name: string; path: string }>; files: AssetFileItem[] };

const fmtBytes = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);

function FileIcon({ kind }: { kind: string }) {
  if (kind === "video") return <Film className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  if (kind === "pdf") return <FileText className="h-3.5 w-3.5 shrink-0 text-rose-400" />;
  if (kind === "image") return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  if (kind === "data") return <Database className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  return <FileCode className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
}

export function DirectoryTree({
  assetId,
  selectedPath,
  onSelectFile,
}: {
  assetId: string;
  selectedPath?: string;
  onSelectFile: (file: AssetFileItem) => void;
}) {
  const [cache, setCache] = useState<Record<string, DirListing>>({});
  const [openDirs, setOpenDirs] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  const loadDir = useCallback(async (rel: string) => {
    setLoading((l) => ({ ...l, [rel]: true }));
    try {
      const res = await api.assetDir(assetId, rel);
      setCache((c) => ({ ...c, [rel]: { dirs: res.dirs, files: res.files } }));
    } finally {
      setLoading((l) => ({ ...l, [rel]: false }));
    }
  }, [assetId]);

  useEffect(() => {
    setCache({});
    setOpenDirs({});
    loadDir("");
  }, [assetId, loadDir]);

  // Auto-expand ancestor folders of the active file so the user always sees where they are
  useEffect(() => {
    if (!selectedPath || !selectedPath.includes("/")) return;
    const parts = selectedPath.split("/").slice(0, -1);
    let cur = "";
    const toOpen: string[] = [];
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      toOpen.push(cur);
    }
    setOpenDirs((prev) => {
      const next = { ...prev };
      for (const d of toOpen) next[d] = true;
      return next;
    });
    for (const d of toOpen) {
      if (!cache[d]) loadDir(d);
    }
  }, [assetId, selectedPath]);

  const toggleDir = (dirPath: string) => {
    const willOpen = !openDirs[dirPath];
    setOpenDirs((prev) => ({ ...prev, [dirPath]: willOpen }));
    if (willOpen && !cache[dirPath]) loadDir(dirPath);
  };

  const renderNode = (dirPath: string, depth: number) => {
    const node = cache[dirPath];
    if (!node) {
      return loading[dirPath] ? <div style={{ paddingLeft: depth * 14 + 12 }} className="py-1 text-[11px] text-zinc-500">Loading...</div> : null;
    }
    return (
      <>
        {node.dirs.map((d) => {
          const isOpen = !!openDirs[d.path];
          return (
            <div key={d.path}>
              <button
                onClick={() => toggleDir(d.path)}
                style={{ paddingLeft: depth * 14 + 8 }}
                className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs text-zinc-200 hover:bg-zinc-900"
              >
                {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />}
                {isOpen ? <FolderOpen className="h-3.5 w-3.5 shrink-0 text-sky-400/90" /> : <Folder className="h-3.5 w-3.5 shrink-0 text-zinc-400" />}
                <span className="truncate font-medium">{d.name}</span>
              </button>
              {isOpen && renderNode(d.path, depth + 1)}
            </div>
          );
        })}
        {node.files.map((f) => {
          const active = selectedPath === f.path;
          return (
            <button
              key={f.path}
              onClick={() => onSelectFile(f)}
              title={f.path}
              style={{ paddingLeft: depth * 14 + 24 }}
              className={`flex w-full items-center justify-between gap-2 rounded-md py-1 pr-2 text-left text-xs transition ${
                active ? "bg-sky-500/15 text-white ring-1 ring-sky-500/40" : "text-zinc-300 hover:bg-zinc-900"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <FileIcon kind={f.kind} />
                <span className="truncate">{f.name || f.path.split("/").pop()}</span>
              </span>
              <span className="mono shrink-0 text-[10px] text-zinc-500">{fmtBytes(f.size)}</span>
            </button>
          );
        })}
      </>
    );
  };

  return <div className="space-y-0.5">{renderNode("", 0)}</div>;
}

export function AssetFileExplorer({
  assetId,
  assetTitle,
  files,
  initialPath,
  requestedPath,
  onQuickAsk,
  onSelectFile,
}: {
  assetId: string;
  assetTitle: string;
  files: AssetFileItem[];
  initialPath?: string | null;
  requestedPath?: string;
  onQuickAsk?: (prompt: string) => void;
  onSelectFile?: (rel: string) => void;
}) {
  const [filter, setFilter] = useState<string>("tree");
  const [search, setSearch] = useState("");
  const [activeFile, setActiveFile] = useState<AssetFileItem | null>(null);
  const [textData, setTextData] = useState<string>("");
  const [loadingText, setLoadingText] = useState(false);
  const [treeW, setTreeW] = useState(280);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of files) c[f.kind] = (c[f.kind] || 0) + 1;
    return c;
  }, [files]);

  const makeItem = (rel: string): AssetFileItem => {
    const ext = rel.includes(".") ? "." + rel.split(".").pop()!.toLowerCase() : "";
    const kind = [".mp4", ".mov", ".webm", ".mkv", ".avi"].includes(ext) ? "video" : ext === ".pdf" ? "pdf" : [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"].includes(ext) ? "image" : [".tex", ".bib", ".sty", ".cls"].includes(ext) ? "tex" : [".hdf5", ".h5", ".npz", ".npy", ".parquet", ".mcap", ".bag"].includes(ext) ? "data" : "code";
    return { path: rel, name: rel.split("/").pop(), ext, kind, size: 0, is_text: !["video", "pdf", "image", "data"].includes(kind) };
  };

  useEffect(() => {
    if (requestedPath && requestedPath !== activeFile?.path) {
      setActiveFile(files.find((f) => f.path === requestedPath) || makeItem(requestedPath));
    }
  }, [requestedPath, files]);

  useEffect(() => {
    if (requestedPath) return;
    const pick = (initialPath ? files.find((f) => f.path === initialPath) : null)
      || files.find((f) => f.kind === "video")
      || files.find((f) => f.kind === "pdf")
      || files[0] || null;
    setActiveFile(pick);
    setFilter("tree");
    setSearch("");
  }, [assetId, files, initialPath]);

  useEffect(() => {
    if (!activeFile) { setTextData(""); return; }
    if (activeFile.is_text && !["pdf", "video", "image"].includes(activeFile.kind)) {
      setLoadingText(true);
      api.assetText(assetId, activeFile.path).then((r) => setTextData(r.content)).catch(() => setTextData("Unable to read file.")).finally(() => setLoadingText(false));
    } else setTextData("");
  }, [assetId, activeFile?.path]);

  const pickFile = (f: AssetFileItem) => { setActiveFile(f); onSelectFile?.(f.path); };

  const [remoteFiltered, setRemoteFiltered] = useState<AssetFileItem[] | null>(null);
  useEffect(() => {
    const q = search.trim();
    if (filter === "tree" && !q) { setRemoteFiltered(null); return; }
    const tid = setTimeout(() => {
      api.assetFiles(assetId, { kind: filter === "tree" ? "" : filter, q }).then((r) => setRemoteFiltered(r.files)).catch(() => setRemoteFiltered(null));
    }, 160);
    return () => clearTimeout(tid);
  }, [assetId, filter, search]);

  const filtered = useMemo(() => {
    if (remoteFiltered !== null) return remoteFiltered;
    const q = search.trim().toLowerCase();
    return files.filter((f) => (filter === "tree" || f.kind === filter) && (!q || f.path.toLowerCase().includes(q)));
  }, [files, filter, search, remoteFiltered]);

  const sameKindList = useMemo(() => (activeFile && ["video", "image"].includes(activeFile.kind) ? files.filter((f) => f.kind === activeFile.kind) : []), [files, activeFile?.kind]);
  const mediaIdx = activeFile ? sameKindList.findIndex((f) => f.path === activeFile.path) : -1;

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX, startW = treeW;
    const onMove = (ev: MouseEvent) => setTreeW(Math.max(190, Math.min(520, startW + ev.clientX - startX)));
    const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const tabs: Array<[string, string]> = [["tree", "Folders"], ["video", "Movies"], ["pdf", "PDFs"], ["tex", "TeX"], ["image", "Images"], ["data", "Data"], ["code", "Code"]];
  const showTree = filter === "tree" && !search.trim();

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div style={{ width: treeW }} className="flex shrink-0 flex-col bg-zinc-950/80">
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
            {tabs.filter(([k]) => k === "tree" || (counts[k] || 0) > 0).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${filter === k ? "bg-sky-500/20 text-sky-200" : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"}`}
              >
                {lbl}{k !== "tree" ? ` (${counts[k] || 0})` : ""}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {showTree ? (
            <DirectoryTree assetId={assetId} selectedPath={activeFile?.path} onSelectFile={pickFile} />
          ) : filtered.length === 0 ? (
            <div className="p-4 text-center text-xs text-zinc-500">No matching files</div>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((f) => {
                const segs = f.path.split("/");
                const base = segs.pop() || f.path;
                const dir = segs.join("/");
                return (
                  <button
                    key={f.path}
                    onClick={() => pickFile(f)}
                    title={f.path}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition ${
                      activeFile?.path === f.path ? "bg-sky-500/15 text-white ring-1 ring-sky-500/40" : "text-zinc-300 hover:bg-zinc-900"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FileIcon kind={f.kind} />
                      <span className="min-w-0">
                        <span className="block truncate">{base}</span>
                        {dir && <span className="block truncate text-[10px] text-zinc-500">{dir}</span>}
                      </span>
                    </span>
                    <span className="mono shrink-0 text-[10px] text-zinc-500">{fmtBytes(f.size)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div onMouseDown={startResize} className="w-1 shrink-0 cursor-col-resize bg-zinc-800/80 transition hover:bg-sky-500/60" />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-950">
        {!activeFile ? (
          <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Select a file on the left to preview.</div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileIcon kind={activeFile.kind} />
                <span className="mono truncate font-medium text-zinc-200">{activeFile.path}</span>
                <span className="mono shrink-0 text-zinc-500">({fmtBytes(activeFile.size)})</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {sameKindList.length > 1 && mediaIdx >= 0 && (
                  <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-400">
                    <button onClick={() => setActiveFile(sameKindList[(mediaIdx - 1 + sameKindList.length) % sameKindList.length])} className="p-0.5 hover:text-white"><ChevronLeft className="h-3.5 w-3.5" /></button>
                    <span className="mono px-1">{mediaIdx + 1}/{sameKindList.length}</span>
                    <button onClick={() => setActiveFile(sameKindList[(mediaIdx + 1) % sameKindList.length])} className="p-0.5 hover:text-white"><ChevronRight className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                {onQuickAsk && (
                  <button onClick={() => onQuickAsk(`Inspect and analyze "${activeFile.path}" inside "${assetTitle}".`)} className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/20">
                    <MessageSquare className="h-3.5 w-3.5" /> Ask Agent
                  </button>
                )}
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-auto">
              {activeFile.kind === "video" && (
                <div className="flex flex-1 items-center justify-center bg-black/50 p-4">
                  <video key={activeFile.path} src={api.assetRawUrl(assetId, activeFile.path)} controls playsInline className="max-h-full max-w-full rounded-xl border border-zinc-800 bg-black shadow-2xl" />
                </div>
              )}
              {activeFile.kind === "pdf" && (
                <iframe key={activeFile.path} src={api.assetRawUrl(assetId, activeFile.path)} className="h-full w-full flex-1 bg-white" title={activeFile.path} />
              )}
              {activeFile.kind === "image" && (
                <div className="flex flex-1 items-center justify-center bg-black/30 p-4">
                  <img src={api.assetRawUrl(assetId, activeFile.path)} alt={activeFile.path} className="max-h-full max-w-full rounded-xl border border-zinc-800 bg-zinc-900 object-contain" />
                </div>
              )}
              {activeFile.is_text && !["video", "pdf", "image"].includes(activeFile.kind) && (
                <pre className="mono m-4 whitespace-pre-wrap break-words rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-xs leading-6 text-zinc-200">
                  {loadingText ? "Loading..." : textData}
                </pre>
              )}
              {!activeFile.is_text && !["video", "pdf", "image"].includes(activeFile.kind) && (
                <div className="mx-auto my-auto max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center">
                  <Database className="mx-auto h-8 w-8 text-amber-400" />
                  <div className="mt-3 text-sm font-semibold text-white">{activeFile.path}</div>
                  <div className="mt-1 text-xs text-zinc-400">Binary data file ({fmtBytes(activeFile.size)}). Let the Agent write a tailored Python script to inspect keys, shapes, or plots on demand.</div>
                  {onQuickAsk && (
                    <button onClick={() => onQuickAsk(`Write and run a quick Python script to inspect the structure, keys, shapes, and summary stats of "${activeFile.path}" inside "${assetTitle}".`)} className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400">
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
      {err ? <div className="p-6 text-sm text-rose-300">{err}</div> : <AssetFileExplorer assetId={activeId} assetTitle={activeDs.title} files={files} requestedPath={viewport.filePath} onQuickAsk={onQuickAsk} />}
    </div>
  );
}
