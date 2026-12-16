"""FastAPI server, SSE streaming endpoints, static Web UI serving, and CLI entrypoint."""

from __future__ import annotations

import argparse, asyncio, base64, fcntl, json, os, pty, re, signal, struct, subprocess, termios, time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .agent import RoboticsAgent
from .config import AppConfig, WorkspacePaths, is_forbidden_mount_path, load_config, public_config_dict, resolve_local_uri, save_config
from .data_engine import create_default_adapter_registry, load_dataset_card, range_file_response, save_dataset_card
from .db import Database, new_id
from .doc_code import PAPER_CARD_FIELDS, build_repo_tree, extract_code_outline, extract_pdf_pages, find_primary_pdf, list_asset_files, list_dir_children, read_repo_file, resolve_safe_subfile, search_repo
from .extensions import LocalSubprocessRunner, SkillRegistry
from .mcp_server import RoboDeskMCPServer
from .memory import MemoryService
from .workflows import WorkflowEngine
from .workspace import WorkspaceManager


class AssetCreateReq(BaseModel):
    kind: str; title: str; project_id: str | None = None; uri: str | None = None; path: str | None = None
    summary: str = ""; tags: list[str] = Field(default_factory=list); meta: dict[str, Any] = Field(default_factory=dict); body: str = ""

class AssetUpdateReq(BaseModel):
    title: str | None = None; project_id: str | None = None; uri: str | None = None
    summary: str | None = None; tags: list[str] | None = None; meta: dict[str, Any] | None = None; body: str | None = None

class LinkReq(BaseModel):
    source_id: str; target_id: str; relation: str = "relates_to"

class ChatStreamReq(BaseModel):
    session_id: str | None = None; message: str; viewport: dict[str, Any] = Field(default_factory=dict); images: list[str] = Field(default_factory=list)

class WorkflowReq(BaseModel):
    workflow: str; target_id: str

class ConfigUpdateReq(BaseModel):
    workspace_name: str | None = None; research_directions: list[str] | None = None
    editor_command: str | None = None; model: dict[str, Any] | None = None; consolidator: dict[str, Any] | None = None


def create_app(workspace_root: Path | str | None = None, seed_demo: bool = True, default_provider: str | None = None) -> FastAPI:
    paths = WorkspacePaths(workspace_root)
    paths.ensure()
    cfg = load_config(paths)
    if default_provider:
        cfg.model.provider = default_provider  # type: ignore[assignment]
    cfg_box = {"cfg": cfg}
    db, adapters, skills, runner = Database(paths.db_path), create_default_adapter_registry(), SkillRegistry(paths.skills_dirs), LocalSubprocessRunner()
    memory = MemoryService(paths, db)
    workflows = WorkflowEngine(paths, db, adapters)
    workspace = WorkspaceManager(paths, db, adapters, memory)
    if seed_demo:
        workspace.seed_demo_if_empty()
    mcp = RoboDeskMCPServer(db, workspace, memory, workflows, skills=skills)
    agent = RoboticsAgent(paths, db, adapters, skills, runner, memory, workflows, lambda: cfg_box["cfg"], workspace=workspace, mcp_server=mcp)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        async def _idle_loop():
            while True:
                await asyncio.sleep(60)
                cur: AppConfig = cfg_box["cfg"]
                if not cur.consolidator.enabled or memory.is_consolidating:
                    continue
                idle_sec = time.time() - memory.last_activity_ts
                if idle_sec >= max(60, cur.consolidator.idle_minutes * 60):
                    try: await memory.run_sleep_consolidation(cur)
                    except Exception: pass
                # Auto-refresh Embodied Paper Radar at most once every 24h when cheap API is configured
                if cur.consolidator.api_key and not memory.is_refreshing_radar:
                    last_r = memory.list_radar().get("last_refreshed_at") or ""
                    if not last_r or last_r[:10] < time.strftime("%Y-%m-%d", time.gmtime()):
                        try: await memory.refresh_radar(cur)
                        except Exception: pass

        task = asyncio.create_task(_idle_loop())
        try:
            yield
        finally:
            task.cancel()

    app = FastAPI(title="RoboDesk Core", version="0.1.0", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

    @app.post("/mcp")
    async def mcp_endpoint(request: Request):
        res = mcp.handle_rpc(await request.json())
        return Response(status_code=204) if res is None else res

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", "version": "0.1.0", "workspace_root": str(paths.root), "cache_dir": str(paths.cache_dir), "mcp_endpoint": "/mcp", "adapters": adapters.list_names(), "skills_count": len(skills.list_skills())}

    @app.get("/api/fs/browse")
    def browse_fs(path: str | None = None, mode: str = "dir") -> dict[str, Any]:
        """Local directory/file picker so users never have to type raw paths."""
        target = Path(path).expanduser().resolve() if path else Path.home().resolve()
        if not target.exists() or not target.is_dir():
            target = Path.home().resolve()
        shortcuts = [{"label": lbl, "path": str(p.resolve())} for lbl, p in [("Home", Path.home()), ("Workspace", paths.root), ("Desktop", Path.home() / "Desktop"), ("Downloads", Path.home() / "Downloads"), ("Documents", Path.home() / "Documents")] if p.exists() and p.is_dir()]
        dirs, files = [], []
        try:
            for item in sorted(target.iterdir(), key=lambda x: x.name.lower()):
                if item.name.startswith("."):
                    continue
                if item.is_dir():
                    hints: list[str] = []
                    try:
                        sub = [c.name.lower() for c in list(item.iterdir())[:40]]
                        if ".git" in sub or (item / ".git").exists(): hints.append("git")
                        if any(n.endswith((".h5", ".hdf5")) for n in sub): hints.append("hdf5")
                        if any(n.endswith((".mp4", ".webm", ".mov", ".avi")) for n in sub): hints.append("video")
                        if any(n.endswith((".csv", ".npz", ".npy", ".parquet", ".mcap", ".pkl")) for n in sub): hints.append("data")
                        if any(n.endswith(".pdf") for n in sub): hints.append("pdf")
                    except OSError:
                        pass
                    dirs.append({"name": item.name, "path": str(item), "hints": hints})
                elif mode == "file" or item.suffix.lower() in (".pdf", ".md", ".h5", ".hdf5", ".mp4", ".csv", ".npz"):
                    files.append({"name": item.name, "path": str(item), "ext": item.suffix.lower(), "size_kb": round(item.stat().st_size / 1024, 1)})
        except PermissionError:
            pass
        return {"current": str(target), "parent": str(target.parent) if target.parent != target else None, "shortcuts": shortcuts, "dirs": dirs[:200], "files": files[:150]}

    @app.get("/api/config")
    def get_config() -> dict[str, Any]:
        return public_config_dict(cfg_box["cfg"])

    @app.put("/api/config")
    def update_config(req: ConfigUpdateReq) -> dict[str, Any]:
        cur: AppConfig = cfg_box["cfg"]
        if req.workspace_name is not None: cur.workspace_name = req.workspace_name
        if req.research_directions is not None: cur.research_directions = req.research_directions
        if req.editor_command is not None: cur.editor_command = req.editor_command
        for attr, patch in (("model", req.model), ("consolidator", req.consolidator)):
            if patch is not None:
                obj = getattr(cur, attr)
                merged = obj.model_dump()
                for k, v in patch.items():
                    if not (k == "api_key" and not v) and k in merged:
                        merged[k] = v
                setattr(cur, attr, obj.model_validate(merged))
        cfg_box["cfg"] = save_config(paths, cur)
        return public_config_dict(cfg_box["cfg"])

    # --- Unified Asset Graph & Instant Search ---

    @app.get("/api/search")
    def global_search(q: str = "", kind: str | None = None) -> dict[str, Any]:
        return {"items": db.search_assets(q, kind=kind, limit=30)}

    @app.get("/api/assets")
    def list_assets(kind: str | None = None, project_id: str | None = None) -> dict[str, Any]:
        return {"items": db.list_assets(kind=kind, project_id=project_id)}

    @app.post("/api/assets")
    def create_asset(req: AssetCreateReq) -> dict[str, Any]:
        try:
            if req.kind == "project":
                uri = req.uri
                if req.path:
                    p = Path(req.path).expanduser().resolve()
                    if not p.exists() or not p.is_dir():
                        raise FileNotFoundError(f"Project directory not found: {p}")
                    uri = f"local://{p.as_posix()}"
                proj = db.create_asset(
                    "project", req.title, uri=uri, summary=req.summary, tags=req.tags or ["project"], meta=req.meta
                )
                db.create_session(f"{req.title} · Chat", project_id=proj["id"])
                return proj
            if req.kind == "dataset" and req.path:
                return workspace.register_dataset(req.path, title=req.title, project_id=req.project_id)
            if req.kind == "repo" and req.path:
                return workspace.register_repo(req.path, title=req.title, project_id=req.project_id)
            if req.kind == "paper":
                return workspace.register_paper(
                    req.title,
                    path_str=req.path,
                    project_id=req.project_id,
                    summary=req.summary,
                    body=req.body,
                )
            asset = db.create_asset(
                req.kind,
                req.title,
                project_id=req.project_id,
                uri=req.uri,
                summary=req.summary,
                tags=req.tags,
                meta=req.meta,
                body=req.body,
            )
            if req.kind == "note":
                memory.sync_note_file_and_links(asset)
            return asset
        except (FileNotFoundError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/assets/{asset_id}")
    def get_asset(asset_id: str) -> dict[str, Any]:
        asset = db.get_asset(asset_id)
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")
        return {"asset": asset, "links": db.list_links(asset_id)}

    @app.patch("/api/assets/{asset_id}")
    def patch_asset(asset_id: str, req: AssetUpdateReq) -> dict[str, Any]:
        updated = db.update_asset(asset_id, **req.model_dump(exclude_unset=True))
        if not updated:
            raise HTTPException(status_code=404, detail="Asset not found")
        if updated["kind"] == "note":
            memory.sync_note_file_and_links(updated)
        return updated

    @app.delete("/api/assets/{asset_id}")
    def remove_asset(asset_id: str) -> dict[str, Any]:
        res = workspace.delete_asset_safely(asset_id)
        if not res:
            raise HTTPException(status_code=404, detail="Asset not found")
        return res

    def _resolve_asset_path(asset_id: str) -> tuple[dict[str, Any], Path]:
        asset = db.get_asset(asset_id)
        if not asset: raise HTTPException(status_code=404, detail="Asset not found")
        p = resolve_local_uri(asset.get("uri"))
        if not p or not p.exists(): raise HTTPException(status_code=404, detail="Local path missing on disk")
        return asset, p

    @app.post("/api/assets/resolve-path")
    def resolve_asset_path(body: dict[str, Any]) -> dict[str, Any]:
        raw = str(body.get("path") or "").strip()
        proj_id = body.get("project_id")
        line = body.get("line")
        if raw.startswith("file://"):
            raw = raw[7:]
        m_ln = re.search(r"(?:#L|:)(\d+)(?:[-–]\d+)?$", raw)
        if m_ln:
            line = line or int(m_ln.group(1))
            raw = raw[: m_ln.start()]
        if not raw:
            return {"found": False}
        view_map = {"paper": "papers", "dataset": "data", "repo": "code"}
        all_a = [a for a in db.list_assets(limit=200) if a["kind"] in view_map and a.get("uri")]
        ordered = [a for a in all_a if proj_id and a.get("project_id") == proj_id] + [a for a in all_a if not proj_id or a.get("project_id") != proj_id]
        is_abs = raw.startswith("/") or raw.startswith("~")
        cand = Path(raw).expanduser().resolve() if is_abs else None
        for a in ordered:
            root = resolve_local_uri(a.get("uri"))
            if not root or not root.exists():
                continue
            r = root.resolve()
            if cand is not None:
                if cand == r:
                    return {"found": True, "asset_id": a["id"], "kind": a["kind"], "view": view_map[a["kind"]], "rel_path": r.name if r.is_file() else "", "line": line}
                if r.is_dir() and r in cand.parents and cand.exists():
                    return {"found": True, "asset_id": a["id"], "kind": a["kind"], "view": view_map[a["kind"]], "rel_path": cand.relative_to(r).as_posix(), "line": line}
            elif r.is_dir():
                sub = (r / raw).resolve()
                if r in sub.parents and sub.is_file():
                    return {"found": True, "asset_id": a["id"], "kind": a["kind"], "view": view_map[a["kind"]], "rel_path": sub.relative_to(r).as_posix(), "line": line}
        if cand is not None and cand.exists() and not is_forbidden_mount_path(cand):
            mount_dir = cand if cand.is_dir() else cand.parent
            if not is_forbidden_mount_path(mount_dir):
                kind = "paper" if (cand.suffix.lower() in (".pdf", ".tex") or (mount_dir / "main.tex").exists()) else ("repo" if (mount_dir / ".git").exists() else "dataset")
                created = db.create_asset(kind, mount_dir.name[:60], uri=f"local://{mount_dir}", project_id=proj_id, tags=["auto-mounted"])
                rel = "" if cand == mount_dir else cand.relative_to(mount_dir).as_posix()
                return {"found": True, "auto_mounted": True, "asset_id": created["id"], "kind": kind, "view": view_map[kind], "rel_path": rel, "line": line}
        return {"found": False}

    @app.get("/api/assets/{asset_id}/dir")
    def asset_dir(asset_id: str, rel: str = "") -> dict[str, Any]:
        _, p = _resolve_asset_path(asset_id)
        try: return list_dir_children(p, rel)
        except (PermissionError, FileNotFoundError) as exc: raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/assets/{asset_id}/files")
    def asset_files(asset_id: str, kind: str = "", q: str = "") -> dict[str, Any]:
        asset, p = _resolve_asset_path(asset_id)
        files = list_asset_files(p, max_files=600, kind=kind, query=q)
        counts: dict[str, int] = {}
        for f in files: counts[f["kind"]] = counts.get(f["kind"], 0) + 1
        return {"asset": asset, "root": str(p), "is_dir": p.is_dir(), "files": files, "counts": counts, "primary_pdf": find_primary_pdf(p, files)}

    @app.get("/api/assets/{asset_id}/raw")
    def asset_raw_file(asset_id: str, request: Request, rel: str = ""):
        _, p = _resolve_asset_path(asset_id)
        try: fp = resolve_safe_subfile(p, rel)
        except (PermissionError, FileNotFoundError) as exc: raise HTTPException(status_code=404, detail=str(exc)) from exc
        return range_file_response(fp, request)

    @app.get("/api/assets/{asset_id}/text")
    def asset_text_file(asset_id: str, rel: str = "") -> dict[str, Any]:
        _, p = _resolve_asset_path(asset_id)
        try: fp = resolve_safe_subfile(p, rel)
        except (PermissionError, FileNotFoundError) as exc: raise HTTPException(status_code=404, detail=str(exc)) from exc
        return {"path": rel or fp.name, "size": fp.stat().st_size, "content": fp.read_text(encoding="utf-8", errors="replace")[:200_000]}

    @app.get("/api/links")
    def get_links(asset_id: str | None = None) -> dict[str, Any]:
        return {"items": db.list_links(asset_id)}

    @app.post("/api/links")
    def create_link(req: LinkReq) -> dict[str, Any]:
        return db.add_link(req.source_id, req.target_id, req.relation)

    # --- Data & Media Engine ---

    def _resolve_dataset(dataset_id: str):
        asset = db.get_asset(dataset_id)
        if not asset or asset["kind"] != "dataset":
            raise HTTPException(status_code=404, detail="Dataset not found")
        p = resolve_local_uri(asset["uri"])
        if not p or not p.exists():
            raise HTTPException(status_code=404, detail="Dataset path missing on disk")
        adapter = adapters.resolve(p)
        if not adapter:
            raise HTTPException(status_code=400, detail="No compatible DataAdapter for path")
        return asset, p, adapter

    @app.get("/api/datasets/{dataset_id}/episodes")
    def dataset_episodes(dataset_id: str, limit: int = 200, offset: int = 0) -> dict[str, Any]:
        asset, p, adapter = _resolve_dataset(dataset_id)
        return {"dataset": asset, "inspect": adapter.inspect(p), "card": load_dataset_card(paths.cards_dir, dataset_id, p), "episodes": adapter.list_episodes(p, limit=limit, offset=offset)}

    @app.get("/api/datasets/{dataset_id}/episodes/{episode_id}/signals")
    def dataset_signals(dataset_id: str, episode_id: str, keys: str | None = None, t_start: float | None = None, t_end: float | None = None, max_points: int = Query(default=1200, ge=50, le=5000)) -> dict[str, Any]:
        _, p, adapter = _resolve_dataset(dataset_id)
        key_list = [k.strip() for k in keys.split(",") if k.strip()] if keys else None
        try:
            return adapter.get_signals(p, episode_id, key_list, t_start, t_end, max_points)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.put("/api/datasets/{dataset_id}/card")
    def update_dataset_card(dataset_id: str, card: dict[str, Any]) -> dict[str, Any]:
        asset, _, _ = _resolve_dataset(dataset_id)
        saved = save_dataset_card(paths.cards_dir, dataset_id, card)
        db.update_asset(dataset_id, meta={**(asset.get("meta") or {}), "card": saved})
        return {"card": saved}

    @app.get("/api/datasets/{dataset_id}/episodes/{episode_id}/media/{camera}")
    def dataset_media(dataset_id: str, episode_id: str, camera: str, request: Request):
        _, p, adapter = _resolve_dataset(dataset_id)
        fp = adapter.get_media_path(p, episode_id, camera)
        if not fp:
            raise HTTPException(status_code=404, detail="Camera media not found")
        return range_file_response(fp, request)

    # --- Papers & Code Service ---

    @app.get("/api/papers/{paper_id}/content")
    def paper_content(paper_id: str) -> dict[str, Any]:
        paper = db.get_asset(paper_id)
        if not paper or paper["kind"] != "paper":
            raise HTTPException(status_code=404, detail="Paper not found")
        p = resolve_local_uri(paper["uri"])
        files = list_asset_files(p, max_files=600) if p and p.exists() else []
        primary_pdf = find_primary_pdf(p, files) if p and p.exists() else None
        pages = extract_pdf_pages(p, paths.cache_dir / "papers" / f"{paper_id}.json") if p and p.exists() else [{"page": 1, "text": paper.get("body", "")}]
        return {
            "paper": paper, "is_dir": bool(p and p.is_dir()), "is_pdf": bool(primary_pdf),
            "primary_pdf": primary_pdf, "files": files, "pages": pages, "card_schema": PAPER_CARD_FIELDS,
        }

    @app.get("/api/papers/{paper_id}/pdf")
    def paper_pdf(paper_id: str, rel: str = ""):
        paper = db.get_asset(paper_id)
        if not paper or paper["kind"] != "paper":
            raise HTTPException(status_code=404, detail="Paper not found")
        p = resolve_local_uri(paper["uri"])
        if not p or not p.exists():
            raise HTTPException(status_code=404, detail="Paper file not found")
        if p.is_dir():
            target_rel = rel or find_primary_pdf(p) or ""
            if not target_rel:
                raise HTTPException(status_code=404, detail="No PDF found in paper folder")
            fp = resolve_safe_subfile(p, target_rel)
        else:
            fp = p
        return FileResponse(fp, media_type="application/pdf" if fp.suffix.lower() == ".pdf" else "text/plain")

    @app.put("/api/papers/{paper_id}/card")
    def save_paper_card(paper_id: str, card: dict[str, Any]) -> dict[str, Any]:
        paper = db.get_asset(paper_id)
        if not paper:
            raise HTTPException(status_code=404, detail="Paper not found")
        meta = dict(paper.get("meta") or {})
        meta["card"] = card
        return db.update_asset(paper_id, meta=meta) or paper

    def _resolve_repo(repo_id: str) -> Path:
        repo = db.get_asset(repo_id)
        if not repo or repo["kind"] != "repo":
            raise HTTPException(status_code=404, detail="Repository not found")
        p = resolve_local_uri(repo["uri"])
        if not p or not p.exists():
            raise HTTPException(status_code=404, detail="Repository directory missing")
        return p

    @app.get("/api/repos/{repo_id}/tree")
    def repo_tree(repo_id: str) -> dict[str, Any]:
        p = _resolve_repo(repo_id)
        return {"files": build_repo_tree(p), "outline": extract_code_outline(p)}

    @app.get("/api/repos/{repo_id}/file")
    def repo_file(repo_id: str, path: str, start_line: int = 1, end_line: int | None = None) -> dict[str, Any]:
        p = _resolve_repo(repo_id)
        try:
            data = read_repo_file(p, path, start_line, end_line)
            data["outline"] = extract_code_outline(p, path)
            return data
        except (FileNotFoundError, PermissionError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/repos/{repo_id}/search")
    def repo_search_api(repo_id: str, q: str) -> dict[str, Any]:
        p = _resolve_repo(repo_id)
        return {"matches": search_repo(p, q)}

    @app.post("/api/repos/{repo_id}/open-editor")
    def open_in_editor(repo_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        p = _resolve_repo(repo_id)
        rel = payload.get("path", "")
        line = int(payload.get("line", 1))
        target = (p / rel).resolve() if rel else p
        editor = cfg_box["cfg"].editor_command or "code"
        try:
            subprocess.Popen([editor, "-g", f"{target}:{line}"])
            return {"opened": True, "command": f"{editor} -g {target}:{line}"}
        except OSError as exc:
            return {"opened": False, "error": str(exc), "path": str(target)}

    # --- Workflows, Memory, Skills & Streaming Agent ---

    @app.get("/api/workflows")
    def list_workflows() -> dict[str, Any]: return {"items": db.list_workflow_runs()}

    @app.post("/api/workflows/run")
    def run_workflow(req: WorkflowReq) -> dict[str, Any]: return workflows.run(req.workflow, req.target_id)

    @app.get("/api/memory")
    def get_memory(project_id: str | None = None) -> dict[str, Any]: return {"content": memory.read_memory(project_id=project_id)}

    @app.put("/api/memory")
    def put_memory(payload: dict[str, str]) -> dict[str, Any]: return {"content": memory.write_memory(payload.get("content", ""))}

    @app.get("/api/memory/pack")
    def get_memory_pack(project_id: str | None = None) -> dict[str, Any]: return memory.pack_status(cfg_box["cfg"], project_id=project_id)

    @app.post("/api/memory/entries")
    def upsert_memory_entry(payload: dict[str, Any]) -> dict[str, Any]: return memory.upsert_entry(payload)

    @app.post("/api/memory/entries/{entry_id}/feedback")
    def feedback_memory_entry(entry_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        updated = memory.record_feedback(entry_id, int(payload.get("delta", 1)), project_id=payload.get("project_id"))
        if not updated:
            raise HTTPException(status_code=404, detail="Memory entry not found")
        return updated

    @app.delete("/api/memory/entries/{entry_id}")
    def delete_memory_entry(entry_id: str, project_id: str | None = None) -> dict[str, Any]: return {"deleted": memory.delete_entry(entry_id, project_id=project_id)}

    @app.post("/api/memory/sleep-now")
    async def sleep_consolidate_now() -> dict[str, Any]: return await memory.run_sleep_consolidation(cfg_box["cfg"])

    @app.post("/api/memory/sleep-steer")
    def sleep_steer(payload: dict[str, Any]) -> dict[str, Any]:
        p = str(payload.get("prompt") or "").strip()
        if not p: raise HTTPException(status_code=400, detail="prompt required")
        return {"queued": True, "pending": memory.steer_sleep(p)}

    @app.post("/api/memory/sleep-stream")
    async def sleep_stream(payload: dict[str, Any]):
        async def _gen():
            try:
                async for ev in memory.stream_sleep_consolidation(cfg_box["cfg"], str(payload.get("prompt") or ""), bool(payload.get("include_radar", True)), project_id=payload.get("project_id")):
                    yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
            except Exception as exc:
                yield f"data: {json.dumps({'type': 'error', 'message': str(exc)}, ensure_ascii=False)}\n\n"
        return StreamingResponse(_gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @app.get("/api/memory/export")
    def export_memory_pack():
        return Response(content=memory.export_pack_zip(), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="robodesk-memory-pack.zip"'})

    @app.post("/api/memory/import")
    async def import_memory_pack(request: Request) -> dict[str, Any]:
        try:
            return memory.import_pack_zip(await request.body())
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/api/demo")
    def clear_demo() -> dict[str, Any]: return {"removed": workspace.clear_demo_assets()}

    @app.get("/api/curator/status")
    def curator_status() -> dict[str, Any]: return memory.curator_status()

    @app.get("/api/radar")
    def get_radar(domain: str = "", q: str = "") -> dict[str, Any]: return memory.list_radar(domain=domain, query=q)

    @app.post("/api/radar/refresh")
    async def refresh_radar() -> dict[str, Any]:
        try: return await memory.refresh_radar(cfg_box["cfg"])
        except Exception as exc: raise HTTPException(status_code=502, detail=str(exc)) from exc

    @app.delete("/api/radar/{paper_id:path}")
    def dismiss_radar_paper(paper_id: str) -> dict[str, Any]: return {"dismissed": memory.dismiss_radar(paper_id)}

    @app.get("/api/skills")
    def list_skills() -> dict[str, Any]:
        skills.reload()
        return {"items": [s.to_public_dict() for s in skills.list_skills()]}

    @app.get("/api/chat/sessions")
    def list_sessions(project_id: str | None = None) -> dict[str, Any]:
        items = db.list_sessions(project_id=project_id)
        if not items:
            items = [db.create_session("New Research Chat", project_id=project_id)]
        return {"items": items}

    @app.post("/api/chat/sessions")
    def create_session(payload: dict[str, Any]) -> dict[str, Any]:
        return db.create_session(payload.get("title") or "New Research Chat", payload.get("project_id"))

    @app.delete("/api/chat/sessions/{session_id}")
    def delete_session(session_id: str) -> dict[str, Any]:
        return {"deleted": db.delete_session(session_id)}

    @app.get("/api/chat/sessions/{session_id}/messages")
    def session_messages(session_id: str) -> dict[str, Any]:
        return {"items": db.list_messages(session_id)}

    @app.post("/api/chat/messages/{message_id}/rate")
    def rate_chat_message(message_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        updated = db.rate_message(message_id, int(payload.get("rating", 0)), str(payload.get("note") or ""))
        if not updated:
            raise HTTPException(status_code=404, detail="Message not found")
        return updated

    @app.post("/api/chat/sessions/{session_id}/stop")
    def stop_chat_session(session_id: str) -> dict[str, Any]:
        return {"stopped": agent.abort_session(session_id)}

    @app.post("/api/chat/upload-image")
    def upload_chat_image(payload: dict[str, Any]) -> dict[str, Any]:
        raw = str(payload.get("data_url") or "")
        m = re.match(r"^data:image/(png|jpeg|jpg|webp|gif);base64,(.+)$", raw, re.S)
        if not m:
            raise HTTPException(status_code=400, detail="Unsupported image format")
        ext = "jpg" if m.group(1) == "jpeg" else m.group(1)
        data = base64.b64decode(m.group(2))
        if len(data) > 10 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Image exceeds 10MB limit")
        up_dir = paths.cache_dir / "uploads"
        up_dir.mkdir(parents=True, exist_ok=True)
        fp = up_dir / f"{new_id('img')}.{ext}"
        fp.write_bytes(data)
        return {"path": str(fp), "name": str(payload.get("filename") or fp.name)}

    @app.post("/api/chat/stream")
    async def chat_stream(req: ChatStreamReq):
        sid = req.session_id
        if not sid or not db.get_session(sid):
            sid = db.create_session("Research Session")["id"]

        async def event_gen():
            yield f"data: {json.dumps({'type': 'session', 'session_id': sid})}\n\n"
            async for ev in agent.stream_turn(sid, req.message, req.viewport, images=req.images):
                yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"

        return StreamingResponse(event_gen(), media_type="text/event-stream")

    @app.websocket("/api/terminal/ws")
    async def terminal_ws(ws: WebSocket, project_id: str | None = None, cols: int = 120, rows: int = 24):
        await ws.accept()
        cwd = Path.home()
        if project_id:
            proj = db.get_asset(project_id)
            p_dir = resolve_local_uri(proj.get("uri")) if proj else None
            if p_dir and p_dir.is_dir():
                cwd = p_dir
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", max(4, rows), max(20, cols), 0, 0))
        env = {**os.environ, "TERM": "xterm-256color", "COLORTERM": "truecolor"}
        shell = os.environ.get("SHELL") or "/bin/bash"
        proc = subprocess.Popen([shell, "-i"], cwd=str(cwd), env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True, close_fds=True)
        os.close(slave)
        loop, q = asyncio.get_running_loop(), asyncio.Queue()

        def _on_read():
            try:
                data = os.read(master, 4096)
                q.put_nowait(data if data else None)
            except OSError:
                q.put_nowait(None)

        loop.add_reader(master, _on_read)

        async def _send_loop():
            while (chunk := await q.get()) is not None:
                await ws.send_text(chunk.decode("utf-8", errors="replace"))

        sender = asyncio.create_task(_send_loop())
        try:
            while True:
                msg = await ws.receive_text()
                if msg.startswith('{"type":"resize"'):
                    try:
                        sz = json.loads(msg)
                        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", max(4, int(sz["rows"])), max(20, int(sz["cols"])), 0, 0))
                        continue
                    except Exception:
                        pass
                os.write(master, msg.encode("utf-8"))
        except (WebSocketDisconnect, OSError, asyncio.CancelledError):
            pass
        finally:
            loop.remove_reader(master)
            sender.cancel()
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGHUP)
            except OSError:
                pass
            if proc.poll() is None:
                proc.terminate()
            os.close(master)

    # Serve built React SPA when present
    dist_dir = paths.repo_root / "web" / "dist"
    if dist_dir.exists():
        app.mount("/assets", StaticFiles(directory=dist_dir / "assets"), name="assets")

        @app.get("/{full_path:path}")
        def serve_spa(full_path: str):
            candidate = dist_dir / full_path
            if full_path and candidate.exists() and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(dist_dir / "index.html", headers={"Cache-Control": "no-cache"})

    return app


def cli() -> None:
    parser = argparse.ArgumentParser(description="RoboDesk — local, agentic, robotics-native research station")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8420)
    parser.add_argument("--workspace", default=None, help="Path to RoboDesk workspace directory")
    parser.add_argument("--demo", action="store_true", help="Seed a sample robotics demo project on first launch")
    args = parser.parse_args()
    os.environ.setdefault("ROBODOSK_MCP_URL", f"http://{args.host}:{args.port}/mcp")
    app = create_app(workspace_root=args.workspace, seed_demo=args.demo)
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    cli()
