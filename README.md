<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.png">
    <img alt="RoboDesk" src="./assets/logo-light.png" width="460">
  </picture>
</p>

<p align="center">
  <strong>Local-first, agent-native research workbench for Embodied AI &amp; Robotics.</strong><br>
  Built on top of your local <code>Codex CLI</code> / LLM — with a 60fps robotics visual desk and a self-improving, portable domain memory engine.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.10+">
  <img src="https://img.shields.io/badge/Frontend-React%20%2B%20TS%20%2B%20Vite-0EA5E9?style=flat-square&logo=react&logoColor=white" alt="React + TypeScript">
  <img src="https://img.shields.io/badge/Brain-Codex%20CLI%20%7C%20OpenAI%20%7C%20Claude%20%7C%20Gemini-10B981?style=flat-square" alt="Multi-Brain">
  <img src="https://img.shields.io/badge/Core%20Code-%3C%207%2C000%20LOC-F59E0B?style=flat-square" alt="Under 7000 LOC">
  <img src="https://img.shields.io/badge/Env-uv-6D28D9?style=flat-square" alt="uv">
</p>

---

## Why RoboDesk?

General coding agents (`Codex`, `Claude Code`) are great at editing files, yet Embodied AI researchers constantly lose context across **multi-view robot trajectories, high-frequency sensor plots, papers, robotics codebases, and hard-won hardware pitfalls**.

RoboDesk keeps your full `Codex CLI` capabilities intact while adding a lean, local-first robotics layer:

- **Chat-First Research Partner + On-Demand Split Desk** — Open directly into a clean research dialogue powered by your logged-in `Codex CLI` (or OpenAI / Claude / Gemini / Ollama). Click any dataset, paper, repo, or note to split the screen into a live visual desk synchronized bidirectionally via `ViewportContext`.
- **60fps Embodied Data & Media Engine** — Index local trajectory folders in place (ManiMux, CSV/JSON/NPZ/NPY, videos, optional HDF5) with server-side **LTTB downsampling**, HTTP Range video streaming, editable `dataset_card.yaml`, and one-click **Quality Audits** (timestamp drops, static stalls, velocity spikes).
- **Papers & Robotics Code Reader** — PDF/Markdown reader with passage-highlight sync and a **12-dimension Robotics Paper Card**; fast local repo explorer grouped by `policy / data / env / config / train_eval` with Python AST outlines and one-click external IDE jump.
- **Self-Improving Personal Robotics Memory** — Domain-partitioned priors & pitfalls (`hardware_robot`, `data_pipeline`, `vla_training`, `sim_real`, `pitfall`, `papers_ideas`, `profile`), **visible per-turn Memory Hit badges**, **1–5★ reply rating & correction notes**, **idle sleep consolidation** via cheap APIs (e.g. DeepSeek), and **one-click `.zip` cross-machine migration**.
- **Strict `< 7,000 LOC` Core Invariant** — Enforced automatically in `pytest` so the entire backend + frontend stays fast, auditable, and hackable.

---

## Architecture

```mermaid
flowchart LR
    subgraph UI["Local Web Workbench (React + TS)"]
        CHAT["Chat-First Research Partner\n(Memory Hit Bar · 1-5★ Rating)"]
        DESK["Split Visual Desk\n(Data 60fps Canvas · Papers · Code · Mind)"]
    end

    subgraph Core["RoboDesk Python Core (FastAPI + SQLite WAL/FTS5)"]
        AGENT["Agent Runtime\n(Codex CLI / LLM / Sandbox / Desk Actions)"]
        DATA["Data & Media Engine\n(DataAdapter · LTTB · Range Stream)"]
        DOC["Paper & Code Service\n(PDF Cache · 12-Dim Card · AST Outline)"]
        MEM["Domain Memory & Idle Sleep Consolidator\n(Hit Engine · Pitfalls · DeepSeek · Zip Pack)"]
    end

    EXT["Reserved Extension Boundary\n(DataAdapter · SkillRegistry · ExecutionRunner)"]

    CHAT <--> AGENT
    DESK <--> DATA
    DESK <--> DOC
    AGENT <--> MEM
    AGENT <--> DATA
    DATA -.-> EXT
    AGENT -.-> EXT
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for module contracts and extension protocols.

---

## Project Structure

```text
RoboDesk/
├── assets/                          # Minimalist frameless dark/light robot-head logos
│   ├── logo-dark.png
│   └── logo-light.png
├── robodesk/                        # Python core backend (FastAPI + SQLite + uv)
│   ├── main.py                      # HTTP/SSE API, filesystem browser, idle sleep loop, SPA host
│   ├── config.py                    # Workspace settings, Codex CLI auto-detect, consolidator config
│   ├── db.py                        # SQLite WAL + FTS5 unified asset graph, sessions & ratings
│   ├── workspace.py                 # In-place local asset registration & starter demo seeder
│   ├── data_engine.py               # DataAdapter (Dir/CSV/NPZ/NPY/Video + HDF5), LTTB, Range media
│   ├── doc_code.py                  # PDF page extraction, 12-dim Paper Card, repo tree/search/AST
│   ├── agent.py                     # Codex CLI streaming/resume, multi-LLM, tools & robodesk-action
│   ├── workflows.py                 # Deterministic pipelines (Quality Audit, Paper Card, Repo Map)
│   ├── memory.py                    # Domain priors, pitfalls, recall hit engine, sleep consolidator, zip
│   └── extensions.py                # Reserved extension boundary (DataAdapter / Skills / Runner)
├── web/                             # Local Web UI (React 19 + TypeScript + Vite + Tailwind v4)
│   └── src/
│       ├── App.tsx                  # Chat-first & split-desk shell, Cmd+K search, folder picker, settings
│       ├── api.ts & types.ts        # Typed REST + SSE client and shared domain models
│       └── components/
│           ├── Sidebar.tsx          # Research chat threads & live desk asset navigator
│           ├── AgentPanel.tsx       # Streaming chat, visible Memory Hit Bar, 1-5★ rating & feedback
│           ├── DataHubView.tsx      # Multi-camera viewer, quality audit & DatasetCard editor
│           ├── SignalCanvas.tsx     # 60fps HTML5 Canvas trajectory/force plot with brush zoom
│           ├── PapersView.tsx       # PDF/text reader with highlight sync & 12-dim Robotics Card
│           ├── CodeView.tsx         # Role-filtered repo browser, search, AST outline & IDE jump
│           └── MindView.tsx         # Domain priors & pitfalls manager, sleep trigger, zip export/import
├── skills/                          # Drop-in domain SKILL.md + manifest.yaml packages
│   └── robotics-research-core/
├── scripts/dev.sh                   # Hot-reload dev launcher (uvicorn + vite)
├── tests/test_core.py               # End-to-end API, memory, LTTB & <=7000 LOC guardrail tests
├── pyproject.toml & uv.lock         # Reproducible Python environment managed by uv
└── ARCHITECTURE.md                  # Core architecture & extension design spec
```

---

## Quick Start

### Prerequisites
- Python 3.10+ and [`uv`](https://docs.astral.sh/uv/)
- Node.js 20+ (only required to build/develop the frontend)
- *(Recommended)* Logged-in [`codex`](https://github.com/openai/codex) CLI — auto-detected on startup with zero API key setup

### Install & Run

```bash
# 1. Sync Python environment with uv
uv sync --extra dev

# 2. Build the local Web UI
cd web && npm install && npm run build && cd ..

# 3. Launch RoboDesk
uv run robodesk --port 8420
```

Open **http://127.0.0.1:8420** in your browser.

### Optional: Configure Idle Sleep Consolidation (DeepSeek)
1. Click **Settings** (bottom-left of the sidebar).
2. Under **Idle Sleep Consolidation**, keep `https://api.deepseek.com/v1` + `deepseek-chat`, set your preferred idle minutes (default `30`), and paste your DeepSeek API key.
3. Rate assistant replies (`1–5★`) and add short correction notes on low-rated answers — when your machine is idle, RoboDesk automatically distills positive insights and negative lessons into portable domain priors and pitfalls.

---

## Development & Tests

```bash
# Hot-reload backend + frontend
./scripts/dev.sh

# Run end-to-end tests + strict <= 7,000 LOC guardrail
uv run pytest -q
```
