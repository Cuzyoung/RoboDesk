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
    <aside style={{ width }} className="apple-sidebar flex h-full shrink-0 flex-col">
      <div className="border-b border-white/[0.06] p-3.5">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#636366]">Project</span>
          <button onClick={() => onOpenCreate("project")} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[#0A84FF] transition hover:bg-white/[0.06]"><FolderPlus className="h-3 w-3" /> New</button>
        </div>
        <div className="flex items-center gap-1.5">
          <select value={activeProjectId || ""} onChange={(e) => onSelectProject(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-white/[0.08] bg-white/[0.05] px-2.5 py-2 text-xs font-medium text-[#F5F5F7] transition hover:bg-white/[0.08] focus:border-[#0A84FF] focus:outline-none">
            {projects.length === 0 && <option value="" className="bg-[#16161a]">(No projects yet)</option>}
            {projects.map((p) => <option key={p.id} value={p.id} className="bg-[#16161a]">{isDemoAsset(p) && !p.title.includes("Demo") ? `[Demo] ${p.title}` : p.title}</option>)}
          </select>
          {activeProj && (
            <button onClick={() => onDeleteAsset(activeProj)} title="Remove project from desk (local folder stays intact)" className="apple-btn rounded-xl p-2 text-[#98989D] hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
          )}
        </div>
        {folderHint && <div className="mono mt-1.5 truncate px-1 text-[11px] text-[#636366]" title={folderHint}>{folderHint}</div>}
      </div>

      <div className="p-3.5 pb-2.5">
        <button onClick={onNewSession} className="apple-cta flex w-full items-center justify-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold">
          <MessageSquarePlus className="h-3.5 w-3.5" /> New Chat
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#636366]"><MessagesSquare className="h-3 w-3" /> Chats ({sessions.length})</div>
          <div className="space-y-0.5">
            {sessions.slice(0, 12).map((s) => (
              <div key={s.id} className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 transition ${s.id === activeSessionId ? "bg-white/[0.1] text-[#F5F5F7] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]" : "text-[#98989D] hover:bg-white/[0.05] hover:text-[#F5F5F7]"}`}>
                <button onClick={() => onSelectSession(s.id)} className="min-w-0 flex-1 truncate text-left text-[13px]">{s.title}</button>
                <button onClick={() => onDeleteSession(s.id)} title="Delete chat history (keeps local files and memory)" className="ml-1 rounded-full p-1 text-[#636366] opacity-0 transition hover:text-rose-400 group-hover:opacity-100"><Trash2 className="h-3 w-3" /></button>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-white/[0.06] pt-3.5">
          <div className="mb-2.5 flex items-center justify-between px-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#636366]"><Folder className="h-3 w-3 text-[#0A84FF]" /> Desk</span>
            {hasDemo && <button onClick={onClearDemo} className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/25">Clear Demo</button>}
          </div>
          <div className="space-y-3">
            <FolderGroup title="Datasets" icon={Database} items={byKind("dataset")} activeId={viewport.view === "data" ? viewport.datasetId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "data" })} onAdd={() => onOpenCreate("dataset")} onSelect={(a) => onNavigate({ view: "data", datasetId: a.id, episodeId: undefined })} onDelete={onDeleteAsset} />
            <FolderGroup title="Code Repos" icon={Code2} items={byKind("repo")} activeId={viewport.view === "code" ? viewport.repoId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "code" })} onAdd={() => onOpenCreate("repo")} onSelect={(a) => onNavigate({ view: "code", repoId: a.id, filePath: undefined, line: undefined })} onDelete={onDeleteAsset} />
            <FolderGroup title="Papers" icon={FileText} items={byKind("paper")} activeId={viewport.view === "papers" ? viewport.paperId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "papers" })} onAdd={() => onOpenCreate("paper")} onSelect={(a) => onNavigate({ view: "papers", paperId: a.id })} onDelete={onDeleteAsset} />
            <FolderGroup title="Notes & Maps" icon={Brain} items={byKind("note")} activeId={viewport.view === "mind" || viewport.view === "mindmap" ? viewport.noteId : undefined} onHeaderClick={() => onNavigate({ view: "mindmap" })} onAdd={() => onOpenCreate("note")} onSelect={(a) => onNavigate({ view: "mindmap", noteId: a.id })} onDelete={onDeleteAsset} />
            {byKind("artifact").length > 0 && <FolderGroup title="Artifacts" icon={Sparkles} items={byKind("artifact")} onSelect={onOpenArtifact} onDelete={onDeleteAsset} />}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-white/[0.06] p-3">
        <button onClick={onToggleTerminal} className={`apple-btn flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium ${terminalOpen ? "border-[#0A84FF]/45 bg-[#0A84FF]/15 text-[#64D2FF]" : "text-[#D1D1D6]"}`}>
          <span className="inline-flex items-center gap-2"><TerminalSquare className="h-3.5 w-3.5 text-[#0A84FF]" /> Terminal</span>
          <kbd className="mono text-[10px] text-[#636366]">Ctrl+`</kbd>
        </button>
        <button onClick={onOpenSettings} className="apple-btn flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs text-[#D1D1D6]">
          <span className="inline-flex min-w-0 items-center gap-2 truncate"><span className={`h-2 w-2 shrink-0 rounded-full ${codexReady ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" : "bg-amber-400"}`} /><span className="truncate">{providerBadge}</span></span>
          <Settings className="h-3.5 w-3.5 shrink-0 text-[#636366]" />
        </button>
      </div>
    </aside>
  );
}

function FolderGroup({ title, icon: Icon, items, activeId, unmountOnly, onHeaderClick, onAdd, onSelect, onDelete }: { title: string; icon: any; items: Asset[]; activeId?: string; unmountOnly?: boolean; onHeaderClick?: () => void; onAdd?: () => void; onSelect: (a: Asset) => void; onDelete: (a: Asset) => void; }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-2">
        <button type="button" onClick={onHeaderClick} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#98989D] transition hover:text-[#F5F5F7]"><Icon className="h-3.5 w-3.5" /> {title} <span className="text-[#636366]">{items.length}</span></button>
        {onAdd && <button onClick={onAdd} className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] text-[#0A84FF] transition hover:bg-white/[0.06]"><Plus className="h-3 w-3" /> Add</button>}
      </div>
      <div className="space-y-0.5">
        {items.slice(0, 8).map((a) => (
          <div key={a.id} className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 transition ${activeId === a.id ? "bg-white/[0.1] text-[#F5F5F7]" : "text-[#98989D] hover:bg-white/[0.05] hover:text-[#F5F5F7]"}`}>
            <button onClick={() => onSelect(a)} title={a.uri?.replace("local://", "") || a.title} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[13px]">
              {isDemoAsset(a) && <span className="shrink-0 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">Demo</span>}
              <span className="truncate">{a.title}</span>
            </button>
            <button onClick={() => onDelete(a)} title={unmountOnly ? "Remove from desk (local files stay intact)" : "Delete generated file"} className="ml-1 rounded-full p-1 text-[#636366] opacity-0 transition hover:text-rose-400 group-hover:opacity-100">{unmountOnly ? <X className="h-3 w-3" /> : <Trash2 className="h-3 w-3" />}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
