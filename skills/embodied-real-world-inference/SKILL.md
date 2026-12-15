---
name: embodied-real-world-inference
description: Domain atlas and engineering playbook for real-world robot policy deployment, asynchronous VLA inference, action chunk stitching, control-loop latency, and high-frequency execution. Use when researching or debugging real-world policy inference, action chunk smoothness, async servers, or sim-to-real deployment pipelines.
category: embodied
maturity: L4
capabilities:
  - async_vla_inference_design
  - action_chunk_stitching_analysis
  - control_loop_latency_budgeting
  - policy_server_integration
tags:
  - real-world-inference
  - vla-deployment
  - action-chunking
  - rtc
  - async-control
features:
  intents: [research_real_world_inference, debug_policy_latency, design_action_chunk_stitching, deploy_vla_on_robot]
  artifacts: [inference_server, policy_client, robot_rollout_logs, latency_trace]
  signals: [real-world inference, action chunk, execution horizon, chunk stitching, smoothness, async inference, RTC, real-time chunking, temporal ensembling, policy server, control Hz, p95 latency]
  not_when: [listing supplementary paper movies, editing unrelated markdown, casual chat, pure dataset format listing]
---

# Embodied Real-World Inference & Deployment Skill

## Canonical Open-Source Ecosystem & Methods (Verify Local Repos First!)
Before inventing from scratch, check BOTH the researcher's mounted/local projects (via `robodesk_search_workspace` or local filesystem) AND the canonical open-source landscape:
- **Asynchronous Inference & Action Chunk Stitching**:
  - **Real-Time Chunking (RTC)** (Physical Intelligence, 2025): inpainting/guidance-based async chunk continuation to eliminate pause-and-go pauses under model inference latency.
  - **Temporal Ensembling** (ACT / ALOHA): exponential weighted averaging of overlapping action chunks (smooths jitter but can blur multimodal trajectories).
  - **Training-free & Training-time Chunk Stitching / Receding-Horizon Scheduling**: matching execution horizon `K`, inference delay `d`, and boundary continuity (`C0/C1` position & velocity continuity) across chunks.
- **Policy Serving & Runtime Infrastructure**:
  - **OpenPI Policy Server** (`openpi`, WebSocket/MsgPack client-server split for `pi0` / `pi0.5`): decouples heavy GPU VLM inference from the lightweight robot control host.
  - **LeRobot Async Inference**: gRPC/ZMQ policy server + robot host client with observation queueing.
  - **ROS2 + ZMQ / DDS Bridges**: deterministic 50–1000Hz low-level impedance/position tracking fed by 5–30Hz high-level VLA chunks.

## Real-World Inference Diagnostic Checklist
1. **Separate the 3 frequencies**: camera capture Hz, policy inference Hz (`1 / p95_latency`), and low-level controller interpolation Hz.
2. **Measure tail latency, not just mean**: log `encode + network + forward + decode` at `p50 / p95 / p99`; a single 180ms jitter spike breaks contact-rich manipulation.
3. **Audit chunk boundaries**: inspect joint/EEF acceleration spikes right at chunk switch indices (`t = k * H_exec`); check whether observations are stale by `delta_t = latency`.
4. **Verify action/observation symmetry**: confirm train-time vs deploy-time image resize/crop, JPEG compression artifacts, normalization stats, delta vs absolute pose frame, and gripper threshold/hysteresis.
5. **Check live paper radar**: call `robodesk_search_radar(domain="real_world_inference")` to pull recent high-signal breakthroughs before proposing new methods.
