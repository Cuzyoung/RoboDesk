import { useEffect, useState } from "react";
import { ExternalLink, Map, Search } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";
import { DirectoryTree } from "./DataHubView";

interface Props {
  repos: Asset[];
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
}

const ROLE_FILTERS = ["all", "policy", "data", "env", "config", "train_eval"] as const;

export function CodeView({ repos, viewport, onUpdateViewport, onRefreshAssets }: Props) {
  const activeRepoId = viewport.repoId || repos[0]?.id;
  const [files, setFiles] = useState<Array<{ path: string; roles: string[]; size: number }>>([]);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [searchQ, setSearchQ] = useState("");
  const [matches, setMatches] = useState<Array<{ path: string; line: number; text: string }>>([]);
  const [fileData, setFileData] = useState<any>(null);
  const [loadErr, setLoadErr] = useState<string>("");
  const [mapping, setMapping] = useState(false);

  useEffect(() => {
    if (!activeRepoId) return;
    setLoadErr("");
    setFileData(null);
    api.repoTree(activeRepoId).then((res) => {
      setFiles(res.files);
      const nextFile =
        viewport.filePath && res.files.some((f) => f.path === viewport.filePath)
          ? viewport.filePath
          : res.files[0]?.path;
      onUpdateViewport({ repoId: activeRepoId, filePath: nextFile });
    }).catch((e) => { setFiles([]); setLoadErr(String(e)); });
  }, [activeRepoId]);

  useEffect(() => {
    if (!activeRepoId || !viewport.filePath) return;
    api.repoFile(activeRepoId, viewport.filePath, 1, 500).then(setFileData).catch((e) => setLoadErr(String(e)));
  }, [activeRepoId, viewport.filePath]);

  if (!activeRepoId) {
    return (
      <div className="flex h-full items-center justify-center text-base text-zinc-400">
        No local code repo mounted yet. Click “Code Repos → + Add”, or ask Codex about a local repo path to auto-mount it.
      </div>
    );
  }

  const visibleFiles = roleFilter === "all" ? files : files.filter((f) => f.roles.includes(roleFilter));
  const lines = (fileData?.content || "").split("\n");

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeRepoId}
            onChange={(e) => onUpdateViewport({ repoId: e.target.value, filePath: undefined, line: undefined })}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm font-medium text-zinc-100"
          >
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1.5">
            {ROLE_FILTERS.map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`rounded-md px-2.5 py-1 text-xs capitalize ${
                  roleFilter === r ? "bg-emerald-500/20 text-emerald-300" : "bg-zinc-900 text-zinc-300 hover:text-white"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              setMapping(true);
              await api.runWorkflow("repo_flow_summary", activeRepoId);
              onRefreshAssets();
              setMapping(false);
            }}
            disabled={mapping}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-sm font-medium text-emerald-300 hover:bg-emerald-500/30"
          >
            <Map className="h-4 w-4" /> {mapping ? "Mapping..." : "Map Robotics Flow"}
          </button>
          {viewport.filePath && (
            <button
              onClick={() => api.openInEditor(activeRepoId, viewport.filePath!, viewport.line || 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800"
            >
              <ExternalLink className="h-4 w-4" /> Open in IDE
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {loadErr && <div className="p-4 text-sm text-rose-300">Failed to load repo: {loadErr}</div>}
        <div className="flex w-72 shrink-0 flex-col border-r border-zinc-800">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!searchQ.trim()) return setMatches([]);
              const res = await api.repoSearch(activeRepoId, searchQ);
              setMatches(res.matches);
            }}
            className="border-b border-zinc-800 p-2.5"
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search repo (Enter)..."
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </form>
          <div className="flex-1 overflow-y-auto p-2.5">
            {matches.length > 0 && (
              <div className="mb-3 space-y-1 border-b border-zinc-800 pb-2.5">
                <div className="flex items-center justify-between px-1 text-xs font-semibold text-emerald-400">
                  <span>Matches ({matches.length})</span>
                  <button onClick={() => setMatches([])} className="text-zinc-400 hover:text-white">
                    Clear
                  </button>
                </div>
                {matches.map((m, i) => (
                  <button
                    key={i}
                    onClick={() => onUpdateViewport({ filePath: m.path, line: m.line })}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-zinc-900"
                  >
                    <div className="mono truncate text-emerald-300">
                      {m.path}:{m.line}
                    </div>
                    <div className="truncate text-zinc-300">{m.text}</div>
                  </button>
                ))}
              </div>
            )}
            {roleFilter === "all" ? (
              <DirectoryTree
                assetId={activeRepoId}
                selectedPath={viewport.filePath}
                onSelectFile={(f) => onUpdateViewport({ filePath: f.path, line: undefined })}
              />
            ) : (
              <div className="space-y-1">
                {visibleFiles.map((f) => (
                  <button
                    key={f.path}
                    onClick={() => onUpdateViewport({ filePath: f.path, line: undefined })}
                    className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs ${
                      viewport.filePath === f.path ? "bg-zinc-800 font-medium text-white" : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
                    }`}
                  >
                    <span className="mono">{f.path}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1 overflow-auto bg-zinc-950 p-4">
            {fileData?.is_binary ? (
              fileData.kind === "video" ? (
                <div className="flex h-full items-center justify-center"><video key={fileData.path} src={api.assetRawUrl(activeRepoId, fileData.path)} controls playsInline className="max-h-full max-w-full rounded-xl border border-zinc-800 bg-black" /></div>
              ) : fileData.kind === "image" ? (
                <div className="flex h-full items-center justify-center"><img src={api.assetRawUrl(activeRepoId, fileData.path)} alt={fileData.path} className="max-h-full max-w-full rounded-xl border border-zinc-800 object-contain" /></div>
              ) : fileData.kind === "pdf" ? (
                <iframe key={fileData.path} src={api.assetRawUrl(activeRepoId, fileData.path)} className="h-full min-h-[75vh] w-full rounded-xl border border-zinc-800 bg-white" title={fileData.path} />
              ) : (
                <div className="mx-auto mt-16 max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center text-xs text-zinc-400">
                  <div className="mono text-sm font-semibold text-white">{fileData.path}</div>
                  <div className="mt-2">Binary or large file ({(fileData.size / 1024).toFixed(1)} KB) — skipped raw text decoding to keep the UI responsive.</div>
                </div>
              )
            ) : fileData && (
              <div className="mono text-sm leading-6">
                {lines.map((ln: string, idx: number) => {
                  const lineNo = (fileData.start_line || 1) + idx;
                  const active = viewport.line === lineNo;
                  return (
                    <div
                      key={lineNo}
                      onClick={() => onUpdateViewport({ line: lineNo })}
                      className={`flex cursor-pointer gap-4 px-2 ${active ? "bg-emerald-500/20" : "hover:bg-zinc-900"}`}
                    >
                      <span className="w-10 shrink-0 select-none text-right text-zinc-500">{lineNo}</span>
                      <pre className="whitespace-pre text-zinc-100">{ln}</pre>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {fileData?.outline?.symbols?.length > 0 && (
            <div className="hidden w-56 shrink-0 overflow-y-auto border-l border-zinc-800 p-3.5 xl:block">
              <div className="mb-2 text-xs font-semibold text-zinc-400">Symbols</div>
              <div className="space-y-1.5">
                {fileData.outline.symbols.map((sym: any) => (
                  <button
                    key={`${sym.name}-${sym.line}`}
                    onClick={() => onUpdateViewport({ line: sym.line })}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-900"
                  >
                    <div className="mono truncate text-sm text-emerald-300">{sym.name}</div>
                    <div className="text-xs text-zinc-400">
                      {sym.kind} · L{sym.line}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
