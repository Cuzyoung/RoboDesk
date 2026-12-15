---
name: research-mindmap
description: Synthesize research discussions, literature comparisons, and experiment plans into concise, anti-bloat interactive Markmap mind maps. Use when the user asks to organize ideas into a mind map, summarize a brainstorming session, or structure a project roadmap.
category: mind
maturity: L4
capabilities:
  - mindmap_synthesis
  - hypothesis_structuring
  - roadmap_pruning
tags:
  - mindmap
  - brainstorming
  - idea
  - roadmap
  - note
features:
  intents: [generate_mindmap, structure_brainstorming, organize_research_roadmap, synthesize_hypotheses]
  artifacts: [mindmap_markdown, research_note, hypothesis_tree]
  signals: [mind map, brainstorm, research roadmap, structure ideas, organize thoughts]
  not_when: [quick factual lookups, file listing, running a specific dataset audit or code bug fix]
---

# Research Mind Map Skill

## Required MCP Tools
- `robodesk_create_note(title, body, project_id?, tags=["mindmap"], open_as_mindmap=true)` — persist the Markdown mind map under `.robodesk/projects/<project_id>/notes/` and open it in the interactive Markmap canvas.

## Anti-Bloat Quality Rules
1. **Strict hierarchy**: maximum **3 levels** (`# Root Topic` -> `## 3-5 Core Pillars` -> `- concise leaf bullets`).
2. **Hard size budget**: maximum **24 leaf bullets total**; keep each bullet to a scannable phrase (`<= 12 words`).
3. **High signal only**: capture concrete hypotheses, root causes, architecture choices, metrics, and next experiments — NEVER dump raw chat logs, greetings, or code blocks.
4. **Link real assets**: reference mounted datasets, papers, or repos inline using `@asset_id` when helpful so the Mind View cross-links them automatically.
