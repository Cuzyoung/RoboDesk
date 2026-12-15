---
name: embodied-real2sim
description: "Domain atlas and technical workflow for Real2Sim: reconstructing interactive 3D simulation scenes and articulated objects from real-world RGB/RGB-D videos, physical system identification, asset generation (URDF/MJCF/USD), and aligning real vs simulated visual/physical rendering (3DGS, Isaac Sim, MuJoCo, Genesis). Use when the user wants to build a Real2Sim pipeline or diagnose Sim-to-Real / Real-to-Sim gaps."
category: embodied
maturity: L4
capabilities:
  - video_to_3d_scene_reconstruction
  - physics_system_identification
  - urdf_mjcf_usd_asset_prep
  - sim_real_alignment_audit
tags:
  - real2sim
  - 3dgs
  - isaac-sim
  - mujoco
  - genesis
  - reconstruction
features:
  intents: [build_real2sim_pipeline, reconstruct_interactive_sim_scene, calibrate_sim_physics, diagnose_sim_to_real_gap]
  artifacts: [rgb_video, rgbd_scan, mesh_obj_glb, 3dgs_ply, urdf, mjcf, usd_scene]
  signals: [real2sim, sim2real, 3DGS, gaussian splatting, scene reconstruction, system identification, friction, mass, URDF, MJCF, USD, Isaac Sim, MuJoCo, Genesis, articulated object, camera extrinsics]
  not_when: [listing paper movie filenames, pure code style review, text-only brainstorming without simulation]
---

# Embodied Real2Sim & Simulation Alignment Skill

## End-to-End Real2Sim Pipeline Architecture
Real2Sim is never just visual reconstruction—an **interactive** robotics sim requires 5 distinct stages:
1. **Geometry & Camera Pose Recovery**:
   - Multi-view / monocular pose + depth: **COLMAP / Mast3r / VGGT / Depth Anything V2 / FoundationStereo**.
   - Object-level segmentation & 6D pose tracking: **SAM 2 + FoundationPose** (tracks rigid object trajectories across a demonstration video).
2. **Visual Representation (Photorealistic Rendering)**:
   - **3D Gaussian Splatting (3DGS)** / **2DGS** / **SplatSim / EmbodiedGaussians**: photorealistic novel-view rendering that closes the visual domain gap for RGB-only VLA policies.
   - Textured meshes (**Open3D / Trimesh / InstantMesh / TRELLIS**) when physics engines require watertight collision geometry.
3. **Physics & Articulation Asset Generation**:
   - Convex decomposition (**CoACD / V-HACD**) for fast, stable contact collision meshes (NEVER run raw high-poly scan meshes as direct collision geometry!).
   - Export clean **MJCF (MuJoCo)**, **URDF**, or **USD (Isaac Sim / Isaac Lab)** with valid inertia tensors, joint axes, and contact friction cones.
4. **Physical System Identification (SysID)**:
   - Align robot actuator PD gains (`kp`, `kd`), latency, damping, object mass, and sliding/torsional friction against real rollout trajectories.
5. **Simulator Selection**:
   - **MuJoCo / MJX**: gold standard for fast, accurate contact dynamics & CPU/JAX parallelization.
   - **Isaac Sim / Isaac Lab**: GPU-parallel photorealistic RTX rendering + PhysX for large-scale RL and vision-based evaluation.
   - **Genesis**: high-speed Python-native multi-physics (rigid, deformable, fluid, MPM) + differentiable simulation.

## Common Real2Sim Pitfalls to Flag Immediately
- **Visual-collision mismatch**: 3DGS looks great but contact behaves badly if collision proxy isn't aligned to the exact same object frame.
- **Unmodeled latency & camera intrinsics**: FOV, distortion, and 1–3 frame observation lag often cause bigger Sim-to-Real drops than lighting.
- Call `robodesk_search_radar(domain="real2sim")` to surface the latest S/A-tier Real2Sim papers and codebases before designing experiments.
