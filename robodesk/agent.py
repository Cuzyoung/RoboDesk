"""Robotics Agent Core: Context Assembler, unified ModelProvider, Tools, and Sandbox Runner."""

from __future__ import annotations

import json
import re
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

TOOL_SCHEMAS = [
    {
        "type": "function",
        "function": {
            "name": "search_workspace",
            "description": "Search papers, datasets, repos, notes, and artifacts in RoboDesk.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string"},
                    "kind": {"type": "string", "enum": ["project", "dataset", "paper", "repo", "note", "artifact"]},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "inspect_dataset",
            "description": "Inspect a dataset's semantic card, episodes, and signal statistics.",
            "parameters": {
                "type": "object",
                "properties": {
                    "dataset_id": {"type": "string"},
                    "episode_id": {"type": "string"},
                },
                "required": ["dataset_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_python_analysis",
            "description": "Run a self-contained Python analysis script in a local sandbox and save its outputs as a reproducible Artifact.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "code": {"type": "string"},
                    "target_asset_id": {"type": "string"},
                },
                "required": ["title", "code"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_repo_file",
            "description": "Read a slice of a file inside a registered local repository.",
            "parameters": {
                "type": "object",
                "properties": {
                    "repo_id": {"type": "string"},
                    "rel_path": {"type": "string"},
                    "start_line": {"type": "integer", "default": 1},
                    "end_line": {"type": "integer", "default": 180},
                },
                "required": ["repo_id", "rel_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_repo",
            "description": "Search code inside a registered local repository.",
            "parameters": {
                "type": "object",
                "properties": {"repo_id": {"type": "string"}, "query": {"type": "string"}},
                "required": ["repo_id", "query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_paper_pages",
            "description": "Read extracted text pages and Robotics Paper Card of a registered paper.",
            "parameters": {
                "type": "object",
                "properties": {
                    "paper_id": {"type": "string"},
                    "start_page": {"type": "integer", "default": 1},
                    "end_page": {"type": "integer", "default": 3},
                },
                "required": ["paper_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_note",
            "description": "Create a Research Mind note/idea card and link it to assets.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "body": {"type": "string"},
                    "tags": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["title", "body"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "trigger_ui_action",
            "description": "Drive the center workbench UI (open asset, highlight episode time range, or jump to code line).",
            "parameters": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": ["navigate", "highlight_time_range", "open_artifact", "jump_to_code"],
                    },
                    "payload": {"type": "object"},
                },
                "required": ["action", "payload"],
            },
        },
    },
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
    ) -> None:
        self.paths = paths
        self.db = db
        self.adapters = adapters
        self.skills = skills
        self.runner = runner
        self.memory = memory
        self.workflows = workflows
        self.get_config = get_config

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

    async def stream_turn(
        self, session_id: str, user_message: str, viewport: dict[str, Any]
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream an assistant turn as structured events (delta, tool, ui_action, done)."""
        cfg: AppConfig = self.get_config()
        self.db.append_message(session_id, "user", user_message, viewport=viewport)
        history = self.db.list_messages(session_id, limit=24)

        tool_calls_log: list[dict[str, Any]] = []
        ui_actions: list[dict[str, Any]] = []
        chunks: list[str] = []

        use_remote = cfg.model.provider != "local_heuristic" and (
            cfg.model.provider == "ollama" or bool(cfg.model.api_key)
        )

        if not use_remote:
            async for ev in self._run_local_assistant(
                user_message, viewport, tool_calls_log, ui_actions
            ):
                if ev["type"] == "delta":
                    chunks.append(ev["text"])
                yield ev
        else:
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

        full_text = "".join(chunks).strip() or "Done."
        saved = self.db.append_message(
            session_id,
            "assistant",
            full_text,
            viewport=viewport,
            tool_calls=tool_calls_log,
            ui_actions=ui_actions,
        )
        yield {"type": "done", "message": saved, "ui_actions": ui_actions}

    async def _run_local_assistant(
        self,
        prompt: str,
        viewport: dict[str, Any],
        tool_calls_log: list[dict[str, Any]],
        ui_actions: list[dict[str, Any]],
    ) -> AsyncIterator[dict[str, Any]]:
        """Built-in offline assistant that executes real workspace tools without needing an API key."""
        low = prompt.lower()
        view = viewport.get("view", "overview")
        parts: list[str] = []

        # 1. Dataset audit / anomaly / trajectory analysis
        ds_id = viewport.get("datasetId")
        if not ds_id and any(k in low for k in ("data", "dataset", "episode", "轨迹", "数据", "异常", "spike", "速度", "质检")):
            datasets = self.db.list_assets(kind="dataset", limit=1)
            ds_id = datasets[0]["id"] if datasets else None

        if ds_id and any(k in low for k in ("audit", "质检", "异常", "fail", "失败", "spike", "速度", "analyze", "分析", "统计", "轨迹")):
            yield {"type": "tool_start", "name": "dataset_quality_audit", "args": {"dataset_id": ds_id}}
            run = self.workflows.run("dataset_quality_audit", ds_id)
            issues = (run.get("result") or {}).get("issues") or []
            tool_calls_log.append({"name": "dataset_quality_audit", "result": {"issues": len(issues)}})
            yield {"type": "tool_result", "name": "dataset_quality_audit", "result": {"issues": len(issues)}}

            # Also run a real reproducible Python summary script on the dataset
            code = (
                "import csv, os, statistics\n"
                "from pathlib import Path\n"
                "root = Path(os.environ['TARGET_ASSET_PATH'])\n"
                "eps = sorted((root / 'episodes').iterdir()) if (root / 'episodes').is_dir() else [root]\n"
                "print(f'Analyzed {len(eps)} episodes under {root.name}')\n"
                "for ep in eps:\n"
                "    fp = ep / 'signals.csv'\n"
                "    if not fp.exists(): continue\n"
                "    rows = list(csv.DictReader(fp.open()))\n"
                "    if 'eef_vel' in rows[0]:\n"
                "        vels = [float(r['eef_vel']) for r in rows]\n"
                "        print(f'{ep.name}: steps={len(rows)}, mean_eef_vel={statistics.mean(vels):.3f}, max_eef_vel={max(vels):.3f}')\n"
            )
            yield {"type": "tool_start", "name": "run_python_analysis", "args": {"title": "Episode Velocity Summary"}}
            py_res = self.execute_tool(
                "run_python_analysis",
                {"title": "Episode Velocity Summary", "code": code, "target_asset_id": ds_id},
                ui_actions,
            )
            tool_calls_log.append({"name": "run_python_analysis", "result": py_res})
            yield {"type": "tool_result", "name": "run_python_analysis", "result": py_res}

            parts.append(f"我已对当前数据集运行了**确定性质量体检**与**可复现 Python 速度统计**：\n\n")
            if issues:
                parts.append(f"检测到 **{len(issues)} 处异常**：\n")
                for it in issues[:6]:
                    parts.append(f"- **{it['episode_id']}** (`{it['kind']}`): {it['detail']}\n")
                first_timed = next((i for i in issues if "time_sec" in i), None)
                if first_timed:
                    act = {
                        "action": "highlight_time_range",
                        "payload": {
                            "datasetId": ds_id,
                            "episodeId": first_timed["episode_id"],
                            "tStart": max(0.0, first_timed["time_sec"] - 0.5),
                            "tEnd": first_timed["time_sec"] + 0.5,
                        },
                    }
                    ui_actions.append(act)
                    yield {"type": "ui_action", "ui_action": act}
            else:
                parts.append("未检测到明显丢帧或数值异常。\n")
            if py_res.get("stdout"):
                parts.append(f"\n**Python 统计结果**（已保存为可复现 Artifact `{py_res['artifact_id']}`）：\n```text\n{py_res['stdout'].strip()}\n```\n")

        # 2. Codebase / repo understanding
        elif view == "code" or any(k in low for k in ("code", "repo", "policy", "代码", "数据流", "action chunk", "架构")):
            repo_id = viewport.get("repoId")
            if not repo_id:
                repos = self.db.list_assets(kind="repo", limit=1)
                repo_id = repos[0]["id"] if repos else None
            if repo_id:
                repo = self.db.get_asset(repo_id)
                path = resolve_local_uri(repo["uri"]) if repo else None
                if path and path.exists():
                    outline = extract_code_outline(path, viewport.get("filePath"))
                    tool_calls_log.append({"name": "code_outline", "result": outline})
                    if viewport.get("filePath"):
                        syms = ", ".join(f"`{s['name']}` (L{s['line']})" for s in outline.get("symbols", []))
                        parts.append(
                            f"当前文件 `{viewport['filePath']}` 的符号结构：\n- **Symbols**: {syms or '无顶层符号'}\n"
                            f"- **Imports**: {', '.join(outline.get('imports', [])[:10])}\n"
                        )
                    else:
                        rmap = outline.get("robotics_map", {})
                        parts.append(f"已扫描仓库 **{repo['title']}**（共 {outline.get('file_count', 0)} 个文件）：\n")
                        for role, files in rmap.items():
                            if files:
                                parts.append(f"- **{role}**: {', '.join(f'`{f}`' for f in files[:6])}\n")
                else:
                    parts.append("当前仓库路径不可用，请先在 Code Reader 中关联本地代码目录。")

        # 3. Paper discussion
        elif view == "papers" or any(k in low for k in ("paper", "论文", "backbone", "vla", "limitation", "benchmark")):
            paper_id = viewport.get("paperId")
            if not paper_id:
                papers = self.db.list_assets(kind="paper", limit=1)
                paper_id = papers[0]["id"] if papers else None
            if paper_id:
                res = self.execute_tool("read_paper_pages", {"paper_id": paper_id, "start_page": 1, "end_page": 2}, ui_actions)
                tool_calls_log.append({"name": "read_paper_pages", "result": {"title": res.get("title")}})
                card = (res.get("card") or {}).get("fields") or {}
                parts.append(f"基于论文 **{res.get('title', '')}** 的具身结构化信息：\n")
                for k in ("backbone", "action_space", "action_horizon", "embodiment", "real_world_eval", "limitations"):
                    if card.get(k):
                        parts.append(f"- **{k}**: {card[k]}\n")
                if viewport.get("selection"):
                    parts.append(f"\n你当前选中的片段：`{viewport['selection'][:200]}`\n")
            else:
                parts.append("工作区里还没有导入论文。点击 Papers 视图的“添加论文”即可导入本地 PDF 或笔记。")

        # 4. General workspace search / brainstorming
        else:
            hits = self.db.search_assets(prompt, limit=6)
            parts.append("当前处于 **本地离线模式（Local Heuristic Mode）**，我已检索你的工作区资产并感知当前视口：\n")
            parts.append(f"- **当前视图**: `{view}`\n")
            if hits:
                parts.append("- **相关科研资产**:\n")
                for a in hits[:5]:
                    parts.append(f"  - `[{a['kind']}]` **{a['title']}** (`@{a['id']}`) — {a['summary'][:90]}\n")
            parts.append(
                "\n你可以让我：**“体检并分析当前数据集的速度异常”**、**“梳理当前代码仓的数据流”**、**“对比这篇论文的 Action Space”**；"
                "或在右上角 **Settings** 填入 OpenAI / Anthropic / Gemini / Ollama 配置启用完整大模型深度推理与多轮头脑风暴。"
            )

        text = "".join(parts)
        for i in range(0, len(text), 24):
            yield {"type": "delta", "text": text[i : i + 24]}

    async def _run_llm_provider(
        self,
        cfg: AppConfig,
        history: list[dict[str, Any]],
        user_message: str,
        viewport: dict[str, Any],
        tool_calls_log: list[dict[str, Any]],
        ui_actions: list[dict[str, Any]],
    ) -> AsyncIterator[dict[str, Any]]:
        """Unified OpenAI-compatible / Ollama / Anthropic / Gemini streaming & tool loop."""
        system_prompt = self.assemble_system_prompt(user_message, viewport, cfg)
        messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
        for m in history[-14:]:
            messages.append({"role": m["role"], "content": m["content"]})

        if cfg.model.provider == "anthropic":
            url = (cfg.model.base_url.rstrip("/") or "https://api.anthropic.com") + "/v1/messages"
            headers = {
                "x-api-key": cfg.model.api_key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            }
            payload = {
                "model": cfg.model.model,
                "max_tokens": 2048,
                "temperature": cfg.model.temperature,
                "system": system_prompt,
                "messages": [m for m in messages if m["role"] != "system"],
            }
            async with httpx.AsyncClient(timeout=90.0) as client:
                r = await client.post(url, headers=headers, json=payload)
                r.raise_for_status()
                data = r.json()
                text = "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
                yield {"type": "delta", "text": text}
            return

        if cfg.model.provider == "gemini":
            base = cfg.model.base_url.rstrip("/") or "https://generativelanguage.googleapis.com/v1beta"
            url = f"{base}/models/{cfg.model.model}:generateContent?key={cfg.model.api_key}"
            contents = [
                {"role": "user" if m["role"] == "user" else "model", "parts": [{"text": m["content"]}]}
                for m in messages
                if m["role"] != "system"
            ]
            payload = {
                "systemInstruction": {"parts": [{"text": system_prompt}]},
                "contents": contents,
                "generationConfig": {"temperature": cfg.model.temperature},
            }
            async with httpx.AsyncClient(timeout=90.0) as client:
                r = await client.post(url, json=payload)
                r.raise_for_status()
                data = r.json()
                cands = data.get("candidates") or []
                text = "".join(
                    p.get("text", "") for p in ((cands[0].get("content") or {}).get("parts") or [])
                ) if cands else ""
                yield {"type": "delta", "text": text}
            return

        # OpenAI-compatible & Ollama (/v1/chat/completions) with multi-step tool calling
        base = cfg.model.base_url.rstrip("/")
        if cfg.model.provider == "ollama" and not base:
            base = "http://127.0.0.1:11434/v1"
        url = f"{base}/chat/completions"
        headers = {"content-type": "application/json"}
        if cfg.model.api_key:
            headers["authorization"] = f"Bearer {cfg.model.api_key}"

        async with httpx.AsyncClient(timeout=120.0) as client:
            for _step in range(4):
                payload: dict[str, Any] = {
                    "model": cfg.model.model,
                    "temperature": cfg.model.temperature,
                    "messages": messages,
                    "tools": TOOL_SCHEMAS,
                }
                resp = await client.post(url, headers=headers, json=payload)
                resp.raise_for_status()
                choice = (resp.json().get("choices") or [{}])[0]
                msg = choice.get("message") or {}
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
                        messages.append(
                            {
                                "role": "tool",
                                "tool_call_id": tc.get("id", new_id("tc")),
                                "content": json.dumps(result, ensure_ascii=False)[:8000],
                            }
                        )
                    continue
                content = msg.get("content") or ""
                for i in range(0, len(content), 32):
                    yield {"type": "delta", "text": content[i : i + 32]}
                break
