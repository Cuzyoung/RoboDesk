import { useEffect, useState } from "react";
import { AlertTriangle, Bot, CheckCircle2, FolderOpen, Play, Save, ShieldCheck, XCircle } from "lucide-react";
import { api } from "../api";
import type { Asset, EpisodeSummary, SignalPayload, ViewportContext } from "../types";
import { SignalCanvas } from "./SignalCanvas";

interface Props {
  datasets: Asset[];
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
  onOpenCreate: () => void;
  onQuickAsk: (prompt: string) => void;
}

export function DataHubView({
  datasets,
  viewport,
  onUpdateViewport,
  onRefreshAssets,
  onOpenCreate,
  onQuickAsk,
}: Props) {
  const activeDsId = viewport.datasetId || datasets[0]?.id;
  const [episodes, setEpisodes] = useState<EpisodeSummary[]>([]);
  const [card, setCard] = useState<Record<string, any>>({});
  const [inspect, setInspect] = useState<any>(null);
  const [signals, setSignals] = useState<SignalPayload | null>(null);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [auditing, setAuditing] = useState(false);
  const [auditIssues, setAuditIssues] = useState<any[]>([]);
  const [savingCard, setSavingCard] = useState(false);

  useEffect(() => {
    if (!activeDsId) return;
    api.datasetEpisodes(activeDsId).then((res) => {
      setEpisodes(res.episodes);
      setCard(res.card || {});
      setInspect(res.inspect);
      const nextEp =
        viewport.episodeId && res.episodes.some((e) => e.id === viewport.episodeId)
          ? viewport.episodeId
          : res.episodes[0]?.id;
      onUpdateViewport({ datasetId: activeDsId, episodeId: nextEp });
    });
  }, [activeDsId]);

  const activeEp = episodes.find((e) => e.id === viewport.episodeId) || episodes[0];

  useEffect(() => {
    if (!activeDsId || !activeEp) return;
    api
      .datasetSignals(activeDsId, activeEp.id, {
        tStart: viewport.timeRange?.[0],
        tEnd: viewport.timeRange?.[1],
        maxPoints: 1200,
      })
      .then((res) => {
        setSignals(res);
        const avail = Object.keys(res.series);
        setSelectedChannels((prev) => {
          const valid = prev.filter((c) => avail.includes(c));
          return valid.length ? valid : avail.slice(0, 4);
        });
      });
  }, [activeDsId, activeEp?.id, viewport.timeRange?.[0], viewport.timeRange?.[1]]);

  const runAudit = async () => {
    if (!activeDsId) return;
    setAuditing(true);
    try {
      const run = await api.runWorkflow("dataset_quality_audit", activeDsId);
      setAuditIssues(run.result?.issues || []);
      onRefreshAssets();
    } finally {
      setAuditing(false);
    }
  };

  if (!activeDsId) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-base text-zinc-300">No local dataset or trajectory folder mounted yet.</p>
        <button
          onClick={onOpenCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-sky-400"
        >
          <FolderOpen className="h-4 w-4" /> Mount Dataset Folder
        </button>
      </div>
    );
  }

  const allChannels = Object.keys(signals?.series || {});
  const cams = activeEp?.camera_meta?.length
    ? activeEp.camera_meta
    : (activeEp?.cameras || []).map((name) => ({ name, filename: name, is_video: false }));

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-5 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={activeDsId}
            onChange={(e) =>
              onUpdateViewport({ datasetId: e.target.value, episodeId: undefined, timeRange: undefined, highlightRange: undefined })
            }
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm font-medium text-zinc-100"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <button
            onClick={onOpenCreate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 hover:border-sky-500/60"
          >
            <FolderOpen className="h-4 w-4 text-sky-400" /> Mount Folder
          </button>
          <span className="mono text-xs text-zinc-400">
            {inspect?.episode_count ?? episodes.length} episodes · {inspect?.estimated_fps ?? 0} Hz
          </span>
        </div>
        <div className="flex items-center gap-2">
          {viewport.timeRange && (
            <button
              onClick={() => onUpdateViewport({ timeRange: undefined })}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800"
            >
              Reset Zoom
            </button>
          )}
          <button
            onClick={() => onQuickAsk("Inspect the directory layout and file schema of the active dataset.")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800"
          >
            <Bot className="h-4 w-4 text-sky-400" /> Inspect Schema
          </button>
          <button
            onClick={runAudit}
            disabled={auditing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3.5 py-1.5 text-sm font-medium text-sky-300 hover:bg-sky-500/30 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {auditing ? "Auditing..." : "Quality Audit"}
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-64 shrink-0 overflow-y-auto border-r border-zinc-800 p-3">
          <div className="mb-2 px-1 text-xs font-semibold text-zinc-400">
            Episodes ({episodes.length})
          </div>
          <div className="space-y-1.5">
            {episodes.map((ep) => {
              const selected = activeEp?.id === ep.id;
              return (
                <button
                  key={ep.id}
                  onClick={() =>
                    onUpdateViewport({ episodeId: ep.id, timeRange: undefined, highlightRange: undefined })
                  }
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    selected
                      ? "border-sky-500/60 bg-sky-500/15"
                      : "border-transparent bg-zinc-900/60 hover:border-zinc-800 hover:bg-zinc-900"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="mono truncate text-sm font-medium text-zinc-100">{ep.label}</span>
                    {ep.success === true && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                    {ep.success === false && <XCircle className="h-4 w-4 shrink-0 text-orange-400" />}
                  </div>
                  <div className="mt-1 text-xs text-zinc-400">
                    {ep.num_steps > 0 ? `${ep.duration_sec}s · ${ep.num_steps} steps` : ep.notes || "Media / raw files"}
                  </div>
                </button>
              );
            })}
            {episodes.length === 0 && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-xs leading-relaxed text-zinc-400">
                No standard episode format detected yet. Click “Inspect Schema” above to let the agent analyze this folder.
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {auditIssues.length > 0 && (
            <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4">
              <div className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-orange-300">
                <AlertTriangle className="h-4 w-4" />
                {auditIssues.length} anomaly(ies) detected — click to jump to episode & window
              </div>
              <div className="flex flex-wrap gap-2">
                {auditIssues.map((iss, i) => (
                  <button
                    key={i}
                    onClick={() =>
                      onUpdateViewport({
                        episodeId: iss.episode_id,
                        timeRange: undefined,
                        highlightRange:
                          iss.time_sec !== undefined
                            ? [Math.max(0, iss.time_sec - 0.5), iss.time_sec + 0.5]
                            : undefined,
                      })
                    }
                    className="rounded-lg border border-orange-500/40 bg-zinc-950 px-3 py-1.5 text-left text-xs text-zinc-100 hover:border-orange-400"
                  >
                    <span className="mono font-semibold text-orange-300">{iss.episode_id}</span> · {iss.detail}
                  </button>
                ))}
              </div>
            </div>
          )}

          {cams.length > 0 && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {cams.map((cam) => {
                const src = `/api/datasets/${activeDsId}/episodes/${activeEp.id}/media/${encodeURIComponent(cam.name)}`;
                return (
                  <div key={cam.name} className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                    <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2 text-xs text-zinc-300">
                      <span className="mono font-medium">{cam.filename}</span>
                      <span className="inline-flex items-center gap-1 text-zinc-400">
                        <Play className="h-3.5 w-3.5" /> {activeEp.fps ? `${activeEp.fps} Hz` : "Media"}
                      </span>
                    </div>
                    {cam.is_video ? (
                      <video src={src} controls className="aspect-video w-full bg-black" />
                    ) : (
                      <img src={src} alt={cam.name} className="aspect-video w-full bg-zinc-950 object-contain" />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {allChannels.length > 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-zinc-100">
                  Telemetry & Actions — <span className="mono text-sky-400">{activeEp?.label}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {allChannels.map((ch) => {
                    const on = selectedChannels.includes(ch);
                    return (
                      <button
                        key={ch}
                        onClick={() => {
                          const next = on
                            ? selectedChannels.filter((c) => c !== ch)
                            : [...selectedChannels, ch];
                          setSelectedChannels(next);
                          onUpdateViewport({ selectedSignals: next });
                        }}
                        className={`mono rounded-md px-2.5 py-1 text-xs transition ${
                          on
                            ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/50"
                            : "bg-zinc-800 text-zinc-300 hover:text-white"
                        }`}
                      >
                        {ch}
                      </button>
                    );
                  })}
                </div>
              </div>
              <SignalCanvas
                data={signals}
                activeChannels={selectedChannels}
                highlightRange={viewport.highlightRange}
                onSelectRange={(range) => onUpdateViewport({ timeRange: range })}
              />
            </div>
          ) : (
            activeEp && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
                <div className="text-sm font-semibold text-zinc-100">Files in Episode</div>
                <div className="mono mt-2 flex flex-wrap gap-2 text-xs text-zinc-300">
                  {(activeEp.files || []).map((f) => (
                    <span key={f} className="rounded-md bg-zinc-800 px-2.5 py-1">
                      {f}
                    </span>
                  ))}
                </div>
                <button
                  onClick={() => onQuickAsk(`Inspect the file format and fields in ${activeEp.label}`)}
                  className="mt-3 rounded-lg bg-sky-500/20 px-3.5 py-2 text-sm font-medium text-sky-300 hover:bg-sky-500/30"
                >
                  Parse with Agent in Python
                </button>
              </div>
            )
          )}

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Dataset Card (dataset_card.yaml)</h3>
              <button
                onClick={async () => {
                  setSavingCard(true);
                  await api.saveDatasetCard(activeDsId, card);
                  onRefreshAssets();
                  setSavingCard(false);
                }}
                disabled={savingCard}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-700"
              >
                <Save className="h-4 w-4" /> {savingCard ? "Saving..." : "Save Card"}
              </button>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2">
              {[
                ["embodiment", "Robot Embodiment"],
                ["control_frequency_hz", "Control Frequency (Hz)"],
                ["action_space", "Action Space (Delta/Abs, EEF/Joint)"],
                ["coordinate_frame", "Coordinate Frame (Base/Camera/Tool)"],
                ["gripper_semantics", "Gripper Semantics (Open/Close Range)"],
                ["notes", "Collection Notes"],
              ].map(([k, label]) => (
                <label key={k} className="block space-y-1.5">
                  <span className="text-xs font-medium text-zinc-300">{label}</span>
                  <input
                    value={card[k] ?? ""}
                    onChange={(e) => setCard({ ...card, [k]: e.target.value })}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
