"""Embedded SQLite (WAL + FTS5) index for unified research assets, links, and sessions."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

ASSET_KINDS = ("project", "dataset", "paper", "repo", "note", "artifact")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


class Database:
    """Thread-safe local SQLite store with WAL mode and FTS5 instant search."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self._lock = threading.RLock()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            conn = sqlite3.connect(self.db_path, check_same_thread=False)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            try:
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def _init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS assets (
                    id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    project_id TEXT,
                    title TEXT NOT NULL,
                    uri TEXT,
                    summary TEXT DEFAULT '',
                    tags_json TEXT DEFAULT '[]',
                    meta_json TEXT DEFAULT '{}',
                    body TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_assets_kind ON assets(kind);
                CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id);

                CREATE VIRTUAL TABLE IF NOT EXISTS assets_fts USING fts5(
                    asset_id UNINDEXED,
                    title,
                    summary,
                    tags,
                    body
                );

                CREATE TABLE IF NOT EXISTS links (
                    id TEXT PRIMARY KEY,
                    source_id TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    relation TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(source_id, target_id, relation)
                );
                CREATE INDEX IF NOT EXISTS idx_links_source ON links(source_id);
                CREATE INDEX IF NOT EXISTS idx_links_target ON links(target_id);

                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,
                    project_id TEXT,
                    title TEXT NOT NULL,
                    external_thread_id TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    viewport_json TEXT DEFAULT '{}',
                    tool_calls_json TEXT DEFAULT '[]',
                    ui_actions_json TEXT DEFAULT '[]',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);

                CREATE TABLE IF NOT EXISTS workflow_runs (
                    id TEXT PRIMARY KEY,
                    workflow TEXT NOT NULL,
                    target_id TEXT,
                    status TEXT NOT NULL,
                    progress REAL DEFAULT 0.0,
                    message TEXT DEFAULT '',
                    result_json TEXT DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )
            for ddl in (
                "ALTER TABLE sessions ADD COLUMN external_thread_id TEXT",
                "ALTER TABLE messages ADD COLUMN memory_hits_json TEXT DEFAULT '[]'",
                "ALTER TABLE messages ADD COLUMN consolidated INTEGER DEFAULT 0",
                "ALTER TABLE messages ADD COLUMN rating INTEGER DEFAULT 0",
                "ALTER TABLE messages ADD COLUMN feedback_note TEXT DEFAULT ''",
            ):
                try:
                    conn.execute(ddl)
                except sqlite3.OperationalError:
                    pass

    @staticmethod
    def _row_to_asset(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "kind": row["kind"],
            "project_id": row["project_id"],
            "title": row["title"],
            "uri": row["uri"],
            "summary": row["summary"] or "",
            "tags": json.loads(row["tags_json"] or "[]"),
            "meta": json.loads(row["meta_json"] or "{}"),
            "body": row["body"] or "",
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def _sync_fts(self, conn: sqlite3.Connection, asset: dict[str, Any]) -> None:
        conn.execute("DELETE FROM assets_fts WHERE asset_id = ?", (asset["id"],))
        conn.execute(
            "INSERT INTO assets_fts (asset_id, title, summary, tags, body) VALUES (?, ?, ?, ?, ?)",
            (
                asset["id"],
                asset["title"],
                asset["summary"],
                " ".join(asset["tags"]),
                asset["body"][:40000],
            ),
        )

    def create_asset(
        self, kind: str, title: str, *, asset_id: str | None = None, project_id: str | None = None,
        uri: str | None = None, summary: str = "", tags: list[str] | None = None,
        meta: dict[str, Any] | None = None, body: str = "",
    ) -> dict[str, Any]:
        if kind not in ASSET_KINDS:
            raise ValueError(f"Unsupported asset kind: {kind}")
        now, aid = utc_now(), asset_id or new_id(kind[:3])
        asset = {
            "id": aid, "kind": kind, "project_id": project_id, "title": title, "uri": uri,
            "summary": summary, "tags": tags or [], "meta": meta or {}, "body": body,
            "created_at": now, "updated_at": now,
        }
        with self.connect() as conn:
            conn.execute(
                "INSERT INTO assets (id, kind, project_id, title, uri, summary, tags_json, meta_json, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (aid, kind, project_id, title, uri, summary, json.dumps(asset["tags"], ensure_ascii=False), json.dumps(asset["meta"], ensure_ascii=False), body, now, now),
            )
            self._sync_fts(conn, asset)
        return asset

    def get_asset(self, asset_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM assets WHERE id = ?", (asset_id,)).fetchone()
            return self._row_to_asset(row) if row else None

    def list_assets(
        self, kind: str | None = None, project_id: str | None = None, limit: int = 300
    ) -> list[dict[str, Any]]:
        clauses, params = [], []
        if kind:
            clauses.append("kind = ?")
            params.append(kind)
        if project_id:
            clauses.append("(project_id = ? OR id = ?)")
            params.extend([project_id, project_id])
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self.connect() as conn:
            rows = conn.execute(
                f"SELECT * FROM assets {where} ORDER BY updated_at DESC LIMIT ?",
                (*params, limit),
            ).fetchall()
            return [self._row_to_asset(r) for r in rows]

    def update_asset(self, asset_id: str, **fields: Any) -> dict[str, Any] | None:
        existing = self.get_asset(asset_id)
        if not existing:
            return None
        for key in ("title", "project_id", "uri", "summary", "tags", "meta", "body"):
            if key in fields and fields[key] is not None:
                existing[key] = fields[key]
        existing["updated_at"] = utc_now()
        with self.connect() as conn:
            conn.execute(
                """
                UPDATE assets
                SET title=?, project_id=?, uri=?, summary=?, tags_json=?, meta_json=?, body=?, updated_at=?
                WHERE id=?
                """,
                (
                    existing["title"],
                    existing["project_id"],
                    existing["uri"],
                    existing["summary"],
                    json.dumps(existing["tags"], ensure_ascii=False),
                    json.dumps(existing["meta"], ensure_ascii=False),
                    existing["body"],
                    existing["updated_at"],
                    asset_id,
                ),
            )
            self._sync_fts(conn, existing)
        return existing

    def delete_asset(self, asset_id: str) -> bool:
        with self.connect() as conn:
            row = conn.execute("SELECT kind FROM assets WHERE id = ?", (asset_id,)).fetchone()
            if not row:
                return False
            ids = [asset_id]
            if row["kind"] == "project":
                ids.extend(r["id"] for r in conn.execute("SELECT id FROM assets WHERE project_id = ?", (asset_id,)).fetchall())
                conn.execute("DELETE FROM sessions WHERE project_id = ?", (asset_id,))
            ph = ",".join("?" * len(ids))
            conn.execute(f"DELETE FROM assets WHERE id IN ({ph})", ids)
            conn.execute(f"DELETE FROM assets_fts WHERE asset_id IN ({ph})", ids)
            conn.execute(f"DELETE FROM links WHERE source_id IN ({ph}) OR target_id IN ({ph})", (*ids, *ids))
            return True

    def search_assets(
        self, query: str, kind: str | None = None, limit: int = 30
    ) -> list[dict[str, Any]]:
        q = query.strip()
        if not q:
            return self.list_assets(kind=kind, limit=limit)
        # Sanitize for FTS5 MATCH while keeping prefix matching friendly.
        terms = [t.strip('"*') for t in q.replace("-", " ").split() if t.strip('"*')]
        fts_query = " OR ".join(f'"{t}"*' for t in terms) if terms else '""'
        with self.connect() as conn:
            try:
                sql = """
                    SELECT a.* FROM assets_fts f
                    JOIN assets a ON a.id = f.asset_id
                    WHERE assets_fts MATCH ?
                """
                params: list[Any] = [fts_query]
                if kind:
                    sql += " AND a.kind = ?"
                    params.append(kind)
                sql += " ORDER BY bm25(assets_fts) LIMIT ?"
                params.append(limit)
                rows = conn.execute(sql, params).fetchall()
                if rows:
                    return [self._row_to_asset(r) for r in rows]
            except sqlite3.OperationalError:
                pass
            like = f"%{q}%"
            sql = "SELECT * FROM assets WHERE (title LIKE ? OR summary LIKE ? OR body LIKE ? OR tags_json LIKE ?)"
            params = [like, like, like, like]
            if kind:
                sql += " AND kind = ?"
                params.append(kind)
            sql += " ORDER BY updated_at DESC LIMIT ?"
            params.append(limit)
            rows = conn.execute(sql, params).fetchall()
            return [self._row_to_asset(r) for r in rows]

    def add_link(self, source_id: str, target_id: str, relation: str = "relates_to") -> dict[str, Any]:
        now = utc_now()
        lid = new_id("lnk")
        with self.connect() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO links (id, source_id, target_id, relation, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (lid, source_id, target_id, relation, now),
            )
            row = conn.execute(
                "SELECT * FROM links WHERE source_id=? AND target_id=? AND relation=?",
                (source_id, target_id, relation),
            ).fetchone()
            return dict(row)

    def delete_link(self, link_id: str) -> bool:
        with self.connect() as conn:
            return conn.execute("DELETE FROM links WHERE id = ?", (link_id,)).rowcount > 0

    def list_links(self, asset_id: str | None = None) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if asset_id:
                rows = conn.execute(
                    "SELECT * FROM links WHERE source_id = ? OR target_id = ? ORDER BY created_at DESC",
                    (asset_id, asset_id),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM links ORDER BY created_at DESC LIMIT 500").fetchall()
            return [dict(r) for r in rows]

    # --- Sessions & Messages ---

    def create_session(self, title: str = "Research Session", project_id: str | None = None) -> dict[str, Any]:
        sid = new_id("ses")
        now = utc_now()
        with self.connect() as conn:
            conn.execute(
                "INSERT INTO sessions (id, project_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (sid, project_id, title, now, now),
            )
        return {"id": sid, "project_id": project_id, "title": title, "created_at": now, "updated_at": now}

    def list_sessions(self, project_id: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
        with self.connect() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM sessions WHERE project_id = ? OR project_id IS NULL ORDER BY updated_at DESC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM sessions ORDER BY updated_at DESC LIMIT ?", (limit,)).fetchall()
            return [dict(r) for r in rows]

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            return dict(row) if row else None

    def set_session_thread(self, session_id: str, thread_id: str, title: str | None = None) -> None:
        with self.connect() as conn:
            if title:
                conn.execute(
                    "UPDATE sessions SET external_thread_id=?, title=?, updated_at=? WHERE id=?",
                    (thread_id, title[:60], utc_now(), session_id),
                )
            else:
                conn.execute(
                    "UPDATE sessions SET external_thread_id=?, updated_at=? WHERE id=?",
                    (thread_id, utc_now(), session_id),
                )

    def delete_session(self, session_id: str) -> bool:
        with self.connect() as conn:
            return conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,)).rowcount > 0

    def append_message(
        self, session_id: str, role: str, content: str, *,
        viewport: dict[str, Any] | None = None, tool_calls: list[dict[str, Any]] | None = None,
        ui_actions: list[dict[str, Any]] | None = None, memory_hits: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        mid, now = new_id("msg"), utc_now()
        with self.connect() as conn:
            conn.execute(
                "INSERT INTO messages (id, session_id, role, content, viewport_json, tool_calls_json, ui_actions_json, memory_hits_json, consolidated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
                (mid, session_id, role, content, json.dumps(viewport or {}, ensure_ascii=False), json.dumps(tool_calls or [], ensure_ascii=False), json.dumps(ui_actions or [], ensure_ascii=False), json.dumps(memory_hits or [], ensure_ascii=False), now),
            )
            conn.execute("UPDATE sessions SET updated_at = ? WHERE id = ?", (now, session_id))
        return {
            "id": mid, "session_id": session_id, "role": role, "content": content,
            "viewport": viewport or {}, "tool_calls": tool_calls or [], "ui_actions": ui_actions or [],
            "memory_hits": memory_hits or [], "created_at": now,
        }

    def list_messages(self, session_id: str, limit: int = 120) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC LIMIT ?", (session_id, limit)).fetchall()
            return [
                {
                    "id": r["id"], "session_id": r["session_id"], "role": r["role"], "content": r["content"],
                    "viewport": json.loads(r["viewport_json"] or "{}"), "tool_calls": json.loads(r["tool_calls_json"] or "[]"),
                    "ui_actions": json.loads(r["ui_actions_json"] or "[]"),
                    "memory_hits": json.loads(r["memory_hits_json"] or "[]") if "memory_hits_json" in r.keys() else [],
                    "rating": r["rating"] if "rating" in r.keys() else 0,
                    "feedback_note": r["feedback_note"] if "feedback_note" in r.keys() else "",
                    "created_at": r["created_at"],
                }
                for r in rows
            ]

    def rate_message(self, message_id: str, rating: int, note: str = "") -> dict[str, Any] | None:
        clamped = max(0, min(5, int(rating)))
        with self.connect() as conn:
            cur = conn.execute(
                "UPDATE messages SET rating=?, feedback_note=?, consolidated=0 WHERE id=?",
                (clamped, note.strip()[:300], message_id),
            )
            if cur.rowcount == 0:
                return None
            return {"id": message_id, "rating": clamped, "feedback_note": note.strip()[:300]}

    def list_unconsolidated_messages(self, limit: int = 200) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT id, session_id, role, content, viewport_json, COALESCE(rating, 0) AS rating, COALESCE(feedback_note, '') AS feedback_note, created_at FROM messages WHERE COALESCE(consolidated, 0) = 0 ORDER BY created_at ASC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def mark_messages_consolidated(self, message_ids: list[str]) -> None:
        if not message_ids:
            return
        placeholders = ",".join("?" for _ in message_ids)
        with self.connect() as conn:
            conn.execute(f"UPDATE messages SET consolidated = 1 WHERE id IN ({placeholders})", message_ids)

    def upsert_workflow_run(
        self, run_id: str, workflow: str, target_id: str | None, status: str,
        progress: float, message: str = "", result: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        now = utc_now()
        with self.connect() as conn:
            existing = conn.execute("SELECT created_at FROM workflow_runs WHERE id = ?", (run_id,)).fetchone()
            created_at = existing["created_at"] if existing else now
            conn.execute(
                "INSERT INTO workflow_runs (id, workflow, target_id, status, progress, message, result_json, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET "
                "status=excluded.status, progress=excluded.progress, message=excluded.message, result_json=excluded.result_json, updated_at=excluded.updated_at",
                (run_id, workflow, target_id, status, progress, message, json.dumps(result or {}, ensure_ascii=False), created_at, now),
            )
        return {
            "id": run_id, "workflow": workflow, "target_id": target_id, "status": status,
            "progress": progress, "message": message, "result": result or {}, "created_at": created_at, "updated_at": now,
        }

    def list_workflow_runs(self, limit: int = 30) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM workflow_runs ORDER BY updated_at DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"], "workflow": r["workflow"], "target_id": r["target_id"], "status": r["status"],
                    "progress": r["progress"], "message": r["message"], "result": json.loads(r["result_json"] or "{}"),
                    "created_at": r["created_at"], "updated_at": r["updated_at"],
                }
                for r in rows
            ]
