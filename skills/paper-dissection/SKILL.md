---
name: paper-dissection
description: Dissect Embodied AI, VLA, Real2Sim, World Model, and Robot Learning papers into structured 12-dimension Robotics Paper Cards. Use when reading a PDF/Markdown paper, comparing baselines, extracting architecture/action-space details, or identifying experimental gaps and follow-up ideas.
category: literature
maturity: L4
capabilities:
  - paper_card_extraction
  - baseline_comparison
  - limitation_audit
tags:
  - paper
  - vla
  - literature
  - review
  - hypothesis
features:
  intents: [dissect_research_paper, extract_paper_card, compare_baselines, audit_paper_limitations]
  artifacts: [pdf_paper, arxiv_paper, paper_markdown, literature_review]
  signals: [backbone, action horizon, training recipe, real-world eval, ablation, related work, 12-dimension card]
  not_when: [checking local supplementary movie filenames or file inventory, running shell file checks, editing code]
---

# Paper Dissection Skill

## Required MCP Tools
- `robodesk_register_asset(kind="paper", path=...)` — import a local PDF or Markdown paper.
- `robodesk_read_paper(paper_id, start_page, end_page)` — read cached page text and the current 12-dimension card.
- `robodesk_create_note(title, body, open_as_mindmap=true)` — save a structured comparison or hypothesis map.

## 12-Dimension Robotics Paper Card Checklist
Always extract concrete numbers and physical assumptions rather than marketing claims:
1. **Backbone** (VLM / Vision encoder / pretrained weights & parameter count)
2. **Architecture** (Diffusion, Flow Matching, Autoregressive, Action Expert, VQ tokens)
3. **Observation** (Camera views, resolution, depth/pointcloud, proprioception history)
4. **Action Space** (Joint vs EEF, absolute vs delta, rotation representation, gripper space)
5. **Action Horizon** (Chunk size H, execution horizon K, temporal ensembling)
6. **Training Data** (Datasets, total trajectories/hours, embodiment mix, filtering)
7. **Training Recipe** (Freeze vs LoRA vs full fine-tune, loss, batch size, GPU-hours)
8. **Embodiment** (Exact robot arms/hands/mobile base)
9. **Benchmark** (Sim benchmarks: LIBERO, RoboDojo, RoboTwin, SIMPLER, Isaac Lab)
10. **Real-World Eval** (Trials per task, OOD perturbations, camera calibration)
11. **Inference** (Control Hz, end-to-end latency in ms, async/chunked execution)
12. **Limitations** (Failure modes, contact sensitivity, latency ceiling, unstated assumptions)

## Output Discipline & Expert Benchmark Sense
- Cite exact page numbers from `robodesk_read_paper`.
- Explicitly distinguish what is **verified in experiments** vs **claimed without ablation**.
- **Calibrate benchmarks like a hands-on roboticist (do NOT be fooled by benchmark names)**:
  - Treat static VQA suites (`ERQA`, `RealWorldQA`, `MMMU`) in robot-policy/RUA papers purely as **semantic-retention sanity checks**—small ±2–5% swings do NOT indicate strong or broken physical reasoning.
  - Treat saturated suites (e.g., standard in-domain `LIBERO`) as baseline sanity checks rather than proof of open-world generalization; look instead at held-out zero-shot transfer, real-robot trial counts `N`, contact complexity, wall-clock execution speed, and fair baseline tuning.
  - Always check the researcher's personal taste priors (`robodesk_recall_memory`) and generalize their domain know-how when judging significance.
- End with 2 concrete, testable follow-up hypotheses linked to the researcher's mounted datasets/repos.
