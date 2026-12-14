"""Standard Model Context Protocol (MCP, JSON-RPC 2.0 Streamable HTTP) server for RoboDesk."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .config import is_within_framework
from .db import Database
from .memory import MemoryService
from .workflows import WorkflowEngine
from .workspace import WorkspaceManager

MCP_PROTOCOL_VERSION = "2025-03-26"

def _t(name: str, desc: str, props: dict[str, Any], req: list[str]) -> dict[str, Any]:
    return {"name": name, "description": desc, "inputSchema": {"type": "object", "properties": props, "required": req}}


MCP_TOOLS = [
    _t("robodesk_search_workspace", "Search projects, datasets, papers, repos, notes, and artifacts in RoboDesk.",
       {"query": {"type": "string"}, "kind": {"type": "string"}}, ["query"]),
    _t("robodesk_recall_memory", "Recall personal robotics domain priors and past pitfalls matching a query.",
       {"query": {"type": "string"}, "top_k": {"type": "integer"}}, ["query"]),
    _t("robodesk_register_asset", "Register a local dataset, repo, or paper in place onto the active RoboDesk project desk.",
       {"kind": {"type": "string", "enum": ["dataset", "repo", "paper"]}, "path": {"type": "string"}, "title": {"type": "string"}, "project_id": {"type": "string"}}, ["kind", "path"]),
    _t("robodesk_create_note", "Save a Markdown research note or Markmap mindmap (#/##/-) to the RoboDesk desk.",
       {"title": {"type": "string"}, "body": {"type": "string"}, "project_id": {"type": "string"}, "tags": {"type": "array", "items": {"type": "string"}}, "open_as_mindmap": {"type": "boolean"}}, ["title", "body"]),
    _t("robodesk_audit_dataset", "Run the deterministic robotics quality audit workflow on a registered dataset.",
       {"dataset_id": {"type": "string"}}, ["dataset_id"]),
    _t("robodesk_ui_action", "Navigate or highlight a time window / code line on the active RoboDesk Web UI.",
       {"action": {"type": "string", "enum": ["navigate", "highlight_time_range", "open_artifact", "jump_to_code"]}, "payload": {"type": "object"}}, ["action", "payload"]),
]


class RoboDeskMCPServer:
    """Protocol-compliant MCP handler with code-enforced boundaries and UI action queue."""

    def __init__(
        self, db: Database, workspace: WorkspaceManager, memory: MemoryService, workflows: WorkflowEngine
    ) -> None:
        self.db = db
        self.workspace = workspace
        self.memory = memory
        self.workflows = workflows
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

        if name == "robodesk_register_asset":
            kind, path_str = args["kind"], args["path"]
            if is_within_framework(Path(path_str)):
                raise PermissionError("Cannot mount RoboDesk framework internals as a mutable user asset.")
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

        if name == "robodesk_create_note":
            note = self.db.create_asset(
                "note", args["title"], project_id=args.get("project_id"),
                summary=args["body"][:160], tags=args.get("tags") or ["idea"], body=args["body"],
            )
            self.memory.sync_note_file_and_links(note)
            view = "mindmap" if args.get("open_as_mindmap") or "\n## " in args["body"] else "mind"
            self._pending_ui_actions.append({"action": "navigate", "payload": {"view": view, "noteId": note["id"]}})
            return {"note_id": note["id"], "title": note["title"]}

        if name == "robodesk_audit_dataset":
            return self.workflows.run("dataset_quality_audit", args["dataset_id"])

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
