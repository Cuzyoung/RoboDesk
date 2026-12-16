import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Brain, Code2, Database, File, FileText, Folder, MessageSquare, Moon, Network, Search, Settings, Sun, X } from "lucide-react";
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
  { id: "chat", label: "Chat", icon: MessageSquare }, { id: "mindmap", label: "Map", icon: Network },
  { id: "data", label: "Data", icon: Database }, { id: "papers", label: "Papers", icon: FileText },
  { id: "code", label: "Code", icon: Code2 }, { id: "mind", label: "Mind", icon: Brain },
];

function SegmentedNav({ active, fontPx, onChange }: { active: ViewKind; fontPx: number; onChange: (v: ViewKind) => void }) {
  const navRef = useRef<HTMLElement | null>(null);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState({ left: 0, width: 0 });
  const sync = useCallback(() => {
    const el = refs.current[active];
    if (el) setThumb({ left: el.offsetLeft, width: el.offsetWidth });
  }, [active]);
  useLayoutEffect(() => {
    sync();
    const ro = new ResizeObserver(sync);
    if (navRef.current) ro.observe(navRef.current);
    return () => ro.disconnect();
  }, [sync, fontPx]);
  return (
    <nav ref={navRef} className="apple-seg-track relative flex items-center rounded-full p-1">
      {thumb.width > 0 && <span aria-hidden className="apple-seg-thumb pointer-events-none absolute bottom-1 left-0 top-1 rounded-full" style={{ transform: `translateX(${thumb.left}px)`, width: thumb.width }} />}
      {TOP_TABS.map((t) => {
        const Icon = t.icon, isAct = active === t.id;
        return (
          <button key={t.id} ref={(el) => { refs.current[t.id] = el; }} onClick={() => onChange(t.id)}
            className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1 text-xs font-medium transition-colors duration-200 ${isAct ? "t1" : "t2 hover:opacity-100"}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" /> {t.label}
          </button>
        );
      })}
    </nav>
  );
}

function ResizeHandle({ onDrag, dir = "col" }: { onDrag: (delta: number) => void; dir?: "col" | "row" }) {
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    let last = dir === "col" ? e.clientX : e.clientY;
    const onMove = (ev: MouseEvent) => { const cur = dir === "col" ? ev.clientX : ev.clientY; onDrag(cur - last); last = cur; };
    const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); document.body.style.cursor = ""; };
    document.body.style.cursor = dir === "col" ? "col-resize" : "row-resize";
    window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
  };
  return <div onMouseDown={start} title={dir === "col" ? "Drag to resize panel" : "Drag to resize terminal"} className={dir === "col" ? "z-20 w-[3px] shrink-0 cursor-col-resize bg-transparent transition hover:bg-[#0A84FF]/60" : "z-20 h-[3px] shrink-0 cursor-row-resize bg-transparent transition hover:bg-[#0A84FF]/60"} />;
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
  const [theme, setTheme] = useState<"dark" | "light">(() => (localStorage.getItem("rd_theme") as "dark" | "light") || "dark");
  useEffect(() => { localStorage.setItem("rd_left_w", String(leftW)); }, [leftW]);
  useEffect(() => { localStorage.setItem("rd_right_w", String(rightW)); }, [rightW]);
  useEffect(() => { localStorage.setItem("rd_term_h", String(termH)); }, [termH]);
  useEffect(() => { document.documentElement.style.fontSize = `${fontPx}px`; localStorage.setItem("rd_font_px", String(fontPx)); }, [fontPx]);
  useEffect(() => { document.documentElement.classList.toggle("light", theme === "light"); localStorage.setItem("rd_theme", theme); }, [theme]);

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
    <div className="apple-frame flex h-screen w-screen flex-col overflow-hidden">
      <header className="apple-glass-bar z-30 flex h-[54px] shrink-0 items-center justify-between px-5">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 112 106" className="h-6 w-6 shrink-0" fill="none" aria-hidden="true">
            <rect x="10" y="38" width="16" height="30" rx="8" fill="#0071E3" />
            <rect x="86" y="38" width="16" height="30" rx="8" fill="#0071E3" />
            <path d="M56 14 C31 14 18 29 18 51 C18 75 28 90 56 90 C84 90 94 75 94 51 C94 29 81 14 56 14 Z" fill="#0071E3" />
            <rect x="27" y="37" width="58" height="32" rx="16" fill="#090D16" />
            <rect x="39" y="45" width="10" height="16" rx="5" fill="#64D2FF" />
            <rect x="63" y="45" width="10" height="16" rx="5" fill="#64D2FF" />
          </svg>
          <span className="t1 text-[15px] font-semibold tracking-[-0.02em]">RoboDesk</span>
          {activeProj && (
            <>
              <span className="t3">/</span>
              <span className="t2 max-w-[180px] truncate text-xs font-medium">{activeProj.title}</span>
            </>
          )}
        </div>

        <SegmentedNav active={viewport.view} fontPx={fontPx} onChange={(view) => updateViewport({ view })} />

        <div className="flex items-center gap-2">
          <button onClick={() => setSearchOpen(true)} title="Spotlight Search (⌘K)" className="apple-btn inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs">
            <Search className="t2 h-3.5 w-3.5" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="mono t3 text-[10px]">⌘K</kbd>
          </button>
          <button onClick={() => setSleepOpen(true)} title="Bedtime DeepSeek Sleep-Time Summary" className="apple-sleep-aura inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-amber-500 dark:text-amber-200">
            <Moon className="h-3.5 w-3.5 text-amber-400" /> Sleep
          </button>
          <button onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))} title={theme === "dark" ? "Switch to Apple Porcelain Light" : "Switch to Space Graphite Dark"} className="apple-btn flex h-8 w-8 items-center justify-center rounded-full">
            {theme === "dark" ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : <Moon className="h-3.5 w-3.5 text-indigo-600" />}
          </button>
          <button onClick={() => setSettingsOpen(true)} title="Settings (Font: Ctrl + / -)" className="apple-btn flex h-8 w-8 items-center justify-center rounded-full">
            <Settings className="h-3.5 w-3.5" />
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
            const nextId = id || undefined;
            setActiveProjectId(nextId);
            updateViewport({ projectId: nextId });
            refreshAll(nextId);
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

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden p-2.5 pl-0">
          <div className="apple-sheet flex min-h-0 flex-1 overflow-hidden rounded-[20px]">
            {deskOpen && (
          <>
            <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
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
        <div className="apple-modal fixed bottom-5 right-5 z-40 flex items-center gap-2.5 rounded-full px-4 py-2 text-xs text-[#F5F5F7]">
          <span className="h-2 w-2 rounded-full bg-[#0A84FF]" />
          <span>{curatorNote.summary}</span>
          <button onClick={() => setCuratorNote(null)} className="text-[#98989D] hover:text-white"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {searchOpen && (
        <div onClick={() => setSearchOpen(false)} className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24 backdrop-blur-sm">
          <div onClick={(e) => e.stopPropagation()} className="apple-modal w-full max-w-xl overflow-hidden rounded-2xl">
            <input autoFocus value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search projects, datasets, papers, repos, or notes..." className="w-full border-b border-white/10 bg-transparent px-5 py-4 text-base text-[#F5F5F7] placeholder:text-[#636366] focus:outline-none" />
            <div className="max-h-96 overflow-y-auto p-2">
              {searchHits.map((a) => (
                <button key={a.id} onClick={() => openAsset(a)} className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition hover:bg-white/[0.07]">
                  <div className="min-w-0"><div className="truncate text-sm font-medium text-[#F5F5F7]">{a.title}</div><div className="truncate text-xs text-[#98989D]">{a.summary}</div></div>
                  <span className="mono ml-3 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] uppercase text-[#64D2FF]">{a.kind}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {createKind && <CreateAssetModal kind={createKind} projectId={activeProjectId} onClose={() => setCreateKind(null)} onCreated={async (asset) => { setCreateKind(null); await refreshAll(asset.kind === "project" ? asset.id : activeProjectId); openAsset(asset); }} />}
      {settingsOpen && config && <SettingsModal config={config} skills={skills} fontPx={fontPx} setFontPx={setFontPx} onClose={() => setSettingsOpen(false)} onSaved={(updated) => { setConfig(updated); setSettingsOpen(false); }} />}
      {sleepOpen && <SleepSummaryModal projectId={activeProjectId} onClose={() => setSleepOpen(false)} onCompleted={() => refreshAll(activeProjectId)} onOpenMind={() => updateViewport({ view: "mind" })} />}

      {activeArtifact && (
        <div onClick={() => setActiveArtifact(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-6 backdrop-blur-sm">
          <div onClick={(e) => e.stopPropagation()} className="apple-modal flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div><h3 className="text-base font-semibold text-[#F5F5F7]">{activeArtifact.title}</h3><p className="text-xs text-[#98989D]">{activeArtifact.summary}</p></div>
              <button onClick={() => setActiveArtifact(null)} className="apple-btn rounded-full p-1.5 text-[#98989D] hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <pre className="mono flex-1 overflow-auto whitespace-pre-wrap p-5 text-sm leading-relaxed text-[#E5E5EA]">{activeArtifact.body}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

const KIND_LABELS = { project: "New Research Project (optional local root folder)", dataset: "Mount Dataset / Media Folder", paper: "Mount Paper (PDF, Markdown, or Overleaf Folder)", repo: "Mount Local Code Repository", note: "New Note / Mind Map" };

function CreateAssetModal({ kind, projectId, onClose, onCreated }: { kind: "project" | "dataset" | "paper" | "repo" | "note"; projectId?: string; onClose: () => void; onCreated: (a: Asset) => void }) {
  const [title, setTitle] = useState(""), [path, setPath] = useState(""), [summary, setSummary] = useState(""), [error, setError] = useState("");
  const [fs, setFs] = useState<FsBrowseResult | null>(null);
  const loadDir = useCallback((dir?: string) => { if (kind !== "note") api.browseFs(dir, kind === "paper" ? "file" : "dir").then((res) => { setFs(res); setPath(res.current); }); }, [kind]);
  useEffect(() => { loadDir(); }, [loadDir]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError("");
    try { onCreated(await api.createAsset({ kind, project_id: kind === "project" ? undefined : projectId, title: title.trim() || path.split("/").pop() || `New ${kind}`, path: path.trim() || undefined, summary, body: kind === "note" ? summary : "" })); }
    catch (err: any) { setError(err.message); }
  };
  const inp = "w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2 text-xs text-[#F5F5F7] focus:border-[#0A84FF] focus:outline-none";

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="apple-modal w-full max-w-2xl space-y-4 rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold tracking-tight text-[#F5F5F7]">{KIND_LABELS[kind]}</h3>
          <button type="button" onClick={onClose} className="apple-btn rounded-full p-1.5 text-[#98989D] hover:text-white"><X className="h-4 w-4" /></button>
        </div>
        {kind !== "note" && fs && (
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/40 p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {fs.shortcuts.map((s) => <button key={s.path} type="button" onClick={() => loadDir(s.path)} className="apple-btn rounded-full px-2.5 py-1 text-[11px] text-[#D1D1D6]">{s.label}</button>)}
              {fs.parent && <button type="button" onClick={() => loadDir(fs.parent!)} className="apple-btn inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[#D1D1D6]"><ArrowUp className="h-3 w-3" /> Up</button>}
            </div>
            <div className="mono truncate text-[11px] text-[#64D2FF]">{fs.current}</div>
            <div className="max-h-52 space-y-0.5 overflow-y-auto pr-1">
              {fs.dirs.map((d) => (
                <button key={d.path} type="button" onClick={() => loadDir(d.path)} className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs text-[#E5E5EA] transition hover:bg-white/[0.06]">
                  <span className="inline-flex min-w-0 items-center gap-2 truncate"><Folder className="h-3.5 w-3.5 shrink-0 text-[#0A84FF]" /><span className="truncate">{d.name}</span></span>
                  <span className="flex gap-1">{d.hints.map((h) => <span key={h} className="mono rounded-full bg-[#0A84FF]/15 px-2 py-0.5 text-[10px] text-[#64D2FF]">{h}</span>)}</span>
                </button>
              ))}
              {kind === "paper" && fs.files.map((f) => (
                <button key={f.path} type="button" onClick={() => { setPath(f.path); if (!title) setTitle(f.name.replace(/\.[^.]+$/, "")); }} className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition ${path === f.path ? "bg-violet-500/20 text-white" : "text-[#D1D1D6] hover:bg-white/[0.06]"}`}>
                  <span className="inline-flex min-w-0 items-center gap-2 truncate"><File className="h-3.5 w-3.5 shrink-0 text-violet-400" /><span className="truncate">{f.name}</span></span>
                  <span className="mono text-[10px] text-[#636366]">{f.size_kb} KB</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name (defaults to folder name)" className={inp} />
          {kind !== "note" && <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Selected local path" className={`mono ${inp}`} />}
        </div>
        {kind === "note" && <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Write a Markdown outline (# / ## / -) to render as an interactive mind map..." className={inp} />}
        {error && <div className="text-xs text-rose-400">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="apple-btn rounded-full px-4 py-1.5 text-xs text-[#D1D1D6]">Cancel</button>
          <button type="submit" className="apple-cta rounded-full px-5 py-1.5 text-xs font-semibold">Confirm</button>
        </div>
      </form>
    </div>
  );
}

function SettingsModal({ config, skills, fontPx, setFontPx, onClose, onSaved }: { config: PublicConfig; skills: SkillInfo[]; fontPx: number; setFontPx: (fn: any) => void; onClose: () => void; onSaved: (cfg: PublicConfig) => void }) {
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
    onSaved(await api.updateConfig({ editor_command: editor, model: { provider, base_url: baseUrl, model, api_key: apiKey, codex_sandbox: sandbox }, consolidator: { enabled: cEnabled, idle_minutes: Number(cIdle) || 30, base_url: cBaseUrl, model: cModel, api_key: cKey } }));
  };
  const inp = "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-[#F5F5F7] focus:border-[#0A84FF] focus:outline-none";

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <form onClick={(e) => e.stopPropagation()} onSubmit={save} className="apple-modal w-full max-w-xl space-y-4 rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold tracking-tight text-[#F5F5F7]">Settings</h3>
          <div className="flex items-center gap-2">
            <div className="apple-btn inline-flex items-center rounded-full px-1 py-0.5 text-[11px] text-[#D1D1D6]" title="Shortcut: Ctrl + / - / 0">
              <button type="button" onClick={() => setFontPx((p: number) => Math.max(12, p - 1))} className="px-2 py-0.5 hover:text-white">A-</button>
              <button type="button" onClick={() => setFontPx(16)} className="mono px-1.5 text-[#98989D] hover:text-white">{fontPx}px</button>
              <button type="button" onClick={() => setFontPx((p: number) => Math.min(22, p + 1))} className="px-2 py-0.5 hover:text-white">A+</button>
            </div>
            <button type="button" onClick={onClose} className="apple-btn rounded-full p-1.5 text-[#98989D] hover:text-white"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-[#98989D]">Primary Agent Provider</span>
            <select value={provider} onChange={(e) => setProvider(e.target.value as any)} className={inp}>
              <option value="codex_cli">Local Codex CLI{config.model.codex_available ? " ✓ Ready" : ""}</option>
              <option value="claude_cli">Local Claude Code CLI{config.model.claude_available ? " ✓ Ready" : ""}</option>
              <option value="openai">OpenAI-Compatible API (DeepSeek / OpenRouter)</option>
              <option value="anthropic">Anthropic Claude API</option>
              <option value="gemini">Google Gemini API</option>
              <option value="ollama">Local Ollama</option>
              <option value="local_heuristic">Offline Mode</option>
            </select>
          </label>
          {provider === "codex_cli" || provider === "claude_cli" ? (
            <>
              <label className="space-y-1 text-xs"><span className="text-[#98989D]">Sandbox Mode</span>
                <select value={sandbox} onChange={(e) => setSandbox(e.target.value as any)} className={inp}><option value="read-only">Read-only (Recommended)</option><option value="workspace-write">Workspace Write</option><option value="danger-full-access">Full Access</option></select>
              </label>
              <label className="space-y-1 text-xs"><span className="text-[#98989D]">Model Override</span><input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Default from CLI" className={`mono ${inp}`} /></label>
            </>
          ) : provider !== "local_heuristic" && (
            <>
              <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Model name" className={`mono ${inp}`} />
              <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={config.model.has_api_key ? `Saved (${config.model.api_key_preview})` : "API Key"} className={`mono ${inp}`} />
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="Base URL" className={`mono sm:col-span-2 ${inp}`} />
            </>
          )}
          <input value={editor} onChange={(e) => setEditor(e.target.value)} placeholder="External editor command (code)" className={`mono sm:col-span-2 ${inp}`} />
        </div>
        <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.04] p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-amber-200">DeepSeek Curator & Sleep Consolidator</span>
            <label className="inline-flex items-center gap-1.5 text-xs text-[#D1D1D6]"><input type="checkbox" checked={cEnabled} onChange={(e) => setCEnabled(e.target.checked)} /> Enabled</label>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input value={cBaseUrl} onChange={(e) => setCBaseUrl(e.target.value)} className={`mono sm:col-span-2 ${inp}`} />
            <input type="number" min={5} value={cIdle} onChange={(e) => setCIdle(Number(e.target.value))} className={`mono ${inp}`} title="Idle minutes" />
            <input value={cModel} onChange={(e) => setCModel(e.target.value)} className={`mono ${inp}`} />
            <input type="password" value={cKey} onChange={(e) => setCKey(e.target.value)} placeholder={config.consolidator?.has_api_key ? `Saved (${config.consolidator.api_key_preview})` : "DeepSeek API Key"} className={`mono sm:col-span-2 ${inp}`} />
          </div>
        </div>
        <div className="flex items-center justify-between text-[11px] text-[#636366]">
          <span className="truncate pr-3">{skills.length} skills loaded</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="apple-btn rounded-full px-4 py-1.5 text-xs text-[#D1D1D6]">Cancel</button>
            <button type="submit" className="apple-cta rounded-full px-5 py-1.5 text-xs font-semibold">Save</button>
          </div>
        </div>
      </form>
    </div>
  );
}
