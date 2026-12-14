"""Embodied data engine: DataAdapter implementations, LTTB downsampling, and Range streaming."""

from __future__ import annotations

import csv
import json
import mimetypes
from pathlib import Path
from typing import Any

import numpy as np
import yaml
from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse

from .extensions import DataAdapterRegistry

MEDIA_EXTS = {".mp4", ".webm", ".mov", ".png", ".jpg", ".jpeg", ".svg"}
SIGNAL_FILES = ("signals.csv", "trajectory.csv", "signals.json", "signals.npz")


def lttb_downsample(
    ts: np.ndarray, ys: np.ndarray, threshold: int
) -> tuple[list[float], list[float]]:
    """Largest-Triangle-Three-Buckets downsampling preserving peaks and anomalies."""
    n = len(ts)
    if threshold <= 2 or n <= threshold:
        return [round(float(x), 5) for x in ts], [round(float(y), 5) for y in ys]

    sampled_x = np.empty(threshold, dtype=np.float64)
    sampled_y = np.empty(threshold, dtype=np.float64)
    sampled_x[0], sampled_y[0] = ts[0], ys[0]
    sampled_x[-1], sampled_y[-1] = ts[-1], ys[-1]

    bucket_size = (n - 2) / (threshold - 2)
    a = 0
    for i in range(threshold - 2):
        avg_start = int(np.floor((i + 1) * bucket_size)) + 1
        avg_end = min(int(np.floor((i + 2) * bucket_size)) + 1, n)
        avg_x = float(np.mean(ts[avg_start:avg_end])) if avg_end > avg_start else float(ts[-1])
        avg_y = float(np.mean(ys[avg_start:avg_end])) if avg_end > avg_start else float(ys[-1])

        range_offs = int(np.floor(i * bucket_size)) + 1
        range_to = min(int(np.floor((i + 1) * bucket_size)) + 1, n - 1)
        ax, ay = float(ts[a]), float(ys[a])
        xs_b = ts[range_offs:range_to]
        ys_b = ys[range_offs:range_to]
        if len(xs_b) == 0:
            sampled_x[i + 1], sampled_y[i + 1] = ax, ay
            continue
        areas = np.abs((ax - avg_x) * (ys_b - ay) - (ax - xs_b) * (avg_y - ay))
        local_idx = int(np.argmax(areas))
        best_idx = range_offs + local_idx
        sampled_x[i + 1], sampled_y[i + 1] = ts[best_idx], ys[best_idx]
        a = best_idx

    return [round(float(x), 5) for x in sampled_x], [round(float(y), 5) for y in sampled_y]


def _load_table_signals(ep_dir: Path) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Load timestamp + numeric channel arrays from CSV, JSON, or NPZ."""
    for name in SIGNAL_FILES:
        fp = ep_dir / name
        if not fp.exists():
            continue
        if fp.suffix == ".csv":
            with fp.open("r", encoding="utf-8", newline="") as f:
                rows = list(csv.DictReader(f))
            if not rows:
                return np.array([]), {}
            cols = list(rows[0].keys())
            t_col = next((c for c in cols if c.lower() in ("t", "time", "timestamp", "ts")), None)
            channels: dict[str, np.ndarray] = {}
            for col in cols:
                if col == t_col:
                    continue
                vals = []
                numeric = True
                for r in rows:
                    try:
                        vals.append(float(r[col]))
                    except (TypeError, ValueError):
                        numeric = False
                        break
                if numeric:
                    channels[col] = np.asarray(vals, dtype=np.float64)
            ts = (
                np.asarray([float(r[t_col]) for r in rows], dtype=np.float64)
                if t_col
                else np.arange(len(rows), dtype=np.float64)
            )
            return ts, channels
        if fp.suffix == ".json":
            data = json.loads(fp.read_text(encoding="utf-8"))
            ts = np.asarray(data.get("timestamp") or data.get("t") or [], dtype=np.float64)
            channels = {
                k: np.asarray(v, dtype=np.float64)
                for k, v in (data.get("channels") or data).items()
                if k not in ("timestamp", "t") and isinstance(v, list)
            }
            if len(ts) == 0 and channels:
                first = next(iter(channels.values()))
                ts = np.arange(len(first), dtype=np.float64)
            return ts, channels
        if fp.suffix == ".npz":
            npz = np.load(fp)
            ts = (
                np.asarray(npz["timestamp"], dtype=np.float64)
                if "timestamp" in npz
                else np.array([])
            )
            channels = {
                k: np.asarray(npz[k], dtype=np.float64).reshape(-1)
                for k in npz.files
                if k != "timestamp" and npz[k].ndim == 1
            }
            if len(ts) == 0 and channels:
                ts = np.arange(len(next(iter(channels.values()))), dtype=np.float64)
            return ts, channels
    return np.array([]), {}


class GenericDirAdapter:
    """Built-in adapter for local directories of episode folders (CSV/JSON/NPZ + media)."""

    name = "generic_dir"
    priority = 50

    def _find_episode_dirs(self, path: Path) -> list[Path]:
        if not path.is_dir():
            return []
        ep_root = path / "episodes" if (path / "episodes").is_dir() else path
        dirs = [
            d
            for d in sorted(ep_root.iterdir())
            if d.is_dir()
            and not d.name.startswith(".")
            and (
                any((d / s).exists() for s in SIGNAL_FILES)
                or any(p.suffix.lower() in MEDIA_EXTS for p in d.iterdir() if p.is_file())
            )
        ]
        if dirs:
            return dirs
        if any((path / s).exists() for s in SIGNAL_FILES):
            return [path]
        return []

    def probe(self, path: Path) -> float:
        if not path.exists():
            return 0.0
        if path.is_dir():
            if (path / "dataset_card.yaml").exists():
                return 0.9
            if self._find_episode_dirs(path):
                return 0.7
            return 0.2
        return 0.0

    def _episode_summary(self, ep_dir: Path) -> dict[str, Any]:
        meta_file = ep_dir / "meta.json"
        meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.exists() else {}
        ts, channels = _load_table_signals(ep_dir)
        cameras = sorted(
            p.stem for p in ep_dir.iterdir() if p.is_file() and p.suffix.lower() in MEDIA_EXTS
        )
        duration = float(ts[-1] - ts[0]) if len(ts) >= 2 else 0.0
        fps = round(float((len(ts) - 1) / duration), 1) if duration > 0 else 0.0
        return {
            "id": ep_dir.name,
            "label": meta.get("label") or ep_dir.name,
            "task": meta.get("task") or "",
            "success": meta.get("success"),
            "notes": meta.get("notes") or "",
            "num_steps": int(len(ts)),
            "duration_sec": round(duration, 3),
            "fps": fps,
            "channels": sorted(channels.keys()),
            "cameras": cameras,
        }

    def inspect(self, path: Path) -> dict[str, Any]:
        eps = self._find_episode_dirs(path)
        sample = [self._episode_summary(e) for e in eps[:20]]
        all_channels = sorted({c for e in sample for c in e["channels"]})
        all_cameras = sorted({c for e in sample for c in e["cameras"]})
        total_dur = round(sum(e["duration_sec"] for e in sample), 2)
        fps = sample[0]["fps"] if sample else 0.0
        card_file = path / "dataset_card.yaml"
        card = yaml.safe_load(card_file.read_text(encoding="utf-8")) if card_file.exists() else {}
        return {
            "adapter": self.name,
            "episode_count": len(eps),
            "sample_duration_sec": total_dur,
            "estimated_fps": fps,
            "channels": all_channels,
            "cameras": all_cameras,
            "card": card or {},
        }

    def list_episodes(
        self, path: Path, limit: int = 200, offset: int = 0
    ) -> list[dict[str, Any]]:
        eps = self._find_episode_dirs(path)[offset : offset + limit]
        return [self._episode_summary(e) for e in eps]

    def get_signals(
        self,
        path: Path,
        episode_id: str,
        keys: list[str] | None = None,
        t_start: float | None = None,
        t_end: float | None = None,
        max_points: int = 1200,
    ) -> dict[str, Any]:
        ep_map = {e.name: e for e in self._find_episode_dirs(path)}
        ep_dir = ep_map.get(episode_id)
        if not ep_dir:
            raise FileNotFoundError(f"Episode not found: {episode_id}")
        ts, channels = _load_table_signals(ep_dir)
        if len(ts) == 0:
            return {"episode_id": episode_id, "t_min": 0.0, "t_max": 0.0, "series": {}}

        t_min, t_max = float(ts[0]), float(ts[-1])
        mask = np.ones(len(ts), dtype=bool)
        if t_start is not None:
            mask &= ts >= t_start
        if t_end is not None:
            mask &= ts <= t_end
        ts_slice = ts[mask]
        wanted = keys or list(channels.keys())
        series: dict[str, dict[str, Any]] = {}
        for k in wanted:
            if k not in channels:
                continue
            vals = channels[k][mask]
            finite = vals[np.isfinite(vals)]
            dx, dy = lttb_downsample(ts_slice, np.nan_to_num(vals, nan=0.0), max_points)
            series[k] = {
                "t": dx,
                "v": dy,
                "raw_count": int(len(vals)),
                "min": round(float(np.min(finite)), 5) if len(finite) else 0.0,
                "max": round(float(np.max(finite)), 5) if len(finite) else 0.0,
                "mean": round(float(np.mean(finite)), 5) if len(finite) else 0.0,
            }
        return {
            "episode_id": episode_id,
            "t_min": round(t_min, 5),
            "t_max": round(t_max, 5),
            "total_steps": int(len(ts)),
            "series": series,
        }

    def get_media_path(self, path: Path, episode_id: str, camera: str) -> Path | None:
        ep_map = {e.name: e for e in self._find_episode_dirs(path)}
        ep_dir = ep_map.get(episode_id)
        if not ep_dir:
            return None
        for p in ep_dir.iterdir():
            if p.is_file() and p.stem == camera and p.suffix.lower() in MEDIA_EXTS:
                return p
        return None


class Hdf5Adapter:
    """Optional built-in adapter for robotics HDF5 episodes (requires h5py)."""

    name = "hdf5"
    priority = 80

    def _list_h5(self, path: Path) -> list[Path]:
        if path.is_file() and path.suffix.lower() in (".h5", ".hdf5"):
            return [path]
        if path.is_dir():
            return sorted(
                p for p in path.rglob("*") if p.is_file() and p.suffix.lower() in (".h5", ".hdf5")
            )[:500]
        return []

    def probe(self, path: Path) -> float:
        return 0.95 if self._list_h5(path) else 0.0

    def inspect(self, path: Path) -> dict[str, Any]:
        files = self._list_h5(path)
        info: dict[str, Any] = {
            "adapter": self.name,
            "episode_count": len(files),
            "channels": [],
            "cameras": [],
            "card": {},
        }
        try:
            import h5py  # type: ignore

            if files:
                with h5py.File(files[0], "r") as f:
                    keys: list[str] = []
                    f.visititems(lambda name, obj: keys.append(name) if isinstance(obj, h5py.Dataset) else None)
                    info["channels"] = [k for k in keys if "image" not in k.lower()][:30]
                    info["cameras"] = [k for k in keys if "image" in k.lower()][:8]
        except ImportError:
            info["note"] = "Install optional dependency `h5py` to inspect HDF5 tensors."
        return info

    def list_episodes(self, path: Path, limit: int = 200, offset: int = 0) -> list[dict[str, Any]]:
        files = self._list_h5(path)[offset : offset + limit]
        return [
            {
                "id": f.stem,
                "label": f.name,
                "task": "",
                "success": None,
                "notes": f"{round(f.stat().st_size / 1e6, 2)} MB",
                "num_steps": 0,
                "duration_sec": 0.0,
                "fps": 0.0,
                "channels": [],
                "cameras": [],
            }
            for f in files
        ]

    def get_signals(
        self,
        path: Path,
        episode_id: str,
        keys: list[str] | None = None,
        t_start: float | None = None,
        t_end: float | None = None,
        max_points: int = 1200,
    ) -> dict[str, Any]:
        try:
            import h5py  # type: ignore
        except ImportError as exc:
            raise RuntimeError("h5py is not installed. Run `pip install h5py`.") from exc

        target = next((f for f in self._list_h5(path) if f.stem == episode_id), None)
        if not target:
            raise FileNotFoundError(f"HDF5 episode not found: {episode_id}")
        series: dict[str, Any] = {}
        t_max = 0.0
        with h5py.File(target, "r") as f:
            datasets: list[str] = []
            f.visititems(lambda name, obj: datasets.append(name) if isinstance(obj, h5py.Dataset) else None)
            for ds_name in (keys or datasets):
                if ds_name not in f or "image" in ds_name.lower():
                    continue
                arr = np.asarray(f[ds_name])
                if arr.ndim == 1:
                    ts = np.arange(len(arr), dtype=np.float64)
                    t_max = max(t_max, float(ts[-1]) if len(ts) else 0.0)
                    dx, dy = lttb_downsample(ts, arr.astype(np.float64), max_points)
                    series[ds_name] = {"t": dx, "v": dy, "raw_count": len(arr)}
                elif arr.ndim == 2 and arr.shape[1] <= 16:
                    ts = np.arange(arr.shape[0], dtype=np.float64)
                    t_max = max(t_max, float(ts[-1]) if len(ts) else 0.0)
                    for j in range(min(arr.shape[1], 6)):
                        col = arr[:, j].astype(np.float64)
                        dx, dy = lttb_downsample(ts, col, max_points)
                        series[f"{ds_name}[{j}]"] = {"t": dx, "v": dy, "raw_count": len(col)}
        return {"episode_id": episode_id, "t_min": 0.0, "t_max": t_max, "series": series}

    def get_media_path(self, path: Path, episode_id: str, camera: str) -> Path | None:
        return None


def create_default_adapter_registry() -> DataAdapterRegistry:
    registry = DataAdapterRegistry()
    registry.register(GenericDirAdapter())
    registry.register(Hdf5Adapter())
    return registry


def load_dataset_card(cards_dir: Path, dataset_id: str, dataset_path: Path | None) -> dict[str, Any]:
    local_card = cards_dir / f"{dataset_id}.yaml"
    if local_card.exists():
        return yaml.safe_load(local_card.read_text(encoding="utf-8")) or {}
    if dataset_path and (dataset_path / "dataset_card.yaml").exists():
        return yaml.safe_load((dataset_path / "dataset_card.yaml").read_text(encoding="utf-8")) or {}
    return {
        "embodiment": "",
        "control_frequency_hz": 0,
        "action_space": "",
        "coordinate_frame": "",
        "gripper_semantics": "",
        "cameras": [],
        "notes": "",
    }


def save_dataset_card(cards_dir: Path, dataset_id: str, card: dict[str, Any]) -> dict[str, Any]:
    cards_dir.mkdir(parents=True, exist_ok=True)
    (cards_dir / f"{dataset_id}.yaml").write_text(
        yaml.safe_dump(card, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )
    return card


def range_file_response(file_path: Path, request: Request) -> StreamingResponse | FileResponse:
    """Serve local video/media with HTTP Range support for smooth seeking."""
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    mime, _ = mimetypes.guess_type(str(file_path))
    media_type = mime or "application/octet-stream"
    range_header = request.headers.get("range")
    if not range_header or not range_header.startswith("bytes="):
        return FileResponse(file_path, media_type=media_type)

    file_size = file_path.stat().st_size
    start_s, _, end_s = range_header[6:].partition("-")
    start = int(start_s) if start_s else 0
    end = int(end_s) if end_s else min(start + 1024 * 1024 - 1, file_size - 1)
    end = min(end, file_size - 1)
    if start > end or start >= file_size:
        raise HTTPException(status_code=416, detail="Requested range not satisfiable")
    length = end - start + 1

    def _iter_chunks():
        with file_path.open("rb") as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    headers = {
        "Content-Range": f"bytes {start}-{end}/{file_size}",
        "Accept-Ranges": "bytes",
        "Content-Length": str(length),
    }
    return StreamingResponse(_iter_chunks(), status_code=206, headers=headers, media_type=media_type)
