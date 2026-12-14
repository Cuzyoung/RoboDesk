"""Deterministic research pipelines (Workflows) with structured progress reporting."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

import numpy as np

from .config import WorkspacePaths, resolve_local_uri
from .data_engine import GenericDirAdapter, _load_table_signals
from .db import Database, new_id
from .doc_code import extract_code_outline, extract_pdf_pages, heuristic_extract_paper_card
from .extensions import DataAdapterRegistry

ProgressCb = Callable[[float, str], None]


class WorkflowEngine:
    """Runs repeatable, inspectable robotics research pipelines and stores Artifacts."""

    def __init__(
        self,
        paths: WorkspacePaths,
        db: Database,
        adapters: DataAdapterRegistry,
    ) -> None:
        self.paths = paths
        self.db = db
        self.adapters = adapters

    def run(
        self,
        workflow: str,
        target_id: str,
        on_progress: ProgressCb | None = None,
    ) -> dict[str, Any]:
        run_id = new_id("wfr")

        def report(pct: float, msg: str) -> None:
            self.db.upsert_workflow_run(run_id, workflow, target_id, "running", pct, msg)
            if on_progress:
                on_progress(pct, msg)

        report(0.05, f"Starting workflow `{workflow}`")
        try:
            if workflow == "dataset_quality_audit":
                result = self._audit_dataset(target_id, report)
            elif workflow == "paper_extract_card":
                result = self._extract_paper_card(target_id, report)
            elif workflow == "repo_flow_summary":
                result = self._summarize_repo(target_id, report)
            else:
                raise ValueError(f"Unknown workflow: {workflow}")
            return self.db.upsert_workflow_run(
                run_id, workflow, target_id, "completed", 1.0, "Completed", result
            )
        except Exception as exc:
            return self.db.upsert_workflow_run(
                run_id, workflow, target_id, "failed", 1.0, str(exc), {"error": str(exc)}
            )

    def _audit_dataset(self, dataset_id: str, report: ProgressCb) -> dict[str, Any]:
        asset = self.db.get_asset(dataset_id)
        if not asset or asset["kind"] != "dataset":
            raise ValueError("Dataset not found")
        path = resolve_local_uri(asset["uri"])
        if not path or not path.exists():
            raise FileNotFoundError(f"Dataset path missing: {asset['uri']}")

        adapter = self.adapters.resolve(path)
        if not adapter:
            raise RuntimeError("No compatible DataAdapter found")

        episodes = adapter.list_episodes(path, limit=200)
        issues: list[dict[str, Any]] = []
        channel_stats: dict[str, list[float]] = {}
        checked = 0

        for idx, ep in enumerate(episodes):
            pct = 0.1 + 0.75 * ((idx + 1) / max(len(episodes), 1))
            report(pct, f"Auditing {ep['id']} ({idx + 1}/{len(episodes)})")
            sig = adapter.get_signals(path, ep["id"], max_points=4000)
            series = sig.get("series") or {}
            checked += 1

            # Deep raw check for GenericDirAdapter (timestamp jitter & frozen frames)
            if isinstance(adapter, GenericDirAdapter):
                ep_dirs = {adapter._ep_id(path, d): d for d in adapter._find_episode_dirs(path)}
                ep_dir = ep_dirs.get(ep["id"])
                if ep_dir:
                    ts, raw_channels = _load_table_signals(ep_dir)
                    if len(ts) >= 3:
                        dt = np.diff(ts)
                        med_dt = float(np.median(dt))
                        if med_dt > 0:
                            drop_idx = np.where(dt > med_dt * 2.5)[0]
                            if len(drop_idx) > 0:
                                t0 = round(float(ts[int(drop_idx[0])]), 3)
                                issues.append(
                                    {
                                        "episode_id": ep["id"],
                                        "severity": "warning",
                                        "kind": "timestamp_drop",
                                        "time_sec": t0,
                                        "detail": f"{len(drop_idx)} timestamp gap(s) > 2.5x median dt ({round(float(np.max(dt))*1000, 1)}ms max) starting at t={t0}s",
                                    }
                                )
                    for ch_name, arr in raw_channels.items():
                        if not np.all(np.isfinite(arr)):
                            issues.append(
                                {
                                    "episode_id": ep["id"],
                                    "severity": "error",
                                    "kind": "nan_or_inf",
                                    "channel": ch_name,
                                    "detail": f"Channel `{ch_name}` contains NaN/Inf values",
                                }
                            )
                        finite = arr[np.isfinite(arr)]
                        if len(finite) < 10:
                            continue
                        diffs = np.abs(np.diff(finite))
                        # Detect frozen segments (>20 consecutive near-zero steps on motion channels)
                        if any(k in ch_name.lower() for k in ("eef", "vel", "pos", "joint")):
                            zero_runs = np.where(diffs < 1e-6)[0]
                            if len(zero_runs) > max(20, int(0.18 * len(finite))):
                                issues.append(
                                    {
                                        "episode_id": ep["id"],
                                        "severity": "warning",
                                        "kind": "static_segment",
                                        "channel": ch_name,
                                        "detail": f"Channel `{ch_name}` has {len(zero_runs)} near-static steps (possible frozen sensor/teleop stall)",
                                    }
                                )
                        # Detect sudden spikes (> 5 sigma)
                        std = float(np.std(finite))
                        if std > 1e-6:
                            z = np.abs((finite - float(np.mean(finite))) / std)
                            peak_i = int(np.argmax(z))
                            if float(z[peak_i]) > 4.8:
                                t_peak = round(float(ts[peak_i]), 3) if peak_i < len(ts) else 0.0
                                issues.append(
                                    {
                                        "episode_id": ep["id"],
                                        "severity": "warning",
                                        "kind": "signal_spike",
                                        "channel": ch_name,
                                        "time_sec": t_peak,
                                        "detail": f"Channel `{ch_name}` spike {round(float(finite[peak_i]), 3)} ({round(float(z[peak_i]), 1)}σ) at t={t_peak}s",
                                    }
                                )
                        channel_stats.setdefault(ch_name, []).append(float(np.max(np.abs(finite))))
            else:
                for ch_name, payload in series.items():
                    vals = payload.get("v") or []
                    if vals:
                        channel_stats.setdefault(ch_name, []).append(max(abs(v) for v in vals))

        report(0.92, "Writing quality audit artifact")
        summary_lines = [
            f"# Quality Audit: {asset['title']}",
            f"- **Episodes audited**: {checked}",
            f"- **Issues detected**: {len(issues)}",
            "",
            "## Findings",
        ]
        if issues:
            for item in issues:
                summary_lines.append(
                    f"- `[{item['severity'].upper()}]` **{item['episode_id']}** ({item['kind']}): {item['detail']}"
                )
        else:
            summary_lines.append("- No timestamp drops, NaNs, static stalls, or extreme spikes detected.")

        body = "\n".join(summary_lines)
        artifact = self.db.create_asset(
            "artifact",
            f"Quality Audit — {asset['title']}",
            project_id=asset["project_id"],
            summary=f"{checked} episodes audited, {len(issues)} issue(s) found.",
            tags=["quality-audit", "dataset"],
            meta={
                "artifact_type": "quality_audit",
                "dataset_id": dataset_id,
                "episodes_checked": checked,
                "issue_count": len(issues),
                "issues": issues,
                "channel_peaks": {k: round(max(v), 4) for k, v in channel_stats.items()},
            },
            body=body,
        )
        self.db.add_link(artifact["id"], dataset_id, relation="audits")
        return {"artifact_id": artifact["id"], "episodes_checked": checked, "issues": issues}

    def _extract_paper_card(self, paper_id: str, report: ProgressCb) -> dict[str, Any]:
        paper = self.db.get_asset(paper_id)
        if not paper or paper["kind"] != "paper":
            raise ValueError("Paper not found")
        path = resolve_local_uri(paper["uri"])
        report(0.25, "Reading paper pages")
        pages: list[dict[str, Any]] = []
        if path and path.exists():
            cache_file = self.paths.cache_dir / "papers" / f"{paper_id}.json"
            pages = extract_pdf_pages(path, cache_file)
        elif paper.get("body"):
            pages = [{"page": 1, "text": paper["body"]}]
        report(0.65, "Extracting 12-dimension Robotics Paper Card")
        extracted = heuristic_extract_paper_card(pages, title=paper["title"])
        meta = dict(paper.get("meta") or {})
        existing_card = meta.get("card") or {}
        existing_fields = dict(existing_card.get("fields") or {})
        for k, v in extracted["fields"].items():
            if v and not existing_fields.get(k):
                existing_fields[k] = v
        merged_card = {
            "template": existing_card.get("template") or extracted["template"],
            "authors": existing_card.get("authors") or extracted["authors"],
            "venue_year": existing_card.get("venue_year") or extracted["venue_year"],
            "arxiv_id": existing_card.get("arxiv_id") or extracted["arxiv_id"],
            "fields": existing_fields,
        }
        meta["card"] = merged_card
        meta["page_count"] = len(pages)
        self.db.update_asset(
            paper_id,
            meta=meta,
            body="\n\n".join(p["text"] for p in pages)[:40000] if pages else paper["body"],
        )
        return {"paper_id": paper_id, "page_count": len(pages), "card": merged_card}

    def _summarize_repo(self, repo_id: str, report: ProgressCb) -> dict[str, Any]:
        repo = self.db.get_asset(repo_id)
        if not repo or repo["kind"] != "repo":
            raise ValueError("Repository not found")
        path = resolve_local_uri(repo["uri"])
        if not path or not path.exists():
            raise FileNotFoundError(f"Repository path missing: {repo['uri']}")
        report(0.4, "Mapping repository robotics dataflow")
        outline = extract_code_outline(path)
        lines = [
            f"# Robotics Codebase Map: {repo['title']}",
            f"- **Total indexed files**: {outline['file_count']}",
            f"- **Entrypoints**: {', '.join(outline['entrypoints']) or 'None detected'}",
            "",
        ]
        for role, files in outline["robotics_map"].items():
            lines.append(f"## {role.upper()} ({len(files)})")
            for f in files[:15]:
                lines.append(f"- `{f}`")
            lines.append("")
        artifact = self.db.create_asset(
            "artifact",
            f"Codebase Flow — {repo['title']}",
            project_id=repo["project_id"],
            summary=f"{outline['file_count']} files mapped across policy/data/env/config.",
            tags=["code-map", "repo"],
            meta={"artifact_type": "repo_map", "repo_id": repo_id, "outline": outline},
            body="\n".join(lines),
        )
        self.db.add_link(artifact["id"], repo_id, relation="maps")
        return {"artifact_id": artifact["id"], "outline": outline}
