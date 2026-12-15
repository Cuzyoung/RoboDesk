---
name: codebase-dataflow
description: Trace robotics codebases end-to-end across Observation -> Encoder -> Policy -> Action Head -> Controller and verify config/tensor contracts. Use when onboarding onto a robotics repo (LeRobot, OpenPI, ManiMux, Isaac Lab, custom VLA), auditing training/inference loops, or hunting sim-to-real bugs.
category: code
maturity: L4
capabilities:
  - repo_role_mapping
  - tensor_contract_audit
  - control_loop_tracing
tags:
  - code
  - repo
  - policy
  - dataflow
  - ast
  - debugging
features:
  intents: [trace_robotics_dataflow, map_repository_architecture, audit_tensor_shapes, debug_control_loop]
  artifacts: [python_repo, policy_code, training_script, inference_server, config_yaml]
  signals: [observation to action, action head, encoder, policy forward, dataloader, control loop, normalization]
  not_when: [reading papers or supplementary media, brainstorming ideas, checking dataset videos without code]
---

# Robotics Codebase Dataflow Skill

## Required MCP Tools
- `robodesk_register_asset(kind="repo", path=...)` — mount a local code repo onto the active project.
- `robodesk_map_repo(repo_id, rel_path?)` — get robotics role grouping (`policy / data / env / config / train_eval`) and Python AST symbols.
- `robodesk_ui_action(action="jump_to_code", payload={repoId, filePath, line})` — jump the Code View directly to a critical symbol or bug line.

## 5-Point Robotics Code Audit
1. **Map roles first**: call `robodesk_map_repo` to identify entrypoints (`train.py`, `eval.py`, `rollout.py`) and YAML/Hydra configs.
2. **Trace tensor shapes & frames**: follow `rgb/depth/proprio` from dataloader or camera driver through normalization (`mean/std`, `min/max`, quantile stats) into the policy forward pass.
3. **Check action-space parity (Train vs Eval)**: verify whether training targets and deployment controller agree on absolute vs delta actions, rotation format (quat xyzw vs wxyz, Euler, rot6d), and gripper sign/scale.
4. **Check timing & chunk execution**: inspect `obs_horizon`, `action_chunk_size`, `exec_steps`, temporal ensembling weights, and blocking camera reads inside the control loop.
5. **Jump & cite**: report exact `file:line` references and trigger `robodesk_ui_action(action="jump_to_code", ...)` for the top hotspot.
