"""Deterministic local robotics dataset directory & schema inspector."""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path


def inspect_dir(root: Path) -> dict:
    if not root.exists():
        raise SystemExit(f"Path not found: {root}")
    files = [p for p in root.rglob("*") if p.is_file() and not any(part.startswith(".") for part in p.parts)]
    ext_counts = dict(Counter(p.suffix.lower() or "(none)" for p in files).most_common(12))
    sample = [
        {"path": p.relative_to(root).as_posix(), "size_kb": round(p.stat().st_size / 1024, 1)}
        for p in sorted(files)[:20]
    ]
    return {
        "root": str(root.resolve()),
        "total_files": len(files),
        "total_mb": round(sum(p.stat().st_size for p in files) / (1024 * 1024), 2),
        "extensions": ext_counts,
        "has_dataset_card": (root / "dataset_card.yaml").is_file(),
        "sample_files": sample,
    }


if __name__ == "__main__":
    target = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.cwd()
    print(json.dumps(inspect_dir(target), indent=2))
