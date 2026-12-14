import {
  Brain,
  Code2,
  Database,
  FileText,
  Folder,
  FolderPlus,
  MessageSquarePlus,
  MessagesSquare,
  Plus,
  Settings,
  Sparkles,
  TerminalSquare,
  Trash2,
  X,
} from "lucide-react";
import type { Asset, ViewportContext } from "../types";

interface Props {
  width: number;
  projects: Asset[];
  activeProjectId?: string;
  projectAssets: Asset[];
  sessions: Array<{ id: string; title: string; updated_at: string }>;
  activeSessionId?: string;
  viewport: ViewportContext;
  providerBadge: string;
  codexReady: boolean;
  onSelectProject: (id: string) => void;
  onDeleteAsset: (a: Asset) => void;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onNavigate: (patch: Partial<ViewportContext>) => void;
  onOpenArtifact: (a: Asset) => void;
  onOpenSettings: () => void;
  onOpenCreate: (kind: "project" | "dataset" | "paper" | "repo" | "note") => void;
  onClearDemo: () => void;
  terminalOpen: boolean;
  onToggleTerminal: () => void;
}

const isDemoAsset = (a: Asset) =>
  (a.tags || []).includes("demo") || (a.uri || "").includes("/demo_data/") || a.title.includes("(Demo") || a.title.startsWith("Bimanual Peg-in-Hole") || a.title.startsWith("Hypothesis: Filter Gripper");

export function Sidebar({
  width,
  projects,
  activeProjectId,
  projectAssets,
  sessions,
  activeSessionId,
  viewport,
  providerBadge,
  codexReady,
  onSelectProject,
  onDeleteAsset,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onNavigate,
  onOpenArtifact,
  onOpenSettings,
  onOpenCreate,
  onClearDemo,
  terminalOpen,
  onToggleTerminal,
}: Props) {
  const byKind = (k: Asset["kind"]) => projectAssets.filter((a) => a.kind === k);
  const activeProj = projects.find((p) => p.id === activeProjectId);
  const hasDemo = [...projects, ...projectAssets].some(isDemoAsset);
  const folderHint = activeProj?.uri?.replace("local://", "") || "";

  return (
    <aside style={{ width }} className="flex h-full shrink-0 flex-col bg-zinc-950">
      {/* 1. Project Folder Switcher (Workspace-first like Cursor / Antigravity) */}
      <div className="border-b border-zinc-800 p-3">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-zinc-400">Active Project</span>
          <button
            onClick={() => onOpenCreate("project")}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-sky-400 hover:bg-zinc-800"
          >
            <FolderPlus className="h-3.5 w-3.5" /> New
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={activeProjectId || ""}
            onChange={(e) => onSelectProject(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-sm font-semibold text-white focus:border-sky-500 focus:outline-none"
          >
            {projects.length === 0 && <option value="">(No projects yet)</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                📁 {isDemoAsset(p) && !p.title.includes("Demo") ? `[Demo] ${p.title}` : p.title}
              </option>
            ))}
          </select>
          {activeProj && (
            <button
              onClick={() => onDeleteAsset(activeProj)}
              title="Remove project from desk (local folder stays intact)"
              className="rounded-lg border border-zinc-800 p-2 text-zinc-400 hover:border-rose-500/40 hover:text-rose-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
        {folderHint && (
          <div className="mono mt-1.5 truncate px-1 text-xs text-zinc-500" title={folderHint}>
            {folderHint}
          </div>
        )}
      </div>

      {/* 2. Project Sessions */}
      <div className="p-3 pb-2">
        <button
          onClick={onNewSession}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400"
        >
          <MessageSquarePlus className="h-4 w-4" /> New Chat
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        <div>
          <div className="mb-1 flex items-center gap-1.5 px-1 text-xs font-semibold text-zinc-400">
            <MessagesSquare className="h-3.5 w-3.5" /> Chats ({sessions.length})
          </div>
          <div className="space-y-0.5">
            {sessions.slice(0, 12).map((s) => (
              <div
                key={s.id}
                className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                  s.id === activeSessionId ? "bg-sky-500/15 text-sky-200" : "text-zinc-300 hover:bg-zinc-900"
                }`}
              >
                <button onClick={() => onSelectSession(s.id)} className="min-w-0 flex-1 truncate text-left text-sm">
                  {s.title}
                </button>
                <button
                  onClick={() => onDeleteSession(s.id)}
                  title="Delete chat history (keeps local files and long-term memory)"
                  className="ml-1 rounded p-1 text-zinc-500 opacity-50 transition hover:text-rose-400 group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Folders & Assets Scoped Inside Active Project */}
        <div className="border-t border-zinc-800/80 pt-3">
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <Folder className="h-3.5 w-3.5 text-sky-400" /> Project Desk
            </span>
            {hasDemo && (
              <button onClick={onClearDemo} className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25">
                Clear Demo
              </button>
            )}
          </div>
          <div className="space-y-3">
            <FolderGroup title="Datasets" icon={Database} items={byKind("dataset")} activeId={viewport.view === "data" ? viewport.datasetId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "data" })} onAdd={() => onOpenCreate("dataset")} onSelect={(a) => onNavigate({ view: "data", datasetId: a.id, episodeId: undefined })} onDelete={onDeleteAsset} />
            <FolderGroup title="Code Repos" icon={Code2} items={byKind("repo")} activeId={viewport.view === "code" ? viewport.repoId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "code" })} onAdd={() => onOpenCreate("repo")} onSelect={(a) => onNavigate({ view: "code", repoId: a.id, filePath: undefined, line: undefined })} onDelete={onDeleteAsset} />
            <FolderGroup title="Papers" icon={FileText} items={byKind("paper")} activeId={viewport.view === "papers" ? viewport.paperId : undefined} unmountOnly onHeaderClick={() => onNavigate({ view: "papers" })} onAdd={() => onOpenCreate("paper")} onSelect={(a) => onNavigate({ view: "papers", paperId: a.id })} onDelete={onDeleteAsset} />
            <FolderGroup title="Notes & Maps" icon={Brain} items={byKind("note")} activeId={viewport.view === "mind" || viewport.view === "mindmap" ? viewport.noteId : undefined} onHeaderClick={() => onNavigate({ view: "mindmap" })} onAdd={() => onOpenCreate("note")} onSelect={(a) => onNavigate({ view: "mindmap", noteId: a.id })} onDelete={onDeleteAsset} />
            {byKind("artifact").length > 0 && (
              <FolderGroup title="Artifacts" icon={Sparkles} items={byKind("artifact")} onSelect={onOpenArtifact} onDelete={onDeleteAsset} />
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-zinc-800 p-2.5">
        <button
          onClick={onToggleTerminal}
          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium ${
            terminalOpen ? "border-sky-500/50 bg-sky-500/15 text-sky-200" : "border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-700"
          }`}
        >
          <span className="inline-flex items-center gap-2"><TerminalSquare className="h-4 w-4 text-sky-400" /> Terminal</span>
          <kbd className="mono text-[10px] text-zinc-400">Ctrl+`</kbd>
        </button>
        <button
          onClick={onOpenSettings}
          className="flex w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-700"
        >
          <span className="inline-flex min-w-0 items-center gap-2 truncate">
            <span className={`h-2 w-2 shrink-0 rounded-full ${codexReady ? "bg-emerald-400" : "bg-amber-400"}`} />
            <span className="truncate">{providerBadge}</span>
          </span>
          <Settings className="h-4 w-4 shrink-0 text-zinc-400" />
        </button>
      </div>
    </aside>
  );
}

function FolderGroup({
  title, icon: Icon, items, activeId, unmountOnly, onHeaderClick, onAdd, onSelect, onDelete,
}: {
  title: string; icon: any; items: Asset[]; activeId?: string; unmountOnly?: boolean;
  onHeaderClick?: () => void; onAdd?: () => void; onSelect: (a: Asset) => void; onDelete: (a: Asset) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <button type="button" onClick={onHeaderClick} className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-sky-300">
          <Icon className="h-3.5 w-3.5" /> {title} ({items.length})
        </button>
        {onAdd && (
          <button onClick={onAdd} className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs text-sky-400 hover:bg-zinc-800">
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        )}
      </div>
      <div className="space-y-0.5">
        {items.slice(0, 8).map((a) => (
          <div key={a.id} className={`group flex items-center justify-between rounded-lg px-2 py-1 ${activeId === a.id ? "bg-zinc-800 text-white" : "text-zinc-300 hover:bg-zinc-900"}`}>
            <button onClick={() => onSelect(a)} title={a.uri?.replace("local://", "") || a.title} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm">
              {isDemoAsset(a) && <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] font-medium text-amber-300">Demo</span>}
              <span className="truncate">{a.title}</span>
            </button>
            <button
              onClick={() => onDelete(a)}
              title={unmountOnly ? "Remove from desk (local files will not be deleted)" : "Delete generated file under .robodesk/projects/"}
              className="ml-1 rounded p-1 text-zinc-500 opacity-45 hover:text-rose-400 group-hover:opacity-100"
            >
              {unmountOnly ? <X className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
