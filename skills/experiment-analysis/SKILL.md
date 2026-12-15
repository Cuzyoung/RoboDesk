---
name: experiment-analysis
description: Run statistically rigorous robotics experiment comparisons (success-rate Wilson intervals, latency percentiles, action smoothness, ablation tables) with reproducible scripts. Use when comparing checkpoints, analyzing evaluation logs, or drafting paper result tables.
category: analysis
maturity: L4
capabilities:
  - success_rate_ci
  - latency_percentiles
  - ablation_comparison
tags:
  - experiment
  - evaluation
  - benchmark
  - statistics
  - ablation
features:
  intents: [compare_experiment_runs, compute_success_rate_ci, analyze_inference_latency, build_ablation_table]
  artifacts: [eval_logs, benchmark_json, checkpoint_results, experiment_table]
  signals: [success rate, Wilson CI, p95 latency, p99 latency, ablation table, checkpoint comparison]
  not_when: [checking raw video file names, inspecting dataset file schemas without eval metrics, paper reading]
---

# Robotics Experiment Analysis Skill

## Bundled Deterministic Script
- `python skills/experiment-analysis/scripts/compare_runs.py <results.json>` — computes exact success rates, 95% Wilson score confidence intervals, and `p50 / p95 / p99` inference latency percentiles.

## Evaluation Rigor Checklist
1. **Never report bare percentages without N**: always report `k/N` trials alongside the **95% Wilson confidence interval** (especially when `N <= 30` in real-robot evals).
2. **Report tail latency, not just mean**: real-time closed-loop control breaks on `p95 / p99` spikes, not mean latency.
3. **Failure taxonomy**: categorize failed rollouts (grasp miss, slip during closure, collision/force limit, timeout, OOD drift) rather than lumping them into one failure count.
4. **Reproducibility**: keep every metric calculation in a clean Python script saved under `.robodesk/projects/<project_id>/analyses/` and summarize key takeaways in a linked note.
