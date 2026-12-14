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
  { id: "overview", label: "开始 / 总览", icon: LayoutDashboard },
  { id: "data", label: "轨迹与数据", icon: Database },
  { id: "papers", label: "论文精读", icon: FileText },
  { id: "code", label: "代码阅读", icon: Code2 },
  { id: "mind", label: "灵感与记忆", icon: Brain },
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
    <aside className="flex h-full w-68 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <FolderKanban className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-base font-semibold text-zinc-100">{workspaceName}</div>
            <div className="text-xs text-zinc-400">具身科研工作台</div>
          </div>
        </div>
        <button
          onClick={onOpenSettings}
          title="模型与设置"
          className="rounded-lg p-2 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3">
        <button
          onClick={onOpenSearch}
          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-300 hover:border-zinc-700"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-4 w-4 text-zinc-400" /> 搜索全部资产...
          </span>
          <kbd className="mono rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-400">⌘K</kbd>
        </button>
      </div>

      <nav className="space-y-1 px-2.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = viewport.view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate({ view: item.id })}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                active
                  ? "bg-sky-500/20 text-sky-300"
                  : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="mt-5 flex-1 space-y-5 overflow-y-auto px-3.5 pb-5">
        <AssetGroup
          title="数据集 / 轨迹"
          items={byKind("dataset")}
          activeId={viewport.datasetId}
          onAdd={() => onOpenCreate("dataset")}
          onSelect={(a) => onNavigate({ view: "data", datasetId: a.id })}
        />
        <AssetGroup
          title="论文"
          items={byKind("paper")}
          activeId={viewport.paperId}
          onAdd={() => onOpenCreate("paper")}
          onSelect={(a) => onNavigate({ view: "papers", paperId: a.id })}
        />
        <AssetGroup
          title="代码仓库"
          items={byKind("repo")}
          activeId={viewport.repoId}
          onAdd={() => onOpenCreate("repo")}
          onSelect={(a) => onNavigate({ view: "code", repoId: a.id })}
        />
        <AssetGroup
          title="研究笔记"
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
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="text-xs font-semibold text-zinc-400">
          {title} ({items.length})
        </span>
        <button
          onClick={onAdd}
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs text-sky-400 hover:bg-zinc-800"
          title={`导入${title}`}
        >
          <Plus className="h-3.5 w-3.5" /> 导入
        </button>
      </div>
      <div className="space-y-1">
        {items.slice(0, 12).map((a) => (
          <button
            key={a.id}
            onClick={() => onSelect(a)}
            className={`block w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm transition ${
              activeId === a.id
                ? "bg-zinc-800 font-medium text-white"
                : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
            }`}
          >
            {a.title}
          </button>
        ))}
        {items.length === 0 && (
          <div className="px-2.5 py-1 text-xs text-zinc-500">点击右上角“+ 导入”</div>
        )}
      </div>
    </div>
  );
}
