import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Play, Save, ShieldCheck, XCircle } from "lucide-react";
import { api } from "../api";
import type { Asset, EpisodeSummary, SignalPayload, ViewportContext } from "../types";
import { SignalCanvas } from "./SignalCanvas";

interface Props {
  datasets: Asset[];
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
}

export function DataHubView({ datasets, viewport, onUpdateViewport, onRefreshAssets }: Props) {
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
      const nextEp = viewport.episodeId && res.episodes.some((e) => e.id === viewport.episodeId)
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

  const handleSaveCard = async () => {
    if (!activeDsId) return;
    setSavingCard(true);
    try {
      await api.saveDatasetCard(activeDsId, card);
      onRefreshAssets();
    } finally {
      setSavingCard(false);
    }
  };

  if (!activeDsId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        No datasets registered yet. Click &ldquo;+ Datasets&rdquo; in the sidebar to index a local folder.
      </div>
    );
  }

  const allChannels = Object.keys(signals?.series || {});

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <select
            value={activeDsId}
            onChange={(e) =>
              onUpdateViewport({ datasetId: e.target.value, episodeId: undefined, timeRange: undefined, highlightRange: undefined })
            }
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-100"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <span className="mono text-[11px] text-zinc-400">
            {inspect?.episode_count ?? episodes.length} eps · {inspect?.estimated_fps ?? 0} Hz · {inspect?.adapter}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {viewport.timeRange && (
            <button
              onClick={() => onUpdateViewport({ timeRange: undefined })}
              className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Reset Zoom
            </button>
          )}
          <button
            onClick={runAudit}
            disabled={auditing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/30 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {auditing ? "Auditing..." : "Run Quality Audit"}
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Episode List */}
        <div className="w-56 shrink-0 overflow-y-auto border-r border-zinc-800 p-2">
          <div className="mb-1.5 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Episodes ({episodes.length})
          </div>
          <div className="space-y-1">
            {episodes.map((ep) => {
              const selected = activeEp?.id === ep.id;
              return (
                <button
                  key={ep.id}
                  onClick={() =>
                    onUpdateViewport({ episodeId: ep.id, timeRange: undefined, highlightRange: undefined })
                  }
                  className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                    selected
                      ? "border-sky-500/50 bg-sky-500/10"
                      : "border-transparent bg-zinc-900/50 hover:border-zinc-800 hover:bg-zinc-900"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="mono text-xs font-medium text-zinc-100">{ep.label}</span>
                    {ep.success === true && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                    {ep.success === false && <XCircle className="h-3.5 w-3.5 text-orange-400" />}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {ep.duration_sec}s · {ep.num_steps} steps
                  </div>
                  {ep.notes && (
                    <div className="mt-0.5 truncate text-[10px] text-zinc-500">{ep.notes}</div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Data Inspector */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {auditIssues.length > 0 && (
            <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-3">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-orange-300">
                <AlertTriangle className="h-4 w-4" />
                Quality Audit detected {auditIssues.length} issue(s) — click to inspect window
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
                    className="rounded-md border border-orange-500/30 bg-zinc-950/80 px-2.5 py-1 text-left text-[11px] text-zinc-200 hover:border-orange-400"
                  >
                    <span className="mono font-semibold text-orange-300">{iss.episode_id}</span> ·{" "}
                    {iss.detail}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Synchronized Multi-Camera Strip */}
          {activeEp && activeEp.cameras.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeEp.cameras.map((cam) => {
                const src = `/api/datasets/${activeDsId}/episodes/${activeEp.id}/media/${cam}`;
                const isVideo = cam.endsWith(".mp4") || cam.endsWith(".webm");
                return (
                  <div key={cam} className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                    <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-1.5 text-[11px] text-zinc-400">
                      <span className="mono font-medium text-zinc-200">{cam}</span>
                      <span className="inline-flex items-center gap-1 text-[10px]">
                        <Play className="h-3 w-3" /> {activeEp.fps} Hz
                      </span>
                    </div>
                    {isVideo ? (
                      <video src={src} controls className="aspect-video w-full bg-black" />
                    ) : (
                      <img src={src} alt={cam} className="aspect-video w-full object-contain bg-zinc-950" />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 60fps LTTB Signal Plot */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-zinc-200">
                Trajectory & Sensor Signals — <span className="mono text-sky-400">{activeEp?.id}</span>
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
                      className={`mono rounded-md px-2 py-0.5 text-[11px] transition ${
                        on
                          ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                          : "bg-zinc-800/80 text-zinc-400 hover:text-zinc-200"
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

          {/* Robotics Semantic Dataset Card */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Embodied Semantic Card (dataset_card.yaml)
              </h3>
              <button
                onClick={handleSaveCard}
                disabled={savingCard}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
              >
                <Save className="h-3.5 w-3.5" /> {savingCard ? "Saving..." : "Save Card"}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                ["embodiment", "Robot Embodiment"],
                ["control_frequency_hz", "Control Frequency (Hz)"],
                ["action_space", "Action Space Semantics"],
                ["coordinate_frame", "Coordinate Frame"],
                ["gripper_semantics", "Gripper Semantics"],
                ["notes", "Collection Notes"],
              ].map(([k, label]) => (
                <label key={k} className="block space-y-1">
                  <span className="text-[11px] text-zinc-400">{label}</span>
                  <input
                    value={card[k] ?? ""}
                    onChange={(e) => setCard({ ...card, [k]: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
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
