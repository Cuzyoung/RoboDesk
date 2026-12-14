# RoboDesk Core Architecture

RoboDesk is designed around **6 cohesive core modules** plus **1 reserved extension boundary**, intentionally kept lean (< 6,000 LOC total across backend and frontend) so researchers and coding agents can audit or extend any layer in minutes.

## Core Modules

1. **Web Workbench & Viewport Sync (`web/src/`)**
   - React + TypeScript + Vite SPA with three-pane layout (`Sidebar` | `Main Canvas` | `AgentPanel`).
   - Maintains a typed `ViewportContext` object synced bidirectionally with the Agent: user actions update `ViewportContext`, and Agent `ui_actions` (`highlight_time_range`, `open_artifact`, `jump_to_code`, `navigate`) directly drive the center stage.
   - 60fps HTML5 Canvas (`SignalCanvas.tsx`) renders server-downsampled trajectories without DOM bloat.

2. **Workspace & Unified Asset Graph (`robodesk/db.py`, `robodesk/workspace.py`)**
   - In-place local directory indexing via URI (`local://...`, reserving `ssh://...` and `hf://...`).
   - Six unified asset kinds (`project`, `dataset`, `paper`, `repo`, `note`, `artifact`) plus a generic `links` table.
   - Hybrid storage: Markdown + YAML for durable human-readable state, SQLite WAL + FTS5 for sub-millisecond global search (`Cmd/Ctrl + K`).

3. **Data & Media Engine (`robodesk/data_engine.py`)**
   - Pluggable `DataAdapter` protocol with built-in `GenericDirAdapter` (CSV/JSON/NPZ + media) and optional `Hdf5Adapter`.
   - Server-side **LTTB (Largest-Triangle-Three-Buckets)** downsampling guarantees high-frequency robot signals (100Hz–1000Hz) preserve spikes while staying ≤ 2,000 points per viewport.
   - HTTP `206 Partial Content` Range streaming for responsive local video scrubbing.

4. **Paper & Code Service (`robodesk/doc_code.py`)**
   - Local PDF page extraction cached to JSON + indexed into SQLite FTS5, paired with a 12-dimension Robotics Paper Card.
   - Fast repo file tree, robotics-role tagging (`policy`, `data`, `env`, `config`, `train_eval`), `ripgrep`/regex search, and Python AST outline.

5. **Agent Core & Deterministic Workflows (`robodesk/agent.py`, `robodesk/workflows.py`)**
   - Separates free-form research dialogue from deterministic, repeatable workflows (`dataset_quality_audit`, `paper_extract_card`, `repo_flow_summary`).
   - Unified model provider layer (OpenAI-compatible, Anthropic, Gemini, Ollama, plus an offline local heuristic mode that works out-of-the-box).
   - Bounded Python sandbox execution saves script + outputs as a reproducible `Artifact` linked to the target asset.

6. **Research Memory & Mind (`robodesk/memory.py`)**
   - `MEMORY.md` + per-note Markdown files in `.robodesk/notes/` with automatic `@asset_id` graph link synchronization.
   - Human-in-the-loop consolidation extracts candidate findings/hypotheses from chat sessions for explicit user approval.

## Reserved Extension Boundary (`robodesk/extensions.py`)

Future subfield integrations (VLA, Real2Sim, Whole-Body Intelligence, Real-World Deployment) plug into three explicit contracts without modifying core modules:

- **`DataAdapter`**: Register custom dataset readers (LeRobot, MCAP, ROS2 Bag, RLDS).
- **`SkillRegistry`**: Drop `skills/<name>/SKILL.md` + `manifest.yaml` (with L0–L4 maturity metadata) for on-demand domain knowledge injection.
- **`ExecutionRunner`**: Swap `LocalSubprocessRunner` for isolated virtualenvs, containers, or remote SSH GPU runners.
