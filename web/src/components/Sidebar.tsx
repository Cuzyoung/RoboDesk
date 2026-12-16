import { Brain, Code2, Database, FileText, Folder, FolderPlus, MessageSquarePlus, MessagesSquare, Plus, Settings, Sparkles, TerminalSquare, Trash2, X } from "lucide-react";
import type { Asset, ViewportContext } from "../types";

interface Props {
  width: number; projects: Asset[]; activeProjectId?: string; projectAssets: Asset[];
  sessions: Array<{ id: string; title: string; updated_at: string }>; activeSessionId?: string;
  viewport: ViewportContext; providerBadge: string; codexReady: boolean;
  onSelectProject: (id: string) => void; onDeleteAsset: (a: Asset) => void;
  onSelectSession: (id: string) => void; onNewSession: () => void; onDeleteSession: (id: string) => void;
  onNavigate: (patch: Partial<ViewportContext>) => void; onOpenArtifact: (a: Asset) => void;
  onOpenSettings: () => void; onOpenCreate: (kind: "project" | "dataset" | "paper" | "repo" | "note") => void;
  onClearDemo: () => void; terminalOpen: boolean; onToggleTerminal: () => void;
}

const isDemoAsset = (a: Asset) => (a.tags || []).includes("demo") || (a.uri || "").includes("/demo_data/") || a.title.includes("(Demo") || a.title.startsWith("Bimanual Peg-in-Hole") || a.title.startsWith("Hypothesis: Filter Gripper");

export function Sidebar({ width, projects, activeProjectId, projectAssets, sessions, activeSessionId, viewport, providerBadge, codexReady, onSelectProject, onDeleteAsset, onSelectSession, onNewSession, onDeleteSession, onNavigate, onOpenArtifact, onOpenSettings, onOpenCreate, onClearDemo, terminalOpen, onToggleTerminal }: Props) {
  const byKind = (k: Asset["kind"]) => projectAssets.filter((a) => a.kind === k);
  const activeProj = projects.find((p) => p.id === activeProjectId);
  const hasDemo = [...projects, ...projectAssets].some(isDemoAsset);
  const folderHint = activeProj?.uri?.replace("local://", "") || "";

  return (
    <aside style={{ width }} className="apple-sidebar flex h-full shrink-0 flex-col px-3 py-3">
      <div className="mb-3 space-y-2 px-1">
        <div className="flex items-center justify-between">
          <span className="t3 text-xs font-semibold uppercase tracking-[0.06em]">Project</span>
          <button onClick={() => onOpenCreate("project")} className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-medium text-[#0071E3] transition hover:bg-black/5 dark:text-[#0A84FF] dark:hover:bg-white/10"><FolderPlus className="h-4 w-4" /> New</button>
        </div>
        <div className="flex items-center gap-1.5">
          <select value={activeProjectId || ""} onChange={(e) => onSelectProject(e.target.value)} className="apple-btn min-w-0 flex-1 rounded-xl px-3 py-2 text-sm font-medium focus:outline-none">
            <option value="">General Desk (Global)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{isDemoAsset(p) && !p.title.includes("Demo") ? `[Demo] ${p.title}` : p.title}</option>)}
          </select>
          {activeProj && <button onClick={() => onDeleteAsset(activeProj)} title="Remove project from desk (local folder stays intact)" className="apple-btn rounded-xl p-2.5 t2 hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>}
        </div>
        <div className="mono t3 truncate text-xs" title={folderHint || ".robodesk/projects/_unscoped/"}>{folderHint || "Global · .robodesk/projects/_unscoped/"}</div>
      </div>

      <div className="mb-3.5 px-1">
        <button onClick={onNewSession} className="apple-cta flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold">
          <MessageSquarePlus className="h-4 w-4" /> New Chat
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-0.5 pb-4">
        <div>
          <div className="t3 mb-2 flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-[0.06em]"><MessagesSquare className="h-4 w-4" /> Chats ({sessions.length})</div>
          <div className="space-y-1">
            {sessions.slice(0, 12).map((s) => (
              <div key={s.id} className={`group flex items-center justify-between rounded-xl px-3 py-2 transition ${s.id === activeSessionId ? "apple-btn t1 font-medium" : "t2 hover:bg-[var(--bg-pill)] hover:t1"}`}>
                <button onClick={() => onSelectSession(s.id)} className="min-w-0 flex-1 truncate text-left text-[0.95rem] leading-snug">{s.title}</button>
                <button onClick={() => onDeleteSession(s.id)} title="Delete chat history (keeps local files and memory)" className="t3 ml-1 rounded-full p-1 opacity-0 transition hover:text-rose-500 group-hover:opacity-100"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-[var(--border-hair)] pt-4">
          <div className="mb-2.5 flex items-center justify-between px-2">
            <span className="t3 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em]"><Folder className="h-4 w-4 text-[#0071E3]" /> Desk</span>
            {hasDemo && <button onClick={onClearDemo} className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-500 hover:bg-amber-500/25">Clear Demo</button>}
          </div>
          <div className="space-y-1.5">
            <FolderGroup title="Datasets" icon={Database} items={byKind("dataset")} activeId={viewport.view === "data" ? viewport.datasetId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "data" })} onAdd={() => onOpenCreate("dataset")} onSelect={(a) => onNavigate({ view: "data", datasetId: a.id, episodeId: undefined })} onDelete={onDeleteAsset} />
            <FolderGroup title="Code Repos" icon={Code2} items={byKind("repo")} activeId={viewport.view === "code" ? viewport.repoId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "code" })} onAdd={() => onOpenCreate("repo")} onSelect={(a) => onNavigate({ view: "code", repoId: a.id, filePath: undefined, line: undefined })} onDelete={onDeleteAsset} />
            <FolderGroup title="Papers" icon={FileText} items={byKind("paper")} activeId={viewport.view === "papers" ? viewport.paperId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "papers" })} onAdd={() => onOpenCreate("paper")} onSelect={(a) => onNavigate({ view: "papers", paperId: a.id })} onDelete={onDeleteAsset} />
            <FolderGroup title="Notes & Maps" icon={Brain} items={byKind("note")} activeId={viewport.view === "mind" || viewport.view === "mindmap" ? viewport.noteId : undefined} onHeaderClick={() => onNavigate({ view: "mindmap" })} onAdd={() => onOpenCreate("note")} onSelect={(a) => onNavigate({ view: "mindmap", noteId: a.id })} onDelete={onDeleteAsset} />
            {byKind("artifact").length > 0 && <FolderGroup title="Artifacts" icon={Sparkles} items={byKind("artifact")} onSelect={onOpenArtifact} onDelete={onDeleteAsset} />}
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-[var(--border-hair)] pt-3">
        <button onClick={onToggleTerminal} className={`apple-btn flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium ${terminalOpen ? "ring-1 ring-[#0071E3]/50" : ""}`}>
          <span className="inline-flex items-center gap-2.5"><TerminalSquare className="h-4 w-4 text-[#0071E3]" /> Terminal</span>
          <kbd className="mono t3 text-xs">Ctrl+`</kbd>
        </button>
        <button onClick={onOpenSettings} className="apple-btn flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm">
          <span className="inline-flex min-w-0 items-center gap-2.5 truncate"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${codexReady ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]" : "bg-amber-400"}`} /><span className="truncate">{providerBadge}</span></span>
          <Settings className="t3 h-4 w-4 shrink-0" />
        </button>
      </div>
    </aside>
  );
}

function FolderGroup({ title, icon: Icon, items, activeId, unmountOnly, onHeaderClick, onAdd, onSelect, onDelete }: { title: string; icon: any; items: Asset[]; activeId?: string; unmountOnly?: boolean; onHeaderClick?: () => void; onAdd?: () => void; onSelect: (a: Asset) => void; onDelete: (a: Asset) => void; }) {
  return (
    <div>
      <div className="flex items-center justify-between rounded-xl px-2.5 py-2 transition hover:bg-[var(--bg-pill)]">
        <button type="button" onClick={onHeaderClick} className="t1 flex min-w-0 flex-1 items-center gap-2.5 text-left text-[0.95rem] font-medium leading-snug">
          <Icon className="t2 h-[18px] w-[18px] shrink-0" />
          <span className="truncate">{title}</span>
          <span className="mono t3 rounded-full bg-[var(--bg-pill)] px-2 py-0.5 text-xs leading-none">{items.length}</span>
        </button>
        {onAdd && <button onClick={onAdd} title={`Add ${title}`} className="ml-1 inline-flex shrink-0 items-center justify-center rounded-full p-1 text-[#0071E3] transition hover:bg-[#0071E3]/10 dark:text-[#0A84FF]"><Plus className="h-4 w-4" /></button>}
      </div>
      {items.length > 0 && (
        <div className="mt-0.5 space-y-0.5 pl-3">
          {items.slice(0, 8).map((a) => (
            <div key={a.id} className={`group flex items-center justify-between rounded-xl px-3 py-2 transition ${activeId === a.id ? "apple-btn t1 font-medium" : "t2 hover:bg-[var(--bg-pill)] hover:t1"}`}>
              <button onClick={() => onSelect(a)} title={a.uri?.replace("local://", "") || a.title} className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm leading-snug">
                {isDemoAsset(a) && <span className="shrink-0 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-medium text-amber-500">Demo</span>}
                <span className="truncate">{a.title}</span>
              </button>
              <button onClick={() => onDelete(a)} title={unmountOnly ? "Remove from desk (local files stay intact)" : "Delete generated file"} className="t3 ml-1 rounded-full p-1 opacity-0 transition hover:text-rose-500 group-hover:opacity-100">{unmountOnly ? <X className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
