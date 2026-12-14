import { useCallback, useEffect, useState } from "react";
import { ArrowUp, File, Folder, X } from "lucide-react";
import { api } from "./api";
import { AgentPanel } from "./components/AgentPanel";
import { CodeView } from "./components/CodeView";
import { DataHubView } from "./components/DataHubView";
import { MindView } from "./components/MindView";
import { OverviewView } from "./components/OverviewView";
import { PapersView } from "./components/PapersView";
import { Sidebar } from "./components/Sidebar";
import type { Asset, AssetLink, FsBrowseResult, PublicConfig, SkillInfo, UIAction, ViewportContext } from "./types";

export default function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [links, setLinks] = useState<AssetLink[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [viewport, setViewport] = useState<ViewportContext>({ view: "overview" });
  const [externalPrompt, setExternalPrompt] = useState<{ text: string; seq: number } | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<Asset[]>([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createKind, setCreateKind] = useState<"dataset" | "paper" | "repo" | "note" | null>(null);
  const [activeArtifact, setActiveArtifact] = useState<Asset | null>(null);

  const refreshWorkspace = useCallback(async () => {
    const [aRes, lRes] = await Promise.all([api.listAssets(), api.listLinks()]);
    setAssets(aRes.items);
    setLinks(lRes.items);
  }, []);

  useEffect(() => {
    api.getConfig().then(setConfig);
    api.listSkills().then((r) => setSkills(r.items));
    api.listSessions().then((r) => setSessionId(r.items[0]?.id));
    refreshWorkspace();
  }, [refreshWorkspace]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        setSettingsOpen(false);
        setCreateKind(null);
        setActiveArtifact(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    api.search(searchQ).then((r) => setSearchHits(r.items));
  }, [searchOpen, searchQ]);

  const updateViewport = useCallback((patch: Partial<ViewportContext>) => {
    setViewport((prev) => ({ ...prev, ...patch }));
  }, []);

  const quickAsk = useCallback((text: string) => {
    setExternalPrompt((prev) => ({ text, seq: (prev?.seq || 0) + 1 }));
  }, []);

  const handleUIAction = useCallback((act: UIAction) => {
    const p = act.payload || {};
    if (act.action === "highlight_time_range") {
      setViewport((prev) => ({
        ...prev,
        view: "data",
        datasetId: p.datasetId || prev.datasetId,
        episodeId: p.episodeId || prev.episodeId,
        highlightRange: [Number(p.tStart ?? 0), Number(p.tEnd ?? 1)],
      }));
    } else if (act.action === "open_artifact" && p.artifact_id) {
      api.listAssets("artifact").then((r) => {
        const found = r.items.find((a) => a.id === p.artifact_id);
        if (found) setActiveArtifact(found);
      });
    } else if (act.action === "jump_to_code") {
      setViewport((prev) => ({
        ...prev,
        view: "code",
        repoId: p.repoId || prev.repoId,
        filePath: p.filePath || prev.filePath,
        line: p.line,
      }));
    } else if (act.action === "navigate" && p.view) {
      setViewport((prev) => ({ ...prev, ...p }));
    }
  }, []);

  const openAsset = (a: Asset) => {
    setSearchOpen(false);
    if (a.kind === "dataset") updateViewport({ view: "data", datasetId: a.id });
    else if (a.kind === "paper") updateViewport({ view: "papers", paperId: a.id });
    else if (a.kind === "repo") updateViewport({ view: "code", repoId: a.id });
    else if (a.kind === "note") updateViewport({ view: "mind", noteId: a.id });
    else if (a.kind === "artifact") setActiveArtifact(a);
    else updateViewport({ view: "overview" });
  };

  const isOfflineMode =
    !config ||
    config.model.provider === "local_heuristic" ||
    (config.model.provider !== "ollama" && !config.model.has_api_key);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100">
      <Sidebar
        workspaceName={config?.workspace_name || "RoboDesk"}
        assets={assets}
        viewport={viewport}
        onNavigate={updateViewport}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenCreate={(k) => setCreateKind(k)}
      />

      <main className="min-w-0 flex-1 overflow-hidden bg-zinc-950">
        {viewport.view === "overview" && (
          <OverviewView
            assets={assets}
            links={links}
            isOfflineMode={isOfflineMode}
            onNavigate={updateViewport}
            onOpenArtifact={setActiveArtifact}
            onOpenCreate={(k) => setCreateKind(k)}
            onOpenSettings={() => setSettingsOpen(true)}
            onQuickAsk={quickAsk}
          />
        )}
        {viewport.view === "data" && (
          <DataHubView
            datasets={assets.filter((a) => a.kind === "dataset")}
            viewport={viewport}
            onUpdateViewport={updateViewport}
            onRefreshAssets={refreshWorkspace}
            onOpenCreate={() => setCreateKind("dataset")}
            onQuickAsk={quickAsk}
          />
        )}
        {viewport.view === "papers" && (
          <PapersView
            papers={assets.filter((a) => a.kind === "paper")}
            viewport={viewport}
            onUpdateViewport={updateViewport}
            onRefreshAssets={refreshWorkspace}
          />
        )}
        {viewport.view === "code" && (
          <CodeView
            repos={assets.filter((a) => a.kind === "repo")}
            viewport={viewport}
            onUpdateViewport={updateViewport}
            onRefreshAssets={refreshWorkspace}
          />
        )}
        {viewport.view === "mind" && (
          <MindView
            assets={assets}
            notes={assets.filter((a) => a.kind === "note")}
            sessionId={sessionId}
            viewport={viewport}
            onUpdateViewport={updateViewport}
            onRefreshAssets={refreshWorkspace}
          />
        )}
      </main>

      <AgentPanel
        sessionId={sessionId}
        viewport={viewport}
        providerLabel={isOfflineMode ? "离线模式 · 点此配模型" : `${config?.model.provider} · ${config?.model.model}`}
        isOfflineMode={isOfflineMode}
        externalPrompt={externalPrompt}
        onSessionChange={setSessionId}
        onUIAction={handleUIAction}
        onRefreshAssets={refreshWorkspace}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-20">
          <div className="w-full max-w-xl rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl">
            <input
              autoFocus
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="搜索本地数据集、论文、代码仓、笔记或分析产物..."
              className="w-full border-b border-zinc-800 bg-transparent px-5 py-4 text-base text-zinc-100 focus:outline-none"
            />
            <div className="max-h-96 overflow-y-auto p-2.5">
              {searchHits.map((a) => (
                <button
                  key={a.id}
                  onClick={() => openAsset(a)}
                  className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left hover:bg-zinc-800"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-zinc-100">{a.title}</div>
                    <div className="truncate text-xs text-zinc-400">{a.summary}</div>
                  </div>
                  <span className="mono ml-3 rounded bg-zinc-800 px-2 py-0.5 text-xs uppercase text-sky-300">
                    {a.kind}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {createKind && (
        <CreateAssetModal
          kind={createKind}
          onClose={() => setCreateKind(null)}
          onCreated={async (asset) => {
            setCreateKind(null);
            await refreshWorkspace();
            openAsset(asset);
          }}
        />
      )}

      {settingsOpen && config && (
        <SettingsModal
          config={config}
          skills={skills}
          onClose={() => setSettingsOpen(false)}
          onSaved={(updated) => {
            setConfig(updated);
            setSettingsOpen(false);
          }}
        />
      )}

      {activeArtifact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-zinc-700 bg-zinc-900">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-white">{activeArtifact.title}</h3>
                <p className="text-sm text-zinc-400">{activeArtifact.summary}</p>
              </div>
              <button onClick={() => setActiveArtifact(null)} className="text-zinc-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <pre className="mono flex-1 overflow-auto whitespace-pre-wrap p-5 text-sm leading-relaxed text-zinc-100">
              {activeArtifact.body}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

const KIND_LABELS = {
  dataset: "导入本地轨迹 / 数据集目录（原地索引，不复制文件）",
  paper: "导入本地论文 PDF / Markdown",
  repo: "关联本地代码仓库目录",
  note: "新建研究灵感 / 笔记卡片",
};

function CreateAssetModal({
  kind,
  onClose,
  onCreated,
}: {
  kind: "dataset" | "paper" | "repo" | "note";
  onClose: () => void;
  onCreated: (a: Asset) => void;
}) {
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [fs, setFs] = useState<FsBrowseResult | null>(null);

  const loadDir = useCallback(
    (dir?: string) => {
      if (kind === "note") return;
      api.browseFs(dir, kind === "paper" ? "file" : "dir").then((res) => {
        setFs(res);
        if (kind !== "paper") setPath(res.current);
      });
    },
    [kind]
  );

  useEffect(() => {
    loadDir();
  }, [loadDir]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const a = await api.createAsset({
        kind,
        title: title.trim() || path.split("/").pop() || `新建${kind}`,
        path: path.trim() || undefined,
        summary,
        body: kind === "note" ? summary : "",
      });
      onCreated(a);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <form onSubmit={submit} className="w-full max-w-2xl space-y-4 rounded-2xl border border-zinc-700 bg-zinc-900 p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">{KIND_LABELS[kind]}</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {kind !== "note" && fs && (
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              {fs.shortcuts.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  onClick={() => loadDir(s.path)}
                  className="rounded-md bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
                >
                  {s.label}
                </button>
              ))}
              {fs.parent && (
                <button
                  type="button"
                  onClick={() => loadDir(fs.parent!)}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  <ArrowUp className="h-3.5 w-3.5" /> 上一级
                </button>
              )}
            </div>
            <div className="mono truncate text-xs text-sky-300">当前位置：{fs.current}</div>
            <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {fs.dirs.map((d) => (
                <button
                  key={d.path}
                  type="button"
                  onClick={() => loadDir(d.path)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800"
                >
                  <span className="inline-flex min-w-0 items-center gap-2 truncate">
                    <Folder className="h-4 w-4 shrink-0 text-sky-400" />
                    <span className="truncate">{d.name}</span>
                  </span>
                  <span className="flex gap-1">
                    {d.hints.map((h) => (
                      <span key={h} className="mono rounded bg-sky-500/15 px-1.5 py-0.5 text-xs text-sky-300">
                        {h}
                      </span>
                    ))}
                  </span>
                </button>
              ))}
              {kind === "paper" &&
                fs.files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => {
                      setPath(f.path);
                      if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm ${
                      path === f.path ? "bg-violet-500/20 text-white" : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 truncate">
                      <File className="h-4 w-4 shrink-0 text-violet-400" />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <span className="mono text-xs text-zinc-500">{f.size_kb} KB</span>
                  </button>
                ))}
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="显示名称（留空则自动用目录/文件名）"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100"
          />
          {kind !== "note" && (
            <input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="已选路径（也可直接粘贴）"
              className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100"
            />
          )}
        </div>

        {kind === "note" && (
          <textarea
            rows={4}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="写下你的实验想法、假设或观察..."
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100"
          />
        )}

        {error && <div className="text-sm text-rose-400">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800">
            取消
          </button>
          <button type="submit" className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400">
            {kind === "note" ? "创建笔记" : "确认导入选中路径"}
          </button>
        </div>
      </form>
    </div>
  );
}

function SettingsModal({
  config,
  skills,
  onClose,
  onSaved,
}: {
  config: PublicConfig;
  skills: SkillInfo[];
  onClose: () => void;
  onSaved: (cfg: PublicConfig) => void;
}) {
  const [provider, setProvider] = useState(config.model.provider);
  const [baseUrl, setBaseUrl] = useState(config.model.base_url);
  const [model, setModel] = useState(config.model.model);
  const [apiKey, setApiKey] = useState("");
  const [editor, setEditor] = useState(config.editor_command);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await api.updateConfig({
      editor_command: editor,
      model: { provider, base_url: baseUrl, model, api_key: apiKey },
    });
    onSaved(updated);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <form onSubmit={save} className="w-full max-w-xl space-y-4 rounded-2xl border border-zinc-700 bg-zinc-900 p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">模型与工作台设置</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm">
            <span className="text-zinc-300">大模型服务商</span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as any)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            >
              <option value="local_heuristic">离线本地模式（免 Key）</option>
              <option value="openai">OpenAI 兼容接口（DeepSeek / SiliconFlow 等）</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="gemini">Google Gemini</option>
              <option value="ollama">本地 Ollama</option>
            </select>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="text-zinc-300">模型名称</span>
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="text-zinc-300">API Base URL</span>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="text-zinc-300">
              API Key {config.model.has_api_key ? `(${config.model.api_key_preview})` : ""}
            </span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="留空则保持不变"
              className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="text-zinc-300">外部编辑器命令</span>
            <input
              value={editor}
              onChange={(e) => setEditor(e.target.value)}
              className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
          <div className="mb-2 text-xs font-semibold text-zinc-400">已加载领域 Skills ({skills.length})</div>
          <div className="space-y-1.5">
            {skills.map((s) => (
              <div key={s.name} className="flex items-center justify-between text-sm">
                <span className="mono font-medium text-sky-300">{s.name}</span>
                <span className="mono rounded bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">
                  {s.maturity}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800">
            取消
          </button>
          <button type="submit" className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400">
            保存设置
          </button>
        </div>
      </form>
    </div>
  );
}
