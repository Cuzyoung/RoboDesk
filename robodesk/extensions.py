"""Reserved extension boundary: DataAdapter, SkillRegistry, and ExecutionRunner."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

import yaml


@runtime_checkable
class DataAdapter(Protocol):
    """Contract for pluggable robotics dataset formats (CSV/HDF5/LeRobot/MCAP/etc.)."""

    name: str
    priority: int

    def probe(self, path: Path) -> float: ...

    def inspect(self, path: Path) -> dict[str, Any]: ...

    def list_episodes(
        self, path: Path, limit: int = 200, offset: int = 0
    ) -> list[dict[str, Any]]: ...

    def get_signals(
        self,
        path: Path,
        episode_id: str,
        keys: list[str] | None = None,
        t_start: float | None = None,
        t_end: float | None = None,
        max_points: int = 1200,
    ) -> dict[str, Any]: ...

    def get_media_path(
        self, path: Path, episode_id: str, camera: str
    ) -> Path | None: ...


class DataAdapterRegistry:
    """Registry that resolves the highest-confidence DataAdapter for a path."""

    def __init__(self) -> None:
        self._adapters: list[DataAdapter] = []

    def register(self, adapter: DataAdapter) -> None:
        self._adapters = [a for a in self._adapters if a.name != adapter.name]
        self._adapters.append(adapter)
        self._adapters.sort(key=lambda a: a.priority, reverse=True)

    def list_names(self) -> list[str]:
        return [a.name for a in self._adapters]

    def resolve(self, path: Path) -> DataAdapter | None:
        best: tuple[float, DataAdapter] | None = None
        for adapter in self._adapters:
            try:
                score = float(adapter.probe(path))
            except Exception:
                score = 0.0
            if score > 0 and (best is None or score > best[0]):
                best = (score, adapter)
        return best[1] if best else None


@dataclass
class SkillSpec:
    name: str
    category: str = "general"
    maturity: str = "L1"
    description: str = ""
    capabilities: list[str] = field(default_factory=list)
    tags: list[str] = field(default_factory=list)
    source_path: str = ""
    instructions: str = ""

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "category": self.category,
            "maturity": self.maturity,
            "description": self.description,
            "capabilities": self.capabilities,
            "tags": self.tags,
            "source_path": self.source_path,
            "instructions_preview": self.instructions[:400],
        }


class SkillRegistry:
    """Loads domain SKILL.md + manifest.yaml packages on demand."""

    def __init__(self, search_dirs: list[Path]) -> None:
        self.search_dirs = search_dirs
        self._skills: dict[str, SkillSpec] = {}
        self.reload()

    def reload(self) -> None:
        found: dict[str, SkillSpec] = {}
        for root in self.search_dirs:
            if not root.exists():
                continue
            for skill_md in sorted(root.glob("*/SKILL.md")):
                folder = skill_md.parent
                manifest_path = folder / "manifest.yaml"
                manifest = {}
                if manifest_path.exists():
                    try:
                        manifest = (
                            yaml.safe_load(manifest_path.read_text(encoding="utf-8"))
                            or {}
                        )
                    except Exception:
                        manifest = {}
                name = str(manifest.get("name") or folder.name)
                found[name] = SkillSpec(
                    name=name,
                    category=str(manifest.get("category") or "general"),
                    maturity=str(
                        (manifest.get("validation") or {}).get("level")
                        or manifest.get("maturity")
                        or "L1"
                    ),
                    description=str(manifest.get("description") or ""),
                    capabilities=list(manifest.get("capabilities") or []),
                    tags=list(manifest.get("tags") or []),
                    source_path=str(folder),
                    instructions=skill_md.read_text(encoding="utf-8").strip(),
                )
        self._skills = found

    def list_skills(self) -> list[SkillSpec]:
        return list(self._skills.values())

    def match_skills(self, query: str, directions: list[str] | None = None) -> list[SkillSpec]:
        q_tokens = {t.lower() for t in query.split() if len(t) > 1}
        dir_tokens = {d.lower() for d in (directions or [])}
        scored: list[tuple[int, SkillSpec]] = []
        for skill in self._skills.values():
            hay = " ".join(
                [skill.name, skill.category, skill.description, *skill.capabilities, *skill.tags]
            ).lower()
            score = 1 if skill.category == "core" else 0
            score += sum(2 for t in q_tokens if t in hay)
            score += sum(1 for t in dir_tokens if t in hay)
            if score > 0:
                scored.append((score, skill))
        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [s for _, s in scored[:4]]


@dataclass
class ExecutionResult:
    ok: bool
    returncode: int
    stdout: str
    stderr: str
    duration_sec: float
    script_path: str
    output_files: list[str] = field(default_factory=list)


@runtime_checkable
class ExecutionRunner(Protocol):
    """Contract for local subprocess, isolated container, or remote SSH execution."""

    name: str

    def run_python(
        self,
        code: str,
        work_dir: Path,
        env_extra: dict[str, str] | None = None,
        timeout_sec: int = 30,
    ) -> ExecutionResult: ...


class LocalSubprocessRunner:
    """Bounded local Python runner for reproducible analysis scripts."""

    name = "local_subprocess"

    def run_python(
        self,
        code: str,
        work_dir: Path,
        env_extra: dict[str, str] | None = None,
        timeout_sec: int = 30,
    ) -> ExecutionResult:
        work_dir.mkdir(parents=True, exist_ok=True)
        script_path = work_dir / "analysis.py"
        script_path.write_text(code, encoding="utf-8")
        before = {p.name for p in work_dir.iterdir()}

        env = os.environ.copy()
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        env["MPLBACKEND"] = "Agg"
        if env_extra:
            env.update(env_extra)

        started = time.perf_counter()
        try:
            proc = subprocess.run(
                [sys.executable, str(script_path)],
                cwd=str(work_dir),
                env=env,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
            )
            ok = proc.returncode == 0
            rc, out, err = proc.returncode, proc.stdout, proc.stderr
        except subprocess.TimeoutExpired as exc:
            ok = False
            rc = -1
            out = (exc.stdout or "") if isinstance(exc.stdout, str) else ""
            err = f"Execution timed out after {timeout_sec}s"

        duration = round(time.perf_counter() - started, 3)
        after = sorted(
            p.name
            for p in work_dir.iterdir()
            if p.is_file() and p.name not in before and p.name != "analysis.py"
        )
        return ExecutionResult(
            ok=ok,
            returncode=rc,
            stdout=out[-12000:],
            stderr=err[-6000:],
            duration_sec=duration,
            script_path=str(script_path),
            output_files=after,
        )
