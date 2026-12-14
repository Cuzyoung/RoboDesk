"""Workspace initialization, asset registration, and realistic robotics demo seeder."""

from __future__ import annotations

import csv
import json
import math
from pathlib import Path
from typing import Any

import yaml

from .config import WorkspacePaths, to_local_uri
from .data_engine import load_dataset_card
from .db import Database
from .doc_code import default_paper_card, extract_code_outline, extract_pdf_pages
from .extensions import DataAdapterRegistry
from .memory import MemoryService


def _make_camera_svg(title: str, subtitle: str, accent: str, gripper_closed: bool) -> str:
    jaw = 12 if gripper_closed else 30
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270">'
        f'<rect width="480" height="270" fill="#0d1117"/>'
        f'<g stroke="#1f2937" stroke-width="1">'
        f'<line x1="0" y1="185" x2="480" y2="185"/>'
        f'<line x1="120" y1="185" x2="40" y2="270"/>'
        f'<line x1="240" y1="185" x2="240" y2="270"/>'
        f'<line x1="360" y1="185" x2="440" y2="270"/>'
        f"</g>"
        f'<rect x="208" y="164" width="64" height="36" rx="4" fill="#1e293b" stroke="#475569"/>'
        f'<rect x="232" y="138" width="16" height="36" rx="3" fill="{accent}"/>'
        f'<line x1="240" y1="44" x2="240" y2="112" stroke="#94a3b8" stroke-width="10" stroke-linecap="round"/>'
        f'<rect x="{240 - jaw - 8}" y="110" width="8" height="28" rx="2" fill="#e2e8f0"/>'
        f'<rect x="{240 + jaw}" y="110" width="8" height="28" rx="2" fill="#e2e8f0"/>'
        f'<text x="16" y="26" fill="#e2e8f0" font-family="monospace" font-size="13">{title}</text>'
        f'<text x="16" y="44" fill="#94a3b8" font-family="monospace" font-size="11">{subtitle}</text>'
        f"</svg>"
    )


class WorkspaceManager:
    """High-level coordinator for registering local assets and seeding a starter robotics demo."""

    def __init__(
        self,
        paths: WorkspacePaths,
        db: Database,
        adapters: DataAdapterRegistry,
        memory: MemoryService,
    ) -> None:
        self.paths = paths
        self.db = db
        self.adapters = adapters
        self.memory = memory

    def register_dataset(
        self, path_str: str, title: str | None = None, project_id: str | None = None
    ) -> dict[str, Any]:
        path = Path(path_str).expanduser().resolve()
        if not path.exists():
            raise FileNotFoundError(f"Dataset path not found: {path}")
        adapter = self.adapters.resolve(path)
        info = adapter.inspect(path) if adapter else {"adapter": "unrecognized", "episode_count": 0}
        asset = self.db.create_asset(
            "dataset",
            title or path.name,
            project_id=project_id,
            uri=to_local_uri(path),
            summary=f"{info.get('episode_count', 0)} episodes · {info.get('adapter', 'dir')} · {info.get('estimated_fps', 0)} Hz",
            tags=[info.get("adapter", "dataset"), "robotics"],
            meta={"inspect": info},
        )
        card = load_dataset_card(self.paths.cards_dir, asset["id"], path)
        asset = self.db.update_asset(asset["id"], meta={"inspect": info, "card": card}) or asset
        return asset

    def register_paper(
        self,
        title: str,
        path_str: str | None = None,
        project_id: str | None = None,
        summary: str = "",
        card: dict[str, Any] | None = None,
        body: str = "",
    ) -> dict[str, Any]:
        uri = None
        pages: list[dict[str, Any]] = []
        if path_str:
            p = Path(path_str).expanduser().resolve()
            if not p.exists():
                raise FileNotFoundError(f"Paper file not found: {p}")
            uri = to_local_uri(p)
        asset = self.db.create_asset(
            "paper",
            title,
            project_id=project_id,
            uri=uri,
            summary=summary,
            tags=["paper", "robotics"],
            meta={"card": card or default_paper_card(), "page_count": 0},
            body=body,
        )
        if path_str:
            p = Path(path_str).expanduser().resolve()
            cache = self.paths.cache_dir / "papers" / f"{asset['id']}.json"
            pages = extract_pdf_pages(p, cache)
            full_text = "\n\n".join(pg["text"] for pg in pages)[:40000]
            meta = dict(asset["meta"])
            meta["page_count"] = len(pages)
            asset = self.db.update_asset(asset["id"], meta=meta, body=full_text or body) or asset
        return asset

    def register_repo(
        self, path_str: str, title: str | None = None, project_id: str | None = None
    ) -> dict[str, Any]:
        path = Path(path_str).expanduser().resolve()
        if not path.exists() or not path.is_dir():
            raise FileNotFoundError(f"Repo directory not found: {path}")
        outline = extract_code_outline(path)
        return self.db.create_asset(
            "repo",
            title or path.name,
            project_id=project_id,
            uri=to_local_uri(path),
            summary=f"{outline['file_count']} files · entrypoints: {', '.join(outline['entrypoints'][:3]) or 'n/a'}",
            tags=["repo", "code"],
            meta={"outline": outline},
        )

    def seed_demo_if_empty(self) -> bool:
        """Create a tiny realistic robotics demo workspace when DB has zero assets."""
        if self.db.list_assets(limit=1):
            return False

        demo_root = self.paths.demo_dir
        ds_dir = demo_root / "aloha_peg_insertion_demo"
        ep_root = ds_dir / "episodes"
        ep_root.mkdir(parents=True, exist_ok=True)

        # 1. Synthetic 100Hz dual-arm peg insertion dataset (6 episodes, 2 intentional edge cases)
        card = {
            "embodiment": "ALOHA Bimanual 6-DoF + Parallel Gripper",
            "control_frequency_hz": 100,
            "action_space": "Absolute EEF Pose (xyz + 6D rot) + Continuous Gripper Width [0, 1]",
            "coordinate_frame": "robot_base_link (ROS REP-103)",
            "gripper_semantics": "0.0 = fully closed, 1.0 = fully open (85mm)",
            "cameras": ["cam_high", "cam_wrist_right"],
            "notes": "Demo teleop batch containing 4 clean successes, 1 velocity-spike slip failure, and 1 brief timestamp drop + frozen segment.",
        }
        (ds_dir / "dataset_card.yaml").write_text(
            yaml.safe_dump(card, sort_keys=False, allow_unicode=True), encoding="utf-8"
        )

        ep_specs = [
            ("ep_000", True, "Clean peg grasp and smooth insertion", False, False),
            ("ep_001", True, "Slightly slower approach, clean contact", False, False),
            ("ep_002", False, "Slip during gripper closure — high EEF velocity spike at t=2.8s", True, False),
            ("ep_003", True, "Nominal insertion with stable contact force", False, False),
            ("ep_004", False, "Teleop stall + dropped timestamps around t=3.4s", False, True),
            ("ep_005", True, "Clean recovery after slight lateral misalignment", False, False),
        ]
        for idx, (ep_id, ok, note, has_spike, has_drop) in enumerate(ep_specs):
            ed = ep_root / ep_id
            ed.mkdir(parents=True, exist_ok=True)
            (ed / "meta.json").write_text(
                json.dumps(
                    {"label": ep_id, "task": "peg_in_hole_insertion", "success": ok, "notes": note},
                    indent=2,
                ),
                encoding="utf-8",
            )
            with (ed / "signals.csv").open("w", encoding="utf-8", newline="") as f:
                w = csv.writer(f)
                w.writerow(["timestamp", "eef_x", "eef_y", "eef_z", "eef_vel", "gripper", "force_z"])
                t = 0.0
                for step in range(500):
                    dt = 0.01
                    if has_drop and step in (340, 341):
                        dt = 0.085  # intentional timestamp drop
                    t += dt
                    phase = step / 500.0
                    if has_drop and 320 <= step <= 440:
                        eef_x, eef_y, eef_z, vel = 0.42, -0.05, 0.14, 0.0
                    else:
                        eef_x = 0.25 + 0.22 * math.sin(phase * math.pi * 0.85) + 0.01 * idx
                        eef_y = -0.08 + 0.08 * math.cos(phase * math.pi + idx * 0.2)
                        eef_z = 0.28 - 0.16 * (1 / (1 + math.exp(-10 * (phase - 0.45))))
                        vel = abs(0.18 * math.sin(phase * math.pi * 2.0)) + 0.02 * math.sin(step * 0.2)
                    gripper = 1.0 if phase < 0.35 else max(0.08, 1.0 - (phase - 0.35) * 4.5)
                    force_z = -0.4 - (5.2 if phase > 0.65 else 0.3) * math.sin(phase * math.pi)
                    if has_spike and 276 <= step <= 284:
                        vel = 1.65  # intentional 6-sigma spike
                        force_z = -18.4
                    w.writerow(
                        [
                            round(t, 4),
                            round(eef_x, 4),
                            round(eef_y, 4),
                            round(eef_z, 4),
                            round(vel, 4),
                            round(gripper, 4),
                            round(force_z, 4),
                        ]
                    )
            accent = "#22c55e" if ok else "#f97316"
            (ed / "cam_high.svg").write_text(
                _make_camera_svg(f"{ep_id} · cam_high", note[:48], accent, gripper_closed=ok),
                encoding="utf-8",
            )
            (ed / "cam_wrist_right.svg").write_text(
                _make_camera_svg(f"{ep_id} · cam_wrist_right", "100Hz wrist view", "#38bdf8", gripper_closed=True),
                encoding="utf-8",
            )

        # 2. Sample miniature robotics policy repository for Code Reader
        repo_dir = demo_root / "mini_vla_policy"
        (repo_dir / "configs").mkdir(parents=True, exist_ok=True)
        (repo_dir / "src").mkdir(parents=True, exist_ok=True)
        (repo_dir / "configs" / "aloha_peg.yaml").write_text(
            "robot: aloha_bimanual\ncontrol_hz: 100\naction_chunk_size: 25\n"
            "action_space: abs_eef_6d_gripper\nvision_backbone: siglip_so400m\n",
            encoding="utf-8",
        )
        (repo_dir / "src" / "policy_action_head.py").write_text(
            '"""Flow-matching Action Chunking Policy Head for bimanual manipulation."""\n\n'
            "from dataclasses import dataclass\n\n"
            "@dataclass\n"
            "class PolicyConfig:\n"
            "    obs_horizon: int = 2\n"
            "    action_chunk_size: int = 25\n"
            "    action_dim: int = 10  # xyz(3) + rot6d(6) + gripper(1)\n"
            "    control_hz: int = 100\n\n"
            "class ChunkedVLAPolicy:\n"
            "    def __init__(self, cfg: PolicyConfig):\n"
            "        self.cfg = cfg\n\n"
            "    def encode_observations(self, rgb_high, rgb_wrist, proprio):\n"
            "        \"\"\"Fuse dual-camera visual tokens with robot proprioception.\"\"\"\n"
            "        return {'visual': (rgb_high, rgb_wrist), 'state': proprio}\n\n"
            "    def predict_action_chunk(self, obs_tokens):\n"
            "        \"\"\"Integrate flow vector field over 10 Euler steps to output [H, action_dim].\"\"\"\n"
            "        return [[0.0] * self.cfg.action_dim for _ in range(self.cfg.action_chunk_size)]\n",
            encoding="utf-8",
        )
        (repo_dir / "src" / "eval_rollout.py").write_text(
            '"""Closed-loop evaluation harness bridging policy chunks to robot controller."""\n\n'
            "from src.policy_action_head import ChunkedVLAPolicy, PolicyConfig\n\n"
            "def run_eval_episode(env, policy: ChunkedVLAPolicy, exec_steps: int = 8):\n"
            "    obs = env.reset()\n"
            "    trajectory = []\n"
            "    for step in range(0, 500, exec_steps):\n"
            "        chunk = policy.predict_action_chunk(policy.encode_observations(**obs))\n"
            "        for act in chunk[:exec_steps]:\n"
            "            obs, reward, done, info = env.step(act)\n"
            "            trajectory.append({'step': step, 'action': act, 'force_z': info.get('force_z', 0.0)})\n"
            "            if done:\n"
            "                return trajectory\n"
            "    return trajectory\n",
            encoding="utf-8",
        )

        # 3. Sample paper markdown notes (searchable & structured)
        paper_md = demo_root / "pi0_flow_vla_notes.md"
        paper_md.write_text(
            "# Vision-Language-Action Flow Matching for Dexterous Manipulation\n\n"
            "arXiv:2410.24164\n\n"
            "We combine a pretrained Vision-Language Model backbone (PaliGemma / SigLIP) with a continuous "
            "flow matching action expert to generate high-frequency 50Hz-100Hz action chunks.\n\n"
            "---\n\n"
            "## Experimental Setup & Limitations\n\n"
            "Evaluated across bimanual ALOHA, UR5, and Franka embodiments on folding, bussing, and peg insertion. "
            "Known limitations include sensitivity to gripper closure velocity spikes during contact-rich insertion "
            "and latency drift when observation pipelines exceed 40ms.\n",
            encoding="utf-8",
        )

        # Register unified assets & link them
        project = self.db.create_asset(
            "project",
            "Bimanual Peg-in-Hole VLA Study",
            summary="Investigating contact-rich failure modes, chunk continuity, and real-world slip mitigation.",
            tags=["VLA", "Manipulation", "ALOHA"],
        )
        ds = self.register_dataset(str(ds_dir), title="ALOHA Peg Insertion (Demo 100Hz)", project_id=project["id"])
        repo = self.register_repo(str(repo_dir), title="mini_vla_policy", project_id=project["id"])

        p_card = default_paper_card("VLA")
        p_card["authors"] = "Embodied AI Lab (Demo Entry)"
        p_card["venue_year"] = "arXiv 2024"
        p_card["arxiv_id"] = "2410.24164"
        p_card["fields"].update(
            {
                "backbone": "PaliGemma VLM + SigLIP visual encoder",
                "architecture": "Pretrained VLM + continuous Flow Matching Action Expert",
                "observation": "Dual RGB (overhead + wrist) + robot proprioception",
                "action_space": "Continuous joint / EEF pose + continuous gripper width",
                "action_horizon": "Action chunking horizon H=25~50 steps",
                "embodiment": "ALOHA bimanual, UR5, Franka",
                "real_world_eval": "Contact-rich manipulation tasks at 50-100Hz",
                "limitations": "Sensitive to gripper closure velocity spikes & observation latency >40ms",
            }
        )
        paper = self.register_paper(
            "Flow-Matching VLA for Contact-Rich Manipulation (Demo)",
            path_str=str(paper_md),
            project_id=project["id"],
            summary="VLM backbone + continuous flow matching action expert for high-frequency bimanual control.",
            card=p_card,
        )
        note = self.db.create_asset(
            "note",
            "Hypothesis: Filter gripper-closure velocity spikes before training",
            project_id=project["id"],
            summary="Compare ep_002 slip failure against clean trajectories and test force-gated chunk replanning.",
            tags=["hypothesis", "failure-analysis"],
            body=(
                f"## Research Hypothesis\n\n"
                f"In @{ds['id']}, failed episode `ep_002` exhibits a sharp EEF velocity & Z-force spike "
                f"right after gripper closure (around `t=2.8s`), matching the contact-rich limitation noted in @{paper['id']}.\n\n"
                f"### Next Experiment\n"
                f"1. Run `dataset_quality_audit` on @{ds['id']} to isolate all spike & timestamp-drop windows.\n"
                f"2. Inspect `exec_steps` in @{repo['id']} (`src/eval_rollout.py`) and test reducing open-loop chunk execution from 8 to 4 steps near contact.\n"
            ),
        )
        self.memory.sync_note_file_and_links(note)
        self.db.add_link(repo["id"], ds["id"], relation="trains_on")
        self.db.add_link(repo["id"], paper["id"], relation="implements")
        self.db.create_session("Peg-in-Hole Research Session", project_id=project["id"])
        return True
