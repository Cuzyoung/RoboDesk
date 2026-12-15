---
name: skill-builder
description: Ingest any open-source robotics repository (e.g., LeRobot, OpenPI, RoboDojo, Isaac Lab, ManiMux, cuRobo) and synthesize a standard RoboDesk Skill package (SKILL.md + manifest.yaml + smoke test) with L0-L4 maturity tracking. Use when the user provides a GitHub repo or local tool and asks to integrate it into RoboDesk.
category: meta
maturity: L3
capabilities:
  - repo_skill_synthesis
  - maturity_classification
  - smoke_test_generation
tags:
  - skill
  - plugin
  - integration
  - lerobot
  - openpi
  - isaac
  - robodojo
features:
  intents: [integrate_opensource_repo, generate_skill_package, build_plugin_adapter, assess_maturity_level]
  artifacts: [github_repo, skill_md, manifest_yaml, smoke_test]
  signals: [integrate repo into RoboDesk, create a skill, add plugin, L0-L4 maturity, wrap open-source project]
  not_when: [using an existing repo for normal research, checking local paper files, debugging trajectories]
---

# Skill Builder Skill (Open-Source Ecosystem Ingestion)

## Plan -> Validate -> Register Workflow
When the user asks to integrate a new robotics repo or tool into RoboDesk:
1. **Inspect source first**: read the repo's `README.md`, `pyproject.toml`/`setup.py`, entrypoints, data format, and inference/training CLI flags.
2. **Check local environment**: verify installed Python/CUDA/ROS/Docker prerequisites without modifying global environments unexpectedly.
3. **Author a standard Skill package** under `.robodesk/skills/<slug>/` (user-local) or `skills/<slug>/`:
   - `SKILL.md` with YAML frontmatter (`name`, clear trigger `description`, `category`, `maturity`, `capabilities`, `tags`), concise workflow, CLI commands, data-format contracts, and known gotchas.
   - `manifest.yaml` recording source repo URL, pinned revision, installation mode (`isolated_environment` / `local_path` / `existing`), and validation maturity level:
     - `L0` Indexed · `L1` Documented · `L2` Installed · `L3` Smoke-Tested · `L4` Integrated with RoboDesk MCP/DataHub.
   - Optional `scripts/` helper for deterministic schema conversion or smoke tests.
4. **Never claim L3/L4 without running a real verification command**; mark honestly as `L1` (Documented) until tested.
5. **Never modify RoboDesk core source code** while installing or wrapping external repos.
