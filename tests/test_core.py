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
    assert "codex_available" in cfg["model"]

    fs = client.get("/api/fs/browse", params={"path": str(tmp_path)}).json()
    assert fs["current"] == str(tmp_path.resolve())

    skills = client.get("/api/skills").json()["items"]
    assert any(s["name"] == "robotics-research-core" for s in skills)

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

    # 5. Paper & Code services
    paper_id = by_kind["paper"][0]["id"]
    p_res = client.get(f"/api/papers/{paper_id}/content").json()
    assert len(p_res["pages"]) >= 1
    assert len(p_res["card_schema"]) == 12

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
            "message": "体检并分析当前数据集的速度异常",
            "viewport": {"view": "data", "datasetId": ds_id, "episodeId": "ep_002"},
        },
    )
    assert stream.status_code == 200
    assert "highlight_time_range" in stream.text
    assert "Episode Velocity Summary" in stream.text or "ep_002" in stream.text

    # 7. Memory consolidation
    props = client.post("/api/memory/consolidate/propose", json={"session_id": sess}).json()["proposals"]
    assert len(props) >= 1
    applied = client.post("/api/memory/consolidate/apply", json={"items": props[:1]}).json()
    assert applied["memory_updated"] is True
