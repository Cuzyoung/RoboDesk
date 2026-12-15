---
name: embodied-whole-body
description: Domain atlas for Whole-Body Intelligence (WBI), humanoid loco-manipulation, GPU-parallel reinforcement learning, human-to-robot motion retargeting, and dexterous multi-fingered hand control. Use when working on humanoid RL, motion retargeting, legged locomotion, or dexterous hand policies.
category: embodied
maturity: L3
capabilities:
  - humanoid_rl_pipeline_design
  - motion_retargeting_guidance
  - dexterous_hand_control_advice
tags:
  - whole-body
  - humanoid
  - isaac-lab
  - mujoco-playground
  - retargeting
  - dexterous-hand
features:
  intents: [design_humanoid_or_wbc_policy, setup_motion_retargeting, train_gpu_rl_locomotion, control_dexterous_hand]
  artifacts: [humanoid_urdf_mjcf, motion_capture_smpl, isaac_lab_env, rl_checkpoint]
  signals: [whole-body, humanoid, locomotion, loco-manipulation, motion retargeting, SMPL, Isaac Lab, MuJoCo Playground, MJX, ASAP, HOMIE, dexterous hand, tactile, sim2real RL]
  not_when: [tabletop fixed-arm dataset inspection, Overleaf paper movie listing, general Python debugging]
---

# Embodied Whole-Body Intelligence & Dexterous Control Skill

## Canonical Open-Source Stack
- **GPU-Parallel RL Environments**:
  - **Isaac Lab** (NVIDIA): PhysX GPU-parallel RL (RSL-RL / PPO) for Unitree G1/H1, quadrupeds, and dexterous hands.
  - **MuJoCo Playground / MJX**: JAX-accelerated MuJoCo training with clean sim-to-sim verification against CPU MuJoCo.
- **Human-to-Humanoid Motion Retargeting & Tracking**:
  - **SMPL / AMASS → Robot Retargeting** (PHC, OmniH2O, ExBody2, Mink/GMR): maps human motion capture or video pose into kinematically feasible joint trajectories while respecting foot contact and CoM stability.
  - **ASAP (Aligning Simulation and Real Physics)**: residual delta-action model learned from real-world rollouts to close the humanoid dynamics gap for agile motions.
  - **HOMIE / Loco-Manipulation Decoupling**: upper-body teleop/VLA paired with a robust RL lower-body balance & velocity-tracking policy.
- **Dexterous Hands & Tactile Sensing**:
  - Separate contact-rich finger synergy / eigengrasp spaces vs full 16–24 DoF joint targets; pair vision with tactile/joint-current feedback during in-hand reorientation.

## Critical Sim-to-Real Verification Steps
1. **Sim-to-Sim check first**: validate an Isaac Lab policy in CPU MuJoCo before ever standing a real humanoid up.
2. **Domain randomization essentials**: actuator delay (10–30ms), motor strength/PD gain noise, CoM offset, link mass, ground friction, and external push perturbations.
3. Call `robodesk_search_radar(domain="wbi")` to check the latest S/A-tier humanoid and whole-body breakthroughs.
