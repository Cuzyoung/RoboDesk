---
name: embodied-rua
description: "Domain atlas and research playbook for Robot-Use Agents (RUAs): VLM/coding agents controlling robots via persistent Python CodeAct harnesses, 3D perception tools, non-thinking concise SFT + simulation GRPO RL, steerability, and hybrid RUA + low-level VLA skill composition. Use when researching, building, or post-training Robot-Use Agents."
category: embodied
maturity: L4
capabilities:
  - rua_harness_design
  - rua_post_training_recipe
  - hybrid_rua_vla_composition
  - rua_evaluation_rigor
tags:
  - rua
  - robot-use-agent
  - fast-rua
  - pear
  - openrua
  - codeact
  - grpo
features:
  intents: [research_robot_use_agent, design_rua_python_harness, post_train_rua_sft_rl, compose_rua_with_vla_skills]
  artifacts: [python_harness, rua_trajectory, 3d_perception_tool, grpo_rl_config]
  signals: [RUA, Robot-Use Agent, Fast-RUA, PEAR, OpenRUA, uni-robot-agent, CodeAct, persistent Python session, 3D perception harness, robot.find, robot.measure, steerability, non-thinking SFT, RURL]
  not_when: [listing supplementary paper movie files, pure low-level PID motor tuning, unrelated repo file browsing]
---

# Embodied Robot-Use Agent (RUA) Skill

## Core Architecture & Ecosystem
Robot-Use Agents (RUAs) turn general-purpose VLMs/coding models into robot controllers by executing structured tool/code calls inside a **persistent Python session** (KV-cache friendly, stateful variables across turns):
- **Canonical Works & Open-Source Harnesses**:
  - **Fast-RUA** (`arXiv:2612.06021`, `github.com/roboterax/Fast-RUA`): persistent Python 3D perception harness (`find`, `measure`, `goto`, `look`, `gripper`) + non-thinking concise SFT (2.8k sim traces + VQA co-training) + 30-step LIBERO GRPO RL (~650 GPU-h, sub-second per-turn latency on local Qwen-27B).
  - **PEAR** (`arXiv:2611.18562`): tool-free simulation RL (RURL) with long CoT; proves open VLMs can learn native robot use via RL, though compute-heavy (~20–30k GPU-h) and high-latency.
  - **OpenRUA / uni-robot-agent / Guava / PyRUA**: unified perception/control harnesses enabling zero-shot or distilled open-weight manipulation.

## High-Signal Engineering Insights (Know-How)
1. **Offload geometry, keep semantics in the VLM**: forcing an LLM to compute camera extrinsics, depth back-projection, or triangulation in CoT wastes thousands of tokens; expose deterministic 3D tools (`find`, `measure`) and let the VLM handle task decomposition, state tracking, and recovery.
2. **Concise SFT cold-start beats pure RL length penalty**: cold-starting on concise non-thinking expert traces cuts RL compute by ~30x and improves held-out zero-shot transfer compared to RL + token penalty alone.
3. **True strengths vs real boundaries of RUA**:
   - **Excels at**: long-horizon symbolic/spatial planning, multi-step state tracking (e.g., Tower of Hanoi, math-to-action), zero-shot generalization to unseen layouts, and **steerability** (fixing IK/grasp failures with a single natural-language hint).
   - **Boundary**: discrete ~1Hz Python tool calls cannot replace high-frequency reactive/contact-rich/deformable control. The strongest frontier architecture is **Hybrid RUA + Low-Level Visuomotor/VLA Skills** (e.g., exposing async flow-matching/diffusion VLA policies as callable skills inside the RUA harness).
4. **Evaluation Sense (Do NOT get fooled by proxy benchmarks)**:
   - Static VQA benchmarks (`MMMU`, `RealWorldQA`, `ERQA`) in RUA papers are **only catastrophic-forgetting sanity checks** proving general semantics remain intact; small 2–4pt shifts there are irrelevant to real robot performance.
   - Standard `LIBERO` after in-domain RL is NOT zero-shot proof; focus on **held-out zero-shot benchmarks** (e.g., `RoboLab-120`), **real-world unseen tasks**, **per-turn latency**, and **perception/calibration failure modes**.
5. Call `robodesk_search_radar(domain="rua")` to inspect the latest curated RUA papers.
