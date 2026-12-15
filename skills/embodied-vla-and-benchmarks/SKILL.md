---
name: embodied-vla-and-benchmarks
description: Domain atlas for Vision-Language-Action (VLA) foundation models, robot learning training stacks, dataset formats, and simulation/real-world evaluation benchmarks. Use when selecting a VLA backbone, planning fine-tuning/training recipes, converting dataset schemas, or choosing standardized manipulation benchmarks.
category: embodied
maturity: L4
capabilities:
  - vla_architecture_selection
  - training_stack_guidance
  - benchmark_evaluation_design
  - dataset_format_mapping
tags:
  - vla
  - openpi
  - lerobot
  - groot
  - libero
  - robotwin
  - benchmark
features:
  intents: [select_vla_model, plan_vla_training_recipe, choose_robotics_benchmark, compare_robot_learning_frameworks]
  artifacts: [vla_checkpoint, training_config, lerobot_dataset, rlds_dataset, benchmark_suite]
  signals: [VLA, pi0, pi0.5, OpenPI, LeRobot, GR00T, OpenVLA, Diffusion Policy, ACT, LIBERO, SIMPLER, RoboTwin, RoboDojo, RLDS, fine-tuning, flow matching, action expert]
  not_when: [checking supplementary video filenames, writing shell scripts unrelated to ML, low-level ROS2 wiring]
---

# Embodied VLA Models, Training Stacks & Benchmarks Skill

## Current Canonical VLA & Robot Learning Landscape
- **Flow-Matching / Diffusion Action-Expert VLAs**:
  - **OpenPI (`pi0` / `pi0.5`)** (Physical Intelligence): PaliGemma VLM backbone + continuous Flow Matching Action Expert; strong cross-embodiment generalization and dexterous high-frequency chunking.
  - **GR00T N1** (NVIDIA): dual-system humanoid VLA (VLM System 2 + Diffusion Transformer System 1).
  - **RDT-1B / Diffusion Policy / ACT**: strong single-task or bimanual baselines (ACT for fast training on 50–100 demos; Diffusion Policy for multimodal action distributions).
- **Autoregressive / Hybrid VLAs**:
  - **OpenVLA / OpenVLA-OFT**: LLaMA/Prismatic VLM fine-tuned with parallel decoding & continuous L1/diffusion action heads (OFT removes slow autoregressive token bottleneck).
- **Standard Open-Source Training & Data Infrastructure**:
  - **LeRobot** (Hugging Face): clean PyTorch training + Parquet/MP4 dataset standard (`LeRobotDataset v2/v3`), growing hardware support.
  - **RLDS / OXE**: TFDS-based large-scale multi-embodiment pretraining format.

## Simulation Benchmarks (Pick the Right One for Your Claim)
- **LIBERO** (`Spatial`, `Object`, `Goal`, `Long`): fast MuJoCo/robosuite baseline for multi-task & continual learning—good sanity check, saturating (>95% on modern VLAs).
- **SIMPLER / SIMPLEREnv**: visual-matching + variant-aggregation real-to-sim evaluation calibrated against real WidowX / Google Robot rollouts.
- **RoboTwin / RoboTwin 2.0**: bimanual manipulation benchmark with domain randomization and automated expert data generation.
- **RoboDojo / ManiSkill 3 / Isaac Lab**: high-throughput GPU-parallel benchmarks for contact-rich manipulation, generalization, and policy robustness.

## Research Discipline
- Always verify **data normalization** (quantile vs z-score), **action chunk length `H`**, **proprioception dropout**, and **real-world trial count `N`** (report Wilson 95% CI, not bare percentages).
- Call `robodesk_search_radar(domain="vla")` or `robodesk_search_radar(domain="benchmark")` to pull the newest S/A-tier releases.
