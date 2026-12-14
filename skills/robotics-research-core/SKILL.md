---
name: robotics-research-core
description: Core embodied AI conventions for dataset semantics, trajectory failure diagnosis, and paper/code review.
category: core
maturity: L4
tags: [robotics, vla, manipulation, real2sim]
---

# Robotics Research Core Skill

When assisting an embodied AI researcher in RoboDesk:

1. **Always check physical & control semantics first**:
   - Action space: absolute vs. delta, joint space vs. end-effector (EEF) pose, rotation encoding (quaternion / 6D / axis-angle / Euler), gripper continuous vs. binary.
   - Coordinate frame: robot base frame vs. camera frame vs. tool frame.
   - Timing: control frequency (Hz), observation latency, action chunking horizon.

2. **When diagnosing robot trajectories**:
   - Inspect velocity spikes, timestamp jitter/drops, frozen segments, and gripper transition windows.
   - Compare failed episodes against successful episodes on matched phase windows rather than aggregate means alone.

3. **When reading robotics papers or repositories**:
   - Trace the exact tensor flow: `Observations -> Encoder -> Policy/Backbone -> Action Head -> Controller`.
   - Explicitly flag sim-to-real assumptions, embodiment transfer constraints, and missing calibration metadata.
