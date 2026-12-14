# RoboDesk

**Local-first, agent-native robotics research workbench** built as a fast local Web application under a strict **< 6,000 LOC** core budget.

RoboDesk brings the 5 daily workflows of an Embodied AI researcher into one responsive three-pane workspace:

1. **Data Hub** — In-place local dataset indexing, editable Embodied Semantic Cards (`dataset_card.yaml`), multi-camera view, 60fps LTTB-downsampled HTML5 Canvas signal plotting, and deterministic quality audits (timestamp drops, frozen segments, velocity spikes).
2. **Papers** — Local PDF/Markdown reader with text-selection context sync and an editable 12-dimension Robotics Paper Card (`Backbone`, `Obs/Action Space`, `Horizon`, `Embodiment`, `Real-World Eval`, `Limitations`).
3. **Code Reader** — Fast local repository browser with robotics-role filters (`policy`, `data`, `env`, `config`, `train_eval`), instant repo search, Python AST symbol outline, and one-click external IDE launch.
4. **Research Mind** — Bidirectional `@asset_id` linked Idea cards, editable `MEMORY.md`, and human-in-the-loop chat-to-memory consolidation.
5. **Context-Aware Robotics Agent** — Automatically sees your active `ViewportContext` (dataset/episode/time window, paper selection, or code line), runs reproducible Python analyses in a bounded local subprocess, and drives UI highlights directly.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the 6 core modules and the 3 reserved extension interfaces (`DataAdapter`, `SkillRegistry`, `ExecutionRunner`) designed for plugging in external embodied ecosystems (LeRobot, OpenPI, RoboDojo, Isaac Sim, ManiMux, etc.) later without refactoring core code.

## Quick Start

```bash
# 1. Create Python environment & install backend
uv venv .venv
uv pip install --python .venv/bin/python -e ".[dev]"

# 2. Build local Web UI
cd web && npm install && npm run build && cd ..

# 3. Launch RoboDesk (includes a starter ALOHA demo workspace on first run)
.venv/bin/robodesk --port 8420
```

Open **http://127.0.0.1:8420** in your browser.

For hot-reload frontend development, run `./scripts/dev.sh`.

## Tests

```bash
.venv/bin/pytest -q
```
