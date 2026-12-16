import { useEffect, useState } from "react";
import { BookMarked, Brain, Code2, Download, ExternalLink, Link2, Moon, Plus, Radar, RefreshCw, Save, Trash2, Upload } from "lucide-react";
import { api } from "../api";
import type { Asset, MemoryEntry, ViewportContext } from "../types";

interface Props {
  assets: Asset[];
  notes: Asset[];
  sessionId?: string;
  viewport: ViewportContext;
  onUpdateViewport: (patch: Partial<ViewportContext>) => void;
  onRefreshAssets: () => void;
}

const RADAR_DOMAINS = ["all", "real_world_inference", "rua", "vla", "real2sim", "control", "wbi", "benchmark", "world_model"];

export function MindView({ assets, notes, viewport, onUpdateViewport, onRefreshAssets }: Props) {
  const [tab, setTab] = useState<"priors" | "radar" | "notes" | "memory">("priors");
  const [pack, setPack] = useState<any>(null);
  const [radar, setRadar] = useState<any>(null);
  const [radarDomain, setRadarDomain] = useState("all");
  const [radarQ, setRadarQ] = useState("");
  const [refreshingRadar, setRefreshingRadar] = useState(false);
  const [domainFilter, setDomainFilter] = useState("all");
  const [scopeFilter, setScopeFilter] = useState<"all" | "global" | "project" | "builtin">("all");
  const [sleeping, setSleeping] = useState(false);
  const [banner, setBanner] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ scope: "global", domain: "pitfall", title: "", triggers: "", content: "", fix: "" });
  const activeNote = notes.find((n) => n.id === viewport.noteId) || notes[0];
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [memoryText, setMemoryText] = useState("");
  const [saving, setSaving] = useState(false);

  const loadPack = () => api.getMemoryPack(viewport.projectId).then(setPack);
  const loadRadar = (d = radarDomain, q = radarQ) => api.getRadar(d, q).then(setRadar).catch(() => {});

  useEffect(() => { loadPack(); api.getMemory(viewport.projectId).then((r) => setMemoryText(r.content)); }, [viewport.projectId]);
  useEffect(() => { loadRadar("all", ""); }, []);
  useEffect(() => { if (tab === "radar") loadRadar(radarDomain, radarQ); }, [tab, radarDomain, radarQ]);
  useEffect(() => {
    if (activeNote) { setTitle(activeNote.title); setBody(activeNote.body); if (viewport.noteId !== activeNote.id) onUpdateViewport({ noteId: activeNote.id }); }
  }, [activeNote?.id]);

  const runSleepNow = async () => {
    setSleeping(true); setBanner("");
    try {
      const r = await api.sleepConsolidateNow();
      setBanner(r.summary || (r.status === "nothing_new" ? "No new unconsolidated chats." : `Consolidated ${r.saved || 0} prior(s).`));
      await loadPack(); api.getMemory().then((m) => setMemoryText(m.content));
    } catch (e: any) { setBanner(`Consolidation failed: ${e.message}`); } finally { setSleeping(false); }
  };

  const runRadarRefresh = async () => {
    setRefreshingRadar(true); setBanner("");
    try {
      const r = await api.refreshRadar();
      setBanner(r.summary || `Screened arXiv cs.RO: +${r.added || 0} kept, -${r.pruned || 0} pruned.`);
      await loadRadar();
    } catch (e: any) { setBanner(`Radar refresh failed: ${e.message}`); } finally { setRefreshingRadar(false); }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { const r = await api.importMemoryPack(file); setBanner(`Imported ${r.imported} prior(s) (${r.total_entries} total).`); loadPack(); }
    catch (err: any) { setBanner(`Import failed: ${err.message}`); }
    e.target.value = "";
  };

  const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));
  const linkedIds = Array.from(new Set((body.match(/@([a-z]{3}_[0-9a-f]{6,12})/g) || []).map((s) => s.slice(1))));
  const entries: MemoryEntry[] = pack?.entries || [];
  const projCount = entries.filter((e) => e.scope === "project").length;
  const globCount = entries.filter((e) => e.scope !== "project").length;
  const scopedEntries = scopeFilter === "all" ? entries : entries.filter((e) => (scopeFilter === "project" ? e.scope === "project" : e.scope !== "project"));
  const visibleEntries = domainFilter === "all" ? scopedEntries : scopedEntries.filter((e) => e.domain === domainFilter);
  const radarItems = radar?.items || [];

  const jumpToAsset = (a: Asset) => {
    if (a.kind === "dataset") onUpdateViewport({ view: "data", datasetId: a.id });
    else if (a.kind === "paper") onUpdateViewport({ view: "papers", paperId: a.id });
    else if (a.kind === "repo") onUpdateViewport({ view: "code", repoId: a.id });
    else if (a.kind === "note") onUpdateViewport({ view: "mind", noteId: a.id });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 py-3">
        <div className="flex rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 text-xs">
          <button onClick={() => setTab("priors")} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${tab === "priors" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}><Brain className="h-3.5 w-3.5 text-amber-400" /> Priors ({entries.length})</button>
          <button onClick={() => setTab("radar")} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${tab === "radar" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}><Radar className="h-3.5 w-3.5 text-sky-400" /> Paper Radar ({radarItems.length})</button>
          <button onClick={() => setTab("notes")} className={`rounded-md px-3 py-1.5 ${tab === "notes" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}>Notes ({notes.length})</button>
          <button onClick={() => setTab("memory")} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${tab === "memory" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}><BookMarked className="h-3.5 w-3.5" /> MEMORY.md</button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab === "radar" ? (
            <button onClick={runRadarRefresh} disabled={refreshingRadar} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/30 disabled:opacity-50">
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingRadar ? "animate-spin" : ""}`} /> {refreshingRadar ? "Screening arXiv cs.RO..." : "Refresh Radar (arXiv + DeepSeek)"}
            </button>
          ) : (
            <>
              <button onClick={runSleepNow} disabled={sleeping} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50">
                <Moon className="h-3.5 w-3.5" /> {sleeping ? "Consolidating..." : `Consolidate (${pack?.unconsolidated_count ?? 0})`}
              </button>
              <a href="/api/memory/export" className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"><Download className="h-3.5 w-3.5" /> Export</a>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"><Upload className="h-3.5 w-3.5" /> Import<input type="file" accept=".zip" onChange={handleImport} className="hidden" /></label>
            </>
          )}
        </div>
      </div>

      {banner && <div className="border-b border-sky-500/30 bg-sky-500/10 px-5 py-2 text-xs text-sky-200">{banner}</div>}

      {tab === "radar" && (
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {RADAR_DOMAINS.map((d) => (
                <button key={d} onClick={() => setRadarDomain(d)} className={`rounded-lg px-2.5 py-1 text-xs ${radarDomain === d ? "bg-sky-500/20 text-sky-200" : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"}`}>{d}</button>
              ))}
            </div>
            <input value={radarQ} onChange={(e) => setRadarQ(e.target.value)} placeholder="Search curated papers..." className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none" />
          </div>
          {radar?.last_summary && <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-2 text-xs text-zinc-400">Daily anti-fluff curation{radar.last_refreshed_at ? ` (${radar.last_refreshed_at.slice(0, 16)})` : ""}: {radar.last_summary}</div>}
          <div className="space-y-2">
            {radarItems.map((p: any) => (
              <div key={p.id} className="flex items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 px-4 py-3 hover:border-zinc-700">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`mono rounded px-1.5 py-0.5 text-[10px] font-bold ${p.tier === "S" ? "bg-amber-500/20 text-amber-300" : "bg-sky-500/20 text-sky-300"}`}>{p.tier}</span>
                    <span className="mono rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">{p.domain}</span>
                    <span className="mono text-[11px] text-zinc-500">{p.date}</span>
                    <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-white hover:text-sky-300">{p.title} <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500" /></a>
                  </div>
                  <div className="mt-1 text-xs text-zinc-400">{p.why}</div>
                  {p.code && <a href={p.code} target="_blank" rel="noreferrer" className="mono mt-1.5 inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:underline"><Code2 className="h-3 w-3" /> {p.code}</a>}
                </div>
                <button onClick={async () => { await api.dismissRadar(p.id); loadRadar(); }} title="Dismiss / prune from radar" className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "priors" && (
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", `All (${entries.length})`],
                  ["global", `Global (${globCount})`],
                  ["project", `Project (${projCount})`],
                  ["builtin", "Built-in Know-How"],
                ] as const
              ).map(([k, lbl]) => (
                <button key={k} onClick={() => setScopeFilter(k)} className={`rounded-full px-3 py-1 text-xs font-medium transition ${scopeFilter === k ? (k === "project" ? "bg-sky-500/20 text-sky-300" : k === "builtin" ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-200") : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"}`}>{lbl}</button>
              ))}
            </div>
            <button onClick={() => setAdding((v) => !v)} className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-3 py-1.5 text-xs text-zinc-100 hover:bg-zinc-700"><Plus className="h-3.5 w-3.5" /> Add Prior</button>
          </div>
          <div className="mono flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-zinc-800 bg-zinc-900/50 px-3.5 py-2 text-[11px] text-zinc-400">
            <span>Global → <span className="text-amber-300">{pack?.global_storage || ".robodesk/memory_pack/"}</span></span>
            <span>Project → <span className="text-sky-300">{pack?.project_storage || ".robodesk/projects/_unscoped/"}</span></span>
            <span>Built-in → <span className="text-emerald-300">prompts/embodied_knowhow.md</span></span>
          </div>
          {scopeFilter === "builtin" ? (
            <pre className="whitespace-pre-wrap rounded-xl border border-emerald-500/25 bg-zinc-900/60 p-4 font-sans text-xs leading-relaxed text-zinc-200">{pack?.built_in_knowhow || "Built-in know-how file not found."}</pre>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => setDomainFilter("all")} className={`rounded-lg px-2.5 py-1 text-xs ${domainFilter === "all" ? "bg-amber-500/20 text-amber-200" : "bg-zinc-900 text-zinc-300"}`}>All Domains ({scopedEntries.length})</button>
                {(pack?.domains || []).map((d: any) => (
                  <button key={d.key} onClick={() => setDomainFilter(d.key)} className={`rounded-lg px-2.5 py-1 text-xs ${domainFilter === d.key ? "bg-amber-500/20 text-amber-200" : "bg-zinc-900 text-zinc-300"}`}>{d.label} ({scopedEntries.filter((e) => e.domain === d.key).length})</button>
                ))}
              </div>
              {pack?.manifest?.last_summary && <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-2 text-xs text-zinc-400">Last consolidation ({pack.manifest.last_consolidated_at?.slice(0, 16)}): {pack.manifest.last_summary}</div>}
              {adding && (
                <div className="space-y-2 rounded-xl border border-amber-500/40 bg-zinc-900 p-4">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select value={draft.scope} onChange={(e) => setDraft({ ...draft, scope: e.target.value })} className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100">
                      <option value="global">Global (All Projects)</option>
                      {viewport.projectId && <option value="project">Current Project Only</option>}
                    </select>
                    <select value={draft.domain} onChange={(e) => setDraft({ ...draft, domain: e.target.value })} className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100">{(pack?.domains || []).map((d: any) => <option key={d.key} value={d.key}>{d.label}</option>)}</select>
                    <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title" className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100" />
                  </div>
                  <input value={draft.triggers} onChange={(e) => setDraft({ ...draft, triggers: e.target.value })} placeholder="Specific technical triggers (comma-separated)" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100" />
                  <textarea rows={2} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} placeholder="Prior knowledge, hardware quirk, or failure symptom..." className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100" />
                  <input value={draft.fix} onChange={(e) => setDraft({ ...draft, fix: e.target.value })} placeholder="Verified fix or workaround (optional)" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100" />
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setAdding(false)} className="px-3 py-1.5 text-xs text-zinc-400">Cancel</button>
                    <button onClick={async () => { if (!draft.title.trim()) return; await api.upsertMemoryEntry({ ...draft, project_id: draft.scope === "project" ? viewport.projectId : "", triggers: draft.triggers.split(",").map((s) => s.trim()).filter(Boolean) }); setDraft({ scope: "global", domain: "pitfall", title: "", triggers: "", content: "", fix: "" }); setAdding(false); loadPack(); }} className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950">Save</button>
                  </div>
                </div>
              )}
              <div className="grid gap-3 md:grid-cols-2">
                {visibleEntries.map((e) => (
                  <div key={e.id} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`mono rounded px-1.5 py-0.5 text-[10px] font-semibold ${e.scope === "project" ? "bg-sky-500/20 text-sky-300" : "bg-amber-500/15 text-amber-300"}`}>{e.scope === "project" ? "project" : "global"}</span>
                        <span className="mono rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">{e.domain}</span>
                        <span className="mono text-xs text-zinc-400">×{e.hit_count}</span>
                      </div>
                      <button onClick={async () => { await api.deleteMemoryEntry(e.id, e.project_id || viewport.projectId); loadPack(); }} className="text-zinc-500 hover:text-rose-400"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <h4 className="mt-2 text-sm font-semibold text-white">{e.title}</h4>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-300">{e.content}</p>
                    {e.fix && <p className="mt-1.5 text-xs text-emerald-300">✓ Fix: {e.fix}</p>}
                    {e.triggers?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{e.triggers.map((t) => <span key={t} className="mono rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">{t}</span>)}</div>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "memory" && (
        <div className="flex flex-1 flex-col gap-3 p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-zinc-300">Auto-synced Markdown view of your domain memory pack.</span>
            <button onClick={async () => { setSaving(true); await api.saveMemory(memoryText); setSaving(false); }} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3.5 py-1.5 text-sm text-zinc-100 hover:bg-zinc-700"><Save className="h-4 w-4" /> {saving ? "Saving..." : "Save MEMORY.md"}</button>
          </div>
          <textarea value={memoryText} onChange={(e) => setMemoryText(e.target.value)} className="mono flex-1 rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-sm leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none" />
        </div>
      )}

      {tab === "notes" && (
        <div className="flex flex-1 overflow-hidden">
          <div className="w-68 shrink-0 space-y-1.5 overflow-y-auto border-r border-zinc-800 p-3">
            <button onClick={async () => { const c = await api.createAsset({ kind: "note", title: "New Research Note", tags: ["idea"], body: "## Hypothesis & Notes\n\nReference any asset with `@asset_id`.\n" }); onRefreshAssets(); onUpdateViewport({ noteId: c.id }); }} className="mb-2 flex w-full items-center justify-center gap-1 rounded-lg bg-zinc-800 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700"><Plus className="h-3.5 w-3.5" /> New Note</button>
            {notes.map((n) => (
              <button key={n.id} onClick={() => onUpdateViewport({ noteId: n.id })} className={`block w-full rounded-xl p-3 text-left ${activeNote?.id === n.id ? "bg-amber-500/15 text-white ring-1 ring-amber-500/50" : "bg-zinc-900/60 text-zinc-300 hover:bg-zinc-900"}`}>
                <div className="truncate text-sm font-medium">{n.title}</div><div className="mt-1 truncate text-xs text-zinc-400">{n.summary}</div>
              </button>
            ))}
          </div>
          {activeNote ? (
            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-5">
              <div className="flex items-center gap-2.5">
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-base font-semibold text-white" />
                <button onClick={async () => { setSaving(true); await api.patchAsset(activeNote.id, { title, body, summary: body.slice(0, 160) }); onRefreshAssets(); setSaving(false); }} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-4 py-2 text-sm text-zinc-100 hover:bg-zinc-700"><Save className="h-4 w-4" /> {saving ? "Saving..." : "Save"}</button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 text-zinc-400"><Link2 className="h-3.5 w-3.5" /> Link:</span>
                {assets.filter((a) => a.kind !== "note" && a.kind !== "project").slice(0, 6).map((a) => <button key={a.id} onClick={() => setBody((b) => `${b}\n@${a.id} `)} className="mono rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200 hover:border-amber-500/60">+{a.title.slice(0, 18)}</button>)}
              </div>
              {linkedIds.length > 0 && <div className="flex flex-wrap gap-2">{linkedIds.map((id) => assetMap[id] ? <button key={id} onClick={() => jumpToAsset(assetMap[id])} className="rounded-full bg-sky-500/20 px-3 py-1 text-xs text-sky-200">↗ [{assetMap[id].kind}] {assetMap[id].title}</button> : null)}</div>}
              <textarea value={body} onChange={(e) => setBody(e.target.value)} className="mono min-h-[300px] flex-1 rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-sm leading-relaxed text-zinc-100" />
            </div>
          ) : <div className="flex flex-1 items-center justify-center text-sm text-zinc-400">No notes yet.</div>}
        </div>
      )}
    </div>
  );
}
