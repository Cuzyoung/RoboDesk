"""Paper service (PDF extraction + Robotics 12-dim Card) and fast Code Reader service."""

from __future__ import annotations

import ast
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from pypdf import PdfReader

PAPER_CARD_FIELDS = [
    ("backbone", "Backbone / Base Model"),
    ("architecture", "Architecture"),
    ("observation", "Observation Space"),
    ("action_space", "Action Space"),
    ("action_horizon", "Action Horizon / Chunking"),
    ("training_data", "Training Data"),
    ("training_recipe", "Training Recipe"),
    ("embodiment", "Robot Embodiment"),
    ("benchmark", "Simulation Benchmark"),
    ("real_world_eval", "Real-World Evaluation"),
    ("inference", "Inference & Control Loop"),
    ("limitations", "Known Limitations"),
]

SKIP_DIRS = {
    ".git",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "dist",
    "build",
    ".mypy_cache",
    ".pytest_cache",
    ".robodesk",
}

TEXT_EXTS = {
    ".py", ".ts", ".tsx", ".js", ".jsx", ".cpp", ".cc", ".c", ".h", ".hpp",
    ".rs", ".go", ".yaml", ".yml", ".json", ".toml", ".md", ".txt", ".sh",
    ".urdf", ".xml", ".sdf", ".launch", ".cfg", ".ini", ".cmake",
}

ROBOTICS_TAGS = {
    "policy": ("policy", "actor", "vla", "diffusion", "action_head", "model"),
    "data": ("dataset", "episode", "dataloader", "replay", "hdf5", "lerobot"),
    "env": ("env", "sim", "mujoco", "isaac", "robot", "controller", "teleop"),
    "config": ("config", "cfg", "hydra", "yaml"),
    "train_eval": ("train", "eval", "rollout", "benchmark"),
}


def default_paper_card(template: str = "VLA") -> dict[str, Any]:
    return {
        "template": template,
        "authors": "",
        "venue_year": "",
        "arxiv_id": "",
        "fields": {k: "" for k, _ in PAPER_CARD_FIELDS},
    }


def extract_pdf_pages(pdf_path: Path, cache_file: Path) -> list[dict[str, Any]]:
    """Extract per-page text with local JSON cache for instant paper lookup."""
    if cache_file.exists() and pdf_path.exists():
        if cache_file.stat().st_mtime >= pdf_path.stat().st_mtime:
            return json.loads(cache_file.read_text(encoding="utf-8"))

    pages: list[dict[str, Any]] = []
    if pdf_path.exists() and pdf_path.suffix.lower() == ".pdf":
        reader = PdfReader(str(pdf_path))
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            pages.append({"page": idx, "text": text})
    elif pdf_path.exists():
        text = pdf_path.read_text(encoding="utf-8", errors="replace")
        chunks = [c.strip() for c in text.split("\n---\n") if c.strip()] or [text]
        pages = [{"page": i + 1, "text": c} for i, c in enumerate(chunks)]

    cache_file.parent.mkdir(parents=True, exist_ok=True)
    cache_file.write_text(json.dumps(pages, ensure_ascii=False), encoding="utf-8")
    return pages


def heuristic_extract_paper_card(pages: list[dict[str, Any]], title: str = "") -> dict[str, Any]:
    """Fast local heuristic filler for the 12-dimension robotics paper card."""
    full_text = "\n".join(p["text"] for p in pages)
    sentences = re.split(r"(?<=[.!?。！？])\s+", full_text)
    card = default_paper_card()

    keywords = {
        "backbone": ("vlm", "siglip", "paligemma", "dino", "resnet", "vit", "qwen", "llama", "backbone"),
        "architecture": ("diffusion", "flow matching", "transformer", "chunking", "autoregressive", "architecture"),
        "observation": ("rgb", "wrist camera", "point cloud", "depth", "proprioception", "observation"),
        "action_space": ("end-effector", "eef", "joint", "delta", "6-dof", "7-dof", "gripper", "action space"),
        "action_horizon": ("horizon", "chunk", "steps", "k =", "future actions"),
        "training_data": ("episodes", "demonstrations", "oxe", "open x", "teleop", "dataset"),
        "training_recipe": ("lora", "fine-tun", "pretrain", "batch size", "adamw", "learning rate"),
        "embodiment": ("aloha", "franka", "ur5", "widowx", "bimanual", "humanoid", "dual-arm", "embodiment"),
        "benchmark": ("libero", "simpler", "calvin", "robodojo", "robotwin", "rlbench", "benchmark"),
        "real_world_eval": ("real-world", "real robot", "success rate", "trials", "zero-shot"),
        "inference": ("hz", "latency", "ms", "real-time", "control loop", "inference"),
        "limitations": ("limitation", "failure", "struggle", "future work", "slip", "occlusion"),
    }

    for field_key, kws in keywords.items():
        matches = []
        for s in sentences:
            low = s.lower()
            if any(k in low for k in kws) and 20 <= len(s) <= 320:
                matches.append(s.strip().replace("\n", " "))
            if len(matches) >= 2:
                break
        card["fields"][field_key] = " ".join(matches)[:360]

    arxiv_match = re.search(r"arXiv:\s*([0-9]{4}\.[0-9]{4,5})", full_text, re.I)
    if arxiv_match:
        card["arxiv_id"] = arxiv_match.group(1)
    if title and not card["fields"]["architecture"]:
        card["fields"]["architecture"] = f"Extracted from {title}"
    return card


# --- Fast Local Code Reader Service ---


def build_repo_tree(repo_path: Path, max_files: int = 800) -> list[dict[str, Any]]:
    """Return a flat sorted list of relative paths with size and robotics role tags."""
    if not repo_path.exists() or not repo_path.is_dir():
        return []
    entries: list[dict[str, Any]] = []
    for p in sorted(repo_path.rglob("*")):
        if len(entries) >= max_files:
            break
        rel = p.relative_to(repo_path)
        if any(part in SKIP_DIRS or part.startswith(".") for part in rel.parts):
            continue
        if not p.is_file():
            continue
        low = rel.as_posix().lower()
        roles = [
            role
            for role, terms in ROBOTICS_TAGS.items()
            if any(t in low for t in terms)
        ]
        entries.append(
            {
                "path": rel.as_posix(),
                "ext": p.suffix.lower(),
                "size": p.stat().st_size,
                "roles": roles,
                "is_text": p.suffix.lower() in TEXT_EXTS or p.stat().st_size < 120_000,
            }
        )
    return entries


def read_repo_file(
    repo_path: Path, rel_path: str, start_line: int = 1, end_line: int | None = None
) -> dict[str, Any]:
    target = (repo_path / rel_path).resolve()
    root = repo_path.resolve()
    if root not in target.parents and target != root:
        raise PermissionError("Path escapes repository root")
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"File not found: {rel_path}")
    raw = target.read_text(encoding="utf-8", errors="replace")
    lines = raw.splitlines()
    total = len(lines)
    s = max(1, start_line)
    e = min(total, end_line or min(total, s + 499))
    snippet = "\n".join(lines[s - 1 : e])
    return {
        "path": rel_path,
        "total_lines": total,
        "start_line": s,
        "end_line": e,
        "language": target.suffix.lstrip(".") or "text",
        "content": snippet,
    }


def search_repo(repo_path: Path, query: str, limit: int = 60) -> list[dict[str, Any]]:
    q = query.strip()
    if not q or not repo_path.exists():
        return []
    rg = shutil.which("rg")
    if rg:
        proc = subprocess.run(
            [rg, "-n", "-i", "--max-count", "5", "--no-heading", q, str(repo_path)],
            capture_output=True,
            text=True,
            timeout=8,
        )
        results: list[dict[str, Any]] = []
        for line in proc.stdout.splitlines()[:limit]:
            parts = line.split(":", 2)
            if len(parts) == 3:
                rel = Path(parts[0]).resolve().relative_to(repo_path.resolve()).as_posix()
                results.append({"path": rel, "line": int(parts[1]), "text": parts[2].strip()[:220]})
        return results

    pattern = re.compile(re.escape(q), re.IGNORECASE)
    matches: list[dict[str, Any]] = []
    for item in build_repo_tree(repo_path, max_files=400):
        if not item["is_text"]:
            continue
        fp = repo_path / item["path"]
        try:
            for idx, line in enumerate(fp.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                if pattern.search(line):
                    matches.append({"path": item["path"], "line": idx, "text": line.strip()[:220]})
                    if len(matches) >= limit:
                        return matches
        except OSError:
            continue
    return matches


def extract_code_outline(repo_path: Path, rel_path: str | None = None) -> dict[str, Any]:
    """AST outline for Python files + robotics dataflow map across a repo."""
    if rel_path:
        target = (repo_path / rel_path).resolve()
        if target.suffix == ".py" and target.exists():
            try:
                tree = ast.parse(target.read_text(encoding="utf-8", errors="replace"))
            except SyntaxError:
                return {"path": rel_path, "symbols": [], "imports": []}
            symbols = []
            imports = []
            for node in tree.body:
                if isinstance(node, ast.ClassDef):
                    methods = [n.name for n in node.body if isinstance(n, ast.FunctionDef)][:12]
                    symbols.append({"kind": "class", "name": node.name, "line": node.lineno, "methods": methods})
                elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    symbols.append({"kind": "function", "name": node.name, "line": node.lineno})
                elif isinstance(node, ast.Import):
                    imports.extend(a.name for a in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imports.append(node.module)
            return {"path": rel_path, "symbols": symbols, "imports": sorted(set(imports))[:30]}
        return {"path": rel_path, "symbols": [], "imports": []}

    files = build_repo_tree(repo_path, max_files=500)
    by_role: dict[str, list[str]] = {k: [] for k in ROBOTICS_TAGS}
    for f in files:
        for role in f["roles"]:
            by_role[role].append(f["path"])
    return {
        "file_count": len(files),
        "robotics_map": by_role,
        "entrypoints": [
            f["path"]
            for f in files
            if Path(f["path"]).name in ("main.py", "train.py", "eval.py", "run.py", "app.py")
        ],
    }
