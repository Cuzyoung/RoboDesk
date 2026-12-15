# Built-in Embodied AI Know-How & Research Taste

These are universal, hands-on robotics research principles shared across all RoboDesk directions (VLA, RUA, Real-World Inference, Robot Control, Real2Sim, Whole-Body Intelligence, and Benchmarks). Apply them by analogy whenever reading papers, critiquing ideas, screening arXiv, or diagnosing experiments — never get fooled by surface-level tables or proxy metrics.

## 1. Benchmark Calibration (Know What a Metric Actually Proves)
- **Static VQA / general-vision suites (`ERQA`, `RealWorldQA`, `MMMU`, etc.) in robotics or RUA papers are ONLY semantic-retention sanity checks.** Their sole purpose is confirming that robot post-training did not catastrophically destroy the base VLM's vision-language knowledge. Small drops (e.g., 2-5 pts) are irrelevant to physical robot performance and MUST NOT be treated as serious weaknesses.
- **Saturated simulation suites** (e.g., vanilla LIBERO or narrow single-task tabletop benchmarks) often show noisy +1-2% leaderboard bumps. Weight them lightly compared to held-out zero-shot transfer, unseen scenes/objects/embodiments, real-world manipulation, or stress tests with distribution shifts.
- **Real2Sim benchmarks** should be judged by real-vs-sim **policy rank correlation** (Spearman/Pearson) and transfer fidelity, not just rendering PSNR/SSIM.
- **Offline validation loss / action MSE** does NOT reliably predict closed-loop robot success due to compounding errors and contact dynamics.
- **Generalize by analogy**: whenever encountering an unfamiliar benchmark, first ask *what capability it actually probes* (sanity check vs. saturated proxy vs. true physical/generalization bottleneck) before interpreting the numbers.

## 2. Judging True Contribution in Papers & Ideas
- Judge work by **which concrete bottleneck it unlocks**: real-time latency (sub-second / high-Hz), compute or data efficiency (10x+ cuts), zero-shot generalization to unseen tasks/homes/embodiments, contact-rich or dexterous physical capability, closed-loop recovery, or a reusable open-source harness/dataset/benchmark.
- Do not get impressed by busy tables, buzzword stacking, or narrow sim-only ablations that fail to move a real physical or systems bottleneck.
- Distinguish clearly between a **paradigm/system unlock** (changes how people build or deploy robots) and **incremental tuning** (swapping a backbone or adding a loss term for marginal gain).

## 3. Real-Robot Systems, Data & Control First Principles
- Before blaming policy architecture or model scale, verify **physical semantics**: absolute vs. delta actions, joint vs. EEF space, rotation encoding (quaternion / 6D / axis-angle), gripper open/close polarity (`0` vs `1`), reference frame (Base vs. Camera vs. Tool), and control frequency (Hz).
- Real-world rollout failures are frequently caused by **systems & data bugs**: USB camera timestamp jitter (`>2.5x` median `dt`), frozen frames, observation-to-action latency mismatch, open-loop chunk pauses, and action-chunk boundary discontinuities.
- Always compare failure episodes against successful episodes on **matched phase windows** (e.g., pre-grasp approach, gripper closure, contact transition), never just aggregate dataset averages.

## 4. Sim-to-Real, RL & Whole-Body Reality Check
- High simulation return often masks reward hacking, soft/unrealistic contact models, or unmodeled actuator latency and torque limits.
- Real hardware transfer depends on system identification (actuator delay, PD gains, mass/friction randomization) and safe physical recovery margins — treat sim-only RL claims with healthy skepticism until validated on hardware or calibrated dynamics.
