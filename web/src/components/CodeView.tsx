import { useEffect, useState } from "react";
import { ExternalLink, Map, Search } from "lucide-react";
import { api } from "../api";
import type { Asset, ViewportContext } from "../types";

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
  const [mapping, setMapping] = useState(false);

  useEffect(() => {
    if (!activeRepoId) return;
    api.repoTree(activeRepoId).then((res) => {
      setFiles(res.files);
      const nextFile =
        viewport.filePath && res.files.some((f) => f.path === viewport.filePath)
          ? viewport.filePath
          : res.files[0]?.path;
      onUpdateViewport({ repoId: activeRepoId, filePath: nextFile });
    });
  }, [activeRepoId]);

  useEffect(() => {
    if (!activeRepoId || !viewport.filePath) return;
    api.repoFile(activeRepoId, viewport.filePath, 1, 500).then(setFileData);
  }, [activeRepoId, viewport.filePath]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRepoId || !searchQ.trim()) {
      setMatches([]);
      return;
    }
    const res = await api.repoSearch(activeRepoId, searchQ);
    setMatches(res.matches);
  };

  const runFlowMap = async () => {
    if (!activeRepoId) return;
    setMapping(true);
    try {
      await api.runWorkflow("repo_flow_summary", activeRepoId);
      onRefreshAssets();
    } finally {
      setMapping(false);
    }
  };

  if (!activeRepoId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        No local code repositories registered yet. Click &ldquo;+ Code Repos&rdquo; in the sidebar.
      </div>
    );
  }

  const visibleFiles =
    roleFilter === "all" ? files : files.filter((f) => f.roles.includes(roleFilter));
  const lines = (fileData?.content || "").split("\n");

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeRepoId}
            onChange={(e) => onUpdateViewport({ repoId: e.target.value, filePath: undefined, line: undefined })}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-100"
          >
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1">
            {ROLE_FILTERS.map((r) => (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`rounded-md px-2 py-0.5 text-[11px] capitalize ${
                  roleFilter === r
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={runFlowMap}
            disabled={mapping}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30"
          >
            <Map className="h-3.5 w-3.5" /> {mapping ? "Mapping..." : "Map Dataflow"}
          </button>
          {viewport.filePath && (
            <button
              onClick={() => api.openInEditor(activeRepoId, viewport.filePath!, viewport.line || 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open IDE
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* File Tree + Search */}
        <div className="flex w-64 shrink-0 flex-col border-r border-zinc-800">
          <form onSubmit={handleSearch} className="border-b border-zinc-800 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search repo (Enter)..."
                className="w-full rounded-md border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-2 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </form>
          <div className="flex-1 overflow-y-auto p-2">
            {matches.length > 0 && (
              <div className="mb-3 space-y-1 border-b border-zinc-800 pb-2">
                <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase text-emerald-400">
                  <span>Search Hits ({matches.length})</span>
                  <button onClick={() => setMatches([])} className="text-zinc-500 hover:text-zinc-200">
                    Clear
                  </button>
                </div>
                {matches.map((m, i) => (
                  <button
                    key={i}
                    onClick={() => onUpdateViewport({ filePath: m.path, line: m.line })}
                    className="block w-full rounded px-2 py-1 text-left text-[11px] hover:bg-zinc-900"
                  >
                    <div className="mono truncate text-emerald-300">
                      {m.path}:{m.line}
                    </div>
                    <div className="truncate text-zinc-400">{m.text}</div>
                  </button>
                ))}
              </div>
            )}
            <div className="space-y-0.5">
              {visibleFiles.map((f) => (
                <button
                  key={f.path}
                  onClick={() => onUpdateViewport({ filePath: f.path, line: undefined })}
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs ${
                    viewport.filePath === f.path
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                  }`}
                >
                  <span className="mono truncate">{f.path}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Code Viewer + AST Outline */}
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1 overflow-auto bg-zinc-950 p-3">
            {fileData && (
              <div className="mono text-xs leading-5">
                {lines.map((ln: string, idx: number) => {
                  const lineNo = (fileData.start_line || 1) + idx;
                  const active = viewport.line === lineNo;
                  return (
                    <div
                      key={lineNo}
                      onClick={() => onUpdateViewport({ line: lineNo })}
                      className={`flex cursor-pointer gap-4 px-2 ${
                        active ? "bg-emerald-500/15" : "hover:bg-zinc-900/70"
                      }`}
                    >
                      <span className="w-10 shrink-0 select-none text-right text-zinc-600">
                        {lineNo}
                      </span>
                      <pre className="whitespace-pre text-zinc-200">{ln}</pre>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {fileData?.outline?.symbols?.length > 0 && (
            <div className="hidden w-52 shrink-0 overflow-y-auto border-l border-zinc-800 p-3 xl:block">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Symbols
              </div>
              <div className="space-y-1.5">
                {fileData.outline.symbols.map((sym: any) => (
                  <button
                    key={`${sym.name}-${sym.line}`}
                    onClick={() => onUpdateViewport({ line: sym.line })}
                    className="block w-full rounded px-2 py-1 text-left hover:bg-zinc-900"
                  >
                    <div className="mono truncate text-xs text-emerald-300">{sym.name}</div>
                    <div className="text-[10px] text-zinc-500">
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
