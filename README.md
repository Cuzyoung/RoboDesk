<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.svg">
    <img alt="RoboDesk" src="./assets/logo-light.svg" width="420">
  </picture>
</p>

<p align="center">
  <strong>Local, agentic, robotics-native research station.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.10+">
  <img src="https://img.shields.io/badge/CLI-Codex%20%7C%20Claude%20Code%20%7C%20APIs-10B981?style=flat-square" alt="Multi-CLI">
  <img src="https://img.shields.io/badge/Core-%3C%207%2C000%20LOC-F59E0B?style=flat-square" alt="Under 7000 LOC">
  <img src="https://img.shields.io/badge/Env-uv-6D28D9?style=flat-square" alt="uv">
</p>

---

## News

- **2026-12** — Added multi-CLI switching (`Codex CLI` / `Claude Code CLI` / LLM APIs), native `/` command autocomplete, reasoning effort controls, and a built-in interactive Bash terminal (`Ctrl+\``).
- **2026-12** — Released **RoboDesk v0.1**: local-first robotics visual desk (60fps telemetry, papers, code, mind maps), background Desk Curator, and portable domain memory.

## Features

- **Multi-CLI Agentic Brain** — Runs directly on your logged-in `Codex CLI` or `Claude Code CLI` (or OpenAI / Anthropic / Gemini / Ollama APIs) with inline model, reasoning effort (`low`–`xhigh`/`max`), sandbox controls, and two-level `/` slash autocomplete.
- **60fps Robotics Data & Media Desk** — Inspect local trajectory folders in place (CSV/JSON/NPZ/NPY, multi-view video, optional HDF5) with server-side LTTB downsampling, editable `dataset_card.yaml`, and one-click Quality Audits (timestamp drops, static stalls, velocity spikes).
- **Papers, Code & Interactive Mind Maps** — PDF/Markdown reader with 12-dimension Robotics Paper Cards, role-grouped repo explorer (`policy/data/env/config/train_eval`) with Python AST outlines, interactive `Markmap` SVG mind maps, and a built-in project-scoped PTY terminal (`Ctrl+\``).
- **Self-Improving Portable Memory & Desk Curator** — Explicit per-turn prior hits, 1–5★ reply ratings with correction notes, post-turn low-cost background desk curation (auto-mounting real paths + anti-bloat mind map refinement), idle consolidation via DeepSeek/compatible APIs (automatic proxy bypass for domestic CN endpoints), and `.zip` cross-machine migration.
- **Local-First, Safe & Lightweight** — Strict `< 7,000 LOC` core enforced by CI tests, standard `/mcp` (JSON-RPC 2.0) server, per-project generated artifact isolation under gitignored `.robodesk/projects/`, and code-enforced guards preventing agents from modifying framework code or deleting raw datasets.

## Usage

### Install & Run

Requires Python 3.10+, [`uv`](https://docs.astral.sh/uv/), and Node.js 20+ (to build the Web UI).

```bash
git clone https://github.com/Cuzyoung/RoboDesk.git && cd RoboDesk
uv sync --extra dev
cd web && npm install && npm run build && cd ..
uv run robodesk --port 8420
```

Open **http://127.0.0.1:8420** in your browser.

### Connect Your Brain

- **Codex CLI / Claude Code CLI (Recommended)** — Install and sign in locally (`codex login` or `claude`). RoboDesk auto-detects both CLIs on startup with zero API keys required; switch CLI, model, reasoning effort, or sandbox directly in the chat bar or via `/cli`, `/model`, `/effort`, `/sandbox`.
- **LLM APIs & Background Curator** — Open **Settings** to configure OpenAI-compatible, Anthropic, Gemini, or local Ollama endpoints, and optionally add a low-cost API key (e.g., DeepSeek) for post-turn desk curation and idle memory consolidation.
- **MCP Integration** — External MCP clients can connect directly to `http://127.0.0.1:8420/mcp` (see [ARCHITECTURE.md](./ARCHITECTURE.md) for protocol and module details).

## Citation

If you find RoboDesk useful in your research, please cite:

```bibtex
@software{robodesk2026,
  title  = {RoboDesk: A Local, Agentic, Robotics-Native Research Station},
  author = {Cuzyoung and RoboDesk Contributors},
  year   = {2026},
  url    = {https://github.com/Cuzyoung/RoboDesk}
}
```
