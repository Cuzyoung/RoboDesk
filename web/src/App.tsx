import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "./api";
import { AgentPanel } from "./components/AgentPanel";
import { CodeView } from "./components/CodeView";
import { DataHubView } from "./components/DataHubView";
import { MindView } from "./components/MindView";
import { OverviewView } from "./components/OverviewView";
import { PapersView } from "./components/PapersView";
import { Sidebar } from "./components/Sidebar";
import type { Asset, AssetLink, PublicConfig, SkillInfo, UIAction, ViewportContext } from "./types";

export default function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [links, setLinks] = useState<AssetLink[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [viewport, setViewport] = useState<ViewportContext>({ view: "overview" });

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

  // Global Cmd/Ctrl + K instant search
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

  const handleUIAction = useCallback(
    (act: UIAction) => {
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
    },
    []
  );

  const openAsset = (a: Asset) => {
    setSearchOpen(false);
    if (a.kind === "dataset") updateViewport({ view: "data", datasetId: a.id });
    else if (a.kind === "paper") updateViewport({ view: "papers", paperId: a.id });
    else if (a.kind === "repo") updateViewport({ view: "code", repoId: a.id });
    else if (a.kind === "note") updateViewport({ view: "mind", noteId: a.id });
    else if (a.kind === "artifact") setActiveArtifact(a);
    else updateViewport({ view: "overview" });
  };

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
            onNavigate={updateViewport}
            onOpenArtifact={setActiveArtifact}
            onOpenCreate={(k) => setCreateKind(k)}
          />
        )}
        {viewport.view === "data" && (
          <DataHubView
            datasets={assets.filter((a) => a.kind === "dataset")}
            viewport={viewport}
            onUpdateViewport={updateViewport}
            onRefreshAssets={refreshWorkspace}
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
        providerLabel={
          config?.model.provider === "local_heuristic"
            ? "offline · local"
            : `${config?.model.provider || ""} · ${config?.model.model || ""}`
        }
        onSessionChange={setSessionId}
        onUIAction={handleUIAction}
        onRefreshAssets={refreshWorkspace}
      />

      {/* Cmd+K Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-20">
          <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl">
            <input
              autoFocus
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search datasets, papers, code repos, notes, artifacts..."
              className="w-full border-b border-zinc-800 bg-transparent px-4 py-3 text-sm text-zinc-100 focus:outline-none"
            />
            <div className="max-h-80 overflow-y-auto p-2">
              {searchHits.map((a) => (
                <button
                  key={a.id}
                  onClick={() => openAsset(a)}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs hover:bg-zinc-800"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-zinc-100">{a.title}</div>
                    <div className="truncate text-[11px] text-zinc-400">{a.summary}</div>
                  </div>
                  <span className="mono ml-2 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-sky-300">
                    {a.kind}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Register Asset Modal */}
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

      {/* Settings & Skills Modal */}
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

      {/* Reproducible Artifact Viewer */}
      {activeArtifact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-6">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-800 bg-zinc-900">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">{activeArtifact.title}</h3>
                <p className="text-xs text-zinc-400">{activeArtifact.summary}</p>
              </div>
              <button onClick={() => setActiveArtifact(null)} className="text-zinc-400 hover:text-zinc-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="mono flex-1 overflow-auto whitespace-pre-wrap p-4 text-xs leading-relaxed text-zinc-200">
              {activeArtifact.body}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const a = await api.createAsset({
        kind,
        title: title.trim() || path.split("/").pop() || `New ${kind}`,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold capitalize text-zinc-100">Register {kind}</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title (optional for folder/file)"
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
        />
        {kind !== "note" && (
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder={kind === "paper" ? "Local PDF or Markdown path (optional)" : "Local directory path (indexed in place)"}
            className="mono w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
          />
        )}
        <textarea
          rows={3}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder={kind === "note" ? "Idea / hypothesis content..." : "Short description (optional)"}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
        />
        {error && <div className="text-xs text-rose-400">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs text-zinc-400">
            Cancel
          </button>
          <button type="submit" className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-medium text-zinc-950">
            Register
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form onSubmit={save} className="w-full max-w-lg space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">Settings & Loaded Domain Skills</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">Model Provider</span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as any)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            >
              <option value="local_heuristic">Offline Local Mode (No API Key)</option>
              <option value="openai">OpenAI Compatible</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
              <option value="ollama">Local Ollama</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">Model Name</span>
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="mono w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            />
          </label>
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-zinc-400">Base URL</span>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="mono w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">
              API Key {config.model.has_api_key ? `(${config.model.api_key_preview})` : ""}
            </span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Leave blank to keep existing"
              className="mono w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-zinc-400">External IDE Command</span>
            <input
              value={editor}
              onChange={(e) => setEditor(e.target.value)}
              className="mono w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
            />
          </label>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Extension Boundary · Loaded Skills ({skills.length})
          </div>
          <div className="space-y-1.5">
            {skills.map((s) => (
              <div key={s.name} className="flex items-center justify-between text-xs">
                <div>
                  <span className="mono font-medium text-sky-300">{s.name}</span>
                  <span className="ml-2 text-zinc-400">{s.description}</span>
                </div>
                <span className="mono rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                  {s.maturity}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs text-zinc-400">
            Cancel
          </button>
          <button type="submit" className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-medium text-zinc-950">
            Save Settings
          </button>
        </div>
      </form>
    </div>
  );
}
