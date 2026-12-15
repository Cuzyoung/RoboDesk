"""Paper service (PDF extraction + Robotics 12-dim Card) and fast Code Reader service."""

from __future__ import annotations

import ast
import json
import os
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

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", ".mypy_cache", ".pytest_cache", ".robodesk", ".trash_robodesk", "site-packages"}
VIDEO_EXTS = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"}
TEX_EXTS = {".tex", ".bib", ".sty", ".cls"}
DATA_EXTS = {".hdf5", ".h5", ".npz", ".npy", ".parquet", ".csv", ".mcap", ".bag", ".zarr"}
TEXT_EXTS = {".py", ".ts", ".tsx", ".js", ".jsx", ".cpp", ".cc", ".c", ".h", ".hpp", ".rs", ".go", ".yaml", ".yml", ".json", ".toml", ".md", ".txt", ".sh", ".urdf", ".xml", ".sdf", ".launch", ".cfg", ".ini", ".cmake", ".tex", ".bib", ".sty", ".cls", ".csv"}

def classify_file_kind(ext: str) -> str:
    e = ext.lower()
    if e in VIDEO_EXTS: return "video"
    if e == ".pdf": return "pdf"
    if e in IMAGE_EXTS: return "image"
    if e in TEX_EXTS: return "tex"
    if e in DATA_EXTS: return "data"
    if e in TEXT_EXTS: return "code"
    return "other"

def resolve_safe_subfile(root: Path, rel_path: str) -> Path:
    r = root.resolve()
    if not rel_path and r.is_file():
        return r
    target = (r / rel_path).resolve()
    if target != r and r not in target.parents:
        raise PermissionError("Path escapes asset root")
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"File not found: {rel_path}")
    return target

def list_dir_children(root: Path, rel_path: str = "") -> dict[str, Any]:
    """Return immediate subdirectories and files for a single folder (real lazy hierarchy)."""
    r = root.resolve()
    target = (r / rel_path).resolve() if rel_path else r
    if target != r and r not in target.parents:
        raise PermissionError("Path escapes asset root")
    if not target.exists():
        raise FileNotFoundError(f"Path not found: {rel_path}")
    if target.is_file():
        ext = target.suffix.lower()
        return {"path": "", "dirs": [], "files": [{"name": target.name, "path": target.name, "ext": ext, "kind": classify_file_kind(ext), "size": target.stat().st_size, "is_text": ext in TEXT_EXTS}]}
    dirs, files = [], []
    for p in sorted(target.iterdir(), key=lambda x: x.name.lower()):
        if p.name.startswith("."):
            continue
        rel = p.relative_to(r).as_posix()
        if p.is_dir():
            if p.name not in SKIP_DIRS:
                dirs.append({"name": p.name, "path": rel})
        elif p.is_file():
            try: sz = p.stat().st_size
            except OSError: continue
            ext = p.suffix.lower()
            files.append({"name": p.name, "path": rel, "ext": ext, "kind": classify_file_kind(ext), "size": sz, "is_text": ext in TEXT_EXTS})
    return {"path": target.relative_to(r).as_posix() if target != r else "", "dirs": dirs, "files": files}

def list_asset_files(root: Path, max_files: int = 800, max_per_dir: int = 80, kind: str = "", query: str = "") -> list[dict[str, Any]]:
    """Fast breadth-first pruned walk; supports on-demand kind/query filtering without starving large dirs."""
    if not root.exists():
        return []
    q_low = query.strip().lower()
    if root.is_file():
        ext = root.suffix.lower()
        k = classify_file_kind(ext)
        if (kind and k != kind) or (q_low and q_low not in root.name.lower()):
            return []
        return [{"path": root.name, "ext": ext, "kind": k, "size": root.stat().st_size, "is_text": ext in TEXT_EXTS}]
    filtering = bool(kind or q_low)
    cap_per_dir = 500 if filtering else max_per_dir
    entries: list[dict[str, Any]] = []
    queue: list[Path] = [root]
    head = 0
    while head < len(queue) and len(entries) < max_files and head < 2500:
        cur = queue[head]; head += 1
        try:
            kids = sorted(cur.iterdir(), key=lambda p: p.name.lower())
        except OSError:
            continue
        added = 0
        for p in kids:
            if p.name.startswith("."):
                continue
            if p.is_dir():
                if p.name not in SKIP_DIRS:
                    queue.append(p)
            elif p.is_file() and added < cap_per_dir:
                ext = p.suffix.lower()
                k = classify_file_kind(ext)
                rel = p.relative_to(root).as_posix()
                if (kind and k != kind) or (q_low and q_low not in rel.lower()):
                    continue
                try: sz = p.stat().st_size
                except OSError: continue
                entries.append({"path": rel, "ext": ext, "kind": k, "size": sz, "is_text": ext in TEXT_EXTS})
                added += 1
                if len(entries) >= max_files:
                    break
    order = {"video": 0, "pdf": 1, "tex": 2, "image": 3, "data": 4, "code": 5, "other": 6}
    entries.sort(key=lambda x: (order.get(x["kind"], 9), x["path"].count("/"), x["path"].lower()))
    return entries

def find_primary_pdf(root: Path, files: list[dict[str, Any]] | None = None) -> str | None:
    if root.is_file():
        return root.name if root.suffix.lower() == ".pdf" else None
    items = files if files is not None else list_asset_files(root, max_files=400)
    pdfs = [f["path"] for f in items if f["kind"] == "pdf"]
    for pref in ("main.pdf", "build/main.pdf", "paper.pdf", "manuscript.pdf"):
        if pref in pdfs:
            return pref
    top = [p for p in pdfs if "/" not in p]
    return top[0] if top else (pdfs[0] if pdfs else None)

ROBOTICS_TAGS = {
    "policy": ("policy", "actor", "vla", "diffusion", "action_head", "model"),
    "data": ("dataset", "episode", "dataloader", "replay", "hdf5", "lerobot"),
    "env": ("env", "sim", "mujoco", "isaac", "robot", "controller", "teleop"),
    "config": ("config", "cfg", "hydra", "yaml"),
    "train_eval": ("train", "eval", "rollout", "benchmark"),
}


def default_paper_card(template: str = "Paper") -> dict[str, Any]:
    return {"template": template, "authors": "", "venue_year": "", "arxiv_id": "", "fields": {k: "" for k, _ in PAPER_CARD_FIELDS}}


def extract_pdf_pages(pdf_path: Path, cache_file: Path) -> list[dict[str, Any]]:
    """Extract per-page text for single PDFs/Markdown OR LaTeX/Overleaf paper directories."""
    if not pdf_path.exists():
        return []
    target = pdf_path
    if pdf_path.is_dir():
        primary = find_primary_pdf(pdf_path)
        if primary:
            target = pdf_path / primary
        else:
            tex_files = [f["path"] for f in list_asset_files(pdf_path, max_files=200) if f["kind"] == "tex"][:8]
            return [{"page": i + 1, "text": f"% {rel}\n" + (pdf_path / rel).read_text(encoding="utf-8", errors="replace")[:8000]} for i, rel in enumerate(tex_files)]
    if cache_file.exists() and target.is_file() and cache_file.stat().st_mtime >= target.stat().st_mtime:
        return json.loads(cache_file.read_text(encoding="utf-8"))

    pages: list[dict[str, Any]] = []
    if target.is_file() and target.suffix.lower() == ".pdf":
        reader = PdfReader(str(target))
        for idx, page in enumerate(reader.pages, start=1):
            pages.append({"page": idx, "text": (page.extract_text() or "").strip()})
    elif target.is_file():
        text = target.read_text(encoding="utf-8", errors="replace")
        chunks = [c.strip() for c in text.split("\n---\n") if c.strip()] or [text]
        pages = [{"page": i + 1, "text": c} for i, c in enumerate(chunks)]

    cache_file.parent.mkdir(parents=True, exist_ok=True)
    cache_file.write_text(json.dumps(pages, ensure_ascii=False), encoding="utf-8")
    return pages


def heuristic_extract_paper_card(pages: list[dict[str, Any]], title: str = "") -> dict[str, Any]:
    """Fast local heuristic filler for the 12-dimension robotics paper card."""
    full_text = "\n".join(p["text"] for p in pages)
    sentences = re.split(r"(?<=[.!?])\s+", full_text)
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
    """Return a fast pruned sorted list of relative paths with size and robotics role tags."""
    if not repo_path.exists() or not repo_path.is_dir():
        return []
    entries: list[dict[str, Any]] = []
    for item in list_asset_files(repo_path, max_files=max_files):
        low = item["path"].lower()
        roles = [role for role, terms in ROBOTICS_TAGS.items() if any(t in low for t in terms)]
        entries.append({"path": item["path"], "ext": item["ext"], "size": item["size"], "roles": roles, "is_text": item["is_text"] or item["size"] < 120_000})
    entries.sort(key=lambda x: x["path"])
    return entries


def read_repo_file(repo_path: Path, rel_path: str, start_line: int = 1, end_line: int | None = None) -> dict[str, Any]:
    target = resolve_safe_subfile(repo_path, rel_path)
    sz, ext = target.stat().st_size, target.suffix.lower()
    kind = classify_file_kind(ext)
    is_bin = kind in ("video", "pdf", "image") or (kind == "data" and ext != ".csv") or sz > 2_000_000
    if not is_bin:
        with target.open("rb") as fh:
            is_bin = b"\x00" in fh.read(4096)
    if is_bin:
        return {"path": rel_path, "is_binary": True, "kind": kind, "size": sz, "total_lines": 0, "start_line": 1, "end_line": 0, "language": "binary", "content": ""}
    lines = target.read_text(encoding="utf-8", errors="replace").splitlines()
    total, s = len(lines), max(1, start_line)
    e = min(total, end_line or min(total, s + 499))
    return {"path": rel_path, "is_binary": False, "kind": kind, "size": sz, "total_lines": total, "start_line": s, "end_line": e, "language": ext.lstrip(".") or "text", "content": "\n".join(lines[s - 1 : e])}


def search_repo(repo_path: Path, query: str, limit: int = 60) -> list[dict[str, Any]]:
    q = query.strip()
    if not q or not repo_path.exists():
        return []
    rg = shutil.which("rg")
    if rg:
        globs = [g for d in (".venv", "venv", "node_modules", "__pycache__", ".git", ".robodesk") for g in ("--glob", f"!{d}/**", "--glob", f"!**/{d}/**")]
        proc = subprocess.run([rg, "-n", "-i", "--max-count", "5", "--no-heading", *globs, q, "."], cwd=str(repo_path), capture_output=True, text=True, timeout=8)
        results: list[dict[str, Any]] = []
        for line in proc.stdout.splitlines()[:limit]:
            parts = line.split(":", 2)
            if len(parts) == 3:
                rel = parts[0].removeprefix("./")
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
