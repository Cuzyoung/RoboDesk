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
DIRECT_NO_PROXY_DOMAINS = (
    "deepseek.com", "siliconflow.cn", "dashscope.aliyuncs.com", "bigmodel.cn",
    "volces.com", "moonshot.cn", "minimaxi.com", "baichuan-ai.com", "localhost", "127.0.0.1",
)


def use_proxy_for_url(url: str) -> bool:
    """Bypass system proxy for domestic CN / local APIs without affecting Codex or foreign APIs."""
    host = (urlparse(url).hostname or "").lower()
    return not any(host == d or host.endswith(f".{d}") for d in DIRECT_NO_PROXY_DOMAINS)


def is_within_framework(path: Path | str | None) -> bool:
    """Code-enforced guard: returns True if path points to or inside RoboDesk source code."""
    if not path:
        return False
    try:
        resolved = Path(path).expanduser().resolve()
        return resolved == FRAMEWORK_ROOT or FRAMEWORK_ROOT in resolved.parents
    except OSError:
        return False


def load_prompt(name: str, default: str = "") -> str:
    """Load an external prompt template from prompts/<name>.md (outside core code LOC)."""
    p = FRAMEWORK_ROOT / "prompts" / f"{name}.md"
    return p.read_text(encoding="utf-8").strip() if p.is_file() else default


class WorkspacePaths:
    """Self-contained layout storing runtime state in `<RoboDesk>/.robodesk/` (gitignored)."""

    def __init__(self, root: Path | str | None = None) -> None:
        env_root = os.environ.get("ROBODOSK_HOME") or os.environ.get("ROBODOSK_WORKSPACE")
        self.repo_root = FRAMEWORK_ROOT
        if root is not None:
            self.root = Path(root).expanduser().resolve()
            self.meta_dir = self.root / ".robodesk"
        elif env_root:
            self.root = Path(env_root).expanduser().resolve()
            self.meta_dir = self.root if self.root.name == ".robodesk" else self.root / ".robodesk"
        else:
            self.root = FRAMEWORK_ROOT
            self.meta_dir = FRAMEWORK_ROOT / ".robodesk"

        self.cache_dir = self.meta_dir / "cache"
        self.db_path = self.meta_dir / "robodesk.db"
        self.config_path = self.meta_dir / "config.yaml"
        self.memory_dir = self.meta_dir / "memory"
        self.projects_dir = self.meta_dir / "projects"
        self.notes_dir = self.meta_dir / "notes"
        self.cards_dir = self.meta_dir / "cards"
        self.analyses_dir = self.meta_dir / "analyses"
        self.demo_dir = self.meta_dir / "demo_data"
        self.skills_dirs = [self.repo_root / "skills", self.meta_dir / "skills"]

    def ensure(self) -> None:
        for d in (self.root, self.meta_dir, self.memory_dir, self.projects_dir, self.notes_dir, self.cards_dir, self.analyses_dir, self.cache_dir, self.cache_dir / "papers", self.meta_dir / "skills"):
            d.mkdir(parents=True, exist_ok=True)

    def project_dir(self, project_id: str | None) -> Path:
        safe_pid = (project_id or "_unscoped").replace("/", "_").replace("..", "_")
        d = self.projects_dir / safe_pid
        d.mkdir(parents=True, exist_ok=True)
        return d

    def safe_delete_generated(self, target: Path | str | None) -> bool:
        """Code-enforced guard: ONLY deletes RoboDesk's own generated files inside .robodesk/."""
        if not target:
            return False
        p = Path(target).expanduser()
        if not p.exists() or p.is_symlink():
            return False
        resolved = p.resolve()
        allowed = (self.projects_dir.resolve(), self.notes_dir.resolve(), self.analyses_dir.resolve(), self.demo_dir.resolve())
        if not any(resolved == root or root in resolved.parents for root in allowed):
            return False
        if resolved.is_dir():
            shutil.rmtree(resolved, ignore_errors=True)
        else:
            resolved.unlink(missing_ok=True)
        return True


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
