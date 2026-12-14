import {
  Brain,
  Code2,
  Database,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import type { Asset, ViewKind, ViewportContext } from "../types";

interface Props {
  workspaceName: string;
  assets: Asset[];
  viewport: ViewportContext;
  onNavigate: (patch: Partial<ViewportContext>) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenCreate: (kind: "dataset" | "paper" | "repo" | "note") => void;
}

const NAV_ITEMS: Array<{ id: ViewKind; label: string; icon: any }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "data", label: "Data Hub", icon: Database },
  { id: "papers", label: "Papers", icon: FileText },
  { id: "code", label: "Code Reader", icon: Code2 },
  { id: "mind", label: "Research Mind", icon: Brain },
];

export function Sidebar({
  workspaceName,
  assets,
  viewport,
  onNavigate,
  onOpenSearch,
  onOpenSettings,
  onOpenCreate,
}: Props) {
  const byKind = (k: Asset["kind"]) => assets.filter((a) => a.kind === k);

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950/90">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-3.5 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <FolderKanban className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight text-zinc-100">
              {workspaceName}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              RoboDesk Core
            </div>
          </div>
        </div>
        <button
          onClick={onOpenSettings}
          title="Settings & Skills"
          className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      <div className="p-2.5">
        <button
          onClick={onOpenSearch}
          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-3.5 w-3.5" /> Quick Search...
          </span>
          <kbd className="mono rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
            ⌘K
          </kbd>
        </button>
      </div>

      <nav className="space-y-0.5 px-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = viewport.view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate({ view: item.id })}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                active
                  ? "bg-sky-500/15 text-sky-300"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="mt-4 flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        <AssetGroup
          title="Datasets"
          items={byKind("dataset")}
          activeId={viewport.datasetId}
          onAdd={() => onOpenCreate("dataset")}
          onSelect={(a) => onNavigate({ view: "data", datasetId: a.id })}
        />
        <AssetGroup
          title="Papers"
          items={byKind("paper")}
          activeId={viewport.paperId}
          onAdd={() => onOpenCreate("paper")}
          onSelect={(a) => onNavigate({ view: "papers", paperId: a.id })}
        />
        <AssetGroup
          title="Code Repos"
          items={byKind("repo")}
          activeId={viewport.repoId}
          onAdd={() => onOpenCreate("repo")}
          onSelect={(a) => onNavigate({ view: "code", repoId: a.id })}
        />
        <AssetGroup
          title="Research Notes"
          items={byKind("note")}
          activeId={viewport.noteId}
          onAdd={() => onOpenCreate("note")}
          onSelect={(a) => onNavigate({ view: "mind", noteId: a.id })}
        />
      </div>
    </aside>
  );
}

function AssetGroup({
  title,
  items,
  activeId,
  onAdd,
  onSelect,
}: {
  title: string;
  items: Asset[];
  activeId?: string;
  onAdd: () => void;
  onSelect: (a: Asset) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          {title} ({items.length})
        </span>
        <button
          onClick={onAdd}
          className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          title={`Add ${title}`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="space-y-0.5">
        {items.slice(0, 12).map((a) => (
          <button
            key={a.id}
            onClick={() => onSelect(a)}
            className={`block w-full truncate rounded-md px-2 py-1 text-left text-xs transition-colors ${
              activeId === a.id
                ? "bg-zinc-800 text-zinc-100"
                : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            }`}
          >
            {a.title}
          </button>
        ))}
        {items.length === 0 && (
          <div className="px-2 py-1 text-[11px] italic text-zinc-600">Empty</div>
        )}
      </div>
    </div>
  );
}
