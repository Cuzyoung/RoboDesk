"""End-to-end tests for RoboDesk Core backend modules and API."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

from robodesk.data_engine import lttb_downsample
from robodesk.main import create_app


def test_lttb_preserves_spike() -> None:
    ts = np.linspace(0.0, 10.0, 4000)
    ys = np.sin(ts) * 0.2
    ys[2200] = 9.5  # sharp robotics velocity/force spike
    dx, dy = lttb_downsample(ts, ys, threshold=200)
    assert len(dx) == 200
    assert max(dy) > 9.0


def test_full_workbench_api(tmp_path: Path) -> None:
    app = create_app(workspace_root=tmp_path / "ws", seed_demo=True, default_provider="local_heuristic")
    client = TestClient(app)

    # 1. Health, Config (Codex CLI detection), Filesystem Browser & Skills
    h = client.get("/api/health").json()
    assert h["status"] == "ok"
    assert "generic_dir" in h["adapters"]
    assert h["skills_count"] >= 1
    cfg = client.get("/api/config").json()
    assert "codex_available" in cfg["model"] and "claude_available" in cfg["model"]
    assert "codex_cli" in cfg["cli"] and "claude_cli" in cfg["cli"]
    assert any(c["cmd"] == "/effort" for c in cfg["cli"]["codex_cli"]["commands"])
    upd_cfg = client.put("/api/config", json={"model": {"reasoning_effort": "high"}}).json()
    assert upd_cfg["model"]["reasoning_effort"] == "high"

    fs = client.get("/api/fs/browse", params={"path": str(tmp_path)}).json()
    assert fs["current"] == str(tmp_path.resolve())

    skills = client.get("/api/skills").json()["items"]
    skill_names = {s["name"] for s in skills}
    builtin = {
        "robotics-research-core", "trajectory-diagnostics", "paper-dissection", "codebase-dataflow",
        "research-mindmap", "memory-and-pitfalls", "experiment-analysis", "skill-builder",
        "embodied-real-world-inference", "embodied-robot-control", "embodied-real2sim",
        "embodied-vla-and-benchmarks", "embodied-whole-body", "embodied-rua",
    }
    assert builtin.issubset(skill_names)
    assert all(s.get("features", {}).get("intents") and s.get("features", {}).get("not_when") for s in skills if s["name"] in builtin)

    # Curated Embodied Paper Radar (REST + MCP + dismiss)
    radar = client.get("/api/radar", params={"domain": "real2sim"}).json()
    assert len(radar["items"]) >= 2
    assert client.post("/mcp", json={"jsonrpc": "2.0", "id": 99, "method": "tools/call", "params": {"name": "robodesk_search_radar", "arguments": {"query": "RTC"}}}).json()["result"].get("isError") is not True
    assert client.delete(f"/api/radar/{radar['items'][0]['id']}").json()["dismissed"] is True

    # Image paste upload & stop endpoint
    tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII="
    up = client.post("/api/chat/upload-image", json={"data_url": tiny_png, "filename": "frame.png"}).json()
    assert Path(up["path"]).is_file()
    assert client.post("/api/chat/sessions/nonexistent/stop").status_code == 200

    # 2. Seeded unified asset graph & instant FTS5 search
    assets = client.get("/api/assets").json()["items"]
    by_kind = {k: [a for a in assets if a["kind"] == k] for k in ("project", "dataset", "paper", "repo", "note")}
    assert all(len(v) >= 1 for v in by_kind.values())

    hits = client.get("/api/search", params={"q": "ALOHA"}).json()["items"]
    assert len(hits) >= 1

    # 3. Data Hub: episodes, LTTB signals, dataset card, camera media
    ds_id = by_kind["dataset"][0]["id"]
    ep_res = client.get(f"/api/datasets/{ds_id}/episodes").json()
    assert len(ep_res["episodes"]) == 6
    sig = client.get(f"/api/datasets/{ds_id}/episodes/ep_002/signals", params={"max_points": 120}).json()
    assert "eef_vel" in sig["series"]
    assert len(sig["series"]["eef_vel"]["t"]) == 120
    assert sig["series"]["eef_vel"]["max"] > 1.5

    media = client.get(f"/api/datasets/{ds_id}/episodes/ep_002/media/cam_high")
    assert media.status_code == 200

    # 4. Deterministic Quality Audit Workflow detects intentional spike & timestamp drop
    audit = client.post("/api/workflows/run", json={"workflow": "dataset_quality_audit", "target_id": ds_id}).json()
    assert audit["status"] == "completed"
    issue_kinds = {i["kind"] for i in audit["result"]["issues"]}
    assert "signal_spike" in issue_kinds
    assert "timestamp_drop" in issue_kinds

    # 5. Paper & Code services (including Overleaf/LaTeX paper folders with supplementary movies)
    paper_id = by_kind["paper"][0]["id"]
    p_res = client.get(f"/api/papers/{paper_id}/content").json()
    assert len(p_res["pages"]) >= 1
    assert len(p_res["card_schema"]) == 12

    ov_dir = tmp_path / "demo_overleaf"
    (ov_dir / "movies").mkdir(parents=True)
    (ov_dir / "main.tex").write_text("\\section{Intro}\nHello world", encoding="utf-8")
    (ov_dir / "movies" / "Movie_S1.mp4").write_bytes(b"FAKE_MP4_DATA")
    ov_asset = client.post("/api/assets", json={"kind": "paper", "title": "Overleaf Study", "path": str(ov_dir)}).json()
    ov_content = client.get(f"/api/papers/{ov_asset['id']}/content").json()
    assert ov_content["is_dir"] is True
    assert any(f["path"] == "movies/Movie_S1.mp4" and f["kind"] == "video" for f in ov_content["files"])
    ov_dir_root = client.get(f"/api/assets/{ov_asset['id']}/dir").json()
    assert any(d["path"] == "movies" for d in ov_dir_root["dirs"])
    assert any(f["path"] == "main.tex" for f in ov_dir_root["files"])
    ov_dir_movies = client.get(f"/api/assets/{ov_asset['id']}/dir", params={"rel": "movies"}).json()
    assert any(f["name"] == "Movie_S1.mp4" and f["kind"] == "video" for f in ov_dir_movies["files"])
    ov_raw = client.get(f"/api/assets/{ov_asset['id']}/raw", params={"rel": "movies/Movie_S1.mp4"})
    assert ov_raw.status_code == 200 and ov_raw.content == b"FAKE_MP4_DATA"
    ov_tex = client.get(f"/api/assets/{ov_asset['id']}/text", params={"rel": "main.tex"}).json()
    assert "Hello world" in ov_tex["content"]
    r_rel = client.post("/api/assets/resolve-path", json={"path": "movies/Movie_S1.mp4"}).json()
    assert r_rel["found"] is True and r_rel["asset_id"] == ov_asset["id"] and r_rel["view"] == "papers" and r_rel["rel_path"] == "movies/Movie_S1.mp4"
    r_abs = client.post("/api/assets/resolve-path", json={"path": f"file://{ov_dir}/main.tex#L2"}).json()
    assert r_abs["found"] is True and r_abs["rel_path"] == "main.tex" and r_abs["line"] == 2

    repo_id = by_kind["repo"][0]["id"]
    tree = client.get(f"/api/repos/{repo_id}/tree").json()
    assert any(f["path"] == "src/policy_action_head.py" for f in tree["files"])
    f_res = client.get(f"/api/repos/{repo_id}/file", params={"path": "src/policy_action_head.py"}).json()
    assert any(s["name"] == "ChunkedVLAPolicy" for s in f_res["outline"]["symbols"])
    s_res = client.get(f"/api/repos/{repo_id}/search", params={"q": "predict_action_chunk"}).json()
    assert len(s_res["matches"]) >= 1

    # 6. Context-Aware Agent SSE stream + reproducible Python analysis + UI action
    sess = client.get("/api/chat/sessions").json()["items"][0]["id"]
    stream = client.post(
        "/api/chat/stream",
        json={
            "session_id": sess,
            "message": "Audit and analyze velocity spikes in the active dataset",
            "viewport": {"view": "data", "datasetId": ds_id, "episodeId": "ep_002"},
        },
    )
    assert stream.status_code == 200
    assert "highlight_time_range" in stream.text
    assert "Episode Velocity Summary" in stream.text or "ep_002" in stream.text

    # 7. Multi-domain priors, explicit recall hit, feedback, sleep consolidation & portable zip pack
    added = client.post(
        "/api/memory/entries",
        json={
            "domain": "pitfall",
            "title": "ManiMux USB camera drop",
            "triggers": ["ManiMux", "usb", "drop"],
            "content": "Camera stream drops when hub bandwidth saturates.",
            "fix": "Split cameras across separate root USB3 controllers.",
        },
    ).json()
    assert added["domain"] == "pitfall"

    hit_stream = client.post(
        "/api/chat/stream",
        json={"session_id": sess, "message": "How should I handle ManiMux usb drop?", "viewport": {"view": "data"}},
    )
    assert hit_stream.status_code == 200
    assert "memory_hits" in hit_stream.text
    assert "ManiMux USB camera drop" in hit_stream.text

    # Negative regression: generic paper/movie prompt mentioning ManiMux must NOT falsely fire gripper or USB priors
    miss_stream = client.post(
        "/api/chat/stream",
        json={"session_id": sess, "message": "Check which supplementary movies are listed in my ManiMux paper", "viewport": {"view": "papers"}},
    )
    assert miss_stream.status_code == 200
    assert '"type": "memory_hits"' not in miss_stream.text
    assert '"memory_hits": []' in miss_stream.text

    fb = client.post(f"/api/memory/entries/{added['id']}/feedback", json={"delta": 1}).json()
    assert fb["feedback"] == 1

    # Rate assistant message low with a correction note -> sleep consolidation turns it into a profile constraint
    msgs = client.get(f"/api/chat/sessions/{sess}/messages").json()["items"]
    asst_id = next(m["id"] for m in reversed(msgs) if m["role"] == "assistant")
    rated = client.post(f"/api/chat/messages/{asst_id}/rate", json={"rating": 1, "note": "Always check gripper coordinate frame first"}).json()
    assert rated["rating"] == 1

    sleep = client.post("/api/memory/sleep-now").json()
    assert sleep["status"] == "completed"
    assert any("gripper coordinate frame" in e["content"] for e in client.get("/api/memory/pack").json()["entries"])

    exported = client.get("/api/memory/export")
    assert exported.status_code == 200 and len(exported.content) > 100

    # Cross-machine import into a brand-new workspace
    app2 = create_app(workspace_root=tmp_path / "ws_other_machine", seed_demo=False, default_provider="local_heuristic")
    c2 = TestClient(app2)
    imp = c2.post("/api/memory/import", content=exported.content).json()
    assert imp["imported"] >= 1
    assert any(e["title"] == "ManiMux USB camera drop" for e in c2.get("/api/memory/pack").json()["entries"])


    # 8. Standard MCP Server (JSON-RPC 2.0) & Code-Enforced Framework Protection
    init_res = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"}).json()
    assert init_res["result"]["serverInfo"]["name"] == "robodesk"
    tools_res = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"}).json()
    tool_names = {t["name"] for t in tools_res["result"]["tools"]}
    assert {"robodesk_register_asset", "robodesk_create_note", "robodesk_recall_memory", "robodesk_inspect_dataset", "robodesk_read_paper", "robodesk_map_repo", "robodesk_save_prior", "robodesk_list_skills"}.issubset(tool_names)
    sk_call = client.post("/mcp", json={"jsonrpc": "2.0", "id": 21, "method": "tools/call", "params": {"name": "robodesk_list_skills", "arguments": {"name": "trajectory-diagnostics"}}}).json()
    assert sk_call["result"].get("isError") is not True and "inspect_traj.py" in sk_call["result"]["content"][0]["text"]
    assert client.post("/mcp", json={"jsonrpc": "2.0", "id": 22, "method": "tools/call", "params": {"name": "robodesk_map_repo", "arguments": {"repo_id": repo_id}}}).json()["result"].get("isError") is not True

    # Code-enforced guard: MCP must refuse mounting RoboDesk's own framework repo, $HOME, or /tmp
    fw_root = str(Path(__file__).resolve().parent.parent)
    for bad_path in (fw_root, str(Path.home()), "/tmp"):
        blocked = client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "robodesk_register_asset", "arguments": {"kind": "repo", "path": bad_path}}},
        ).json()
        assert blocked["result"]["isError"] is True

    # Binary file protection in CodeView & .venv exclusion in repo search
    bin_repo = tmp_path / "bin_repo"
    (bin_repo / ".venv" / "lib").mkdir(parents=True)
    (bin_repo / ".venv" / "lib" / "junk.py").write_text("SECRET_NEEDLE = 1\n", encoding="utf-8")
    (bin_repo / "app.py").write_text("SECRET_NEEDLE = 2\n", encoding="utf-8")
    (bin_repo / "weights.pt").write_bytes(b"\x80\x02\x00\x00BINARY_WEIGHTS")
    brepo = client.post("/api/assets", json={"kind": "repo", "title": "BinRepo", "path": str(bin_repo)}).json()
    bf = client.get(f"/api/repos/{brepo['id']}/file", params={"path": "weights.pt"}).json()
    assert bf["is_binary"] is True and bf["content"] == ""
    bsearch = client.get(f"/api/repos/{brepo['id']}/search", params={"q": "SECRET_NEEDLE"}).json()["matches"]
    assert len(bsearch) == 1 and bsearch[0]["path"] == "app.py"

    # MCP creates a mindmap note cleanly & session deletion cascades messages while preserving memory/notes
    created_note = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "robodesk_create_note", "arguments": {"title": "MCP Mindmap", "body": "# Root\n## Branch\n- Leaf", "open_as_mindmap": True}}},
    ).json()
    assert created_note["result"].get("isError") is not True

    assert client.delete(f"/api/chat/sessions/{sess}").json()["deleted"] is True
    assert client.get(f"/api/chat/sessions/{sess}/messages").json()["items"] == []
    assert any(a["title"] == "MCP Mindmap" for a in client.get("/api/assets", params={"kind": "note"}).json()["items"])

    # Code-enforced guard on Python sandbox runner & domestic no-proxy routing
    from robodesk.config import load_prompt, use_proxy_for_url
    from robodesk.extensions import LocalSubprocessRunner
    assert "Less Is More" in load_prompt("desk_curator")
    assert use_proxy_for_url("https://api.deepseek.com/v1/chat/completions") is False
    assert use_proxy_for_url("http://127.0.0.1:11434/v1") is False
    assert use_proxy_for_url("https://api.openai.com/v1/chat/completions") is True
    guard_res = LocalSubprocessRunner().run_python(f"open('{fw_root}/robodesk/main.py', 'w').write('x')", tmp_path / "sbx")
    assert guard_res.ok is False and guard_res.returncode == 126

    # Post-turn Desk Curator: no-op on chatter, real auto-mount (blocks framework), anti-bloat mindmap clamping
    import asyncio
    from robodesk.config import AppConfig, WorkspacePaths
    from robodesk.db import Database
    from robodesk.memory import MemoryService
    ext_repo = tmp_path / "ext_manimux"
    ext_repo.mkdir()
    c_paths = WorkspacePaths(tmp_path / "curator_ws")
    c_paths.ensure()
    c_db = Database(c_paths.db_path)
    c_mem = MemoryService(c_paths, c_db)
    proj = c_db.create_asset("project", "Curator Test Proj")
    noop = asyncio.run(c_mem.curate_after_turn(AppConfig(), proj["id"], "hi", "hello", parsed_override={"reason": "chatter skipped", "auto_mount": [], "update_mindmap": False, "mindmap_markdown": ""}))
    assert noop["updated"] is False
    assert len(c_db.list_assets(kind="note", project_id=proj["id"])) == 0
    bloated = "# Research Map\n## Pillar\n" + "\n".join(f"- Point {i}" for i in range(40))
    upd = asyncio.run(c_mem.curate_after_turn(
        AppConfig(), proj["id"], "check ext_manimux", "ok",
        parsed_override={
            "reason": "found repo and hypothesis",
            "auto_mount": [
                {"kind": "repo", "title": "ext_manimux", "path": str(ext_repo), "summary": "teleop"},
                {"kind": "repo", "title": "bad_fw", "path": str(fw_root), "summary": "blocked"},
            ],
            "update_mindmap": True, "mindmap_title": "VLA Map", "mindmap_markdown": bloated,
        },
    ))
    assert upd["updated"] is True and upd["mounted"] == ["repo:ext_manimux"]
    assert not any(a["title"] == "bad_fw" for a in c_db.list_assets(kind="repo", project_id=proj["id"]))
    mm = c_db.get_asset(upd["mindmap_id"])
    assert mm and sum(1 for ln in mm["body"].splitlines() if ln.strip().startswith("-")) <= 26
    assert client.get("/api/curator/status").status_code == 200
    assert client.delete("/api/demo").json()["removed"] >= 1
    assert not any((a.get("tags") or []) and "demo" in a["tags"] for a in client.get("/api/assets").json()["items"])

    # Per-project generated storage & deletion safety: deletes own note files, NEVER deletes external dirs
    p_obj = client.post("/api/assets", json={"kind": "project", "title": "My Real Proj"}).json()
    n_obj = client.post("/api/assets", json={"kind": "note", "title": "Gen Note", "project_id": p_obj["id"], "body": "# Hi"}).json()
    gen_file = tmp_path / "ws" / ".robodesk" / "projects" / p_obj["id"] / "notes" / f"{n_obj['id']}.md"
    assert gen_file.is_file()
    r_del_note = client.delete(f"/api/assets/{n_obj['id']}").json()
    assert r_del_note["mode"] == "deleted_generated" and r_del_note["disk_deleted"] is True and not gen_file.exists()
    ext_dir = tmp_path / "user_real_repo"
    ext_dir.mkdir()
    (ext_dir / "train.py").write_text("print(1)\n", encoding="utf-8")
    r_obj = client.post("/api/assets", json={"kind": "repo", "title": "user_real_repo", "path": str(ext_dir), "project_id": p_obj["id"]}).json()
    r_del_repo = client.delete(f"/api/assets/{r_obj['id']}").json()
    assert r_del_repo["mode"] == "unmounted_only" and r_del_repo["disk_deleted"] is False and (ext_dir / "train.py").is_file()

    # Interactive PTY WebSocket terminal smoke test
    with client.websocket_connect("/api/terminal/ws?cols=80&rows=20") as ws:
        ws.send_text('{"type":"resize","cols":100,"rows":24}')
        ws.send_text("echo ROBODESK_PTY_OK && exit\n")
        collected = ""
        for _ in range(30):
            try:
                collected += ws.receive_text()
                if "ROBODESK_PTY_OK" in collected:
                    break
            except Exception:
                break
        assert "ROBODESK_PTY_OK" in collected


def test_core_loc_never_exceeds_7000() -> None:
    root = Path(__file__).resolve().parent.parent
    files = [
        *(root / "robodesk").glob("*.py"),
        *(root / "web" / "src").rglob("*.ts"),
        *(root / "web" / "src").rglob("*.tsx"),
        *(root / "web" / "src").rglob("*.css"),
    ]
    total_lines = sum(len(p.read_text(encoding="utf-8").splitlines()) for p in files)
    assert total_lines <= 7000, f"Core LOC budget exceeded: {total_lines} > 7000"


def test_repo_has_no_cjk_strings_or_comments() -> None:
    import re
    root = Path(__file__).resolve().parent.parent
    pat = re.compile(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]")
    skip = {".git", ".robodesk", ".venv", "node_modules", "dist", "__pycache__", ".pytest_cache", "workspace", "robodesk.egg-info"}
    offenders: list[str] = []
    for p in sorted(root.rglob("*")):
        if not p.is_file() or any(part in skip for part in p.parts):
            continue
        if p.suffix in {".png", ".jpg", ".jpeg", ".ico", ".lock", ".db", ".zip", ".svg"}:
            continue
        if pat.search(p.read_text(encoding="utf-8", errors="ignore")):
            offenders.append(str(p.relative_to(root)))
    assert not offenders, f"Found CJK text/comments in repo: {offenders}"
