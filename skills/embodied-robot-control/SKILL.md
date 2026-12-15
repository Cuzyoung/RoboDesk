---
name: embodied-robot-control
description: "Domain atlas for controlling real and simulated robots: ROS2/hardware interfaces, kinematics and motion planning (Pinocchio, cuRobo, Pink/Mink), impedance/force control, teleoperation rigs (ALOHA, GELLO, UMI), and physical safety guards. Use when building robot controllers, solving IK/collision-free motion, calibrating hardware, or setting up teleoperation."
category: embodied
maturity: L4
capabilities:
  - robot_kinematics_and_ik
  - motion_planning_selection
  - teleop_rig_architecture
  - hardware_safety_verification
tags:
  - robot-control
  - ros2
  - curobo
  - pinocchio
  - ik
  - teleop
features:
  intents: [control_robot_hardware, solve_ik_or_motion_planning, setup_teleoperation, calibrate_robot_and_cameras]
  artifacts: [urdf, mjcf, ros2_node, controller_config, calibration_file]
  signals: [control robot, inverse kinematics, IK, motion planning, cuRobo, Pinocchio, ROS2, impedance control, force control, teleop, ALOHA, GELLO, UMI, hand-eye calibration, URDF, joint limits]
  not_when: [reading paper supplementary videos, comparing training loss curves, mind map synthesis]
---

# Embodied Robot Control, Kinematics & Teleoperation Skill

## Canonical Open-Source Control Stack
- **Kinematics & Dynamics**:
  - **Pinocchio** (`stack-of-tasks/pinocchio`): fast C++/Python rigid-body dynamics, Jacobians, FK/IK, frame transforms from URDF/MJCF.
  - **Pink / Mink**: differential IK via quadratic programming (QP) with joint limits, posture tasks, and frame velocity bounds (Mink is MuJoCo-native).
- **GPU-Accelerated Motion & Collision Planning**:
  - **cuRobo** (NVIDIA): CUDA-accelerated trajectory optimization, collision-free IK, and reactive MPC in milliseconds.
  - **MoveIt 2 / OMPL**: standard ROS2 motion planning when GPU is unavailable.
- **Hardware & Teleoperation Paradigms**:
  - **ROS2 (`ros2_control`) / ZMQ / gRPC**: low-level joint position/velocity/torque streaming (`100–1000Hz`).
  - **ALOHA / Mobile ALOHA**: bilateral leader-follower joint-space teleop (low cost, exact kinematic match).
  - **GELLO**: scaled 3D-printed kinematic puppet arm for diverse 6/7-DoF arms (Franka, UR, xArm).
  - **UMI (Universal Manipulation Interface)**: handheld gripper + GoPro + SLAM for embodiment-agnostic in-the-wild demonstration collection.

## Non-Negotiable Hardware Safety Protocol
1. **Verify coordinate frames & units before sending ANY command**: radians vs degrees, meters vs millimeters, `xyzw` vs `wxyz` quaternions, Base vs Tool vs Camera frame.
2. **Enforce software guards**: clip joint positions/velocities, enforce max per-step delta (`|dq| <= dq_max`), ramp smoothly from current state on startup, and keep hardware E-stop accessible.
3. **Dry-run in simulation or gravity-comp first**: validate sign conventions and homing trajectory in MuJoCo/Isaac before enabling torque on real hardware.
4. **Hand-eye calibration**: verify `T_base_cam` by projecting gripper keypoints onto RGB frames visually before trusting 3D policy targets.
