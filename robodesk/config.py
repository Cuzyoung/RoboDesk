"""Workspace configuration, URI resolution, and model provider settings."""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Literal
from urllib.parse import unquote, urlparse

import yaml
from pydantic import BaseModel, Field

ProviderKind = Literal["codex_cli", "local_heuristic", "openai", "anthropic", "gemini", "ollama"]


def has_codex_cli() -> bool:
    return shutil.which("codex") is not None


class ModelSettings(BaseModel):
    provider: ProviderKind = "codex_cli" if has_codex_cli() else "local_heuristic"
    base_url: str = "https://api.openai.com/v1"
    api_key: str = ""
    model: str = ""
    temperature: float = 0.2
    codex_sandbox: Literal["read-only", "workspace-write", "danger-full-access"] = "read-only"


class ConsolidatorSettings(BaseModel):
    enabled: bool = True
    idle_minutes: int = 30
    base_url: str = "https://api.deepseek.com/v1"
    api_key: str = ""
    model: str = "deepseek-chat"


class AppConfig(BaseModel):
    workspace_name: str = "My RoboDesk"
    workspace_root: str = ""
    research_directions: list[str] = Field(
        default_factory=lambda: ["VLA", "Manipulation", "Real2Sim"]
    )
    editor_command: str = "code"
    model: ModelSettings = Field(default_factory=ModelSettings)
    consolidator: ConsolidatorSettings = Field(default_factory=ConsolidatorSettings)


def to_local_uri(path: Path | str) -> str:
    resolved = Path(path).expanduser().resolve()
    return f"local://{resolved.as_posix()}"


def resolve_local_uri(uri: str | None) -> Path | None:
    if not uri:
        return None
    if uri.startswith("local://"):
        return Path(unquote(uri[len("local://") :])).expanduser()
    parsed = urlparse(uri)
    if parsed.scheme in ("", "file"):
        raw = parsed.path if parsed.scheme == "file" else uri
        return Path(unquote(raw)).expanduser()
    return None


FRAMEWORK_ROOT = Path(__file__).resolve().parent.parent


def is_within_framework(path: Path | str | None) -> bool:
    """Code-enforced guard: returns True if path points to or inside RoboDesk source code."""
    if not path:
        return False
    try:
        resolved = Path(path).expanduser().resolve()
        return resolved == FRAMEWORK_ROOT or FRAMEWORK_ROOT in resolved.parents
    except OSError:
        return False


class WorkspacePaths:
    """XDG-clean layout separating RoboDesk runtime state (~/.robodesk) from source code."""

    def __init__(self, root: Path | str | None = None) -> None:
        env_root = os.environ.get("ROBODOSK_HOME") or os.environ.get("ROBODOSK_WORKSPACE")
        self.repo_root = FRAMEWORK_ROOT
        if root is not None:
            self.root = Path(root).expanduser().resolve()
            self.meta_dir = self.root / ".robodesk"
            self.cache_dir = self.meta_dir / "cache"
        elif env_root:
            self.root = Path(env_root).expanduser().resolve()
            self.meta_dir = self.root
            self.cache_dir = self.meta_dir / "cache"
        else:
            xdg_data = os.environ.get("XDG_DATA_HOME")
            xdg_cache = os.environ.get("XDG_CACHE_HOME")
            self.root = (Path(xdg_data) / "robodesk" if xdg_data else Path.home() / ".robodesk").resolve()
            self.meta_dir = self.root
            self.cache_dir = (Path(xdg_cache) / "robodesk" if xdg_cache else Path.home() / ".cache" / "robodesk").resolve()

        self.db_path = self.meta_dir / "robodesk.db"
        self.config_path = self.meta_dir / "config.yaml"
        self.memory_dir = self.meta_dir / "memory"
        self.notes_dir = self.meta_dir / "notes"
        self.cards_dir = self.meta_dir / "cards"
        self.analyses_dir = self.meta_dir / "analyses"
        self.demo_dir = self.meta_dir / "demo_data"
        self.skills_dirs = [
            self.repo_root / "skills",
            self.meta_dir / "skills",
        ]

    def ensure(self) -> None:
        for d in (
            self.root,
            self.meta_dir,
            self.memory_dir,
            self.notes_dir,
            self.cards_dir,
            self.analyses_dir,
            self.cache_dir,
            self.cache_dir / "papers",
            self.meta_dir / "skills",
        ):
            d.mkdir(parents=True, exist_ok=True)


def load_config(paths: WorkspacePaths) -> AppConfig:
    paths.ensure()
    if not paths.config_path.exists():
        cfg = AppConfig(workspace_root=str(paths.root))
        save_config(paths, cfg)
        return cfg
    raw = yaml.safe_load(paths.config_path.read_text(encoding="utf-8")) or {}
    raw.setdefault("workspace_root", str(paths.root))
    cfg = AppConfig.model_validate(raw)
    changed = False
    if cfg.model.provider == "local_heuristic" and not cfg.model.api_key and has_codex_cli():
        cfg.model.provider = "codex_cli"
        changed = True
    if cfg.model.provider == "codex_cli" and cfg.model.model in ("gpt-4o-mini", "gpt-4o"):
        cfg.model.model = ""
        changed = True
    if changed:
        save_config(paths, cfg)
    return cfg


def save_config(paths: WorkspacePaths, cfg: AppConfig) -> AppConfig:
    paths.ensure()
    cfg.workspace_root = str(paths.root)
    paths.config_path.write_text(
        yaml.safe_dump(cfg.model_dump(), sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )
    return cfg


def public_config_dict(cfg: AppConfig) -> dict:
    data = cfg.model_dump()
    for section in ("model", "consolidator"):
        key = data[section].pop("api_key", "")
        data[section]["has_api_key"] = bool(key)
        data[section]["api_key_preview"] = (
            f"{key[:4]}...{key[-4:]}" if len(key) >= 10 else ("***" if key else "")
        )
    data["model"]["codex_available"] = has_codex_cli()
    return data
