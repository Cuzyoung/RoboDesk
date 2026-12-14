"""Deterministic robotics evaluation comparator: Wilson 95% CI & latency percentiles."""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path


def wilson_ci(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 0.0)
    p = k / n
    denom = 1.0 + z * z / n
    center = (p + z * z / (2 * n)) / denom
    half = (z * math.sqrt((p * (1 - p) + z * z / (4 * n)) / n)) / denom
    return round(max(0.0, center - half), 4), round(min(1.0, center + half), 4)


def percentile(vals: list[float], q: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = min(len(s) - 1, max(0, int(math.ceil(q * len(s))) - 1))
    return round(float(s[idx]), 2)


def summarize(runs: list[dict]) -> list[dict]:
    out = []
    for r in runs:
        k, n = int(r.get("successes", 0)), int(r.get("trials", 0))
        lo, hi = wilson_ci(k, n)
        lat = [float(x) for x in (r.get("latencies_ms") or [])]
        out.append({
            "name": r.get("name", "run"),
            "success_rate": round(k / n, 4) if n else 0.0,
            "k_over_n": f"{k}/{n}",
            "wilson_95_ci": [lo, hi],
            "latency_ms": {"p50": percentile(lat, 0.5), "p95": percentile(lat, 0.95), "p99": percentile(lat, 0.99)} if lat else {},
        })
    return out


if __name__ == "__main__":
    data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    print(json.dumps(summarize(data if isinstance(data, list) else data.get("runs", [])), indent=2))
