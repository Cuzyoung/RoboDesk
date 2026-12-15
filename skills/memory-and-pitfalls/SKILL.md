---
name: memory-and-pitfalls
description: Recall and persist durable, cross-machine-portable personal robotics priors, hardware conventions, and verified bug fixes. Use when debugging recurring hardware/data/training failures, recording a hard-won fix, or checking past lab conventions before running experiments.
category: memory
maturity: L4
capabilities:
  - prior_recall
  - pitfall_capture
  - portable_memory_hygiene
tags:
  - memory
  - pitfall
  - prior
  - hardware
  - debugging
features:
  intents: [recall_past_pitfalls, save_durable_prior, record_verified_fix, check_lab_conventions]
  artifacts: [memory_pack, pitfall_entry, hardware_convention]
  signals: [remember this, save prior, recurring bug, past pitfall, hardware quirk, calibration convention]
  not_when: [one-off file checks, casual questions, inspecting supplementary videos]
---

# Memory & Pitfalls Skill

## Required MCP Tools
- `robodesk_recall_memory(query, top_k=4)` — retrieve matching priors and past fixes across all 7 domains (`pitfall`, `hardware_robot`, `data_pipeline`, `vla_training`, `sim_real`, `papers_ideas`, `profile`).
- `robodesk_save_prior(domain, title, content, triggers, fix?)` — save a verified prior or pitfall fix into `.robodesk/memory_pack/`.

## Memory Hygiene Rules
1. **Recall before guessing**: check `robodesk_recall_memory` whenever a hardware, calibration, dataset format, or training-instability issue appears.
2. **Save only verified knowledge**: only call `robodesk_save_prior` once a root cause, convention, or workaround is actually confirmed (never store unverified guesses as truth).
3. **Keep entries portable**: strip machine-specific absolute paths (e.g., `/home/alice/...`) so exported `.zip` memory packs migrate cleanly across lab servers and workstations.
4. **Choose crisp triggers**: provide 3-5 domain-specific trigger terms (`manimux`, `gripper`, `usb_drop`, `action_chunk`, `rep103`) so future sessions hit reliably.
