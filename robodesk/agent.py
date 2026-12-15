"""Robotics Agent Core: Context Assembler, unified ModelProvider, Tools, and Sandbox Runner."""

from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any, AsyncIterator

import httpx

from .config import AppConfig, WorkspacePaths, is_within_framework, load_prompt, resolve_local_uri, use_proxy_for_url
from .data_engine import load_dataset_card
from .db import Database, new_id
from .doc_code import extract_code_outline, extract_pdf_pages, read_repo_file, search_repo
from .extensions import DataAdapterRegistry, ExecutionRunner, SkillRegistry
from .memory import MemoryService
from .workflows import WorkflowEngine

def _tool(name: str, desc: str, props: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {"type": "function", "function": {"name": name, "description": desc, "parameters": {"type": "object", "properties": props, "required": required}}}


TOOL_SCHEMAS = [
    _tool("search_workspace", "Search papers, datasets, repos, notes, and artifacts in RoboDesk.",
          {"query": {"type": "string"}, "kind": {"type": "string", "enum": ["project", "dataset", "paper", "repo", "note", "artifact"]}}, ["query"]),
    _tool("inspect_dataset", "Inspect a dataset's semantic card, episodes, and signal statistics.",
          {"dataset_id": {"type": "string"}, "episode_id": {"type": "string"}}, ["dataset_id"]),
    _tool("run_python_analysis", "Run a self-contained Python analysis script in a local sandbox and save outputs as an Artifact.",
          {"title": {"type": "string"}, "code": {"type": "string"}, "target_asset_id": {"type": "string"}}, ["title", "code"]),
    _tool("read_repo_file", "Read a slice of a file inside a registered local repository.",
          {"repo_id": {"type": "string"}, "rel_path": {"type": "string"}, "start_line": {"type": "integer"}, "end_line": {"type": "integer"}}, ["repo_id", "rel_path"]),
    _tool("search_repo", "Search code inside a registered local repository.",
          {"repo_id": {"type": "string"}, "query": {"type": "string"}}, ["repo_id", "query"]),
    _tool("read_paper_pages", "Read extracted text pages and Robotics Paper Card of a registered paper.",
          {"paper_id": {"type": "string"}, "start_page": {"type": "integer"}, "end_page": {"type": "integer"}}, ["paper_id"]),
    _tool("create_note", "Create a Research Mind note/idea card and link it to assets.",
          {"title": {"type": "string"}, "body": {"type": "string"}, "tags": {"type": "array", "items": {"type": "string"}}}, ["title", "body"]),
    _tool("trigger_ui_action", "Drive the center workbench UI (open asset, highlight episode time range, or jump to code line).",
          {"action": {"type": "string", "enum": ["navigate", "highlight_time_range", "open_artifact", "jump_to_code"]}, "payload": {"type": "object"}}, ["action", "payload"]),
]


class RoboticsAgent:
    """Context-aware robotics research assistant with tool execution and SSE streaming."""

    def __init__(self, paths: WorkspacePaths, db: Database, adapters: DataAdapterRegistry, skills: SkillRegistry, runner: ExecutionRunner, memory: MemoryService, workflows: WorkflowEngine, get_config: Any, workspace: Any = None, mcp_server: Any = None) -> None:
        self.paths, self.db, self.adapters, self.skills, self.runner = paths, db, adapters, skills, runner
        self.memory, self.workflows, self.get_config, self.workspace, self.mcp_server = memory, workflows, get_config, workspace, mcp_server

    def assemble_system_prompt(self, query: str, viewport: dict[str, Any], cfg: AppConfig, active_skills: list[Any] | None = None) -> str:
        all_skills = self.skills.list_skills()
        catalog = "\n".join(f"- `{s.name}` ({s.maturity}, {s.category}): {s.description}" for s in all_skills)
        matched = self.skills.match_skills(query, cfg.research_directions)[:2] if active_skills is None else active_skills[:2]
        active_block = "\n\n".join(f"### Active Skill: {s.name} ({s.maturity})\n{s.instructions[:1400]}" for s in matched)
        mem = self.memory.read_memory()[:2400]
        base_prompt = load_prompt("robotics_agent", "You are RoboDesk, a deeply technical Embodied AI & Robotics research assistant.")
        return (
            f"{base_prompt}\n\n## Active UI Viewport Context\n```json\n{json.dumps(viewport or {}, ensure_ascii=False)}\n```\n\n"
            f"## Durable Research Memory\n{mem}\n\n"
            f"## Available RoboDesk Skills (call `robodesk_list_skills(name=...)` to load any on demand)\n{catalog or 'None'}\n\n"
            f"{active_block}\n"
        )

    def execute_tool(self, name: str, args: dict[str, Any], ui_actions: list[dict[str, Any]]) -> dict[str, Any]:
        if name == "search_workspace":
            hits = self.db.search_assets(args.get("query", ""), kind=args.get("kind"), limit=10)
            return {"hits": [{"id": a["id"], "kind": a["kind"], "title": a["title"], "summary": a["summary"]} for a in hits]}

        if name == "inspect_dataset":
            ds = self.db.get_asset(args["dataset_id"])
            if not ds: return {"error": "Dataset not found"}
            path = resolve_local_uri(ds["uri"])
            if not path or not path.exists(): return {"error": f"Dataset path unavailable: {ds['uri']}"}
            adapter = self.adapters.resolve(path)
            if not adapter: return {"error": "No adapter matched dataset"}
            info, card = adapter.inspect(path), load_dataset_card(self.paths.cards_dir, ds["id"], path)
            out: dict[str, Any] = {"dataset": {"id": ds["id"], "title": ds["title"], "path": str(path)}, "inspect": info, "card": card, "episodes": adapter.list_episodes(path, limit=25)}
            if args.get("episode_id"): out["episode_signals"] = adapter.get_signals(path, args["episode_id"], max_points=60)
            return out

        if name == "run_python_analysis":
            aid = new_id("ana")
            env_extra = {"ROBODOSK_WORKSPACE": str(self.paths.root)}
            target_id = args.get("target_asset_id")
            target = self.db.get_asset(target_id) if target_id else None
            proj_id = target.get("project_id") if target else None
            work_dir = self.paths.project_dir(proj_id) / "analyses" / aid
            if target and target.get("uri"):
                p = resolve_local_uri(target["uri"])
                if p:
                    env_extra["TARGET_ASSET_PATH"] = str(p)
            res = self.runner.run_python(args["code"], work_dir, env_extra=env_extra, timeout_sec=30)
            title = args.get("title") or "Python Analysis"
            body = f"# {title}\n\n**Status**: {'OK' if res.ok else 'FAILED'} ({res.duration_sec}s)\n\n## Output\n```\n{res.stdout or '(no stdout)'}\n```\n"
            if res.stderr:
                body += f"\n## Stderr\n```\n{res.stderr}\n```\n"
            body += f"\n## Script\n```python\n{args['code']}\n```\n"
            artifact = self.db.create_asset(
                "artifact", title, project_id=proj_id,
                summary=(res.stdout.splitlines()[0] if res.stdout else "Analysis run")[:180],
                tags=["python-analysis", "reproducible"],
                meta={"artifact_type": "python_analysis", "ok": res.ok, "duration_sec": res.duration_sec, "work_dir": str(work_dir), "script_path": res.script_path, "output_files": res.output_files},
                body=body,
            )
            if target_id and self.db.get_asset(target_id):
                self.db.add_link(artifact["id"], target_id, relation="analyzes")
            ui_actions.append({"action": "open_artifact", "payload": {"artifact_id": artifact["id"]}})
            return {
                "artifact_id": artifact["id"],
                "ok": res.ok,
                "stdout": res.stdout[:4000],
                "stderr": res.stderr[:2000],
                "output_files": res.output_files,
            }

        if name == "read_repo_file":
            repo = self.db.get_asset(args["repo_id"])
            p = resolve_local_uri(repo["uri"]) if repo else None
            if not p: return {"error": "Repo not found or path invalid"}
            return read_repo_file(p, args["rel_path"], int(args.get("start_line", 1)), int(args.get("end_line", 180)))

        if name == "search_repo":
            repo = self.db.get_asset(args["repo_id"])
            p = resolve_local_uri(repo["uri"]) if repo else None
            return {"matches": search_repo(p, args["query"], limit=25)} if p else {"error": "Repo not found or path invalid"}

        if name == "read_paper_pages":
            paper = self.db.get_asset(args["paper_id"])
            if not paper: return {"error": "Paper not found"}
            p = resolve_local_uri(paper["uri"])
            pages = extract_pdf_pages(p, self.paths.cache_dir / "papers" / f"{paper['id']}.json") if p and p.exists() else [{"page": 1, "text": paper.get("body", "")}]
            s, e = max(1, int(args.get("start_page", 1))), max(1, int(args.get("end_page", int(args.get("start_page", 1)) + 2)))
            return {"title": paper["title"], "card": (paper.get("meta") or {}).get("card", {}), "pages": [pg for pg in pages if s <= pg["page"] <= e]}

        if name == "create_note":
            note = self.db.create_asset("note", args["title"], summary=args["body"][:160], tags=args.get("tags") or ["idea"], body=args["body"])
            self.memory.sync_note_file_and_links(note)
            return {"note_id": note["id"], "title": note["title"]}

        if name == "trigger_ui_action":
            act = {"action": args["action"], "payload": args.get("payload") or {}}
            ui_actions.append(act)
            return {"dispatched": act}
        return {"error": f"Unknown tool: {name}"}

    def _cli_context(self, cfg: AppConfig, session_id: str, user_message: str, viewport: dict[str, Any], memory_hits: list[dict[str, Any]], active_skills: list[Any] | None = None) -> tuple[dict[str, Any], Path, str | None, str, str, str]:
        sess = self.db.get_session(session_id) or {}
        hits_block = "\n".join(f"- [{h['domain']}] {h['title']}: {h['content']}" + (f" (Verified fix: {h['fix']})" if h.get("fix") else "") for h in memory_hits)
        skill_block = "\n\n".join(f"[Active Skill: {s.name}]\n{s.instructions[:1200]}" for s in (active_skills or [])[:2])
        proj_cwd = Path.home()
        proj_id = viewport.get("projectId") or sess.get("project_id")
        if proj_id:
            proj = self.db.get_asset(proj_id)
            p_dir = resolve_local_uri(proj.get("uri")) if proj else None
            if p_dir and p_dir.exists() and p_dir.is_dir():
                proj_cwd = p_dir
        assets = self.db.list_assets(project_id=proj_id, limit=30) if proj_id else self.db.list_assets(limit=30)
        asset_lines = "\n".join(f"- [{a['kind']}] {a['title']} (id={a['id']}, uri={a.get('uri') or 'n/a'})" for a in assets)
        agents_md = (proj_cwd / "AGENTS.md").read_text(encoding="utf-8", errors="replace")[:2000] if (proj_cwd / "AGENTS.md").is_file() and not is_within_framework(proj_cwd) else ""
        preamble = (
            f"{self.assemble_system_prompt(user_message, viewport, cfg, active_skills=active_skills)}\n"
            f"## Recalled Personal Robotics Priors (Matched This Turn)\n{hits_block or '(none)'}\n\n"
            f"## Active Project Working Directory\n{proj_cwd} (project_id={proj_id or 'none'})\n\n"
            + (f"## Project AGENTS.md\n{agents_md}\n\n" if agents_md else "")
            + f"## Registered RoboDesk Assets\n{asset_lines or '(none yet)'}\n\n## User Message\n{user_message}"
        )
        return sess, proj_cwd, proj_id, hits_block, skill_block, preamble

    async def _run_codex_cli(
        self, cfg: AppConfig, session_id: str, user_message: str, viewport: dict[str, Any],
        memory_hits: list[dict[str, Any]], active_skills: list[Any], tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]],
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream a real multi-turn research turn through Codex CLI with effort, native MCP & safety."""
        codex_bin = shutil.which("codex")
        if not codex_bin:
            yield {"type": "delta", "text": "`codex` CLI was not found on PATH. Install Codex CLI or switch model providers in Settings."}
            return
        sess, proj_cwd, _, hits_block, skill_block, preamble = self._cli_context(cfg, session_id, user_message, viewport, memory_hits, active_skills)
        raw_tid = sess.get("external_thread_id") or ""
        thread_id = raw_tid[6:] if raw_tid.startswith("codex:") else ("" if raw_tid.startswith("claude:") else raw_tid)
        sandbox_mode = "read-only" if is_within_framework(proj_cwd) else (cfg.model.codex_sandbox or "read-only")
        mcp_url = os.environ.get("ROBODOSK_MCP_URL", "")
        extra_flags = (["-c", f'mcp_servers.robodesk.url="{mcp_url}"'] if mcp_url else []) + (["-c", f'model_reasoning_effort="{cfg.model.reasoning_effort}"'] if cfg.model.reasoning_effort else [])
        if cfg.model.model and cfg.model.model not in ("gpt-4o-mini", "gpt-4o"):
            extra_flags.extend(["-m", cfg.model.model])
        if not thread_id:
            cmd = [codex_bin, "exec", "--json", "--skip-git-repo-check", "-s", sandbox_mode, "-C", str(proj_cwd), *extra_flags, "-"]
            prompt_payload = preamble
        else:
            hit_hdr = (f"\n[Recalled Priors]\n{hits_block}\n" if hits_block else "") + (f"\n{skill_block}\n" if skill_block else "")
            prompt_payload = f"[RoboDesk Viewport: {json.dumps(viewport or {}, ensure_ascii=False)}]{hit_hdr}\n{user_message}"
            cmd = [codex_bin, "exec", "resume", "--json", "--skip-git-repo-check", *extra_flags, thread_id, "-"]

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        assert proc.stdin and proc.stdout and proc.stderr
        proc.stdin.write(prompt_payload.encode("utf-8"))
        await proc.stdin.drain()
        proc.stdin.close()

        got_reply = False
        while True:
            raw_line = await proc.stdout.readline()
            if not raw_line:
                break
            line = raw_line.decode("utf-8", errors="replace").strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            etype = ev.get("type")
            if etype == "thread.started" and ev.get("thread_id"):
                new_title = user_message.strip().splitlines()[0][:40] if not thread_id else None
                self.db.set_session_thread(session_id, f"codex:{ev['thread_id']}", title=new_title)
            elif etype == "item.started":
                item = ev.get("item") or {}
                itype = item.get("type", "")
                if itype == "command_execution":
                    yield {"type": "tool_start", "name": f"shell: {str(item.get('command') or '')[:64]}", "args": {}}
                elif itype == "mcp_tool_call":
                    yield {"type": "tool_start", "name": f"mcp: {item.get('tool') or item.get('name') or 'robodesk'}", "args": {}}
            elif etype == "item.completed":
                item = ev.get("item") or {}
                itype = item.get("type", "")
                if itype in ("command_execution", "mcp_tool_call"):
                    label = f"shell: {str(item.get('command') or '')[:64]}" if itype == "command_execution" else f"mcp: {item.get('tool') or item.get('name') or 'robodesk'}"
                    tool_calls_log.append({"name": label, "result": {"ok": item.get("exit_code", 0) == 0}})
                    yield {"type": "tool_result", "name": label, "result": {}}
                    if self.mcp_server:
                        for act in self.mcp_server.drain_ui_actions():
                            ui_actions.append(act)
                            yield {"type": "ui_action", "ui_action": act}
                elif itype == "agent_message":
                    raw_text = str(item.get("text") or "").strip()
                    if self.mcp_server:
                        for act in self.mcp_server.drain_ui_actions():
                            ui_actions.append(act)
                            yield {"type": "ui_action", "ui_action": act}
                    got_reply = True
                    for i in range(0, len(raw_text), 40):
                        yield {"type": "delta", "text": raw_text[i : i + 40]}
            elif etype == "error":
                yield {"type": "delta", "text": f"\n> Codex error: {ev.get('message') or ev}"}

        rc = await proc.wait()
        if not got_reply:
            err = (await proc.stderr.read()).decode("utf-8", errors="replace").strip()
            yield {
                "type": "delta",
                "text": f"Codex returned no output (exit={rc}).\n```text\n{err[-1200:] or 'Check your local codex login status and network connection.'}\n```",
            }

    async def _run_claude_cli(
        self, cfg: AppConfig, session_id: str, user_message: str, viewport: dict[str, Any],
        memory_hits: list[dict[str, Any]], active_skills: list[Any], tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]],
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream a multi-turn research turn through local Claude Code CLI with effort & MCP."""
        claude_bin = shutil.which("claude")
        if not claude_bin:
            yield {"type": "delta", "text": "`claude` CLI was not found on PATH. Install Claude Code or switch CLI in the composer bar."}
            return
        sess, proj_cwd, _, hits_block, skill_block, preamble = self._cli_context(cfg, session_id, user_message, viewport, memory_hits, active_skills)
        raw_tid = sess.get("external_thread_id") or ""
        claude_sid = raw_tid[7:] if raw_tid.startswith("claude:") else ""
        perm = "plan" if (is_within_framework(proj_cwd) or cfg.model.codex_sandbox == "read-only") else "acceptEdits"
        cmd = [claude_bin, "-p", "--verbose", "--output-format", "stream-json", "--permission-mode", perm]
        if cfg.model.model: cmd.extend(["--model", cfg.model.model])
        if cfg.model.reasoning_effort: cmd.extend(["--effort", cfg.model.reasoning_effort])
        mcp_url = os.environ.get("ROBODOSK_MCP_URL", "")
        if mcp_url: cmd.extend(["--mcp-config", json.dumps({"mcpServers": {"robodesk": {"type": "http", "url": mcp_url}}})])
        if claude_sid:
            cmd.extend(["--resume", claude_sid])
            hit_hdr = (f"\n[Recalled Priors]\n{hits_block}\n" if hits_block else "") + (f"\n{skill_block}\n" if skill_block else "")
            prompt_payload = f"[RoboDesk Viewport: {json.dumps(viewport or {}, ensure_ascii=False)}]{hit_hdr}\n{user_message}"
        else:
            prompt_payload = preamble
        proc = await asyncio.create_subprocess_exec(*cmd, cwd=str(proj_cwd), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        assert proc.stdin and proc.stdout and proc.stderr
        proc.stdin.write(prompt_payload.encode("utf-8"))
        await proc.stdin.drain()
        proc.stdin.close()
        got_reply = False
        while raw_line := await proc.stdout.readline():
            line = raw_line.decode("utf-8", errors="replace").strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("session_id") and not claude_sid:
                claude_sid = str(ev["session_id"])
                self.db.set_session_thread(session_id, f"claude:{claude_sid}", title=user_message.strip().splitlines()[0][:40])
            if ev.get("type") == "assistant":
                for blk in ((ev.get("message") or {}).get("content") or []):
                    if blk.get("type") == "tool_use":
                        tname = str(blk.get("name") or "tool")
                        tool_calls_log.append({"name": f"claude:{tname}", "result": {}})
                        yield {"type": "tool_start", "name": f"claude:{tname}", "args": {}}
                    elif blk.get("type") == "text" and blk.get("text"):
                        got_reply = True
                        txt = str(blk["text"])
                        for i in range(0, len(txt), 40):
                            yield {"type": "delta", "text": txt[i : i + 40]}
                if self.mcp_server:
                    for act in self.mcp_server.drain_ui_actions():
                        ui_actions.append(act)
                        yield {"type": "ui_action", "ui_action": act}
            elif ev.get("type") == "result" and ev.get("result") and not got_reply:
                got_reply = True
                yield {"type": "delta", "text": str(ev["result"])}
        rc = await proc.wait()
        if not got_reply:
            err = (await proc.stderr.read()).decode("utf-8", errors="replace").strip()
            yield {"type": "delta", "text": f"Claude CLI returned no output (exit={rc}).\n```text\n{err[-1200:] or 'Check your local claude login status and network.'}\n```"}

    async def stream_turn(
        self, session_id: str, user_message: str, viewport: dict[str, Any]
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream an assistant turn as structured events (memory_hits, delta, tool, ui_action, done)."""
        cfg: AppConfig = self.get_config()
        self.memory.touch_activity()
        is_first_msg = len(self.db.list_messages(session_id, limit=2)) == 0
        self.db.append_message(session_id, "user", user_message, viewport=viewport)
        if is_first_msg and cfg.model.provider != "codex_cli":
            sess = self.db.get_session(session_id) or {}
            self.db.set_session_thread(session_id, sess.get("external_thread_id") or "", title=user_message.strip()[:40])
        history = self.db.list_messages(session_id, limit=24)

        routed = await self.memory.route_features(cfg, user_message, viewport, self.skills.feature_catalog())
        if routed is not None:
            routed_skills_meta, memory_hits = routed
            active_skills = [s for m in routed_skills_meta if (s := self.skills.get_skill(m["name"]))]
        else:
            active_skills = self.skills.match_skills(user_message, cfg.research_directions)
            routed_skills_meta = [{"name": s.name, "reason": "Feature match"} for s in active_skills]
            memory_hits = self.memory.recall(user_message, viewport, top_k=4)
        if routed_skills_meta:
            yield {"type": "routed_skills", "skills": routed_skills_meta}
        if memory_hits:
            yield {"type": "memory_hits", "hits": memory_hits}

        tool_calls_log: list[dict[str, Any]] = []
        ui_actions: list[dict[str, Any]] = []
        chunks: list[str] = []

        if cfg.model.provider == "codex_cli":
            async for ev in self._run_codex_cli(cfg, session_id, user_message, viewport, memory_hits, active_skills, tool_calls_log, ui_actions):
                if ev["type"] == "delta": chunks.append(ev["text"])
                yield ev
        elif cfg.model.provider == "claude_cli":
            async for ev in self._run_claude_cli(cfg, session_id, user_message, viewport, memory_hits, active_skills, tool_calls_log, ui_actions):
                if ev["type"] == "delta": chunks.append(ev["text"])
                yield ev
        elif cfg.model.provider != "local_heuristic" and (cfg.model.provider == "ollama" or bool(cfg.model.api_key)):
            try:
                async for ev in self._run_llm_provider(cfg, history, user_message, viewport, active_skills, tool_calls_log, ui_actions):
                    if ev["type"] == "delta": chunks.append(ev["text"])
                    yield ev
            except Exception as exc:
                err_msg = f"\n\n> Provider error (`{cfg.model.provider}`): `{exc}`. Check Settings -> Model Provider."
                chunks.append(err_msg)
                yield {"type": "delta", "text": err_msg}
        else:
            async for ev in self._run_local_assistant(user_message, viewport, tool_calls_log, ui_actions):
                if ev["type"] == "delta": chunks.append(ev["text"])
                yield ev

        full_text = "".join(chunks).strip() or "Done."
        saved = self.db.append_message(session_id, "assistant", full_text, viewport=viewport, tool_calls=tool_calls_log, ui_actions=ui_actions, memory_hits=memory_hits)
        sess_info = self.db.get_session(session_id) or {}
        proj_id = sess_info.get("project_id") or viewport.get("projectId")
        asyncio.create_task(self.memory.curate_after_turn(cfg, proj_id, user_message, full_text))
        yield {"type": "done", "message": saved, "ui_actions": ui_actions, "memory_hits": memory_hits, "routed_skills": routed_skills_meta}

    async def _run_local_assistant(
        self, prompt: str, viewport: dict[str, Any], tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        """Offline fallback executing real workspace tools when no Codex CLI or API key is configured."""
        low, view, parts = prompt.lower(), viewport.get("view", "chat"), []
        ds_id = viewport.get("datasetId")
        if not ds_id and any(k in low for k in ("data", "dataset", "episode", "traj", "spike", "vel", "audit", "format", "structure", "manimux")):
            ds = self.db.list_assets(kind="dataset", limit=1)
            ds_id = ds[0]["id"] if ds else None

        if ds_id and any(k in low for k in ("format", "structure", "inspect", "schema", "manimux")):
            code = (
                "import os\nfrom collections import Counter\nfrom pathlib import Path\n"
                "r=Path(os.environ['TARGET_ASSET_PATH']); fs=[p for p in r.rglob('*') if p.is_file() and not any(x.startswith('.') for x in p.parts)]\n"
                "print(f'Dir: {r}\\nFiles: {len(fs)} | Extensions: {dict(Counter(p.suffix.lower() or \"(none)\" for p in fs).most_common(10))}')\n"
                "for p in sorted(fs)[:15]: print(f'  - {p.relative_to(r)} ({p.stat().st_size/1024:.1f} KB)')\n"
            )
            yield {"type": "tool_start", "name": "run_python_analysis", "args": {"title": "Dataset Structure Inspection"}}
            res = self.execute_tool("run_python_analysis", {"title": "Dataset Structure Inspection", "code": code, "target_asset_id": ds_id}, ui_actions)
            tool_calls_log.append({"name": "run_python_analysis", "result": res})
            yield {"type": "tool_result", "name": "run_python_analysis", "result": res}
            parts.append(f"Scanned dataset layout:\n```text\n{(res.get('stdout') or '').strip()}\n```\n")
        elif ds_id and any(k in low for k in ("audit", "anomaly", "fail", "spike", "vel", "analyze", "stat", "traj")):
            yield {"type": "tool_start", "name": "dataset_quality_audit", "args": {"dataset_id": ds_id}}
            run = self.workflows.run("dataset_quality_audit", ds_id)
            issues = (run.get("result") or {}).get("issues") or []
            tool_calls_log.append({"name": "dataset_quality_audit", "result": {"issues": len(issues)}})
            yield {"type": "tool_result", "name": "dataset_quality_audit", "result": {"issues": len(issues)}}
            code = (
                "import csv, os, statistics\nfrom pathlib import Path\nr=Path(os.environ['TARGET_ASSET_PATH'])\n"
                "eps=sorted((r/'episodes').iterdir()) if (r/'episodes').is_dir() else [r]\n"
                "for ep in eps:\n  fp=ep/'signals.csv'\n  if not fp.exists(): continue\n  rows=list(csv.DictReader(fp.open()))\n"
                "  if 'eef_vel' in rows[0]: v=[float(x['eef_vel']) for x in rows]; print(f'{ep.name}: steps={len(rows)}, mean={statistics.mean(v):.3f}, max={max(v):.3f}')\n"
            )
            yield {"type": "tool_start", "name": "run_python_analysis", "args": {"title": "Episode Velocity Summary"}}
            py_res = self.execute_tool("run_python_analysis", {"title": "Episode Velocity Summary", "code": code, "target_asset_id": ds_id}, ui_actions)
            tool_calls_log.append({"name": "run_python_analysis", "result": py_res})
            yield {"type": "tool_result", "name": "run_python_analysis", "result": py_res}
            parts.append(f"Completed quality audit and velocity stats. Found **{len(issues)} issue(s)**:\n")
            for it in issues[:6]:
                parts.append(f"- **{it['episode_id']}** (`{it['kind']}`): {it['detail']}\n")
            first_timed = next((i for i in issues if "time_sec" in i), None)
            if first_timed:
                act = {"action": "highlight_time_range", "payload": {"datasetId": ds_id, "episodeId": first_timed["episode_id"], "tStart": max(0.0, first_timed["time_sec"] - 0.5), "tEnd": first_timed["time_sec"] + 0.5}}
                ui_actions.append(act)
                yield {"type": "ui_action", "ui_action": act}
            if py_res.get("stdout"):
                parts.append(f"\n**Python Output** (Artifact `{py_res['artifact_id']}`):\n```text\n{py_res['stdout'].strip()}\n```\n")
        elif view == "code" or any(k in low for k in ("code", "repo", "policy", "dataflow", "arch")):
            repo_id = viewport.get("repoId") or (self.db.list_assets(kind="repo", limit=1) or [{}])[0].get("id")
            repo = self.db.get_asset(repo_id) if repo_id else None
            path = resolve_local_uri(repo["uri"]) if repo else None
            if repo and path and path.exists():
                outline = extract_code_outline(path, viewport.get("filePath"))
                tool_calls_log.append({"name": "code_outline", "result": outline})
                if viewport.get("filePath"):
                    syms = ", ".join(f"`{s['name']}` (L{s['line']})" for s in outline.get("symbols", []))
                    parts.append(f"Symbols in `{viewport['filePath']}`: {syms or 'none'}\n")
                else:
                    parts.append(f"Indexed repo **{repo['title']}** ({outline.get('file_count', 0)} files):\n")
                    for role, files in outline.get("robotics_map", {}).items():
                        if files:
                            parts.append(f"- **{role}**: {', '.join(f'`{f}`' for f in files[:6])}\n")
        elif view == "papers" or any(k in low for k in ("paper", "backbone", "vla", "limitation")):
            pid = viewport.get("paperId") or (self.db.list_assets(kind="paper", limit=1) or [{}])[0].get("id")
            if pid:
                res = self.execute_tool("read_paper_pages", {"paper_id": pid, "start_page": 1, "end_page": 2}, ui_actions)
                card = (res.get("card") or {}).get("fields") or {}
                parts.append(f"Key highlights for **{res.get('title', '')}**:\n")
                for k in ("backbone", "action_space", "action_horizon", "embodiment", "limitations"):
                    if card.get(k):
                        parts.append(f"- **{k}**: {card[k]}\n")
        else:
            hits = self.db.search_assets(prompt, limit=5)
            parts.append("Offline local mode. Matching workspace assets:\n")
            for a in hits:
                parts.append(f"- `[{a['kind']}]` **{a['title']}** (`@{a['id']}`)\n")
            parts.append("\nOpen **Settings** to connect **Codex CLI** or an API provider for full research chat.")

        text = "".join(parts)
        for i in range(0, len(text), 32):
            yield {"type": "delta", "text": text[i : i + 32]}

    async def _run_llm_provider(
        self, cfg: AppConfig, history: list[dict[str, Any]], user_message: str,
        viewport: dict[str, Any], active_skills: list[Any], tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        """Unified OpenAI-compatible / Ollama / Anthropic / Gemini streaming & tool loop."""
        system_prompt = self.assemble_system_prompt(user_message, viewport, cfg, active_skills=active_skills)
        messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}, *({"role": m["role"], "content": m["content"]} for m in history[-14:])]

        if cfg.model.provider == "anthropic":
            url = (cfg.model.base_url.rstrip("/") or "https://api.anthropic.com") + "/v1/messages"
            headers = {"x-api-key": cfg.model.api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"}
            payload = {"model": cfg.model.model, "max_tokens": 2048, "temperature": cfg.model.temperature, "system": system_prompt, "messages": [m for m in messages if m["role"] != "system"]}
            async with httpx.AsyncClient(timeout=90.0) as client:
                r = await client.post(url, headers=headers, json=payload)
                r.raise_for_status()
                yield {"type": "delta", "text": "".join(b.get("text", "") for b in r.json().get("content", []) if b.get("type") == "text")}
            return

        if cfg.model.provider == "gemini":
            base = cfg.model.base_url.rstrip("/") or "https://generativelanguage.googleapis.com/v1beta"
            url = f"{base}/models/{cfg.model.model}:generateContent?key={cfg.model.api_key}"
            contents = [{"role": "user" if m["role"] == "user" else "model", "parts": [{"text": m["content"]}]} for m in messages if m["role"] != "system"]
            async with httpx.AsyncClient(timeout=90.0) as client:
                r = await client.post(url, json={"systemInstruction": {"parts": [{"text": system_prompt}]}, "contents": contents, "generationConfig": {"temperature": cfg.model.temperature}})
                r.raise_for_status()
                cands = r.json().get("candidates") or []
                yield {"type": "delta", "text": "".join(p.get("text", "") for p in ((cands[0].get("content") or {}).get("parts") or [])) if cands else ""}
            return

        base = cfg.model.base_url.rstrip("/") or ("http://127.0.0.1:11434/v1" if cfg.model.provider == "ollama" else "https://api.openai.com/v1")
        headers = {"content-type": "application/json", **({"authorization": f"Bearer {cfg.model.api_key}"} if cfg.model.api_key else {})}
        endpoint = f"{base}/chat/completions"
        async with httpx.AsyncClient(timeout=120.0, trust_env=use_proxy_for_url(endpoint)) as client:
            for _ in range(4):
                resp = await client.post(endpoint, headers=headers, json={"model": cfg.model.model, "temperature": cfg.model.temperature, "messages": messages, "tools": TOOL_SCHEMAS})
                resp.raise_for_status()
                msg = ((resp.json().get("choices") or [{}])[0]).get("message") or {}
                tcalls = msg.get("tool_calls") or []
                if tcalls:
                    messages.append(msg)
                    for tc in tcalls:
                        fn = tc.get("function") or {}
                        tname = fn.get("name", "")
                        try:
                            targs = json.loads(fn.get("arguments") or "{}")
                        except json.JSONDecodeError:
                            targs = {}
                        yield {"type": "tool_start", "name": tname, "args": targs}
                        result = self.execute_tool(tname, targs, ui_actions)
                        tool_calls_log.append({"name": tname, "args": targs, "result": result})
                        yield {"type": "tool_result", "name": tname, "result": result}
                        if ui_actions:
                            yield {"type": "ui_action", "ui_action": ui_actions[-1]}
                        messages.append({"role": "tool", "tool_call_id": tc.get("id", new_id("tc")), "content": json.dumps(result, ensure_ascii=False)[:8000]})
                    continue
                content = msg.get("content") or ""
                for i in range(0, len(content), 32):
                    yield {"type": "delta", "text": content[i : i + 32]}
                break
