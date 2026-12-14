import { ArrowRight, Bot, Brain, Code2, Database, FileText, FolderOpen, Settings, Sparkles } from "lucide-react";
import type { Asset, AssetLink, ViewportContext } from "../types";

interface Props {
  assets: Asset[];
  links: AssetLink[];
  isOfflineMode: boolean;
  onNavigate: (patch: Partial<ViewportContext>) => void;
  onOpenArtifact: (artifact: Asset) => void;
  onOpenCreate: (kind: "dataset" | "paper" | "repo" | "note") => void;
  onOpenSettings: () => void;
  onQuickAsk: (prompt: string) => void;
}

export function OverviewView({
  assets,
  links,
  isOfflineMode,
  onNavigate,
  onOpenArtifact,
  onOpenCreate,
  onOpenSettings,
  onQuickAsk,
}: Props) {
  const artifacts = assets.filter((a) => a.kind === "artifact");
  const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));

  const actions = [
    {
      title: "1. 导入本地轨迹 / 数据集",
      desc: "直接浏览你电脑里的 ManiMux、HDF5、LeRobot 或视频/CSV 轨迹目录（不复制原文件），立刻看视频、画曲线、查异常。",
      btn: "选择本地数据目录",
      icon: FolderOpen,
      accent: "border-sky-500/40 bg-sky-500/10 text-sky-300",
      onClick: () => onOpenCreate("dataset"),
    },
    {
      title: "2. 导入论文 PDF 一起精读",
      desc: "选一篇本地 PDF 或笔记，自动提炼 VLA / 具身 12 维结构化卡片，正文划词即可向右侧 Agent 追问。",
      btn: "选择本地论文",
      icon: FileText,
      accent: "border-violet-500/40 bg-violet-500/10 text-violet-300",
      onClick: () => onOpenCreate("paper"),
    },
    {
      title: "3. 关联本地具身代码仓",
      desc: "选中你的本地仓库（如 ManiMux、LeRobot、自研策略代码），按 Policy/Data/Env 快速浏览结构并与 Agent 聊实现。",
      btn: "选择本地代码目录",
      icon: Code2,
      accent: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
      onClick: () => onOpenCreate("repo"),
    },
    {
      title: "4. 记录灵感与头脑风暴",
      desc: "写实验假设和观察笔记，用 @ 直接关联本地轨迹、论文与代码，把和 Agent 的讨论沉淀进长期科研记忆。",
      btn: "新建灵感卡片",
      icon: Brain,
      accent: "border-amber-500/40 bg-amber-500/10 text-amber-300",
      onClick: () => onOpenCreate("note"),
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-7">
      <div className="mx-auto max-w-5xl space-y-7">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6">
          <h1 className="text-2xl font-bold tracking-tight text-white">
            欢迎使用 RoboDesk · 具身智能科研工作台
          </h1>
          <p className="mt-2 text-base leading-relaxed text-zinc-300">
            你可以直接导入电脑里已有的 <strong className="text-sky-300">ManiMux 轨迹目录</strong>、论文 PDF 和本地代码仓；
            在中间画布查看轨迹与代码，同时在右侧直接跟懂 Robotics 的 Agent 对话、做数据分析和头脑风暴。
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              onClick={() => onOpenCreate("dataset")}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400"
            >
              <Database className="h-4 w-4" /> 导入我的本地轨迹目录
            </button>
            <button
              onClick={() => onQuickAsk("探查当前数据集的文件结构与格式")}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
            >
              <Bot className="h-4 w-4 text-sky-400" /> 让右侧 Agent 探查演示数据
            </button>
            {isOfflineMode && (
              <button
                onClick={onOpenSettings}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-sm font-medium text-amber-200 hover:bg-amber-500/25"
              >
                <Settings className="h-4 w-4" /> 配置大模型 API Key（解锁深度对话）
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {actions.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5"
              >
                <div>
                  <div className={`inline-flex rounded-xl border p-2.5 ${item.accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-3 text-base font-semibold text-white">{item.title}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{item.desc}</p>
                </div>
                <button
                  onClick={item.onClick}
                  className="mt-4 inline-flex items-center gap-1.5 self-start rounded-lg border border-zinc-700 bg-zinc-800/90 px-3.5 py-2 text-sm font-medium text-zinc-100 hover:border-sky-500/60 hover:text-sky-300"
                >
                  {item.btn} <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
            <h3 className="mb-3 inline-flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Sparkles className="h-4 w-4 text-sky-400" />
              可复现分析产物 ({artifacts.length})
            </h3>
            <div className="space-y-2.5">
              {artifacts.slice(0, 6).map((art) => (
                <button
                  key={art.id}
                  onClick={() => onOpenArtifact(art)}
                  className="block w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-left hover:border-sky-500/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-zinc-100">{art.title}</span>
                    <span className="mono text-xs text-zinc-500">{art.updated_at.slice(0, 10)}</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-zinc-400">{art.summary}</p>
                </button>
              ))}
              {artifacts.length === 0 && (
                <p className="text-sm text-zinc-500">
                  在「轨迹与数据」运行质量体检，或让右侧 Agent 执行 Python 分析后，结果和脚本会沉淀在这里。
                </p>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
            <h3 className="mb-3 text-base font-semibold text-zinc-100">
              科研对象关联图谱 ({links.length})
            </h3>
            <div className="space-y-2">
              {links.slice(0, 8).map((lnk) => {
                const src = assetMap[lnk.source_id];
                const dst = assetMap[lnk.target_id];
                if (!src || !dst) return null;
                return (
                  <div
                    key={lnk.id}
                    className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm"
                  >
                    <span className="truncate font-medium text-zinc-100">{src.title}</span>
                    <span className="mono shrink-0 rounded bg-zinc-800 px-2 py-0.5 text-xs text-sky-300">
                      {lnk.relation}
                    </span>
                    <span className="truncate text-zinc-400">{dst.title}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
