"""Multi-domain robotics prior memory, pitfalls, explicit hit engine, idle sleep consolidator & portable pack."""

from __future__ import annotations

import io
import json
import math
import re
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import httpx
import yaml

from .config import AppConfig, WorkspacePaths, is_forbidden_mount_path, is_within_framework, load_prompt, resolve_local_uri, use_proxy_for_url
from .db import Database, new_id, utc_now

LINK_PATTERN = re.compile(r"@([a-z]{3}_[0-9a-f]{6,12})")
ABS_PATH_RE = re.compile(r"(/home/[^/\s]+|/Users/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+)")

DOMAINS = (
    ("pitfall", "Pitfalls & Fixes"),
    ("hardware_robot", "Hardware & Embodiment"),
    ("data_pipeline", "Datasets & Telemetry"),
    ("vla_training", "Policies & Training"),
    ("sim_real", "Sim-to-Real & Control"),
    ("papers_ideas", "Papers & Hypotheses"),
    ("profile", "Research Preferences"),
)
DOMAIN_KEYS = {k for k, _ in DOMAINS}
VIEW_DOMAIN_BOOST = {
    "data": {"data_pipeline", "pitfall", "hardware_robot"},
    "code": {"vla_training", "hardware_robot", "pitfall"},
    "papers": {"papers_ideas", "vla_training"},
    "mind": {"papers_ideas", "profile"},
}

GENERIC_TERMS = {
    "data", "dataset", "paper", "code", "repo", "file", "files", "check", "show", "list",
    "local", "help", "model", "train", "video", "movie", "script", "folder", "project",
    "robodesk", "manimux", "skill", "tool", "tools", "chat", "note", "notes", "test",
}

def _term_hit(term: str, text: str) -> bool:
    t = term.strip().lower()
    if not t:
        return False
    if re.fullmatch(r"[a-z0-9_\-\s]+", t):
        return bool(re.search(rf"(?<![a-z0-9_]){re.escape(t)}(?![a-z0-9_])", text))
    return t in text

STARTER_ENTRIES = [
    {
        "id": "mem_demo_gripper",
        "domain": "hardware_robot",
        "title": "Verify Gripper & Coordinate Frame First",
        "triggers": ["gripper", "action space", "eef", "coordinate frame", "end effector"],
        "content": "Before analyzing teleop trajectories or policy outputs, always confirm gripper open/close polarity (0 vs 1), absolute vs delta action semantics, and the EEF reference frame (Base vs Camera).",
        "fix": "",
        "hit_count": 0,
        "feedback": 0,
        "status": "active",
    },
    {
        "id": "mem_demo_ts_pitfall",
        "domain": "pitfall",
        "title": "Timestamp Jitter & Frozen Frames in High-Hz Teleop",
        "triggers": ["timestamp", "drop", "jitter", "spike", "anomaly", "velocity", "trajectory"],
        "content": "Real-robot teleop often suffers USB camera bandwidth contention causing >2.5x median dt drops or static frames, which degrades action-chunk continuity during training.",
        "fix": "Run a quality audit before training: flag >2.5x median dt gaps and filter velocity spikes around gripper closure.",
        "hit_count": 0,
        "feedback": 0,
        "status": "active",
    },
]


SEED_RADAR_PAPERS = [
    {"id": "arxiv:2612.06021", "date": "2026-12-09", "domain": "rua", "tier": "S", "title": "Fast-RUA: Post-Training a Real-Time Robot-Use Agent", "url": "https://arxiv.org/abs/2612.06021", "code": "https://github.com/roboterax/Fast-RUA", "why": "3D perception Python harness + non-thinking concise SFT + 650 GPU-h GRPO RL turns local 27B VLM into sub-second zero-shot RUA."},
    {"id": "arxiv:2506.07339", "date": "2025-06-09", "domain": "real_world_inference", "tier": "S", "title": "Real-Time Execution of Action Chunking Flow Policies (RTC)", "url": "https://arxiv.org/abs/2506.07339", "code": "https://github.com/Physical-Intelligence/real-time-chunking-kinetix", "why": "Asynchronous inpainting-guided action chunk continuation eliminates inference pause-and-go on real robots."},
    {"id": "arxiv:2410.24164", "date": "2024-10-31", "domain": "vla", "tier": "S", "title": "pi0: A Vision-Language-Action Flow Model for General Robot Control", "url": "https://arxiv.org/abs/2410.24164", "code": "https://github.com/Physical-Intelligence/openpi", "why": "Pairs pretrained PaliGemma VLM with a continuous flow-matching action expert for 50Hz dexterous control."},
    {"id": "arxiv:2504.16054", "date": "2025-04-22", "domain": "vla", "tier": "S", "title": "pi0.5: A Vision-Language-Action Model with Open-World Generalization", "url": "https://arxiv.org/abs/2504.16054", "code": "https://github.com/Physical-Intelligence/openpi", "why": "Co-trains heterogeneous robot and web data for zero-shot generalization in completely unseen homes."},
    {"id": "arxiv:2502.19645", "date": "2025-02-26", "domain": "vla", "tier": "S", "title": "Fine-Tuning Vision-Language-Action Models: Optimizing Speed and Success (OpenVLA-OFT)", "url": "https://arxiv.org/abs/2502.19645", "code": "https://github.com/moojink/openvla-oft", "why": "Parallel decoding + continuous action chunking yields 25x speedup and huge real-world gains over autoregressive VLA."},
    {"id": "arxiv:2503.14734", "date": "2025-03-18", "domain": "vla", "tier": "S", "title": "GR00T N1: An Open Foundation Model for Generalist Humanoid Robots", "url": "https://arxiv.org/abs/2503.14734", "code": "https://github.com/NVIDIA/Isaac-GR00T", "why": "Open dual-system humanoid VLA combining VLM System 2 reasoning with fast Diffusion Transformer System 1."},
    {"id": "arxiv:2402.10329", "date": "2024-02-15", "domain": "control", "tier": "S", "title": "Universal Manipulation Interface (UMI): In-The-Wild Robot Teaching Without In-The-Wild Robots", "url": "https://arxiv.org/abs/2402.10329", "code": "https://github.com/real-stanford/universal_manipulation_interface", "why": "Handheld gripper + SLAM decouples data collection from robot hardware for portable bimanual policies."},
    {"id": "arxiv:2310.17274", "date": "2023-10-26", "domain": "control", "tier": "S", "title": "cuRobo: Parallelized Collision-Free Robot Motion Generation", "url": "https://arxiv.org/abs/2310.17274", "code": "https://github.com/NVlabs/curobo", "why": "GPU-parallel trajectory optimization and collision-free IK running in milliseconds."},
    {"id": "arxiv:2502.01143", "date": "2025-02-03", "domain": "wbi", "tier": "S", "title": "ASAP: Aligning Simulation and Real-World Physics for Learning Agile Humanoid Whole-Body Skills", "url": "https://arxiv.org/abs/2502.01143", "code": "https://github.com/LeCAR-Lab/ASAP", "why": "Learns a real-world residual delta-action model to bridge the humanoid dynamics sim-to-real gap."},
    {"id": "arxiv:2405.05941", "date": "2024-05-09", "domain": "real2sim", "tier": "S", "title": "Evaluating Real-World Robot Manipulation Policies in Simulation (SIMPLER)", "url": "https://arxiv.org/abs/2405.05941", "code": "https://github.com/simpler-env/SimplerEnv", "why": "Calibrated visual and control Real2Sim evaluation strongly correlated with real-robot policy rankings."},
    {"id": "arxiv:2409.02098", "date": "2024-09-03", "domain": "real2sim", "tier": "S", "title": "SplatSim: Zero-Shot Sim2Real Transfer of RGB Manipulation Policies Using Gaussian Splatting", "url": "https://arxiv.org/abs/2409.02098", "code": "https://github.com/qureshiahmed/SplatSim", "why": "Replaces synthetic sim rendering with 3DGS photorealistic splats for zero-shot RGB policy transfer."},
    {"id": "arxiv:2506.18088", "date": "2025-06-22", "domain": "benchmark", "tier": "S", "title": "RoboTwin 2.0: A Scalable Data Generator and Benchmark with Strong Domain Randomization", "url": "https://arxiv.org/abs/2506.18088", "code": "https://github.com/RoboTwin-Platform/RoboTwin", "why": "Automated bimanual task data generation and rigorous randomized manipulation evaluation benchmark."},
]


class MemoryService:
    """Manages portable multi-domain robotics priors, explicit recall hits, and idle consolidation."""

    def __init__(self, paths: WorkspacePaths, db: Database) -> None:
        self.paths = paths
        self.db = db
        self.memory_file = self.paths.memory_dir / "MEMORY.md"
        self.pack_dir = self.paths.meta_dir / "memory_pack"
        self.domains_dir = self.pack_dir / "domains"
        self.entries_file = self.pack_dir / "entries.yaml"
        self.manifest_file = self.pack_dir / "manifest.yaml"
        self.radar_file = self.paths.meta_dir / "radar" / "papers.yaml"
        self.last_activity_ts = time.time()
        self.is_consolidating = False
        self.is_curating = False
        self.is_refreshing_radar = False
        self._sleep_steer_queue: list[str] = []
        self.last_curator_event: dict[str, Any] = {"at": "", "updated": False, "summary": "", "mounted": [], "mindmap_id": None}
        self._ensure_pack()

    async def _call_cheap_json(self, cfg: AppConfig, prompt: str, timeout: float = 45.0) -> dict[str, Any]:
        cc = cfg.consolidator
        headers = {"content-type": "application/json", **({"authorization": f"Bearer {cc.api_key}"} if cc.api_key else {})}
        endpoint = f"{cc.base_url.rstrip('/')}/chat/completions"
        async with httpx.AsyncClient(timeout=timeout, trust_env=use_proxy_for_url(endpoint)) as client:
            r = await client.post(endpoint, headers=headers, json={"model": cc.model, "temperature": 0.1, "messages": [{"role": "user", "content": prompt}]})
            r.raise_for_status()
            raw = (((r.json().get("choices") or [{}])[0]).get("message") or {}).get("content") or ""
        m = re.search(r"\{[\s\S]*\}", raw)
        return json.loads(m.group(0)) if m else {}

    def touch_activity(self) -> None:
        self.last_activity_ts = time.time()

    def _ensure_pack(self) -> None:
        self.domains_dir.mkdir(parents=True, exist_ok=True)
        if not self.entries_file.exists():
            now = utc_now()
            entries = [{**e, "created_at": now, "updated_at": now, "last_hit_at": ""} for e in STARTER_ENTRIES]
            self._save_entries(entries)
        if not self.manifest_file.exists():
            self._save_manifest({"version": 1, "last_consolidated_at": "", "last_summary": "", "changelog": []})
        if not self.memory_file.exists():
            self._sync_markdown_views(self.list_entries())

    def _load_manifest(self) -> dict[str, Any]:
        if not self.manifest_file.exists():
            return {"version": 1, "last_consolidated_at": "", "last_summary": "", "changelog": []}
        return yaml.safe_load(self.manifest_file.read_text(encoding="utf-8")) or {}

    def _save_manifest(self, manifest: dict[str, Any]) -> None:
        self.manifest_file.write_text(yaml.safe_dump(manifest, sort_keys=False, allow_unicode=True), encoding="utf-8")

    def _proj_mem_dir(self, project_id: str) -> Path:
        d = self.paths.project_dir(project_id) / "memory"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def _load_file_entries(self, path: Path, scope: str, project_id: str = "") -> list[dict[str, Any]]:
        if not path.exists(): return []
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) or []
        return [{**e, "scope": scope, "project_id": project_id} for e in raw if isinstance(e, dict)]

    def _save_project_entries(self, project_id: str, entries: list[dict[str, Any]]) -> None:
        d = self._proj_mem_dir(project_id)
        (d / "entries.yaml").write_text(yaml.safe_dump(entries, sort_keys=False, allow_unicode=True), encoding="utf-8")
        lines = [f"# Project Memory (`{project_id}`)\n"]
        for e in entries:
            if e.get("status", "active") != "deprecated":
                lines.append(f"- **[{e.get('domain', 'pitfall')}] {e['title']}**: {e.get('content', '')}" + (f" (Fix: {e['fix']})" if e.get("fix") else ""))
        (d / "MEMORY.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    def list_entries(self, domain: str | None = None, include_deprecated: bool = False, project_id: str | None = None, scope: str = "all") -> list[dict[str, Any]]:
        entries: list[dict[str, Any]] = []
        if scope in ("all", "project") and project_id:
            entries.extend(self._load_file_entries(self.paths.project_dir(project_id) / "memory" / "entries.yaml", "project", project_id))
        if scope in ("all", "global"):
            entries.extend(self._load_file_entries(self.entries_file, "global", ""))
        out = [e for e in entries if include_deprecated or e.get("status", "active") != "deprecated"]
        return [e for e in out if e.get("domain") == domain] if (domain and domain in DOMAIN_KEYS) else out

    def _save_entries(self, entries: list[dict[str, Any]]) -> None:
        self.entries_file.write_text(yaml.safe_dump(entries, sort_keys=False, allow_unicode=True), encoding="utf-8")
        self._sync_markdown_views(entries)

    def _save_mixed_hits(self, entries: list[dict[str, Any]], project_id: str | None) -> None:
        self._save_entries([e for e in entries if e.get("scope", "global") != "project"])
        if project_id:
            pe = [e for e in entries if e.get("scope") == "project" and e.get("project_id") == project_id]
            if pe: self._save_project_entries(project_id, pe)

    def _sync_markdown_views(self, entries: list[dict[str, Any]]) -> None:
        summary_lines = ["# Research Memory Pack\n"]
        for dkey, dlabel in DOMAINS:
            items = [e for e in entries if e.get("domain") == dkey and e.get("status", "active") != "deprecated"]
            lines = [f"# {dlabel} (`{dkey}`)\n"]
            for e in items:
                tr = ", ".join(e.get("triggers") or [])
                lines.append(f"## {e['title']} (`{e['id']}` · {e.get('hit_count', 0)} hits)")
                if tr: lines.append(f"- **Triggers**: {tr}")
                lines.append(f"- **Prior**: {e.get('content', '')}")
                if e.get("fix"): lines.append(f"- **Verified Fix**: {e['fix']}")
                lines.append("")
            (self.domains_dir / f"{dkey}.md").write_text("\n".join(lines), encoding="utf-8")
            if items:
                summary_lines.append(f"## {dlabel}")
                for e in items[:8]: summary_lines.append(f"- **{e['title']}**: {e.get('content', '')[:140]}")
                summary_lines.append("")
        self.memory_file.write_text("\n".join(summary_lines), encoding="utf-8")

    def read_memory(self, project_id: str | None = None) -> str:
        parts = []
        if project_id:
            pm = self.paths.project_dir(project_id) / "memory" / "MEMORY.md"
            if pm.exists(): parts.append(pm.read_text(encoding="utf-8").strip())
        if self.memory_file.exists(): parts.append(self.memory_file.read_text(encoding="utf-8").strip())
        return "\n\n".join(p for p in parts if p)

    def write_memory(self, content: str) -> str:
        self.memory_file.parent.mkdir(parents=True, exist_ok=True)
        self.memory_file.write_text(content, encoding="utf-8")
        return content

    def upsert_entry(self, payload: dict[str, Any]) -> dict[str, Any]:
        pid = str(payload.get("project_id") or "").strip()
        is_proj = payload.get("scope") == "project" and bool(pid)
        entries = self.list_entries(include_deprecated=True, project_id=pid if is_proj else None, scope="project" if is_proj else "global")
        now = utc_now()
        domain = payload.get("domain") if payload.get("domain") in DOMAIN_KEYS else "pitfall"
        title = str(payload.get("title") or "Untitled Prior").strip()
        content = str(payload.get("content") or "").strip()
        fix = str(payload.get("fix") or "").strip()
        if not is_proj:
            content, fix = ABS_PATH_RE.sub("~", content), ABS_PATH_RE.sub("~", fix)
        triggers = [str(t).strip() for t in (payload.get("triggers") or []) if str(t).strip()][:10]
        eid = payload.get("id")
        target = next((e for e in entries if (eid and e["id"] == eid) or (e["domain"] == domain and e["title"].lower() == title.lower())), None)
        if target:
            target.update({"title": title, "content": content or target.get("content", ""), "fix": fix or target.get("fix", ""), "triggers": sorted(set([*(target.get("triggers") or []), *triggers]))[:12], "status": "active", "scope": "project" if is_proj else "global", "project_id": pid if is_proj else "", "updated_at": now})
            saved = target
        else:
            saved = {"id": eid or new_id("mem"), "scope": "project" if is_proj else "global", "project_id": pid if is_proj else "", "domain": domain, "title": title, "triggers": triggers, "content": content, "fix": fix, "hit_count": 0, "feedback": 0, "status": "active", "created_at": now, "updated_at": now, "last_hit_at": ""}
            entries.insert(0, saved)
        if is_proj: self._save_project_entries(pid, entries)
        else: self._save_entries(entries)
        return saved

    def delete_entry(self, entry_id: str, project_id: str | None = None) -> bool:
        if project_id:
            pe = self.list_entries(include_deprecated=True, project_id=project_id, scope="project")
            kept_p = [e for e in pe if e["id"] != entry_id]
            if len(kept_p) < len(pe):
                self._save_project_entries(project_id, kept_p); return True
        entries = self.list_entries(include_deprecated=True, scope="global")
        kept = [e for e in entries if e["id"] != entry_id]
        if len(kept) == len(entries): return False
        self._save_entries(kept); return True

    def record_feedback(self, entry_id: str, delta: int, project_id: str | None = None) -> dict[str, Any] | None:
        for sc, pid in ([("project", project_id), ("global", None)] if project_id else [("global", None)]):
            entries = self.list_entries(include_deprecated=True, project_id=pid, scope=sc)
            for e in entries:
                if e["id"] == entry_id:
                    e["feedback"] = int(e.get("feedback", 0)) + int(delta)
                    if e["feedback"] <= -3: e["status"] = "deprecated"
                    e["updated_at"] = utc_now()
                    if sc == "project" and pid: self._save_project_entries(pid, entries)
                    else: self._save_entries(entries)
                    return e
        return None

    def recall(self, query: str, viewport: dict[str, Any] | None = None, top_k: int = 4) -> list[dict[str, Any]]:
        """High-precision Prior Hit Engine: word-boundary trigger/title match only (Global + Active Project)."""
        q_low = (query or "").strip().lower()
        if not q_low: return []
        proj_id = (viewport or {}).get("projectId") or None
        entries = self.list_entries(include_deprecated=True, project_id=proj_id)
        boosted_domains = VIEW_DOMAIN_BOOST.get((viewport or {}).get("view", ""), set())
        scored: list[tuple[float, list[str], dict[str, Any]]] = []
        for e in entries:
            if e.get("status", "active") != "active":
                continue
            matched: list[str] = []
            score, trig_hits, title_hits = 0.0, 0, 0
            for tr in e.get("triggers") or []:
                tl = tr.strip().lower()
                if len(tl) < 2 or tl in GENERIC_TERMS:
                    continue
                if _term_hit(tl, q_low):
                    score += 3.6 if (" " in tl or len(tl) >= 5) else 3.0
                    trig_hits += 1
                    matched.append(tr)
            title_toks = {w for w in re.findall(r"[a-z0-9_]{3,}|[\u4e00-\u9fff]{2,}", e.get("title", "").lower()) if w not in GENERIC_TERMS}
            for w in title_toks:
                if _term_hit(w, q_low):
                    score += 1.5
                    title_hits += 1
                    if len(matched) < 4 and w.lower() not in {m.lower() for m in matched}:
                        matched.append(w)
            min_score = 5.0 if int(e.get("feedback", 0)) <= -2 else 3.0
            if score >= min_score and (trig_hits >= 1 or title_hits >= 2):
                if e.get("domain") in boosted_domains:
                    score += 0.5
                score += math.log1p(max(0, int(e.get("hit_count", 0)))) * 0.3 + int(e.get("feedback", 0)) * 0.5
                scored.append((score, matched[:4], e))

        scored.sort(key=lambda x: x[0], reverse=True)
        hits: list[dict[str, Any]] = []
        now = utc_now()
        if scored:
            for sc, matched, e in scored[:top_k]:
                e["hit_count"] = int(e.get("hit_count", 0)) + 1
                e["last_hit_at"] = now
                hits.append({
                    "id": e["id"], "scope": e.get("scope", "global"), "domain": e["domain"], "title": e["title"],
                    "content": e["content"], "fix": e.get("fix", ""),
                    "hit_count": e["hit_count"], "feedback": e.get("feedback", 0),
                    "matched_terms": matched, "score": round(sc, 2),
                })
            self._save_mixed_hits(entries, proj_id)
        return hits

    async def route_features(
        self, cfg: AppConfig, query: str, viewport: dict[str, Any], skill_catalog: list[dict[str, Any]]
    ) -> tuple[list[dict[str, str]], list[dict[str, Any]]] | None:
        """Joint DeepSeek Feature Router: matches Skills (intents/artifacts/not_when) & Priors; returns None on fallback."""
        cc = cfg.consolidator
        if not (cc.enabled and cc.api_key and query.strip()):
            return None
        proj_id = (viewport or {}).get("projectId") or None
        entries = self.list_entries(include_deprecated=True, project_id=proj_id)
        active = [e for e in entries if e.get("status", "active") == "active"]
        prior_cards = [{"id": e["id"], "scope": e.get("scope", "global"), "domain": e["domain"], "title": e["title"], "triggers": (e.get("triggers") or [])[:6], "content": e.get("content", "")[:140]} for e in active[:24]]
        prompt = (
            f"{load_prompt('feature_router', 'Select matching skills and priors as JSON.')}\n\n"
            f"Active View: {(viewport or {}).get('view', 'chat')}\nUser Message: {query.strip()[:600]}\n\n"
            f"Skill Feature Profiles:\n{json.dumps(skill_catalog, ensure_ascii=False)}\n\n"
            f"Candidate Memory Priors:\n{json.dumps(prior_cards, ensure_ascii=False)}"
        )
        try:
            data = await self._call_cheap_json(cfg, prompt, timeout=4.0)
        except Exception:
            return None
        if not isinstance(data, dict):
            return None
        valid_skills = {s["name"] for s in skill_catalog}
        r_skills = [
            {"name": str(s.get("name")), "reason": str(s.get("reason") or "Feature match")[:80]}
            for s in (data.get("skills") or []) if isinstance(s, dict) and s.get("name") in valid_skills
        ][:2]
        by_id = {e["id"]: e for e in active}
        hits: list[dict[str, Any]] = []
        now = utc_now()
        for p in (data.get("priors") or [])[:3]:
            if isinstance(p, dict) and p.get("id") in by_id:
                e = by_id[p["id"]]
                e["hit_count"] = int(e.get("hit_count", 0)) + 1
                e["last_hit_at"] = now
                reason = str(p.get("reason") or "DeepSeek feature match")[:80]
                hits.append({
                    "id": e["id"], "scope": e.get("scope", "global"), "domain": e["domain"], "title": e["title"], "content": e["content"],
                    "fix": e.get("fix", ""), "hit_count": e["hit_count"], "feedback": e.get("feedback", 0),
                    "matched_terms": [reason], "score": 10.0,
                })
        if hits:
            self._save_mixed_hits(entries, proj_id)
        return r_skills, hits

    async def run_sleep_consolidation(self, cfg: AppConfig) -> dict[str, Any]:
        """Idle/on-demand Dream Consolidation: summarize unconsolidated chats via cheap API (e.g. DeepSeek)."""
        if self.is_consolidating:
            return {"status": "busy", "processed": 0}
        msgs = self.db.list_unconsolidated_messages(limit=160)
        if not msgs:
            return {"status": "nothing_new", "processed": 0, "added": 0}

        self.is_consolidating = True
        try:
            existing = self.list_entries()
            ops: list[dict[str, Any]] = []
            summary = ""
            cc = cfg.consolidator

            if cc.api_key or "127.0.0.1" in cc.base_url or "localhost" in cc.base_url:
                def _fmt(m: dict[str, Any]) -> str:
                    r = int(m.get("rating") or 0)
                    tag = f" [rating:{r}/5" + (f" note:{m['feedback_note']}" if m.get("feedback_note") else "") + "]" if r else ""
                    return f"[{m['role']}{tag}] {m['content'][:700]}"

                transcript = "\n".join(_fmt(m) for m in msgs[-60:])
                exist_brief = "\n".join(f"- ({e['domain']}) {e['title']}" for e in existing[:40])
                prompt = f"{load_prompt('sleep_consolidator')}\n\n## Existing Memory\n{exist_brief or '(none)'}\n\n## Unconsolidated Transcript\n{transcript}"
                parsed = await self._call_cheap_json(cfg, prompt, timeout=90.0)
                if parsed:
                    summary = str(parsed.get("summary") or "")
                    ops = list(parsed.get("operations") or [])
            else:
                # Offline structured fallback when no consolidator API key is configured yet
                for msg in msgs[-25:]:
                    rating = int(msg.get("rating") or 0)
                    if rating in (1, 2):
                        note = (msg.get("feedback_note") or "").strip()
                        if note:
                            ops.append({"domain": "profile", "title": f"Correction: {note[:36]}", "triggers": re.findall(r"[A-Za-z0-9_]{3,}|[\u4e00-\u9fff]{2,}", note)[:4] or ["preference"], "content": f"Prior reply rated {rating}/5; user requested: {note}", "fix": note})
                        continue
                    for ln in [x.strip("-*• ") for x in msg["content"].splitlines() if len(x.strip()) >= 24]:
                        low = ln.lower()
                        dom = None
                        if any(k in low for k in ("error", "fail", "pitfall", "fix", "spike", "drop")):
                            dom = "pitfall"
                        elif any(k in low for k in ("manimux", "hdf5", "lerobot", "traj", "dataset", "format")):
                            dom = "data_pipeline"
                        elif any(k in low for k in ("frame", "gripper", "urdf", "calib", "hz")):
                            dom = "hardware_robot"
                        elif any(k in low for k in ("idea", "hypothesis", "paper", "backbone", "vla")):
                            dom = "papers_ideas"
                        if dom:
                            toks = re.findall(r"[A-Za-z0-9_]{3,}", ln)[:4]
                            ops.append({"domain": dom, "title": ln[:48], "triggers": toks or [dom], "content": ln[:320], "fix": ""})
                        if len(ops) >= 4:
                            break
                summary = f"Consolidated {len(msgs)} messages with local heuristics (add a DeepSeek API key for deeper distillation)."

            saved_ids = [self.upsert_entry(op)["id"] for op in ops[:12] if op.get("title")]
            self.db.mark_messages_consolidated([m["id"] for m in msgs])
            manifest = self._load_manifest()
            now = utc_now()
            manifest["last_consolidated_at"] = now
            manifest["last_summary"] = summary or f"Consolidated {len(msgs)} messages into {len(saved_ids)} prior(s)."
            manifest["changelog"] = [{"at": now, "processed": len(msgs), "saved": len(saved_ids), "summary": manifest["last_summary"]}, *(manifest.get("changelog") or [])][:20]
            self._save_manifest(manifest)
            return {"status": "completed", "processed": len(msgs), "saved": len(saved_ids), "summary": manifest["last_summary"]}
        finally:
            self.is_consolidating = False

    def steer_sleep(self, prompt: str) -> int:
        txt = (prompt or "").strip()
        if txt:
            self._sleep_steer_queue.append(txt)
        return len(self._sleep_steer_queue)

    async def stream_sleep_consolidation(self, cfg: AppConfig, user_prompt: str = "", include_radar: bool = True, project_id: str | None = None):
        """Interactive streaming Sleep-Time Summary with live mid-flight prompt steering and global/project scoping."""
        if self.is_consolidating:
            if user_prompt.strip():
                n = self.steer_sleep(user_prompt)
                yield {"type": "steer_queued", "prompt": user_prompt.strip(), "pending": n}
            else:
                yield {"type": "error", "message": "Sleep-time summary is already running."}
            return
        self.is_consolidating = True
        self._sleep_steer_queue.clear()
        steer_history: list[str] = [user_prompt.strip()] if user_prompt.strip() else []
        try:
            yield {"type": "step", "step": "scan", "status": "running", "detail": "Scanning unconsolidated research chats..."}
            msgs = self.db.list_unconsolidated_messages(limit=160)
            sess_cnt = len({m.get("session_id") for m in msgs if m.get("session_id")})
            yield {"type": "step", "step": "scan", "status": "done", "detail": f"Found {len(msgs)} unconsolidated message(s) across {sess_cnt} chat(s)."}
            cc = cfg.consolidator
            can_llm = bool(cc.api_key or "127.0.0.1" in cc.base_url or "localhost" in cc.base_url)
            total_saved, last_summary, pass_idx = 0, "", 0
            def _fmt(m: dict[str, Any]) -> str:
                r = int(m.get("rating") or 0)
                tag = f" [rating:{r}/5" + (f" note:{m['feedback_note']}" if m.get("feedback_note") else "") + "]" if r else ""
                return f"[{m['role']}{tag}] {m['content'][:700]}"
            transcript = "\n".join(_fmt(m) for m in msgs[-60:])

            while True:
                pass_idx += 1
                if pass_idx == 1 and not msgs and not steer_history:
                    last_summary = "No new unconsolidated chats since the last summary. Type a prompt below anytime to steer or add a bedtime note."
                    yield {"type": "step", "step": "distill", "status": "done", "detail": "Nothing new to consolidate."}
                    yield {"type": "summary", "text": last_summary}
                    break
                label = "DeepSeek applying your live prompt..." if pass_idx > 1 else ("DeepSeek distilling with your guidance..." if steer_history else "DeepSeek distilling chats into durable robotics priors...")
                yield {"type": "step", "step": "distill", "status": "running", "detail": label}
                existing = self.list_entries(project_id=project_id)
                exist_brief = "\n".join(f"- [{e.get('scope','global')}/{e['domain']}] {e['title']}: {e['content'][:120]}" for e in existing[:40])
                proj_asset = self.db.get_asset(project_id) if project_id else None
                proj_ctx = f"{proj_asset['title']} (id={project_id})" if proj_asset else "General Desk (no project selected — save all as global)"
                steer_block = "\n".join(f"- {s}" for s in steer_history) or "(none)"
                if can_llm:
                    prompt = (
                        f"{load_prompt('sleep_consolidator')}\n\n{load_prompt('embodied_knowhow')}\n\n"
                        f"## Active Project\n{proj_ctx}\n\n## Existing Memory\n{exist_brief or '(none)'}\n\n## User Live Steering / Focus Instructions\n{steer_block}\n\n"
                        f"## Previous Bedtime Summary\n{last_summary or '(first pass)'}\n\n## Unconsolidated Transcript\n{transcript or '(none — focus on user steering + existing memory)'}"
                    )
                    parsed = await self._call_cheap_json(cfg, prompt, timeout=90.0)
                    last_summary = str(parsed.get("summary") or last_summary or "Consolidation pass complete.")
                    for dt in (parsed.get("delete_titles") or [])[:6]:
                        match = next((e for e in self.list_entries(project_id=project_id) if e["title"].lower() == str(dt).strip().lower()), None)
                        if match and self.delete_entry(match["id"], project_id=project_id):
                            yield {"type": "prior_deleted", "title": match["title"]}
                    for op in (parsed.get("operations") or [])[:12]:
                        if op.get("title"):
                            if op.get("scope") == "project" and project_id:
                                op = {**op, "scope": "project", "project_id": project_id}
                            else:
                                op = {**op, "scope": "global", "project_id": ""}
                            saved = self.upsert_entry(op)
                            total_saved += 1
                            yield {"type": "prior", "entry": saved}
                else:
                    last_summary = "Configure DeepSeek API key in Settings for AI sleep-time distillation."
                yield {"type": "summary", "text": last_summary}
                if msgs and pass_idx == 1:
                    self.db.mark_messages_consolidated([m["id"] for m in msgs])
                # Check if user injected any live steering prompt while DeepSeek was working
                if self._sleep_steer_queue and pass_idx < 5:
                    new_steers = list(self._sleep_steer_queue)
                    self._sleep_steer_queue.clear()
                    steer_history.extend(new_steers)
                    yield {"type": "steer_applied", "prompts": new_steers}
                    continue
                yield {"type": "step", "step": "distill", "status": "done", "detail": f"Saved/updated {total_saved} prior(s) in {pass_idx} pass(es)."}
                break

            manifest = self._load_manifest()
            now = utc_now()
            manifest["last_consolidated_at"] = now
            manifest["last_summary"] = last_summary
            manifest["changelog"] = [{"at": now, "processed": len(msgs), "saved": total_saved, "summary": last_summary}, *(manifest.get("changelog") or [])][:20]
            self._save_manifest(manifest)

            if include_radar and can_llm:
                yield {"type": "step", "step": "radar", "status": "running", "detail": "Screening latest arXiv cs.RO papers with DeepSeek..."}
                try:
                    rr = await self.refresh_radar(cfg)
                    yield {"type": "step", "step": "radar", "status": "done", "detail": rr.get("summary") or f"Checked arXiv: +{rr.get('added', 0)} kept, -{rr.get('pruned', 0)} pruned."}
                except Exception as exc:
                    yield {"type": "step", "step": "radar", "status": "done", "detail": f"Radar skipped: {exc}"}
            yield {"type": "done", "saved": total_saved, "processed": len(msgs), "summary": last_summary}
        finally:
            self.is_consolidating = False

    def pack_status(self, cfg: AppConfig, project_id: str | None = None) -> dict[str, Any]:
        unconsolidated = len(self.db.list_unconsolidated_messages(limit=500))
        return {
            "domains": [{"key": k, "label": v} for k, v in DOMAINS],
            "entries": self.list_entries(project_id=project_id),
            "project_id": project_id or "",
            "project_storage": f".robodesk/projects/{project_id}/memory/" if project_id else ".robodesk/projects/_unscoped/",
            "global_storage": ".robodesk/memory_pack/",
            "built_in_knowhow": load_prompt("embodied_knowhow"),
            "manifest": self._load_manifest(),
            "unconsolidated_count": unconsolidated,
            "idle_seconds": int(time.time() - self.last_activity_ts),
            "idle_threshold_seconds": cfg.consolidator.idle_minutes * 60,
            "is_consolidating": self.is_consolidating,
        }

    def export_pack_zip(self) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for p in sorted(self.pack_dir.rglob("*")):
                if p.is_file():
                    zf.write(p, p.relative_to(self.pack_dir).as_posix())
        return buf.getvalue()

    def import_pack_zip(self, raw_bytes: bytes) -> dict[str, Any]:
        imported = 0
        with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
            if "entries.yaml" not in zf.namelist():
                raise ValueError("Invalid memory pack: missing entries.yaml")
            incoming = yaml.safe_load(zf.read("entries.yaml").decode("utf-8")) or []
            for item in incoming:
                if isinstance(item, dict) and item.get("title"):
                    self.upsert_entry(item)
                    imported += 1
        return {"imported": imported, "total_entries": len(self.list_entries())}

    # --- Notes & Legacy Session Consolidation ---

    def sync_note_file_and_links(self, note: dict[str, Any]) -> list[str]:
        ndir = self.paths.project_dir(note.get("project_id")) / "notes"
        ndir.mkdir(parents=True, exist_ok=True)
        note_path = ndir / f"{note['id']}.md"
        tags_str = ", ".join(note.get("tags") or [])
        note_path.write_text(f"---\nid: {note['id']}\ntitle: {note['title']}\ntags: [{tags_str}]\nupdated_at: {note['updated_at']}\n---\n\n{note.get('body', '')}\n", encoding="utf-8")
        refs = sorted(set(LINK_PATTERN.findall(note.get("body", ""))))
        for target_id in refs:
            if target_id != note["id"] and self.db.get_asset(target_id):
                self.db.add_link(note["id"], target_id, relation="references")
        return refs

    def curator_status(self) -> dict[str, Any]:
        return {"is_curating": self.is_curating, **self.last_curator_event}

    async def curate_after_turn(
        self, cfg: AppConfig, project_id: str | None, user_msg: str, assistant_msg: str,
        parsed_override: dict[str, Any] | None = None, observed_paths: list[str] | None = None,
    ) -> dict[str, Any]:
        """Cheap post-turn Desk Curator (DeepSeek): auto-mounts real paths & selectively refines concise Mind Map."""
        cc = cfg.consolidator
        can_call = bool(cc.api_key or "127.0.0.1" in cc.base_url or "localhost" in cc.base_url)
        if parsed_override is None and (not cc.enabled or not can_call):
            return {"updated": False, "reason": "disabled"}
        self.is_curating = True
        try:
            assets = self.db.list_assets(project_id=project_id, limit=60) if project_id else self.db.list_assets(limit=60)
            existing_objs = [rp.resolve() for a in assets if a.get("uri") and (rp := resolve_local_uri(a.get("uri")))]
            mind_note = next((a for a in assets if a["kind"] == "note" and "auto-mindmap" in (a.get("tags") or [])), None)
            if parsed_override is not None:
                parsed = parsed_override
            else:
                mounted_list = "\n".join(f"- [{a['kind']}] {a['title']} ({a.get('uri') or ''})" for a in assets if a["kind"] in ("repo", "dataset", "paper"))
                visited_list = "\n".join(f"- {p}" for p in (observed_paths or [])[:12])
                prompt = (
                    f"{load_prompt('desk_curator')}\n\n"
                    f"## Mounted Assets\n{mounted_list or '(none)'}\n\n"
                    f"## Local Paths Visited by Tools This Turn\n{visited_list or '(none)'}\n\n"
                    f"## Existing Mind Map\n{(mind_note.get('body') if mind_note else '')[:1600] or '(none yet)'}\n\n"
                    f"## Latest Turn\n[User] {user_msg[:1500]}\n[Assistant] {assistant_msg[:2600]}"
                )
                parsed = await self._call_cheap_json(cfg, prompt, timeout=35.0)
            mounted_titles: list[str] = []
            for item in (parsed.get("auto_mount") or [])[:4]:
                kind, raw_path = str(item.get("kind") or ""), str(item.get("path") or "").strip()
                if kind not in ("repo", "dataset", "paper") or not raw_path:
                    continue
                p = Path(raw_path).expanduser()
                if not p.exists() or is_forbidden_mount_path(p):
                    continue
                rp = p.resolve()
                if any(rp == ex or ex in rp.parents for ex in existing_objs):
                    continue
                if kind in ("repo", "dataset") and not rp.is_dir():
                    continue
                title = str(item.get("title") or rp.name)[:60]
                self.db.create_asset(kind, title, uri=f"local://{rp}", project_id=project_id, summary=str(item.get("summary") or "")[:160], tags=["auto-mounted"])
                existing_objs.append(rp)
                mounted_titles.append(f"{kind}:{title}")
            mindmap_id: str | None = None
            if parsed.get("update_mindmap") is True:
                raw_md = re.sub(r"```[\s\S]*?```", "", str(parsed.get("mindmap_markdown") or "")).strip()
                kept, bullets = [], 0
                for ln in (x.rstrip() for x in raw_md.splitlines() if x.strip()):
                    if ln.lstrip().startswith(("-", "*")):
                        if bullets >= 26:
                            continue
                        bullets += 1
                    kept.append(ln)
                    if len(kept) >= 36:
                        break
                clean_md = "\n".join(kept).strip()
                if clean_md and "#" in clean_md:
                    mtitle = str(parsed.get("mindmap_title") or (mind_note["title"] if mind_note else "Project Research Map"))[:60]
                    if mind_note:
                        saved = self.db.update_asset(mind_note["id"], title=mtitle, body=clean_md, summary=clean_md.splitlines()[0].lstrip("# ")[:120]) or mind_note
                    else:
                        saved = self.db.create_asset("note", mtitle, body=clean_md, project_id=project_id, tags=["mindmap", "auto-mindmap"], summary="Auto-curated mind map")
                    self.sync_note_file_and_links(saved)
                    mindmap_id = saved["id"]
            parts = ([f"Mounted {', '.join(mounted_titles)}"] if mounted_titles else []) + (["Updated mind map"] if mindmap_id else [])
            ev = {"at": utc_now(), "updated": bool(parts), "summary": " · ".join(parts) or str(parsed.get("reason") or ""), "mounted": mounted_titles, "mindmap_id": mindmap_id}
            if ev["updated"]:
                self.last_curator_event = ev
            return ev
        except Exception as exc:
            return {"updated": False, "error": str(exc)}
        finally:
            self.is_curating = False

    # --- Daily Embodied AI Paper Radar (Lightweight, Anti-Fluff) ---

    def _load_radar(self) -> dict[str, Any]:
        if not self.radar_file.exists():
            self.radar_file.parent.mkdir(parents=True, exist_ok=True)
            data = {"last_refreshed_at": "", "last_summary": "Seeded canonical Embodied AI landmarks", "dismissed": [], "seen": [], "papers": list(SEED_RADAR_PAPERS)}
            self._save_radar(data)
            return data
        return yaml.safe_load(self.radar_file.read_text(encoding="utf-8")) or {"papers": [], "dismissed": [], "seen": []}

    def _save_radar(self, data: dict[str, Any]) -> None:
        self.radar_file.parent.mkdir(parents=True, exist_ok=True)
        self.radar_file.write_text(yaml.safe_dump(data, sort_keys=False, allow_unicode=True), encoding="utf-8")

    def list_radar(self, domain: str = "", query: str = "") -> dict[str, Any]:
        data = self._load_radar()
        papers = list(data.get("papers") or [])
        if domain and domain != "all":
            papers = [p for p in papers if p.get("domain") == domain]
        if query.strip():
            q = query.strip().lower()
            papers = [p for p in papers if q in f"{p.get('title','')} {p.get('why','')} {p.get('domain','')}".lower()]
        papers.sort(key=lambda p: p.get("date", ""), reverse=True)
        return {"last_refreshed_at": data.get("last_refreshed_at", ""), "last_summary": data.get("last_summary", ""), "is_refreshing": self.is_refreshing_radar, "items": papers}

    def dismiss_radar(self, paper_id: str) -> bool:
        data = self._load_radar()
        before = len(data.get("papers") or [])
        data["papers"] = [p for p in (data.get("papers") or []) if p.get("id") != paper_id]
        data["dismissed"] = sorted(set(data.get("dismissed") or []) | {paper_id})[-500:]
        self._save_radar(data)
        return len(data["papers"]) < before

    async def refresh_radar(self, cfg: AppConfig, max_fetch: int = 30) -> dict[str, Any]:
        """Fetch latest arXiv cs.RO papers & apply strict DeepSeek Area-Chair anti-fluff filter."""
        if self.is_refreshing_radar:
            return {"status": "busy", "added": 0, "pruned": 0}
        cc = cfg.consolidator
        if not (cc.enabled and (cc.api_key or "127.0.0.1" in cc.base_url or "localhost" in cc.base_url)):
            return {"status": "disabled", "summary": "Configure DeepSeek / low-cost API in Settings to enable auto-curation.", "added": 0, "pruned": 0}
        self.is_refreshing_radar = True
        try:
            url = f"https://export.arxiv.org/api/query?search_query=cat:cs.RO&sortBy=submittedDate&sortOrder=descending&max_results={max_fetch}"
            async with httpx.AsyncClient(timeout=20.0, trust_env=use_proxy_for_url(url), follow_redirects=True) as client:
                r = await client.get(url, headers={"User-Agent": "RoboDesk/0.1"})
                r.raise_for_status()
            ns = {"a": "http://www.w3.org/2005/Atom"}
            root = ET.fromstring(r.text)
            data = self._load_radar()
            existing = {p["id"] for p in (data.get("papers") or [])}
            skip = existing | set(data.get("dismissed") or []) | set(data.get("seen") or [])
            cands: list[dict[str, str]] = []
            for entry in root.findall("a:entry", ns):
                m_id = re.search(r"(\d{4}\.\d{4,5})", entry.findtext("a:id", "", ns) or "")
                if not m_id: continue
                pid = f"arxiv:{m_id.group(1)}"
                if pid in skip: continue
                title = re.sub(r"\s+", " ", entry.findtext("a:title", "", ns) or "").strip()
                abstract = re.sub(r"\s+", " ", entry.findtext("a:summary", "", ns) or "").strip()
                code_m = re.search(r"https?://(?:github\.com|huggingface\.co)/[^\s\)\],;\"'>]+", abstract)
                cands.append({"id": pid, "date": (entry.findtext("a:published", "", ns) or "")[:10], "title": title, "url": f"https://arxiv.org/abs/{m_id.group(1)}", "code": code_m.group(0).rstrip(".") if code_m else "", "abstract": abstract[:1400]})
            if not cands:
                data["last_refreshed_at"] = utc_now()
                data["last_summary"] = "Checked arXiv cs.RO — no unseen papers."
                self._save_radar(data)
                return {"status": "up_to_date", "checked": 0, "added": 0, "pruned": 0, "summary": data["last_summary"]}
            a_tier = [{"id": p["id"], "domain": p.get("domain"), "title": p.get("title"), "why": p.get("why", "")} for p in (data.get("papers") or []) if p.get("tier") == "A"][:25]
            taste = "\n".join(f"- [{e['domain']}] {e['title']}: {e['content']}" for e in self.list_entries() if e.get("domain") in ("papers_ideas", "profile"))[:1500]
            knowhow = load_prompt("embodied_knowhow")
            prompt = f"{load_prompt('paper_radar')}\n\n{knowhow}\n\n## Additional Workspace Notes\n{taste or '(none)'}\n\n## New arXiv cs.RO Candidates ({len(cands)})\n{json.dumps(cands, ensure_ascii=False)}\n\n## Existing A-Tier Entries (prune only if clearly weak/superseded)\n{json.dumps(a_tier, ensure_ascii=False)}"
            parsed = await self._call_cheap_json(cfg, prompt, timeout=45.0)
            by_id = {c["id"]: c for c in cands}
            added, pruned, papers = 0, 0, list(data.get("papers") or [])
            for item in (parsed.get("keep") or [])[:4]:
                cid = str(item.get("id") or "")
                if cid in by_id and cid not in existing:
                    c = by_id[cid]
                    papers.insert(0, {"id": cid, "date": c["date"], "domain": str(item.get("domain") or "vla"), "tier": "S" if item.get("tier") == "S" else "A", "title": c["title"], "url": c["url"], "code": c["code"], "why": str(item.get("why") or "")[:180]})
                    existing.add(cid); added += 1
            prune_set = set(parsed.get("prune_ids") or [])
            if prune_set:
                kept_p = [p for p in papers if p.get("tier") == "S" or p["id"] not in prune_set]
                pruned, papers = len(papers) - len(kept_p), kept_p
            data["papers"] = papers[:250]
            data["seen"] = sorted(set(data.get("seen") or []) | {c["id"] for c in cands})[-600:]
            data["last_refreshed_at"] = utc_now()
            data["last_summary"] = str(parsed.get("summary") or f"Screened {len(cands)} arXiv cs.RO papers: kept {added}, pruned {pruned}.")
            self._save_radar(data)
            return {"status": "completed", "checked": len(cands), "added": added, "pruned": pruned, "summary": data["last_summary"]}
        finally:
            self.is_refreshing_radar = False
