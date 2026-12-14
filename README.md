<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-light.svg">
    <img alt="RoboDesk" src="./assets/logo-light.svg" width="380">
  </picture>
</p>

<p align="center">
  <strong>Local, agentic, robotics-native research station.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.10%2B-1D1D1F?style=flat-square" alt="Python 3.10+">
  <img src="https://img.shields.io/badge/CLI-Codex%20%7C%20Claude%20Code%20%7C%20APIs-0071E3?style=flat-square" alt="Multi-CLI">
  <img src="https://img.shields.io/badge/Skills-8%20Built--in-1D1D1F?style=flat-square" alt="8 Built-in Skills">
  <img src="https://img.shields.io/badge/Core-%3C%207%2C000%20LOC-1D1D1F?style=flat-square" alt="Under 7000 LOC">
</p>

---

## News

- **2026-12** — Added 8 standard Agent Skills, 11 native MCP tools, multi-CLI switching (`Codex CLI` / `Claude Code`), `/` autocomplete, reasoning effort controls, and a built-in PTY terminal (`Ctrl+\``).
- **2026-12** — Initial release of **RoboDesk v0.1**: 60fps telemetry desk, 12-dim paper cards, AST code reader, Markmap mind maps, and portable domain memory.

## Features

<table>
  <tr>
    <td width="50%" align="center"><img src="./assets/card-agent.svg" alt="Multi-CLI & Slash Commands" width="100%"></td>
    <td width="50%" align="center"><img src="./assets/card-telemetry.svg" alt="60fps Robotics Telemetry" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="./assets/card-workspace.svg" alt="Papers, Code & Mind Maps" width="100%"></td>
    <td width="50%" align="center"><img src="./assets/card-memory.svg" alt="Portable Priors & Curator" width="100%"></td>
  </tr>
</table>

## Usage

Requires Python 3.10+, [`uv`](https://docs.astral.sh/uv/), and Node.js 20+.

```bash
git clone https://github.com/Cuzyoung/RoboDesk.git && cd RoboDesk
uv sync --extra dev
cd web && npm install && npm run build && cd ..
uv run robodesk --port 8420
```

Open **http://127.0.0.1:8420** in your browser.

- **Local CLIs (Recommended)** — Sign in with `codex login` or `claude`; RoboDesk auto-detects both with zero API keys. Switch CLI, model, reasoning effort, or sandbox inline or via `/cli`, `/model`, `/effort`, `/sandbox`.
- **APIs & Background Curator** — Open **Settings** for OpenAI / Anthropic / Gemini / Ollama, or add a low-cost key (e.g., DeepSeek) for post-turn curation and idle memory distillation. External MCP clients can connect to `http://127.0.0.1:8420/mcp` ([ARCHITECTURE.md](./ARCHITECTURE.md)).

## Citation

```bibtex
@software{robodesk2026,
  title  = {RoboDesk: A Local, Agentic, Robotics-Native Research Station},
  author = {Cuzyoung and RoboDesk Contributors},
  year   = {2026},
  url    = {https://github.com/Cuzyoung/RoboDesk}
}
```
