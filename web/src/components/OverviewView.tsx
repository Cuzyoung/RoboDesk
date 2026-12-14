import { ArrowRight, Brain, Code2, Database, FileText, Sparkles } from "lucide-react";
import type { Asset, AssetLink, ViewportContext } from "../types";

interface Props {
  assets: Asset[];
  links: AssetLink[];
  onNavigate: (patch: Partial<ViewportContext>) => void;
  onOpenArtifact: (artifact: Asset) => void;
  onOpenCreate: (kind: "dataset" | "paper" | "repo" | "note") => void;
}

export function OverviewView({
  assets,
  links,
  onNavigate,
  onOpenArtifact,
  onOpenCreate,
}: Props) {
  const counts = {
    dataset: assets.filter((a) => a.kind === "dataset").length,
    paper: assets.filter((a) => a.kind === "paper").length,
    repo: assets.filter((a) => a.kind === "repo").length,
    note: assets.filter((a) => a.kind === "note").length,
    artifact: assets.filter((a) => a.kind === "artifact").length,
  };
  const projects = assets.filter((a) => a.kind === "project");
  const artifacts = assets.filter((a) => a.kind === "artifact");
  const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));

  const statCards = [
    { label: "Datasets", value: counts.dataset, icon: Database, view: "data" as const, color: "text-sky-400" },
    { label: "Papers", value: counts.paper, icon: FileText, view: "papers" as const, color: "text-violet-400" },
    { label: "Code Repos", value: counts.repo, icon: Code2, view: "code" as const, color: "text-emerald-400" },
    { label: "Notes & Ideas", value: counts.note, icon: Brain, view: "mind" as const, color: "text-amber-400" },
  ];

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
              {projects[0]?.title || "Robotics Research Workspace"}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              {projects[0]?.summary ||
                "Organize datasets, diagnose trajectories, read codebases, dissect papers, and consolidate ideas."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(["dataset", "paper", "repo", "note"] as const).map((k) => (
              <button
                key={k}
                onClick={() => onOpenCreate(k)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
              >
                + Register {k}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {statCards.map((c) => {
            const Icon = c.icon;
            return (
              <button
                key={c.label}
                onClick={() => onNavigate({ view: c.view })}
                className="group rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-4 text-left transition hover:border-zinc-700 hover:bg-zinc-900"
              >
                <div className="flex items-center justify-between">
                  <Icon className={`h-4 w-4 ${c.color}`} />
                  <ArrowRight className="h-3.5 w-3.5 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-zinc-300" />
                </div>
                <div className="mt-3 text-2xl font-semibold text-zinc-100">{c.value}</div>
                <div className="text-xs text-zinc-400">{c.label}</div>
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="inline-flex items-center gap-2 text-sm font-medium text-zinc-200">
                <Sparkles className="h-4 w-4 text-sky-400" />
                Reproducible Artifacts ({artifacts.length})
              </h2>
            </div>
            <div className="space-y-2">
              {artifacts.slice(0, 8).map((art) => (
                <button
                  key={art.id}
                  onClick={() => onOpenArtifact(art)}
                  className="block w-full rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-left hover:border-sky-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-zinc-100">{art.title}</span>
                    <span className="mono text-[10px] text-zinc-500">{art.updated_at.slice(0, 10)}</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-zinc-400">{art.summary}</p>
                </button>
              ))}
              {artifacts.length === 0 && (
                <p className="text-xs text-zinc-500">
                  Run a Dataset Quality Audit, Repo Flow Map, or ask the Agent to run Python analysis to create reproducible artifacts.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4">
            <h2 className="mb-3 text-sm font-medium text-zinc-200">
              Unified Research Object Links ({links.length})
            </h2>
            <div className="space-y-2">
              {links.slice(0, 10).map((lnk) => {
                const src = assetMap[lnk.source_id];
                const dst = assetMap[lnk.target_id];
                if (!src || !dst) return null;
                return (
                  <div
                    key={lnk.id}
                    className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium text-zinc-200">{src.title}</span>
                    <span className="mono shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                      {lnk.relation}
                    </span>
                    <span className="truncate text-zinc-400">{dst.title}</span>
                  </div>
                );
              })}
              {links.length === 0 && (
                <p className="text-xs text-zinc-500">
                  Use `@asset_id` in Research Mind notes or run workflows to link datasets, papers, repos, and analyses.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
