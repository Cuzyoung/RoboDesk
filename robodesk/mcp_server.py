"""Standard Model Context Protocol (MCP, JSON-RPC 2.0 Streamable HTTP) server for RoboDesk."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .config import is_forbidden_mount_path, resolve_local_uri
from .data_engine import load_dataset_card
from .db import Database
from .doc_code import extract_code_outline, extract_pdf_pages
from .memory import MemoryService
from .workflows import WorkflowEngine
from .workspace import WorkspaceManager

MCP_PROTOCOL_VERSION = "2025-03-26"

def _t(name: str, desc: str, props: dict[str, Any], req: list[str]) -> dict[str, Any]:
    return {"name": name, "description": desc, "inputSchema": {"type": "object", "properties": props, "required": req}}


MCP_TOOLS = [
    _t("robodesk_search_workspace", "Search projects, datasets, papers, repos, notes, and artifacts in RoboDesk.", {"query": {"type": "string"}, "kind": {"type": "string"}}, ["query"]),
    _t("robodesk_recall_memory", "Recall personal robotics domain priors and past pitfalls matching a query.", {"query": {"type": "string"}, "top_k": {"type": "integer"}}, ["query"]),
    _t("robodesk_save_prior", "Persist a verified portable robotics prior or pitfall fix into memory_pack.", {"domain": {"type": "string"}, "title": {"type": "string"}, "content": {"type": "string"}, "triggers": {"type": "array", "items": {"type": "string"}}, "fix": {"type": "string"}}, ["domain", "title", "content"]),
    _t("robodesk_register_asset", "Register a local dataset, repo, or paper in place onto the active RoboDesk project desk.", {"kind": {"type": "string", "enum": ["dataset", "repo", "paper"]}, "path": {"type": "string"}, "title": {"type": "string"}, "project_id": {"type": "string"}}, ["kind", "path"]),
    _t("robodesk_inspect_dataset", "Inspect a mounted dataset's episodes, dataset_card.yaml, channels, and optional episode signals.", {"dataset_id": {"type": "string"}, "episode_id": {"type": "string"}}, ["dataset_id"]),
    _t("robodesk_audit_dataset", "Run the deterministic robotics quality audit workflow on a registered dataset.", {"dataset_id": {"type": "string"}}, ["dataset_id"]),
    _t("robodesk_read_paper", "Read extracted pages and 12-dimension Robotics Paper Card of a registered paper.", {"paper_id": {"type": "string"}, "start_page": {"type": "integer"}, "end_page": {"type": "integer"}}, ["paper_id"]),
    _t("robodesk_map_repo", "Map a registered robotics repo by role (policy/data/env/config/train_eval) and optional file AST outline.", {"repo_id": {"type": "string"}, "rel_path": {"type": "string"}}, ["repo_id"]),
    _t("robodesk_create_note", "Save a Markdown research note or Markmap mindmap (#/##/-) to the RoboDesk desk.", {"title": {"type": "string"}, "body": {"type": "string"}, "project_id": {"type": "string"}, "tags": {"type": "array", "items": {"type": "string"}}, "open_as_mindmap": {"type": "boolean"}}, ["title", "body"]),
    _t("robodesk_list_skills", "Discover installed RoboDesk domain skills (omit name) or load a specific skill's full SKILL.md.", {"name": {"type": "string"}}, []),
    _t("robodesk_search_radar", "Search RoboDesk's curated high-signal Embodied AI Paper Radar (titles, arXiv/code links, key breakthroughs).", {"query": {"type": "string"}, "domain": {"type": "string"}}, []),
    _t("robodesk_ui_action", "Navigate or highlight a time window / code line on the active RoboDesk Web UI.", {"action": {"type": "string", "enum": ["navigate", "highlight_time_range", "open_artifact", "jump_to_code"]}, "payload": {"type": "object"}}, ["action", "payload"]),
]


class RoboDeskMCPServer:
    """Protocol-compliant MCP handler with code-enforced boundaries and UI action queue."""

    def __init__(self, db: Database, workspace: WorkspaceManager, memory: MemoryService, workflows: WorkflowEngine, skills: Any = None) -> None:
        self.db, self.workspace, self.memory, self.workflows, self.skills = db, workspace, memory, workflows, skills
        self._pending_ui_actions: list[dict[str, Any]] = []

    def drain_ui_actions(self) -> list[dict[str, Any]]:
        items = list(self._pending_ui_actions)
        self._pending_ui_actions.clear()
        return items

    def _call_tool(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "robodesk_search_workspace":
            hits = self.db.search_assets(args.get("query", ""), kind=args.get("kind"), limit=15)
            return {"items": [{"id": a["id"], "kind": a["kind"], "title": a["title"], "uri": a.get("uri")} for a in hits]}
        if name == "robodesk_recall_memory":
            return {"hits": self.memory.recall(args.get("query", ""), top_k=int(args.get("top_k", 4)))}
        if name == "robodesk_save_prior":
            return {"saved": self.memory.upsert_entry(args)}
        if name == "robodesk_register_asset":
            kind, path_str = args["kind"], args["path"]
            if is_forbidden_mount_path(Path(path_str)):
                raise PermissionError("Blocked by RoboDesk mount policy: cannot mount framework core, $HOME, system dirs, or hidden tool caches.")
            proj_id = args.get("project_id")
            if kind == "dataset":
                a = self.workspace.register_dataset(path_str, title=args.get("title"), project_id=proj_id)
                self._pending_ui_actions.append({"action": "navigate", "payload": {"view": "data", "datasetId": a["id"]}})
            elif kind == "repo":
                a = self.workspace.register_repo(path_str, title=args.get("title"), project_id=proj_id)
                self._pending_ui_actions.append({"action": "navigate", "payload": {"view": "code", "repoId": a["id"]}})
            else:
                a = self.workspace.register_paper(args.get("title") or Path(path_str).stem, path_str=path_str, project_id=proj_id)
                self._pending_ui_actions.append({"action": "navigate", "payload": {"view": "papers", "paperId": a["id"]}})
            return {"registered": {"id": a["id"], "kind": a["kind"], "title": a["title"]}}
        if name == "robodesk_inspect_dataset":
            ds = self.db.get_asset(args["dataset_id"])
            p = resolve_local_uri(ds["uri"]) if ds else None
            adp = self.workspace.adapters.resolve(p) if p and p.exists() else None
            if not ds or not p or not adp:
                raise ValueError("Dataset or compatible adapter unavailable")
            out: dict[str, Any] = {"id": ds["id"], "title": ds["title"], "inspect": adp.inspect(p), "card": load_dataset_card(self.workspace.paths.cards_dir, ds["id"], p), "episodes": adp.list_episodes(p, limit=25)}
            if args.get("episode_id"):
                out["signals"] = adp.get_signals(p, args["episode_id"], max_points=80)
            return out
        if name == "robodesk_audit_dataset":
            return self.workflows.run("dataset_quality_audit", args["dataset_id"])
        if name == "robodesk_read_paper":
            paper = self.db.get_asset(args["paper_id"])
            if not paper or paper["kind"] != "paper":
                raise ValueError("Paper not found")
            p = resolve_local_uri(paper.get("uri"))
            pages = extract_pdf_pages(p, self.workspace.paths.cache_dir / "papers" / f"{paper['id']}.json") if p and p.exists() else [{"page": 1, "text": paper.get("body", "")}]
            s, e = max(1, int(args.get("start_page", 1))), int(args.get("end_page", 3))
            return {"id": paper["id"], "title": paper["title"], "card": (paper.get("meta") or {}).get("card"), "pages": [pg for pg in pages if s <= pg["page"] <= e]}
        if name == "robodesk_map_repo":
            repo = self.db.get_asset(args["repo_id"])
            p = resolve_local_uri(repo["uri"]) if repo else None
            if not repo or not p or not p.exists():
                raise ValueError("Repository not found")
            return {"id": repo["id"], "title": repo["title"], "outline": extract_code_outline(p, args.get("rel_path"))}
        if name == "robodesk_create_note":
            note = self.db.create_asset("note", args["title"], project_id=args.get("project_id"), summary=args["body"][:160], tags=args.get("tags") or ["idea"], body=args["body"])
            self.memory.sync_note_file_and_links(note)
            view = "mindmap" if args.get("open_as_mindmap") or "\n## " in args["body"] else "mind"
            self._pending_ui_actions.append({"action": "navigate", "payload": {"view": view, "noteId": note["id"]}})
            return {"note_id": note["id"], "title": note["title"]}
        if name == "robodesk_list_skills":
            all_s = self.skills.list_skills() if self.skills else []
            if args.get("name"):
                match = next((s for s in all_s if s.name == args["name"]), None)
                if not match:
                    raise ValueError(f"Skill not found: {args['name']}")
                return {**match.to_public_dict(), "instructions": match.instructions}
            return {"skills": [{"name": s.name, "category": s.category, "maturity": s.maturity, "description": s.description, "source_path": s.source_path} for s in all_s]}
        if name == "robodesk_search_radar":
            res = self.memory.list_radar(domain=str(args.get("domain") or ""), query=str(args.get("query") or ""))
            return {"items": res["items"][:20], "last_refreshed_at": res["last_refreshed_at"]}
        if name == "robodesk_ui_action":
            act = {"action": args["action"], "payload": args.get("payload") or {}}
            self._pending_ui_actions.append(act)
            return {"queued": act}
        raise ValueError(f"Unknown MCP tool: {name}")

    def handle_rpc(self, payload: dict[str, Any]) -> dict[str, Any] | None:
        rpc_id = payload.get("id")
        method = payload.get("method", "")
        params = payload.get("params") or {}

        if method == "notifications/initialized":
            return None
        if method == "initialize":
            return {
                "jsonrpc": "2.0", "id": rpc_id,
                "result": {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "robodesk", "version": "0.1.0"},
                },
            }
        if method == "tools/list":
            return {"jsonrpc": "2.0", "id": rpc_id, "result": {"tools": MCP_TOOLS}}
        if method == "tools/call":
            try:
                out = self._call_tool(params.get("name", ""), params.get("arguments") or {})
                return {
                    "jsonrpc": "2.0", "id": rpc_id,
                    "result": {"content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False)}]},
                }
            except Exception as exc:
                return {
                    "jsonrpc": "2.0", "id": rpc_id,
                    "result": {"isError": True, "content": [{"type": "text", "text": f"Error: {exc}"}]},
                }
        return {"jsonrpc": "2.0", "id": rpc_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}
