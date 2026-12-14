"""Robotics Agent Core: Context Assembler, unified ModelProvider, Tools, and Sandbox Runner."""

from __future__ import annotations

import asyncio
import json
import re
import shutil
from pathlib import Path
from typing import Any, AsyncIterator

import httpx

from .config import AppConfig, WorkspacePaths, resolve_local_uri
from .data_engine import load_dataset_card
from .db import Database, new_id
from .doc_code import extract_code_outline, extract_pdf_pages, read_repo_file, search_repo
from .extensions import DataAdapterRegistry, ExecutionRunner, SkillRegistry
from .memory import MemoryService
from .workflows import WorkflowEngine

ACTION_BLOCK_RE = re.compile(r"```robodesk-action\s*\n(.*?)\n```", re.DOTALL)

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

    def __init__(
        self,
        paths: WorkspacePaths,
        db: Database,
        adapters: DataAdapterRegistry,
        skills: SkillRegistry,
        runner: ExecutionRunner,
        memory: MemoryService,
        workflows: WorkflowEngine,
        get_config: Any,
        workspace: Any = None,
    ) -> None:
        self.paths = paths
        self.db = db
        self.adapters = adapters
        self.skills = skills
        self.runner = runner
        self.memory = memory
        self.workflows = workflows
        self.get_config = get_config
        self.workspace = workspace

    def assemble_system_prompt(
        self, query: str, viewport: dict[str, Any], cfg: AppConfig
    ) -> str:
        matched_skills = self.skills.match_skills(query, cfg.research_directions)
        skills_block = "\n\n".join(
            f"### Skill: {s.name} ({s.maturity})\n{s.instructions[:1600]}"
            for s in matched_skills
        )
        mem = self.memory.read_memory()[:2400]
        vp_json = json.dumps(viewport or {}, ensure_ascii=False)
        return (
            "You are RoboDesk, a deeply technical Embodied AI & Robotics research assistant.\n"
            "You help researchers organize & diagnose robot datasets, analyze trajectories with reproducible Python, "
            "read robotics codebases, dissect papers, and brainstorm research ideas.\n"
            "Always stay grounded in physical robotics semantics (action space, coordinate frames, control Hz, embodiment).\n"
            "Use tools when inspecting workspace assets or running analysis, and emit `trigger_ui_action` when helpful.\n\n"
            f"## Active UI Viewport Context\n```json\n{vp_json}\n```\n\n"
            f"## Durable Research Memory\n{mem}\n\n"
            f"## Loaded Domain Skills\n{skills_block or 'None'}\n"
        )

    def execute_tool(
        self, name: str, args: dict[str, Any], ui_actions: list[dict[str, Any]]
    ) -> dict[str, Any]:
        if name == "search_workspace":
            hits = self.db.search_assets(args.get("query", ""), kind=args.get("kind"), limit=10)
            return {
                "hits": [
                    {"id": a["id"], "kind": a["kind"], "title": a["title"], "summary": a["summary"]}
                    for a in hits
                ]
            }

        if name == "inspect_dataset":
            ds = self.db.get_asset(args["dataset_id"])
            if not ds:
                return {"error": "Dataset not found"}
            path = resolve_local_uri(ds["uri"])
            if not path or not path.exists():
                return {"error": f"Dataset path unavailable: {ds['uri']}"}
            adapter = self.adapters.resolve(path)
            if not adapter:
                return {"error": "No adapter matched dataset"}
            info = adapter.inspect(path)
            card = load_dataset_card(self.paths.cards_dir, ds["id"], path)
            out: dict[str, Any] = {
                "dataset": {"id": ds["id"], "title": ds["title"], "path": str(path)},
                "inspect": info,
                "card": card,
                "episodes": adapter.list_episodes(path, limit=25),
            }
            if args.get("episode_id"):
                out["episode_signals"] = adapter.get_signals(path, args["episode_id"], max_points=60)
            return out

        if name == "run_python_analysis":
            aid = new_id("ana")
            work_dir = self.paths.analyses_dir / aid
            env_extra = {"ROBODOSK_WORKSPACE": str(self.paths.root)}
            target_id = args.get("target_asset_id")
            if target_id:
                target = self.db.get_asset(target_id)
                if target and target.get("uri"):
                    p = resolve_local_uri(target["uri"])
                    if p:
                        env_extra["TARGET_ASSET_PATH"] = str(p)
            res = self.runner.run_python(args["code"], work_dir, env_extra=env_extra, timeout_sec=30)
            title = args.get("title") or "Python Analysis"
            body = (
                f"# {title}\n\n"
                f"**Status**: {'OK' if res.ok else 'FAILED'} ({res.duration_sec}s)\n\n"
                f"## Output\n```\n{res.stdout or '(no stdout)'}\n```\n"
            )
            if res.stderr:
                body += f"\n## Stderr\n```\n{res.stderr}\n```\n"
            body += f"\n## Script\n```python\n{args['code']}\n```\n"
            artifact = self.db.create_asset(
                "artifact",
                title,
                summary=(res.stdout.splitlines()[0] if res.stdout else "Analysis run")[:180],
                tags=["python-analysis", "reproducible"],
                meta={
                    "artifact_type": "python_analysis",
                    "ok": res.ok,
                    "duration_sec": res.duration_sec,
                    "work_dir": str(work_dir),
                    "script_path": res.script_path,
                    "output_files": res.output_files,
                },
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
            if not repo:
                return {"error": "Repo not found"}
            p = resolve_local_uri(repo["uri"])
            if not p:
                return {"error": "Repo path invalid"}
            return read_repo_file(
                p, args["rel_path"], int(args.get("start_line", 1)), int(args.get("end_line", 180))
            )

        if name == "search_repo":
            repo = self.db.get_asset(args["repo_id"])
            if not repo:
                return {"error": "Repo not found"}
            p = resolve_local_uri(repo["uri"])
            if not p:
                return {"error": "Repo path invalid"}
            return {"matches": search_repo(p, args["query"], limit=25)}

        if name == "read_paper_pages":
            paper = self.db.get_asset(args["paper_id"])
            if not paper:
                return {"error": "Paper not found"}
            p = resolve_local_uri(paper["uri"])
            pages = (
                extract_pdf_pages(p, self.paths.cache_dir / "papers" / f"{paper['id']}.json")
                if p and p.exists()
                else [{"page": 1, "text": paper.get("body", "")}]
            )
            s = max(1, int(args.get("start_page", 1)))
            e = max(s, int(args.get("end_page", s + 2)))
            return {
                "title": paper["title"],
                "card": (paper.get("meta") or {}).get("card", {}),
                "pages": [pg for pg in pages if s <= pg["page"] <= e],
            }

        if name == "create_note":
            note = self.db.create_asset(
                "note",
                args["title"],
                summary=args["body"][:160],
                tags=args.get("tags") or ["idea"],
                body=args["body"],
            )
            self.memory.sync_note_file_and_links(note)
            return {"note_id": note["id"], "title": note["title"]}

        if name == "trigger_ui_action":
            act = {"action": args["action"], "payload": args.get("payload") or {}}
            ui_actions.append(act)
            return {"dispatched": act}

        return {"error": f"Unknown tool: {name}"}

    def _apply_desk_actions(
        self, text: str, tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]]
    ) -> str:
        """Execute ```robodesk-action``` JSON directives emitted by Codex to organize the Desk."""
        notes_added: list[str] = []

        def _handle(match: re.Match[str]) -> str:
            try:
                act = json.loads(match.group(1).strip())
            except Exception:
                return match.group(0)
            kind = act.get("action")
            try:
                if kind == "register_dataset" and self.workspace and act.get("path"):
                    a = self.workspace.register_dataset(act["path"], title=act.get("title"))
                    ui_actions.append({"action": "navigate", "payload": {"view": "data", "datasetId": a["id"]}})
                    tool_calls_log.append({"name": "register_dataset", "result": {"id": a["id"], "title": a["title"]}})
                    notes_added.append(f"已将数据集 **{a['title']}** 挂载到桌面")
                elif kind == "register_repo" and self.workspace and act.get("path"):
                    a = self.workspace.register_repo(act["path"], title=act.get("title"))
                    ui_actions.append({"action": "navigate", "payload": {"view": "code", "repoId": a["id"]}})
                    tool_calls_log.append({"name": "register_repo", "result": {"id": a["id"], "title": a["title"]}})
                    notes_added.append(f"已将代码仓库 **{a['title']}** 挂载到桌面")
                elif kind == "register_paper" and self.workspace and act.get("title"):
                    a = self.workspace.register_paper(act["title"], path_str=act.get("path"), summary=act.get("summary", ""))
                    ui_actions.append({"action": "navigate", "payload": {"view": "papers", "paperId": a["id"]}})
                    tool_calls_log.append({"name": "register_paper", "result": {"id": a["id"], "title": a["title"]}})
                    notes_added.append(f"已将论文 **{a['title']}** 加入桌面")
                elif kind == "create_note" and act.get("title"):
                    res = self.execute_tool("create_note", act, ui_actions)
                    ui_actions.append({"action": "navigate", "payload": {"view": "mind", "noteId": res["note_id"]}})
                    tool_calls_log.append({"name": "create_note", "result": res})
                    notes_added.append(f"已沉淀灵感卡片 **{res['title']}**")
                elif kind in ("navigate", "highlight_time_range", "open_artifact", "jump_to_code"):
                    ui_actions.append({"action": kind, "payload": act.get("payload") or {}})
            except Exception as exc:
                notes_added.append(f"桌面动作 `{kind}` 失败: {exc}")
            return ""

        cleaned = ACTION_BLOCK_RE.sub(_handle, text).strip()
        if notes_added:
            cleaned += "\n\n" + "\n".join(f"> ✓ {n}" for n in notes_added)
        return cleaned

    async def _run_codex_cli(
        self,
        cfg: AppConfig,
        session_id: str,
        user_message: str,
        viewport: dict[str, Any],
        memory_hits: list[dict[str, Any]],
        tool_calls_log: list[dict[str, Any]],
        ui_actions: list[dict[str, Any]],
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream a real multi-turn research turn through the user's logged-in local Codex CLI."""
        codex_bin = shutil.which("codex")
        if not codex_bin:
            yield {"type": "delta", "text": "未在本机找到 `codex` 命令，请在设置中切换其他模型或安装 Codex CLI。"}
            return

        sess = self.db.get_session(session_id) or {}
        thread_id = sess.get("external_thread_id")
        hits_block = "\n".join(
            f"- [{h['domain']}] {h['title']}: {h['content']}" + (f" (已验证解法: {h['fix']})" if h.get("fix") else "")
            for h in memory_hits
        )

        proj_cwd = Path.home()
        proj_id = viewport.get("projectId") or sess.get("project_id")
        if proj_id:
            proj = self.db.get_asset(proj_id)
            p_dir = resolve_local_uri(proj.get("uri")) if proj else None
            if p_dir and p_dir.exists() and p_dir.is_dir():
                proj_cwd = p_dir

        if not thread_id:
            assets = self.db.list_assets(project_id=proj_id, limit=30) if proj_id else self.db.list_assets(limit=30)
            asset_lines = "\n".join(
                f"- [{a['kind']}] {a['title']} (id={a['id']}, uri={a.get('uri') or 'n/a'})"
                for a in assets
            )
            preamble = (
                f"{self.assemble_system_prompt(user_message, viewport, cfg)}\n"
                f"## Recalled Personal Robotics Priors (Matched This Turn)\n{hits_block or '(none)'}\n\n"
                f"## Active Project Working Directory\n{proj_cwd}\n\n"
                "## Registered RoboDesk Assets\n"
                f"{asset_lines or '(none yet)'}\n\n"
                "## Updating the RoboDesk UI Desk\n"
                "You can read local folders, ManiMux trajectories, code repos, PDFs, and run Python directly.\n"
                "When you find a useful local dataset/repo/paper or want to save a research idea/mindmap onto the user's desk, "
                "append a fenced block:\n"
                "```robodesk-action\n"
                '{"action": "register_dataset|register_repo|register_paper|create_note", "title": "...", "path": "/abs/path", "body": "..."}\n'
                "```\n"
                "For mindmaps, use clean Markdown headings (#, ##, ###) and nested bullets (-) in `create_note`.\n"
                "Respond in concise, helpful Chinese (keeping standard robotics terms in English).\n\n"
                f"## User Message\n{user_message}"
            )
            cmd = [
                codex_bin, "exec", "--json", "--skip-git-repo-check",
                "-s", cfg.model.codex_sandbox or "read-only",
                "-C", str(proj_cwd),
            ]
            if cfg.model.model and cfg.model.model not in ("gpt-4o-mini", "gpt-4o"):
                cmd.extend(["-m", cfg.model.model])
            cmd.append("-")
            prompt_payload = preamble
        else:
            vp_str = json.dumps(viewport or {}, ensure_ascii=False)
            hit_hdr = f"\n[Recalled Priors]\n{hits_block}\n" if hits_block else ""
            prompt_payload = f"[RoboDesk Viewport: {vp_str}]{hit_hdr}\n{user_message}"
            cmd = [codex_bin, "exec", "resume", "--json", "--skip-git-repo-check"]
            if cfg.model.model and cfg.model.model not in ("gpt-4o-mini", "gpt-4o"):
                cmd.extend(["-m", cfg.model.model])
            cmd.extend([thread_id, "-"])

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
                self.db.set_session_thread(session_id, ev["thread_id"], title=new_title)
            elif etype == "item.started":
                item = ev.get("item") or {}
                itype = item.get("type", "")
                if itype == "command_execution":
                    label = f"shell: {str(item.get('command') or '')[:64]}"
                    yield {"type": "tool_start", "name": label, "args": {}}
                elif itype and itype not in ("agent_message", "reasoning"):
                    yield {"type": "tool_start", "name": itype, "args": {}}
            elif etype == "item.completed":
                item = ev.get("item") or {}
                itype = item.get("type", "")
                if itype == "command_execution":
                    label = f"shell: {str(item.get('command') or '')[:64]}"
                    tool_calls_log.append({"name": label, "result": {"exit_code": item.get("exit_code")}})
                    yield {"type": "tool_result", "name": label, "result": {"exit_code": item.get("exit_code")}}
                elif itype == "agent_message":
                    raw_text = str(item.get("text") or "")
                    cleaned = self._apply_desk_actions(raw_text, tool_calls_log, ui_actions)
                    for act in ui_actions:
                        yield {"type": "ui_action", "ui_action": act}
                    got_reply = True
                    for i in range(0, len(cleaned), 40):
                        yield {"type": "delta", "text": cleaned[i : i + 40]}
            elif etype == "error":
                yield {"type": "delta", "text": f"\n> Codex error: {ev.get('message') or ev}"}

        rc = await proc.wait()
        if not got_reply:
            err = (await proc.stderr.read()).decode("utf-8", errors="replace").strip()
            yield {
                "type": "delta",
                "text": f"Codex 执行未返回内容 (exit={rc})。\n```text\n{err[-1200:] or '请检查本机 codex 登录状态与网络'}\n```",
            }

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

        memory_hits = self.memory.recall(user_message, viewport, top_k=4)
        if memory_hits:
            yield {"type": "memory_hits", "hits": memory_hits}

        tool_calls_log: list[dict[str, Any]] = []
        ui_actions: list[dict[str, Any]] = []
        chunks: list[str] = []

        if cfg.model.provider == "codex_cli":
            async for ev in self._run_codex_cli(
                cfg, session_id, user_message, viewport, memory_hits, tool_calls_log, ui_actions
            ):
                if ev["type"] == "delta":
                    chunks.append(ev["text"])
                yield ev
        elif cfg.model.provider != "local_heuristic" and (
            cfg.model.provider == "ollama" or bool(cfg.model.api_key)
        ):
            try:
                async for ev in self._run_llm_provider(
                    cfg, history, user_message, viewport, tool_calls_log, ui_actions
                ):
                    if ev["type"] == "delta":
                        chunks.append(ev["text"])
                    yield ev
            except Exception as exc:
                err_msg = f"\n\n> Provider error (`{cfg.model.provider}`): `{exc}`. Check Settings -> Model Provider."
                chunks.append(err_msg)
                yield {"type": "delta", "text": err_msg}
        else:
            async for ev in self._run_local_assistant(
                user_message, viewport, tool_calls_log, ui_actions
            ):
                if ev["type"] == "delta":
                    chunks.append(ev["text"])
                yield ev

        full_text = "".join(chunks).strip() or "Done."
        saved = self.db.append_message(
            session_id,
            "assistant",
            full_text,
            viewport=viewport,
            tool_calls=tool_calls_log,
            ui_actions=ui_actions,
            memory_hits=memory_hits,
        )
        yield {"type": "done", "message": saved, "ui_actions": ui_actions, "memory_hits": memory_hits}

    async def _run_local_assistant(
        self, prompt: str, viewport: dict[str, Any], tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        """Offline fallback executing real workspace tools when no Codex CLI or API key is configured."""
        low, view, parts = prompt.lower(), viewport.get("view", "chat"), []
        ds_id = viewport.get("datasetId")
        if not ds_id and any(k in low for k in ("data", "dataset", "episode", "轨迹", "数据", "异常", "spike", "速度", "质检", "结构", "格式", "manimux")):
            ds = self.db.list_assets(kind="dataset", limit=1)
            ds_id = ds[0]["id"] if ds else None

        if ds_id and any(k in low for k in ("结构", "格式", "探查", "里面", "有什么", "manimux", "format", "structure", "inspect")):
            code = (
                "import os\nfrom collections import Counter\nfrom pathlib import Path\n"
                "r=Path(os.environ['TARGET_ASSET_PATH']); fs=[p for p in r.rglob('*') if p.is_file() and not any(x.startswith('.') for x in p.parts)]\n"
                "print(f'目录: {r}\\n文件总数: {len(fs)} | 格式: {dict(Counter(p.suffix.lower() or \"(none)\" for p in fs).most_common(10))}')\n"
                "for p in sorted(fs)[:15]: print(f'  - {p.relative_to(r)} ({p.stat().st_size/1024:.1f} KB)')\n"
            )
            yield {"type": "tool_start", "name": "run_python_analysis", "args": {"title": "数据集结构探查"}}
            res = self.execute_tool("run_python_analysis", {"title": "数据集结构探查", "code": code, "target_asset_id": ds_id}, ui_actions)
            tool_calls_log.append({"name": "run_python_analysis", "result": res})
            yield {"type": "tool_result", "name": "run_python_analysis", "result": res}
            parts.append(f"已扫描数据集目录结构：\n```text\n{(res.get('stdout') or '').strip()}\n```\n")
        elif ds_id and any(k in low for k in ("audit", "质检", "异常", "fail", "失败", "spike", "速度", "analyze", "分析", "统计", "轨迹")):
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
            parts.append(f"已完成质量体检与 Python 速度统计，检测到 **{len(issues)} 处异常**：\n")
            for it in issues[:6]:
                parts.append(f"- **{it['episode_id']}** (`{it['kind']}`): {it['detail']}\n")
            first_timed = next((i for i in issues if "time_sec" in i), None)
            if first_timed:
                act = {"action": "highlight_time_range", "payload": {"datasetId": ds_id, "episodeId": first_timed["episode_id"], "tStart": max(0.0, first_timed["time_sec"] - 0.5), "tEnd": first_timed["time_sec"] + 0.5}}
                ui_actions.append(act)
                yield {"type": "ui_action", "ui_action": act}
            if py_res.get("stdout"):
                parts.append(f"\n**Python 统计结果**（Artifact `{py_res['artifact_id']}`）：\n```text\n{py_res['stdout'].strip()}\n```\n")
        elif view == "code" or any(k in low for k in ("code", "repo", "policy", "代码", "数据流", "架构")):
            repo_id = viewport.get("repoId") or (self.db.list_assets(kind="repo", limit=1) or [{}])[0].get("id")
            repo = self.db.get_asset(repo_id) if repo_id else None
            path = resolve_local_uri(repo["uri"]) if repo else None
            if repo and path and path.exists():
                outline = extract_code_outline(path, viewport.get("filePath"))
                tool_calls_log.append({"name": "code_outline", "result": outline})
                if viewport.get("filePath"):
                    syms = ", ".join(f"`{s['name']}` (L{s['line']})" for s in outline.get("symbols", []))
                    parts.append(f"文件 `{viewport['filePath']}` 符号：{syms or '无'}\n")
                else:
                    parts.append(f"已扫描仓库 **{repo['title']}**（{outline.get('file_count', 0)} 个文件）：\n")
                    for role, files in outline.get("robotics_map", {}).items():
                        if files:
                            parts.append(f"- **{role}**: {', '.join(f'`{f}`' for f in files[:6])}\n")
        elif view == "papers" or any(k in low for k in ("paper", "论文", "backbone", "vla", "limitation")):
            pid = viewport.get("paperId") or (self.db.list_assets(kind="paper", limit=1) or [{}])[0].get("id")
            if pid:
                res = self.execute_tool("read_paper_pages", {"paper_id": pid, "start_page": 1, "end_page": 2}, ui_actions)
                card = (res.get("card") or {}).get("fields") or {}
                parts.append(f"论文 **{res.get('title', '')}** 核心要点：\n")
                for k in ("backbone", "action_space", "action_horizon", "embodiment", "limitations"):
                    if card.get(k):
                        parts.append(f"- **{k}**: {card[k]}\n")
        else:
            hits = self.db.search_assets(prompt, limit=5)
            parts.append("当前为离线本地模式。工作区相关资产：\n")
            for a in hits:
                parts.append(f"- `[{a['kind']}]` **{a['title']}** (`@{a['id']}`)\n")
            parts.append("\n点右上角「设置」切换到 **Codex CLI** 或填入模型 API 即可开启完整科研对话。")

        text = "".join(parts)
        for i in range(0, len(text), 32):
            yield {"type": "delta", "text": text[i : i + 32]}

    async def _run_llm_provider(
        self, cfg: AppConfig, history: list[dict[str, Any]], user_message: str,
        viewport: dict[str, Any], tool_calls_log: list[dict[str, Any]], ui_actions: list[dict[str, Any]]
    ) -> AsyncIterator[dict[str, Any]]:
        """Unified OpenAI-compatible / Ollama / Anthropic / Gemini streaming & tool loop."""
        system_prompt = self.assemble_system_prompt(user_message, viewport, cfg)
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
        async with httpx.AsyncClient(timeout=120.0) as client:
            for _ in range(4):
                resp = await client.post(f"{base}/chat/completions", headers=headers, json={"model": cfg.model.model, "temperature": cfg.model.temperature, "messages": messages, "tools": TOOL_SCHEMAS})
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
