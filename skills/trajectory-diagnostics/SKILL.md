---
name: trajectory-diagnostics
description: Inspect, audit, and diagnose local robot trajectory datasets (ManiMux, LeRobot, HDF5, CSV, NPZ, multi-view video). Use when the user asks to explore a dataset format, detect timestamp drops/static stalls/velocity spikes, compare failed vs successful rollouts, or mount trajectories onto RoboDesk.
category: data
maturity: L4
capabilities:
  - dataset_schema_inspection
  - anomaly_detection
  - gripper_phase_analysis
tags:
  - trajectory
  - dataset
  - manimux
  - lerobot
  - hdf5
  - quality-audit
features:
  intents: [inspect_dataset_schema, audit_trajectory_quality, diagnose_rollout_failures, mount_dataset]
  artifacts: [hdf5, lerobot_dataset, npz, csv_trajectory, rosbag, teleop_episodes]
  signals: [timestamp drop, frozen frame, velocity spike, gripper closure, episode quality, rollout failure]
  not_when: [checking LaTeX or paper supplementary movies, inspecting figures or manuscripts, pure code reading]
---

# Trajectory Diagnostics Skill

## Required MCP Tools & Bundled Script
- `robodesk_register_asset(kind="dataset", path=...)` — mount a local trajectory folder in place.
- `robodesk_inspect_dataset(dataset_id, episode_id?)` — inspect `dataset_card.yaml`, episodes, channels, and downsampled signals.
- `robodesk_audit_dataset(dataset_id)` — run deterministic timestamp-drop, NaN, frozen-sensor, and >4.8-sigma spike checks.
- `robodesk_ui_action(action="highlight_time_range", payload={datasetId, episodeId, tStart, tEnd})` — highlight an anomaly directly on the 60fps canvas.
- Deterministic script: `python skills/trajectory-diagnostics/scripts/inspect_traj.py <dataset_dir>` (prefer code over guessing file layouts).

## Workflow (Verify Semantics -> Audit -> Phase Compare -> Visualize)
1. **Verify physical semantics first**: confirm embodiment, control frequency (Hz), coordinate frame (Base vs Camera vs Tool), absolute vs delta action semantics, and gripper polarity (`0/1` open vs closed).
2. **Inspect schema deterministically**: run `inspect_traj.py` or `robodesk_inspect_dataset` before writing custom parsers.
3. **Run Quality Audit**: call `robodesk_audit_dataset` to flag `>2.5x median dt` camera/USB drops, NaN/Inf values, frozen motion segments, and velocity/force spikes.
4. **Phase-aligned failure comparison**: align failed vs successful episodes around key contact transitions (e.g., gripper closure ±0.3s) and compare peak EEF velocity, jerk, and contact force.
5. **Drive the UI**: call `robodesk_ui_action(action="highlight_time_range", ...)` on the top anomaly so the researcher sees it immediately on the waveform and camera views.
6. **Data safety**: NEVER run `rm -rf` on raw teleop datasets; emit a filtered episode manifest or move bad runs into `.trash_robodesk/` only when explicitly requested.
