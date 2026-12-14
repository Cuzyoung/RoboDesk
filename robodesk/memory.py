"""Research Memory & Mind: Markdown memory files, @asset link sync, and consolidation."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .config import WorkspacePaths
from .db import Database, utc_now

LINK_PATTERN = re.compile(r"@([a-z]{3}_[0-9a-f]{6,12})")


class MemoryService:
    """Manages durable Markdown research memory and @-linked Research Mind notes."""

    def __init__(self, paths: WorkspacePaths, db: Database) -> None:
        self.paths = paths
        self.db = db
        self.memory_file = self.paths.memory_dir / "MEMORY.md"
        if not self.memory_file.exists():
            self.memory_file.write_text(
                "# Research Memory\n\n"
                "Durable hypotheses, dataset gotchas, paper takeaways, and experiment findings.\n",
                encoding="utf-8",
            )

    def read_memory(self) -> str:
        return self.memory_file.read_text(encoding="utf-8") if self.memory_file.exists() else ""

    def write_memory(self, content: str) -> str:
        self.memory_file.parent.mkdir(parents=True, exist_ok=True)
        self.memory_file.write_text(content, encoding="utf-8")
        return content

    def sync_note_file_and_links(self, note: dict[str, Any]) -> list[str]:
        """Persist note markdown to `.robodesk/notes/` and sync `@asset_id` edges."""
        note_path = self.paths.notes_dir / f"{note['id']}.md"
        tags_str = ", ".join(note.get("tags") or [])
        md = (
            f"---\n"
            f"id: {note['id']}\n"
            f"title: {note['title']}\n"
            f"tags: [{tags_str}]\n"
            f"updated_at: {note['updated_at']}\n"
            f"---\n\n"
            f"{note.get('body', '')}\n"
        )
        note_path.write_text(md, encoding="utf-8")
        refs = sorted(set(LINK_PATTERN.findall(note.get("body", ""))))
        linked: list[str] = []
        for target_id in refs:
            if target_id != note["id"] and self.db.get_asset(target_id):
                self.db.add_link(note["id"], target_id, relation="references")
                linked.append(target_id)
        return linked

    def propose_consolidation(self, session_id: str) -> list[dict[str, Any]]:
        """Extract candidate durable insights from a chat session for human approval."""
        messages = self.db.list_messages(session_id, limit=60)
        if not messages:
            return []
        proposals: list[dict[str, Any]] = []
        for msg in messages[-12:]:
            text = msg["content"].strip()
            if len(text) < 40:
                continue
            lines = [ln.strip("-*• ").strip() for ln in text.splitlines() if len(ln.strip()) >= 28]
            for ln in lines:
                low = ln.lower()
                kind = None
                if any(k in low for k in ("hypothesis", "idea", "假设", "想法", "可以尝试", "方向")):
                    kind = "idea"
                elif any(k in low for k in ("spike", "fail", "anomaly", "异常", "丢帧", "漂移", "发现", "finding")):
                    kind = "finding"
                elif any(k in low for k in ("action space", "frame", "hz", "backbone", "paper", "论文", "结论")):
                    kind = "takeaway"
                if kind:
                    proposals.append(
                        {
                            "category": kind,
                            "title": ln[:72] + ("..." if len(ln) > 72 else ""),
                            "detail": ln[:420],
                            "source_role": msg["role"],
                        }
                    )
                if len(proposals) >= 6:
                    return proposals
        if not proposals and messages:
            last_assistant = next((m for m in reversed(messages) if m["role"] == "assistant"), messages[-1])
            proposals.append(
                {
                    "category": "takeaway",
                    "title": f"Session summary ({utc_now()[:10]})",
                    "detail": last_assistant["content"][:420],
                    "source_role": last_assistant["role"],
                }
            )
        return proposals

    def apply_consolidation(
        self, items: list[dict[str, Any]], project_id: str | None = None
    ) -> dict[str, Any]:
        """Append approved items to MEMORY.md and optionally create Note cards."""
        if not items:
            return {"memory_updated": False, "created_notes": []}
        stamp = utc_now()[:10]
        section = [f"\n## Consolidated Insights ({stamp})"]
        created_notes: list[dict[str, Any]] = []
        for item in items:
            cat = item.get("category", "finding")
            title = item.get("title", "Untitled Insight").strip()
            detail = item.get("detail", "").strip()
            section.append(f"- **[{cat}] {title}**: {detail}")
            if item.get("create_note", True):
                note = self.db.create_asset(
                    "note",
                    title,
                    project_id=project_id,
                    summary=detail[:160],
                    tags=[cat, "consolidated"],
                    body=f"### {title}\n\n{detail}\n",
                )
                self.sync_note_file_and_links(note)
                created_notes.append(note)

        updated = self.read_memory().rstrip() + "\n" + "\n".join(section) + "\n"
        self.write_memory(updated)
        return {"memory_updated": True, "created_notes": created_notes, "memory": updated}
