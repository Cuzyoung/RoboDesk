import {
  Brain,
  Code2,
  Database,
  FileText,
  FolderKanban,
  MessageSquarePlus,
  MessagesSquare,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Asset, ViewportContext } from "../types";

interface Props {
  workspaceName: string;
  assets: Asset[];
  sessions: Array<{ id: string; title: string; updated_at: string }>;
  activeSessionId?: string;
  viewport: ViewportContext;
  providerBadge: string;
  codexReady: boolean;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onNavigate: (patch: Partial<ViewportContext>) => void;
  onOpenArtifact: (a: Asset) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenCreate: (kind: "dataset" | "paper" | "repo" | "note") => void;
}

export function Sidebar({
  workspaceName,
  assets,
  sessions,
  activeSessionId,
  viewport,
  providerBadge,
  codexReady,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onNavigate,
  onOpenArtifact,
  onOpenSearch,
  onOpenSettings,
  onOpenCreate,
}: Props) {
  const byKind = (k: Asset["kind"]) => assets.filter((a) => a.kind === k);

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3.5">
        <button
          onClick={() => onNavigate({ view: "chat" })}
          className="flex min-w-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <FolderKanban className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-white">{workspaceName}</div>
            <div className="text-xs text-zinc-400">具身科研助手</div>
          </div>
        </button>
        <button
          onClick={onOpenSearch}
          title="全局搜索 (⌘K)"
          className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3">
        <button
          onClick={onNewSession}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-3.5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400"
        >
          <MessageSquarePlus className="h-4 w-4" /> 新建科研对话
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-3.5 pb-4">
        {/* Research Chat Threads */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-semibold text-zinc-400">
            <MessagesSquare className="h-3.5 w-3.5" /> 科研对话 ({sessions.length})
          </div>
          <div className="space-y-1">
            {sessions.slice(0, 12).map((s) => {
              const active = s.id === activeSessionId;
              return (
                <div
                  key={s.id}
                  className={`group flex items-center justify-between rounded-lg px-2.5 py-1.5 transition ${
                    active ? "bg-sky-500/15 text-sky-200" : "text-zinc-300 hover:bg-zinc-900"
                  }`}
                >
                  <button
                    onClick={() => onSelectSession(s.id)}
                    className="min-w-0 flex-1 truncate text-left text-sm"
                  >
                    {s.title}
                  </button>
                  {sessions.length > 1 && (
                    <button
                      onClick={() => onDeleteSession(s.id)}
                      className="ml-1 hidden rounded p-1 text-zinc-500 hover:text-rose-400 group-hover:block"
                      title="删除对话"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="border-t border-zinc-800/80 pt-4">
          <div className="mb-3 px-1 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            科研桌面（点开分屏查看）
          </div>
          <div className="space-y-4">
            <DeskGroup
              title="轨迹与数据"
              icon={Database}
              items={byKind("dataset")}
              activeId={viewport.view === "data" ? viewport.datasetId : undefined}
              onAdd={() => onOpenCreate("dataset")}
              onSelect={(a) => onNavigate({ view: "data", datasetId: a.id })}
            />
            <DeskGroup
              title="论文"
              icon={FileText}
              items={byKind("paper")}
              activeId={viewport.view === "papers" ? viewport.paperId : undefined}
              onAdd={() => onOpenCreate("paper")}
              onSelect={(a) => onNavigate({ view: "papers", paperId: a.id })}
            />
            <DeskGroup
              title="代码仓库"
              icon={Code2}
              items={byKind("repo")}
              activeId={viewport.view === "code" ? viewport.repoId : undefined}
              onAdd={() => onOpenCreate("repo")}
              onSelect={(a) => onNavigate({ view: "code", repoId: a.id })}
            />
            <DeskGroup
              title="灵感与记忆"
              icon={Brain}
              items={byKind("note")}
              activeId={viewport.view === "mind" ? viewport.noteId : undefined}
              onAdd={() => onOpenCreate("note")}
              onSelect={(a) => onNavigate({ view: "mind", noteId: a.id })}
            />
            {byKind("artifact").length > 0 && (
              <DeskGroup
                title="分析产物"
                icon={Sparkles}
                items={byKind("artifact")}
                onSelect={onOpenArtifact}
              />
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-zinc-800 p-3">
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

function DeskGroup({
  title,
  icon: Icon,
  items,
  activeId,
  onAdd,
  onSelect,
}: {
  title: string;
  icon: any;
  items: Asset[];
  activeId?: string;
  onAdd?: () => void;
  onSelect: (a: Asset) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400">
          <Icon className="h-3.5 w-3.5" /> {title} ({items.length})
        </span>
        {onAdd && (
          <button
            onClick={onAdd}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs text-sky-400 hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" /> 导入
          </button>
        )}
      </div>
      <div className="space-y-0.5">
        {items.slice(0, 8).map((a) => (
          <button
            key={a.id}
            onClick={() => onSelect(a)}
            className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-sm transition ${
              activeId === a.id
                ? "bg-zinc-800 font-medium text-white"
                : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
            }`}
          >
            {a.title}
          </button>
        ))}
      </div>
    </div>
  );
}
