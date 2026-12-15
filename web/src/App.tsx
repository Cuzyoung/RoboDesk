import { useCallback, useEffect, useState } from "react";
import { ArrowUp, Brain, Code2, Database, File, FileText, Folder, MessageSquare, Network, Search, Settings, X } from "lucide-react";
import { api } from "./api";
import { AgentPanel } from "./components/AgentPanel";
import { SleepSummaryModal } from "./components/SleepSummaryModal";
import { CodeView } from "./components/CodeView";
import { DataHubView } from "./components/DataHubView";
import { MindMapCanvas } from "./components/MindMapCanvas";
import { MindView } from "./components/MindView";
import { PapersView } from "./components/PapersView";
import { Sidebar } from "./components/Sidebar";
import { TerminalDrawer } from "./components/TerminalDrawer";
import type { Asset, FsBrowseResult, PublicConfig, SkillInfo, UIAction, ViewKind, ViewportContext } from "./types";

const TOP_TABS: Array<{ id: ViewKind; label: string; icon: any }> = [
  { id: "chat", label: "Chat", icon: MessageSquare }, { id: "mindmap", label: "Mind Map", icon: Network },
  { id: "data", label: "Datasets", icon: Database }, { id: "papers", label: "Papers", icon: FileText },
  { id: "code", label: "Code", icon: Code2 }, { id: "mind", label: "Priors & Pitfalls", icon: Brain },
];

function ResizeHandle({ onDrag, dir = "col" }: { onDrag: (delta: number) => void; dir?: "col" | "row" }) {
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    let last = dir === "col" ? e.clientX : e.clientY;
    const onMove = (ev: MouseEvent) => { const cur = dir === "col" ? ev.clientX : ev.clientY; onDrag(cur - last); last = cur; };
    const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); document.body.style.cursor = ""; };
    document.body.style.cursor = dir === "col" ? "col-resize" : "row-resize";
    window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
  };
  return <div onMouseDown={start} title={dir === "col" ? "Drag to resize panel" : "Drag to resize terminal"} className={dir === "col" ? "z-20 w-1.5 shrink-0 cursor-col-resize bg-zinc-800/80 transition hover:bg-sky-500" : "z-20 h-1.5 shrink-0 cursor-row-resize bg-zinc-800/80 transition hover:bg-sky-500"} />;
}

export default function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [sessions, setSessions] = useState<Array<{ id: string; project_id?: string | null; title: string; updated_at: string }>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>();
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [viewport, setViewport] = useState<ViewportContext>({ view: "chat" });
  const [externalPrompt, setExternalPrompt] = useState<{ text: string; seq: number } | null>(null);
  const [memoryMd, setMemoryMd] = useState("");
  const [mapSource, setMapSource] = useState<"project" | "note" | "memory">("project");
  const [curatorNote, setCuratorNote] = useState<{ at: string; summary: string } | null>(null);

  // Draggable pane widths & Ctrl +/- font scale persisted locally
  const [leftW, setLeftW] = useState(() => Number(localStorage.getItem("rd_left_w")) || 280);
  const [rightW, setRightW] = useState(() => Number(localStorage.getItem("rd_right_w")) || 440);
  const [termOpen, setTermOpen] = useState(false);
  const [termH, setTermH] = useState(() => Number(localStorage.getItem("rd_term_h")) || 260);
  const [fontPx, setFontPx] = useState(() => Number(localStorage.getItem("rd_font_px")) || 16);
  useEffect(() => { localStorage.setItem("rd_left_w", String(leftW)); }, [leftW]);
  useEffect(() => { localStorage.setItem("rd_right_w", String(rightW)); }, [rightW]);
  useEffect(() => { localStorage.setItem("rd_term_h", String(termH)); }, [termH]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${fontPx}px`;
    localStorage.setItem("rd_font_px", String(fontPx));
  }, [fontPx]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<Asset[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [createKind, setCreateKind] = useState<"project" | "dataset" | "paper" | "repo" | "note" | null>(null);
  const [activeArtifact, setActiveArtifact] = useState<Asset | null>(null);

  const refreshAll = useCallback(async (projOverride?: string) => {
    const aRes = await api.listAssets();
    setAssets(aRes.items);
    const projs = aRes.items.filter((a) => a.kind === "project");
    const validCur = projs.some((p) => p.id === activeProjectId) ? activeProjectId : undefined;
    const targetProj = projOverride ?? validCur ?? projs[0]?.id;
    if (targetProj !== activeProjectId) {
      setActiveProjectId(targetProj);
      setViewport((v) => ({ ...v, projectId: targetProj }));
    }
    const sRes = await api.listSessions(targetProj);
    setSessions(sRes.items);
    setSessionId((cur) => (cur && sRes.items.some((s) => s.id === cur) ? cur : sRes.items[0]?.id));
    api.getMemory().then((m) => setMemoryMd(m.content));
  }, [activeProjectId]);

  useEffect(() => {
    api.getConfig().then(setConfig);
    api.listSkills().then((r) => setSkills(r.items));
    refreshAll();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); }
      else if (mod && e.key === "`") { e.preventDefault(); setTermOpen((o) => !o); }
      else if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); setFontPx((px) => Math.min(22, px + 1)); }
      else if (mod && e.key === "-") { e.preventDefault(); setFontPx((px) => Math.max(12, px - 1)); }
      else if (mod && e.key === "0") { e.preventDefault(); setFontPx(16); }
      if (e.key === "Escape") { setSearchOpen(false); setSettingsOpen(false); setCreateKind(null); setActiveArtifact(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (searchOpen) api.search(searchQ).then((r) => setSearchHits(r.items));
  }, [searchOpen, searchQ]);

  const updateViewport = useCallback((patch: Partial<ViewportContext>) => {
    if (patch.noteId) setMapSource("note");
    setViewport((prev) => ({ ...prev, ...patch }));
  }, []);

  const pollCurator = useCallback((projId?: string) => {
    const check = (attempt: number) => {
      api.curatorStatus().then((st) => {
        if (st.updated && st.at) {
          setCuratorNote((prev) => {
            if (prev?.at === st.at) return prev;
            refreshAll(projId);
            return { at: st.at, summary: st.summary };
          });
        }
        if ((st.is_curating || attempt === 0) && attempt < 4) setTimeout(() => check(attempt + 1), 2500);
      }).catch(() => {});
    };
    setTimeout(() => check(0), 2200);
  }, [refreshAll]);

  const quickAsk = useCallback((text: string) => {
    setExternalPrompt((prev) => ({ text, seq: (prev?.seq || 0) + 1 }));
  }, []);

  const handleOpenFilePath = useCallback(async (rawPath: string) => {
    try {
      const res = await api.resolvePath(rawPath, activeProjectId);
      if (!res.found || !res.asset_id || !res.view) return;
      if (res.auto_mounted) await refreshAll(activeProjectId);
      const idKey = res.view === "papers" ? "paperId" : res.view === "code" ? "repoId" : "datasetId";
      setViewport((prev) => ({ ...prev, view: res.view as any, [idKey]: res.asset_id, filePath: res.rel_path || undefined, line: res.line || undefined }));
    } catch { /* ignore unresolved paths */ }
  }, [activeProjectId, refreshAll]);

  const handleUIAction = useCallback((act: UIAction) => {
    const p = act.payload || {};
    if (act.action === "highlight_time_range") {
      setViewport((prev) => ({
        ...prev, view: "data", datasetId: p.datasetId || prev.datasetId,
        episodeId: p.episodeId || prev.episodeId, highlightRange: [Number(p.tStart ?? 0), Number(p.tEnd ?? 1)],
      }));
    } else if (act.action === "open_artifact" && p.artifact_id) {
      api.listAssets("artifact").then((r) => {
        const found = r.items.find((a) => a.id === p.artifact_id);
        if (found) setActiveArtifact(found);
      });
    } else if (act.action === "jump_to_code") {
      setViewport((prev) => ({ ...prev, view: "code", repoId: p.repoId || prev.repoId, filePath: p.filePath || prev.filePath, line: p.line }));
    } else if (act.action === "navigate" && p.view) {
      setViewport((prev) => ({ ...prev, ...p }));
    }
  }, []);

  const openAsset = (a: Asset) => {
    setSearchOpen(false);
    if (a.kind === "project") {
      setActiveProjectId(a.id);
      updateViewport({ projectId: a.id, view: "chat" });
      refreshAll(a.id);
    } else if (a.kind === "dataset") updateViewport({ view: "data", datasetId: a.id });
    else if (a.kind === "paper") updateViewport({ view: "papers", paperId: a.id });
    else if (a.kind === "repo") updateViewport({ view: "code", repoId: a.id });
    else if (a.kind === "note") { setMapSource("note"); updateViewport({ view: "mindmap", noteId: a.id }); }
    else if (a.kind === "artifact") setActiveArtifact(a);
  };

  const projects = assets.filter((a) => a.kind === "project");
  const projectAssets = activeProjectId
    ? assets.filter((a) => a.kind !== "project" && a.project_id === activeProjectId)
    : assets.filter((a) => a.kind !== "project");
  const activeProj = projects.find((p) => p.id === activeProjectId);
  const projectNotes = projectAssets.filter((a) => a.kind === "note");
  const activeNote = projectNotes.find((n) => n.id === viewport.noteId) || projectNotes[0];

  const buildProjectMapMd = () => {
    const groups: Array<[string, Asset[]]> = [
      ["Datasets", projectAssets.filter((a) => a.kind === "dataset")],
      ["Code Repos", projectAssets.filter((a) => a.kind === "repo")],
      ["Papers", projectAssets.filter((a) => a.kind === "paper")],
      ["Notes & Hypotheses", projectNotes],
      ["Artifacts", projectAssets.filter((a) => a.kind === "artifact")],
    ];
    const lines = [`# ${activeProj?.title || "RoboDesk Project"}`];
    for (const [label, list] of groups) {
      lines.push(`## ${label} (${list.length})`);
      if (!list.length) lines.push("- None mounted");
      for (const item of list.slice(0, 10)) lines.push(`- **${item.title}**${item.summary ? `: ${item.summary.slice(0, 48)}` : ""}`);
    }
    return lines.join("\n");
  };

  const activeMindMapMd =
    mapSource === "memory" ? memoryMd : mapSource === "note" && activeNote ? `# ${activeNote.title}\n\n${activeNote.body}` : buildProjectMapMd();

  const codexActive = config?.model.provider === "codex_cli" && !!config?.model.codex_available;
  const claudeActive = config?.model.provider === "claude_cli" && !!config?.model.claude_available;
  const isOfflineMode =
    !config || config.model.provider === "local_heuristic" ||
    (config.model.provider === "codex_cli" && !config.model.codex_available) ||
    (config.model.provider === "claude_cli" && !config.model.claude_available) ||
    (!["codex_cli", "claude_cli", "ollama"].includes(config.model.provider) && !config.model.has_api_key);
  const providerLabel = codexActive
    ? `Codex · ${config.model.model || config.cli?.codex_cli?.default_model || "Default"}`
    : claudeActive
    ? `Claude · ${config.model.model || "sonnet"}`
    : isOfflineMode ? "Offline Mode" : `${config?.model.provider} · ${config?.model.model}`;
  const quickUpdateModel = useCallback(async (patch: Record<string, any>) => {
    const updated = await api.updateConfig({ model: patch });
    setConfig(updated);
    return updated;
  }, []);
  const activeSession = sessions.find((s) => s.id === sessionId);
  const deskOpen = viewport.view !== "chat";

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Global Discoverable Top Workbench Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 112 106" className="h-6 w-6 shrink-0" fill="none" aria-hidden="true">
            <rect x="10" y="38" width="16" height="30" rx="8" fill="#1D4ED8" />
            <rect x="86" y="38" width="16" height="30" rx="8" fill="#1D4ED8" />
            <path d="M56 14 C31 14 18 29 18 51 C18 75 28 90 56 90 C84 90 94 75 94 51 C94 29 81 14 56 14 Z" fill="#1D4ED8" />
            <rect x="27" y="37" width="58" height="32" rx="16" fill="#0B1324" />
            <rect x="39" y="45" width="10" height="16" rx="5" fill="#38BDF8" />
            <rect x="63" y="45" width="10" height="16" rx="5" fill="#38BDF8" />
          </svg>
          <span className="text-base font-bold tracking-tight text-[#F5F5F7]">RoboDesk</span>
          <span className="text-zinc-700">/</span>
          <span className="max-w-[200px] truncate text-sm font-medium text-sky-300">
            {activeProj?.title || "Workspace"}
          </span>
        </div>

        <nav className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
          {TOP_TABS.map((t) => {
            const Icon = t.icon;
            const active = viewport.view === t.id;
            return (
              <button
                key={t.id}
                onClick={() => updateViewport({ view: t.id })}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
                  active ? "bg-sky-500/20 text-sky-200" : "text-zinc-300 hover:bg-zinc-800 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-900 text-xs text-zinc-300" title="Shortcut: Ctrl + / - / 0 to scale font size">
            <button onClick={() => setFontPx((p) => Math.max(12, p - 1))} className="px-2 py-1 hover:text-white">A-</button>
            <button onClick={() => setFontPx(16)} className="mono border-x border-zinc-800 px-1.5 py-1 text-zinc-400 hover:text-white">{fontPx}</button>
            <button onClick={() => setFontPx((p) => Math.min(22, p + 1))} className="px-2 py-1 hover:text-white">A+</button>
          </div>
          <button
            onClick={() => setSearchOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-700"
          >
            <Search className="h-3.5 w-3.5" /> Search <kbd className="mono text-zinc-500">⌘K</kbd>
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-sky-500/50"
          >
            <Settings className="h-3.5 w-3.5" /> Settings
          </button>
        </div>
      </header>

      {/* Resizable Three-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          width={leftW}
          projects={projects}
          activeProjectId={activeProjectId}
          projectAssets={projectAssets}
          sessions={sessions}
          activeSessionId={sessionId}
          viewport={viewport}
          providerBadge={codexActive ? "Codex CLI Ready" : claudeActive ? "Claude CLI Ready" : providerLabel}
          codexReady={!isOfflineMode}
          onSelectProject={(id) => {
            setActiveProjectId(id);
            updateViewport({ projectId: id });
            refreshAll(id);
          }}
          onDeleteAsset={async (a) => {
            const msg = a.kind === "project"
              ? `Remove project "${a.title}" from your desk? This removes its desk records and RoboDesk-generated files under .robodesk/projects/, while leaving your local folder and long-term memory untouched.`
              : a.kind === "note" || a.kind === "artifact"
              ? `Delete generated file "${a.title}"? This also removes its file under .robodesk/projects/.`
              : `Remove "${a.title}" from your desk? Your local files will not be touched.`;
            if (!window.confirm(msg)) return;
            await api.deleteAsset(a.id);
            if (a.kind === "project") { setActiveProjectId(undefined); setViewport({ view: "chat" }); }
            else setViewport((v) => ({
              ...v,
              datasetId: v.datasetId === a.id ? undefined : v.datasetId,
              repoId: v.repoId === a.id ? undefined : v.repoId,
              paperId: v.paperId === a.id ? undefined : v.paperId,
              noteId: v.noteId === a.id ? undefined : v.noteId,
            }));
            await refreshAll(a.kind === "project" ? undefined : activeProjectId);
          }}
          onClearDemo={async () => {
            if (!window.confirm("Clear all built-in demo data (sample project, dataset, repo, paper, and note)? It will not be re-created on restart.")) return;
            await api.clearDemo();
            setActiveProjectId(undefined);
            setViewport({ view: "chat" });
            await refreshAll(undefined);
          }}
          onSelectSession={setSessionId}
          onNewSession={async () => {
            const s = await api.createSession("New Research Chat", activeProjectId);
            await refreshAll(activeProjectId);
            setSessionId(s.id);
          }}
          onDeleteSession={async (id) => {
            await api.deleteSession(id);
            await refreshAll(activeProjectId);
          }}
          onNavigate={updateViewport}
          onOpenArtifact={setActiveArtifact}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenCreate={setCreateKind}
          terminalOpen={termOpen}
          onToggleTerminal={() => setTermOpen((o) => !o)}
        />

        <ResizeHandle onDrag={(dx) => setLeftW((w) => Math.max(210, Math.min(460, w + dx)))} />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {deskOpen && (
          <>
            <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-950">
              {viewport.view === "mindmap" && (
                <div className="flex h-full flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1.5">
                      {(
                        [
                          ["project", "Project Overview"],
                          ["note", "Active Note"],
                          ["memory", "Robotics Priors"],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          onClick={() => setMapSource(k)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                            mapSource === k ? "bg-sky-500/20 text-sky-200" : "bg-zinc-900 text-zinc-300 hover:text-white"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {mapSource === "note" && projectNotes.length > 0 && (
                      <select
                        value={activeNote?.id || ""}
                        onChange={(e) => updateViewport({ noteId: e.target.value })}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100"
                      >
                        {projectNotes.map((n) => (
                          <option key={n.id} value={n.id}>{n.title}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="min-h-0 flex-1">
                    <MindMapCanvas
                      markdown={activeMindMapMd}
                      title={mapSource === "note" ? activeNote?.title : activeProj?.title}
                      onGenerateFromChat={() =>
                        quickAsk("Summarize our recent discussion into a concise Markdown mind map (using #/##/### and short bullets) and save it via MCP tool robodesk_create_note (open_as_mindmap=true).")
                      }
                    />
                  </div>
                </div>
              )}
              {viewport.view === "data" && (
                <DataHubView
                  datasets={projectAssets.filter((a) => a.kind === "dataset")}
                  viewport={viewport}
                  onUpdateViewport={updateViewport}
                  onRefreshAssets={() => refreshAll(activeProjectId)}
                  onOpenCreate={() => setCreateKind("dataset")}
                  onQuickAsk={quickAsk}
                />
              )}
              {viewport.view === "papers" && (
                <PapersView
                  papers={projectAssets.filter((a) => a.kind === "paper")}
                  viewport={viewport}
                  onUpdateViewport={updateViewport}
                  onRefreshAssets={() => refreshAll(activeProjectId)}
                  onQuickAsk={quickAsk}
                />
              )}
              {viewport.view === "code" && (
                <CodeView
                  repos={projectAssets.filter((a) => a.kind === "repo")}
                  viewport={viewport}
                  onUpdateViewport={updateViewport}
                  onRefreshAssets={() => refreshAll(activeProjectId)}
                />
              )}
              {viewport.view === "mind" && (
                <MindView
                  assets={projectAssets}
                  notes={projectNotes}
                  sessionId={sessionId}
                  viewport={viewport}
                  onUpdateViewport={updateViewport}
                  onRefreshAssets={() => refreshAll(activeProjectId)}
                />
              )}
            </main>
            <ResizeHandle onDrag={(dx) => setRightW((w) => Math.max(320, Math.min(720, w - dx)))} />
          </>
        )}

            <AgentPanel
              mode={deskOpen ? "side" : "full"}
              sideWidth={rightW}
              sessionId={sessionId}
              sessionTitle={activeSession?.title}
              viewport={viewport}
              config={config}
              skills={skills}
              providerLabel={providerLabel}
              isOfflineMode={isOfflineMode}
              externalPrompt={externalPrompt}
              onSessionChange={setSessionId}
              onNewSession={async () => {
                const s = await api.createSession("New Research Chat", activeProjectId);
                await refreshAll(activeProjectId);
                setSessionId(s.id);
              }}
              onQuickConfig={quickUpdateModel}
              onUIAction={handleUIAction}
              onOpenFilePath={handleOpenFilePath}
              onRefreshAll={() => { refreshAll(activeProjectId); pollCurator(activeProjectId); }}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenMind={() => updateViewport({ view: "mind" })}
              onOpenSleep={() => setSleepOpen(true)}
            />
          </div>
          {termOpen && (
            <>
              <ResizeHandle dir="row" onDrag={(dy) => setTermH((h) => Math.max(140, Math.min(600, h - dy)))} />
              <TerminalDrawer
                height={termH}
                projectId={activeProjectId}
                projectTitle={activeProj?.title}
                projectDir={activeProj?.uri?.replace("local://", "")}
                onClose={() => setTermOpen(false)}
              />
            </>
          )}
        </div>
      </div>

      {curatorNote && (
        <div className="fixed bottom-4 right-5 z-40 flex items-center gap-2 rounded-xl border border-sky-500/40 bg-zinc-900/95 px-3.5 py-2 text-xs text-sky-200 shadow-xl">
          <span>✨ Desk Curator: {curatorNote.summary}</span>
          <button onClick={() => setCuratorNote(null)} className="text-zinc-400 hover:text-white"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-20">
          <div className="w-full max-w-xl rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl">
            <input autoFocus value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search projects, datasets, papers, repos, notes, or artifacts..." className="w-full border-b border-zinc-800 bg-transparent px-5 py-4 text-base text-zinc-100 focus:outline-none" />
            <div className="max-h-96 overflow-y-auto p-2.5">
              {searchHits.map((a) => (
                <button key={a.id} onClick={() => openAsset(a)} className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left hover:bg-zinc-800">
                  <div className="min-w-0"><div className="truncate text-sm font-medium text-zinc-100">{a.title}</div><div className="truncate text-xs text-zinc-400">{a.summary}</div></div>
                  <span className="mono ml-3 rounded bg-zinc-800 px-2 py-0.5 text-xs uppercase text-sky-300">{a.kind}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {createKind && <CreateAssetModal kind={createKind} projectId={activeProjectId} onClose={() => setCreateKind(null)} onCreated={async (asset) => { setCreateKind(null); await refreshAll(asset.kind === "project" ? asset.id : activeProjectId); openAsset(asset); }} />}
      {settingsOpen && config && <SettingsModal config={config} skills={skills} onClose={() => setSettingsOpen(false)} onSaved={(updated) => { setConfig(updated); setSettingsOpen(false); }} />}
      {sleepOpen && <SleepSummaryModal onClose={() => setSleepOpen(false)} onCompleted={() => refreshAll(activeProjectId)} onOpenMind={() => updateViewport({ view: "mind" })} />}

      {activeArtifact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-zinc-700 bg-zinc-900">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div><h3 className="text-base font-semibold text-white">{activeArtifact.title}</h3><p className="text-sm text-zinc-400">{activeArtifact.summary}</p></div>
              <button onClick={() => setActiveArtifact(null)} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <pre className="mono flex-1 overflow-auto whitespace-pre-wrap p-5 text-sm leading-relaxed text-zinc-100">{activeArtifact.body}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

const KIND_LABELS = { project: "New Research Project (optional local root folder)", dataset: "Mount Dataset / Media Folder", paper: "Mount Paper (PDF, Markdown, or Overleaf Folder)", repo: "Mount Local Code Repository", note: "New Note / Mind Map" };

function CreateAssetModal({ kind, projectId, onClose, onCreated }: { kind: "project" | "dataset" | "paper" | "repo" | "note"; projectId?: string; onClose: () => void; onCreated: (a: Asset) => void }) {
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [fs, setFs] = useState<FsBrowseResult | null>(null);

  const loadDir = useCallback((dir?: string) => {
    if (kind === "note") return;
    api.browseFs(dir, kind === "paper" ? "file" : "dir").then((res) => { setFs(res); setPath(res.current); });
  }, [kind]);

  useEffect(() => { loadDir(); }, [loadDir]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const a = await api.createAsset({ kind, project_id: kind === "project" ? undefined : projectId, title: title.trim() || path.split("/").pop() || `New ${kind}`, path: path.trim() || undefined, summary, body: kind === "note" ? summary : "" });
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
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
        </div>

        {kind !== "note" && fs && (
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              {fs.shortcuts.map((s) => (
                <button key={s.path} type="button" onClick={() => loadDir(s.path)} className="rounded-md bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-700">{s.label}</button>
              ))}
              {fs.parent && (
                <button type="button" onClick={() => loadDir(fs.parent!)} className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800">
                  <ArrowUp className="h-3.5 w-3.5" /> Up
                </button>
              )}
            </div>
            <div className="mono truncate text-xs text-sky-300">Location: {fs.current}</div>
            <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
              {fs.dirs.map((d) => (
                <button key={d.path} type="button" onClick={() => loadDir(d.path)} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800">
                  <span className="inline-flex min-w-0 items-center gap-2 truncate"><Folder className="h-4 w-4 shrink-0 text-sky-400" /><span className="truncate">{d.name}</span></span>
                  <span className="flex gap-1">{d.hints.map((h) => <span key={h} className="mono rounded bg-sky-500/15 px-1.5 py-0.5 text-xs text-sky-300">{h}</span>)}</span>
                </button>
              ))}
              {kind === "paper" && fs.files.map((f) => (
                <button key={f.path} type="button" onClick={() => { setPath(f.path); if (!title) setTitle(f.name.replace(/\.[^.]+$/, "")); }} className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm ${path === f.path ? "bg-violet-500/20 text-white" : "text-zinc-300 hover:bg-zinc-800"}`}>
                  <span className="inline-flex min-w-0 items-center gap-2 truncate"><File className="h-4 w-4 shrink-0 text-violet-400" /><span className="truncate">{f.name}</span></span>
                  <span className="mono text-xs text-zinc-500">{f.size_kb} KB</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name (defaults to folder name)" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100" />
          {kind !== "note" && <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Selected local path" className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100" />}
        </div>

        {kind === "note" && <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Write a Markdown outline (# / ## / -) to render as an interactive mind map..." className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100" />}
        {error && <div className="text-sm text-rose-400">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800">Cancel</button>
          <button type="submit" className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400">Confirm</button>
        </div>
      </form>
    </div>
  );
}

function SettingsModal({ config, skills, onClose, onSaved }: { config: PublicConfig; skills: SkillInfo[]; onClose: () => void; onSaved: (cfg: PublicConfig) => void }) {
  const [provider, setProvider] = useState(config.model.provider);
  const [baseUrl, setBaseUrl] = useState(config.model.base_url);
  const [model, setModel] = useState(config.model.model);
  const [apiKey, setApiKey] = useState("");
  const [sandbox, setSandbox] = useState(config.model.codex_sandbox || "read-only");
  const [editor, setEditor] = useState(config.editor_command);
  const [cEnabled, setCEnabled] = useState(config.consolidator?.enabled ?? true);
  const [cIdle, setCIdle] = useState(config.consolidator?.idle_minutes ?? 30);
  const [cBaseUrl, setCBaseUrl] = useState(config.consolidator?.base_url || "https://api.deepseek.com/v1");
  const [cModel, setCModel] = useState(config.consolidator?.model || "deepseek-chat");
  const [cKey, setCKey] = useState("");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    onSaved(await api.updateConfig({
      editor_command: editor,
      model: { provider, base_url: baseUrl, model, api_key: apiKey, codex_sandbox: sandbox },
      consolidator: { enabled: cEnabled, idle_minutes: Number(cIdle) || 30, base_url: cBaseUrl, model: cModel, api_key: cKey },
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <form onSubmit={save} className="w-full max-w-xl space-y-4 rounded-2xl border border-zinc-700 bg-zinc-900 p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Model & Workbench Settings</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm sm:col-span-2">
            <span className="text-zinc-300">Primary Agent Provider</span>
            <select value={provider} onChange={(e) => setProvider(e.target.value as any)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100">
              <option value="codex_cli">Local Codex CLI (No API key needed){config.model.codex_available ? " ✓ Ready" : ""}</option>
              <option value="claude_cli">Local Claude Code CLI{config.model.claude_available ? " ✓ Ready" : ""}</option>
              <option value="openai">OpenAI-Compatible API (DeepSeek / OpenRouter / etc.)</option>
              <option value="anthropic">Anthropic Claude API</option>
              <option value="gemini">Google Gemini API</option>
              <option value="ollama">Local Ollama</option>
              <option value="local_heuristic">Offline Demo Mode</option>
            </select>
          </label>
          {provider === "codex_cli" || provider === "claude_cli" ? (
            <>
              <label className="space-y-1.5 text-sm">
                <span className="text-zinc-300">Codex Sandbox Mode</span>
                <select value={sandbox} onChange={(e) => setSandbox(e.target.value as any)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100">
                  <option value="read-only">Read-only (Recommended)</option>
                  <option value="workspace-write">Workspace Write</option>
                  <option value="danger-full-access">Full Access</option>
                </select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="text-zinc-300">Model Override (optional)</span>
                <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Leave blank for default" className="mono w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100" />
              </label>
            </>
          ) : provider !== "local_heuristic" && (
            <>
              <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model name" className="mono rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100" />
              <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={config.model.has_api_key ? `Saved (${config.model.api_key_preview})` : "API Key"} className="mono rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100" />
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="Base URL" className="mono rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 sm:col-span-2" />
            </>
          )}
          <input value={editor} onChange={(e) => setEditor(e.target.value)} placeholder="External editor command (code)" className="mono rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 sm:col-span-2" />
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-zinc-950 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300">Background Curator & Idle Consolidation (DeepSeek / Low-Cost API)</span>
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300"><input type="checkbox" checked={cEnabled} onChange={(e) => setCEnabled(e.target.checked)} /> Enabled</label>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input value={cBaseUrl} onChange={(e) => setCBaseUrl(e.target.value)} className="mono rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 sm:col-span-2" />
            <input type="number" min={5} value={cIdle} onChange={(e) => setCIdle(Number(e.target.value))} className="mono rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100" title="Idle threshold (minutes)" />
            <input value={cModel} onChange={(e) => setCModel(e.target.value)} className="mono rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100" />
            <input type="password" value={cKey} onChange={(e) => setCKey(e.target.value)} placeholder={config.consolidator?.has_api_key ? `Saved (${config.consolidator.api_key_preview})` : "DeepSeek API Key"} className="mono rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 sm:col-span-2" />
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>Loaded Skills: {skills.map((s) => `${s.name}(${s.maturity})`).join(", ")}</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-sm text-zinc-300 hover:bg-zinc-800">Cancel</button>
            <button type="submit" className="rounded-lg bg-sky-500 px-5 py-2 text-sm font-semibold text-zinc-950">Save</button>
          </div>
        </div>
      </form>
    </div>
  );
}
