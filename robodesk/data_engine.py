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

VIDEO_EXTS = {".mp4", ".webm", ".mov", ".avi", ".mkv"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".svg"}
MEDIA_EXTS = VIDEO_EXTS | IMAGE_EXTS
DATA_EXTS = {".csv", ".json", ".npz", ".npy", ".parquet", ".pkl", ".mcap", ".bag"}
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


def _extract_array_channels(mapping: dict[str, Any]) -> dict[str, np.ndarray]:
    channels: dict[str, np.ndarray] = {}
    for k, raw in mapping.items():
        if k in ("timestamp", "t"):
            continue
        arr = np.asarray(raw)
        if arr.dtype.kind not in ("i", "u", "f") or arr.size == 0:
            continue
        if arr.ndim == 1:
            channels[k] = arr.astype(np.float64)
        elif arr.ndim == 2 and arr.shape[1] <= 16:
            for j in range(min(arr.shape[1], 8)):
                channels[f"{k}[{j}]"] = arr[:, j].astype(np.float64)
    return channels


def _load_single_signal_file(fp: Path) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Load timestamp + numeric channel arrays from a single CSV, JSON, NPZ, or NPY file."""
    suf = fp.suffix.lower()
    if suf == ".csv":
        with fp.open("r", encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        if not rows:
            return np.array([]), {}
        cols = [c for c in rows[0].keys() if c]
        t_col = next((c for c in cols if c.lower() in ("t", "time", "timestamp", "ts")), None)
        channels: dict[str, np.ndarray] = {}
        for col in cols:
            if col == t_col:
                continue
            try:
                channels[col] = np.asarray([float(r[col]) for r in rows], dtype=np.float64)
            except (TypeError, ValueError):
                continue
        ts = np.asarray([float(r[t_col]) for r in rows], dtype=np.float64) if t_col else np.arange(len(rows), dtype=np.float64)
        return ts, channels
    if suf == ".json":
        try:
            data = json.loads(fp.read_text(encoding="utf-8"))
        except Exception:
            return np.array([]), {}
        if not isinstance(data, dict):
            return np.array([]), {}
        src = data.get("channels") if isinstance(data.get("channels"), dict) else data
        channels = _extract_array_channels({k: v for k, v in src.items() if isinstance(v, list)})
        ts = np.asarray(data.get("timestamp") or data.get("t") or [], dtype=np.float64)
        if len(ts) == 0 and channels:
            ts = np.arange(len(next(iter(channels.values()))), dtype=np.float64)
        return ts, channels
    if suf == ".npz":
        npz = np.load(fp, allow_pickle=False)
        channels = _extract_array_channels({k: npz[k] for k in npz.files})
        ts = np.asarray(npz["timestamp"], dtype=np.float64).reshape(-1) if "timestamp" in npz else np.array([])
        if len(ts) == 0 and channels:
            ts = np.arange(len(next(iter(channels.values()))), dtype=np.float64)
        return ts, channels
    if suf == ".npy":
        channels = _extract_array_channels({fp.stem: np.load(fp, allow_pickle=False)})
        ts = np.arange(len(next(iter(channels.values()))), dtype=np.float64) if channels else np.array([])
        return ts, channels
    return np.array([]), {}


def _load_table_signals(ep_path: Path) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Load signals from an episode directory or single trajectory file."""
    if ep_path.is_file():
        return _load_single_signal_file(ep_path)
    for name in SIGNAL_FILES:
        fp = ep_path / name
        if fp.exists():
            ts, ch = _load_single_signal_file(fp)
            if ch:
                return ts, ch
    for fp in sorted(ep_path.iterdir()):
        if fp.is_file() and fp.suffix.lower() in (".csv", ".npz", ".npy", ".json") and fp.name != "meta.json":
            ts, ch = _load_single_signal_file(fp)
            if ch:
                return ts, ch
    return np.array([]), {}


class GenericDirAdapter:
    """Flexible adapter for local robotics trajectory directories (CSV/JSON/NPZ/NPY/Video/nested)."""

    name = "generic_dir"
    priority = 50

    def _has_episode_files(self, d: Path) -> bool:
        try:
            for p in d.iterdir():
                if p.is_file() and (p.suffix.lower() in MEDIA_EXTS or p.suffix.lower() in DATA_EXTS):
                    if p.name != "dataset_card.yaml":
                        return True
        except OSError:
            return False
        return False

    def _find_episode_dirs(self, path: Path) -> list[Path]:
        if not path.is_dir():
            return []
        ep_root = path / "episodes" if (path / "episodes").is_dir() else path
        found: list[Path] = []
        for d in sorted(ep_root.iterdir()):
            if not d.is_dir() or d.name.startswith("."):
                continue
            if self._has_episode_files(d):
                found.append(d)
            else:
                for sub in sorted(d.iterdir()):
                    if sub.is_dir() and not sub.name.startswith(".") and self._has_episode_files(sub):
                        found.append(sub)
                        if len(found) >= 300:
                            return found
        if found:
            return found
        # Flat directory of trajectory or video files: treat each file as an episode
        flat = [
            p
            for p in sorted(ep_root.iterdir())
            if p.is_file()
            and not p.name.startswith(".")
            and p.name not in ("meta.json", "dataset_card.yaml")
            and (p.suffix.lower() in DATA_EXTS or p.suffix.lower() in VIDEO_EXTS)
        ]
        if flat:
            return flat[:300]
        if self._has_episode_files(path):
            return [path]
        return []

    def _ep_id(self, root: Path, entry: Path) -> str:
        if entry == root:
            return root.name
        rel = entry.relative_to(root / "episodes" if (root / "episodes").is_dir() and (root / "episodes") in entry.parents else root)
        return rel.as_posix().replace("/", "__")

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

    def _episode_summary(self, root: Path, entry: Path) -> dict[str, Any]:
        ep_id = self._ep_id(root, entry)
        meta: dict[str, Any] = {}
        if entry.is_dir() and (entry / "meta.json").exists():
            try:
                meta = json.loads((entry / "meta.json").read_text(encoding="utf-8"))
            except Exception:
                meta = {}
        ts, channels = _load_table_signals(entry)
        media_files = (
            sorted(p for p in entry.iterdir() if p.is_file() and p.suffix.lower() in MEDIA_EXTS)
            if entry.is_dir()
            else ([entry] if entry.suffix.lower() in MEDIA_EXTS else [])
        )
        cameras = [p.stem for p in media_files]
        camera_meta = [
            {"name": p.stem, "filename": p.name, "is_video": p.suffix.lower() in VIDEO_EXTS}
            for p in media_files
        ]
        extra_files = (
            [p.name for p in sorted(entry.iterdir()) if p.is_file()][:20]
            if entry.is_dir()
            else [entry.name]
        )
        duration = float(ts[-1] - ts[0]) if len(ts) >= 2 else 0.0
        fps = round(float((len(ts) - 1) / duration), 1) if duration > 0 else 0.0
        return {
            "id": ep_id,
            "label": meta.get("label") or ep_id.replace("__", " / "),
            "task": meta.get("task") or "",
            "success": meta.get("success"),
            "notes": meta.get("notes") or (f"{len(extra_files)} files" if not channels else ""),
            "num_steps": int(len(ts)),
            "duration_sec": round(duration, 3),
            "fps": fps,
            "channels": sorted(channels.keys()),
            "cameras": cameras,
            "camera_meta": camera_meta,
            "files": extra_files,
        }

    def inspect(self, path: Path) -> dict[str, Any]:
        eps = self._find_episode_dirs(path)
        sample = [self._episode_summary(path, e) for e in eps[:20]]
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
        return [self._episode_summary(path, e) for e in eps]

    def get_signals(
        self,
        path: Path,
        episode_id: str,
        keys: list[str] | None = None,
        t_start: float | None = None,
        t_end: float | None = None,
        max_points: int = 1200,
    ) -> dict[str, Any]:
        ep_map = {self._ep_id(path, e): e for e in self._find_episode_dirs(path)}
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
        ep_map = {self._ep_id(path, e): e for e in self._find_episode_dirs(path)}
        ep_dir = ep_map.get(episode_id)
        if not ep_dir:
            return None
        if ep_dir.is_file() and ep_dir.stem == camera:
            return ep_dir
        if ep_dir.is_dir():
            for p in ep_dir.iterdir():
                if p.is_file() and (p.stem == camera or p.name == camera) and p.suffix.lower() in MEDIA_EXTS:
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
