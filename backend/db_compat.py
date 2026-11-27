"""Adaptador dual PostgreSQL (DATABASE_URL / Supabase / Railway) + SQLite local.

Permite que toda la capa de negocio en `backend/db.py` funcione de forma
transparente contra PostgreSQL en la nube o SQLite en local sin duplicar SQL.
"""

from __future__ import annotations

import os
import re
import sqlite3
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

_TABLES_WITH_SERIAL_ID = {
    "tasks",
    "routines",
    "routine_logs",
    "events",
    "transactions",
    "budgets",
    "notification_logs",
}

_INSERT_TABLE_RE = re.compile(
    r"^\s*INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+([a-zA-Z_][a-zA-Z0-9_]*)\b",
    re.IGNORECASE,
)


def get_database_url() -> str:
    return os.environ.get("DATABASE_URL", "").strip()


def is_postgres_url(url: str | None = None) -> bool:
    raw = (url if url is not None else get_database_url()).strip().lower()
    return raw.startswith("postgres://") or raw.startswith("postgresql://")


def get_db_engine() -> str:
    return "postgresql" if is_postgres_url() else "sqlite"


def normalize_postgres_url(raw_url: str) -> str:
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host and host not in ("localhost", "127.0.0.1", "postgres", "db") and "sslmode=" not in url.lower():
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}sslmode=require"
    return url


class _HybridRow(dict):
    """Fila compatible con sqlite3.Row: soporta row['col'] y row[0]."""

    def __init__(self, columns: list[str], values: tuple[Any, ...]) -> None:
        super().__init__(zip(columns, values))
        self._values = tuple(values)

    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, int):
            return self._values[key]
        return super().__getitem__(key)


def _replace_qmarks(sql: str) -> str:
    """Convierte placeholders `?` de SQLite a `%s` de PostgreSQL fuera de literales."""
    out: list[str] = []
    in_single = False
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if ch == "'":
            out.append(ch)
            if in_single and i + 1 < n and sql[i + 1] == "'":
                out.append("'")
                i += 2
                continue
            in_single = not in_single
        elif ch == "?" and not in_single:
            out.append("%s")
        elif ch == "%" and not in_single:
            out.append("%%")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


def _split_sql_statements(script: str) -> list[str]:
    statements: list[str] = []
    buf: list[str] = []
    in_single = False
    i = 0
    n = len(script)
    while i < n:
        ch = script[i]
        if ch == "'":
            buf.append(ch)
            if in_single and i + 1 < n and script[i + 1] == "'":
                buf.append("'")
                i += 2
                continue
            in_single = not in_single
        elif ch == ";" and not in_single:
            stmt = "".join(buf).strip()
            if stmt:
                statements.append(stmt)
            buf = []
        else:
            buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        statements.append(tail)
    return statements


def translate_sql_for_postgres(sql: str) -> tuple[str, bool]:
    """Traduce una sentencia SQL de SQLite a PostgreSQL.

    Devuelve `(pg_sql, wants_returning_id)`.
    """
    cleaned = sql.strip().rstrip(";")
    upper = cleaned.upper()

    # DDL: INTEGER PRIMARY KEY AUTOINCREMENT -> SERIAL PRIMARY KEY, REAL -> DOUBLE PRECISION
    if upper.startswith("CREATE TABLE") or upper.startswith("ALTER TABLE"):
        cleaned = re.sub(
            r"\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b",
            "SERIAL PRIMARY KEY",
            cleaned,
            flags=re.IGNORECASE,
        )
        cleaned = re.sub(r"\bREAL\b", "DOUBLE PRECISION", cleaned, flags=re.IGNORECASE)
        return _replace_qmarks(cleaned), False

    is_insert_or_ignore = bool(re.match(r"^\s*INSERT\s+OR\s+IGNORE\s+INTO\b", cleaned, re.IGNORECASE))
    if is_insert_or_ignore:
        cleaned = re.sub(
            r"^\s*INSERT\s+OR\s+IGNORE\s+INTO\b",
            "INSERT INTO",
            cleaned,
            flags=re.IGNORECASE,
        )
        if "ON CONFLICT" not in upper:
            cleaned = f"{cleaned} ON CONFLICT DO NOTHING"

    wants_returning_id = False
    match = _INSERT_TABLE_RE.match(cleaned)
    if (
        match
        and not is_insert_or_ignore
        and "ON CONFLICT" not in cleaned.upper()
        and "RETURNING" not in cleaned.upper()
        and match.group(1).lower() in _TABLES_WITH_SERIAL_ID
    ):
        cleaned = f"{cleaned} RETURNING id"
        wants_returning_id = True

    return _replace_qmarks(cleaned), wants_returning_id


class _PgCursor:
    def __init__(self, raw_cursor: Any, lastrowid: int | None = None) -> None:
        self._cur = raw_cursor
        self.lastrowid = lastrowid
        self.rowcount = getattr(raw_cursor, "rowcount", -1)
        desc = getattr(raw_cursor, "description", None)
        self._columns = [d[0] for d in desc] if desc else []

    def fetchone(self) -> _HybridRow | None:
        row = self._cur.fetchone()
        if row is None:
            return None
        return _HybridRow(self._columns, row)

    def fetchall(self) -> list[_HybridRow]:
        rows = self._cur.fetchall()
        return [_HybridRow(self._columns, r) for r in rows]


class _PgConnection:
    is_postgres = True

    def __init__(self, raw_conn: Any) -> None:
        self._conn = raw_conn

    def execute(self, sql: str, params: Any = ()) -> _PgCursor:
        pg_sql, wants_returning = translate_sql_for_postgres(sql)
        cur = self._conn.cursor()
        if params:
            cur.execute(pg_sql, tuple(params))
        else:
            cur.execute(pg_sql)
        lastrowid = None
        if wants_returning:
            row = cur.fetchone()
            if row:
                lastrowid = row[0]
        return _PgCursor(cur, lastrowid=lastrowid)

    def executescript(self, script: str) -> None:
        for stmt in _split_sql_statements(script):
            self.execute(stmt)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def close(self) -> None:
        self._conn.close()


def _connect_postgres(raw_url: str) -> _PgConnection:
    url = normalize_postgres_url(raw_url)
    try:
        import psycopg  # type: ignore

        raw_conn = psycopg.connect(url, connect_timeout=15)
        return _PgConnection(raw_conn)
    except ImportError:
        pass

    try:
        import psycopg2  # type: ignore

        raw_conn = psycopg2.connect(url, connect_timeout=15)
        return _PgConnection(raw_conn)
    except ImportError as exc:
        raise RuntimeError(
            "DATABASE_URL está configurada para PostgreSQL, pero falta instalar el driver. "
            "Instala `pip install -r requirements.txt` (psycopg[binary])."
        ) from exc


def open_connection(sqlite_path: Path) -> Any:
    raw_url = get_database_url()
    if is_postgres_url(raw_url):
        return _connect_postgres(raw_url)

    sqlite_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(sqlite_path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def list_table_columns(conn: Any, table_name: str) -> set[str]:
    if getattr(conn, "is_postgres", False):
        rows = conn.execute(
            """
            SELECT column_name AS name
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = ?
            """,
            (table_name,),
        ).fetchall()
        return {row["name"] for row in rows}
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {row["name"] for row in rows}
