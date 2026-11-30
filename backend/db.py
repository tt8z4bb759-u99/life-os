"""SQLite database layer, non-destructive weekly schema migration, and business logic for Personal Life OS."""

from __future__ import annotations

import calendar
import datetime
import json
import os
import sqlite3
import threading
from pathlib import Path
from typing import Any

from backend.db_compat import get_db_engine, list_table_columns, open_connection
from backend.tz import now_local, today_local

APP_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = APP_ROOT / "data" / "life_os.db"

_DB_LOCK = threading.RLock()

SPANISH_WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
DEFAULT_ROUTINE_DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
VALID_PRIORITIES = {"alta", "media", "baja"}
VALID_TX_TYPES = {"ingreso", "gasto"}

DEFAULT_SETTINGS = {
    "daily_notification_time": "07:30",
    "telegram_enabled": "false",
    "telegram_bot_token": "",
    "telegram_chat_id": "",
    "last_digest_sent_date": "",
    "user_name": "Jaziel Valenzuela",
}

DEFAULT_PROFILE = {
    "full_name": "Jaziel Valenzuela",
    "role_title": "Personal Life OS",
    "email": "jaziel.valenzuela@lifeos.local",
    "location": "México",
    "bio": "Enfocado en construir hábitos sólidos, claridad financiera y progreso diario constante.",
    "avatar_url": "",
    "avatar_color": "#10b981",
    "currency": "MXN",
    "weekly_salary": 2500.0,
    "weekly_budget_limit": 1500.0,
    "weekly_savings_goal": 500.0,
    "monthly_budget_limit": 6000.0,
    "monthly_savings_goal": 2000.0,
}


def get_db_path() -> Path:
    custom = os.environ.get("LIFE_OS_DB_PATH", "").strip()
    if custom:
        return Path(custom)
    if os.environ.get("VERCEL"):
        return Path("/tmp/life_os.db")
    return DEFAULT_DB_PATH


DB_PATH = get_db_path()


def _now_iso() -> str:
    return now_local().replace(microsecond=0).isoformat(sep=" ")


def _today() -> datetime.date:
    return today_local()


def _today_iso() -> str:
    return _today().isoformat()


def _shift_month(ref: datetime.date, months_delta: int, day: int) -> str:
    total_months = (ref.year * 12 + (ref.month - 1)) + months_delta
    year = total_months // 12
    month = (total_months % 12) + 1
    max_day = calendar.monthrange(year, month)[1]
    clamped = max(1, min(day, ref.day if months_delta == 0 else max_day))
    return datetime.date(year, month, clamped).isoformat()


def get_connection() -> Any:
    return open_connection(get_db_path())


def _table_columns(conn: Any, table_name: str) -> set[str]:
    return list_table_columns(conn, table_name)


def init_db() -> None:
    """Create tables and run safe, idempotent, non-destructive weekly schema migrations."""
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.executescript(
                """
                DROP TABLE IF EXISTS school_emails;
                DROP TABLE IF EXISTS grade_items;
                DROP TABLE IF EXISTS subjects;

                CREATE TABLE IF NOT EXISTS tasks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('alta', 'media', 'baja')),
                    subject TEXT NOT NULL DEFAULT 'General',
                    due_date TEXT NOT NULL DEFAULT '',
                    completed INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS routines (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'Personal',
                    schedule_time TEXT NOT NULL DEFAULT '08:00',
                    days TEXT NOT NULL DEFAULT '["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"]',
                    streak INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS routine_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    routine_id INTEGER NOT NULL,
                    log_date TEXT NOT NULL,
                    UNIQUE(routine_id, log_date),
                    FOREIGN KEY (routine_id) REFERENCES routines(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    event_date TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL DEFAULT 'Personal',
                    location TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS user_profile (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    full_name TEXT NOT NULL DEFAULT 'Jaziel Valenzuela',
                    role_title TEXT NOT NULL DEFAULT 'Personal Life OS',
                    email TEXT NOT NULL DEFAULT 'jaziel.valenzuela@lifeos.local',
                    location TEXT NOT NULL DEFAULT 'México',
                    bio TEXT NOT NULL DEFAULT 'Enfocado en construir hábitos sólidos, claridad financiera y progreso diario constante.',
                    avatar_url TEXT NOT NULL DEFAULT '',
                    avatar_color TEXT NOT NULL DEFAULT '#10b981',
                    currency TEXT NOT NULL DEFAULT 'MXN',
                    weekly_salary REAL NOT NULL DEFAULT 2500.0,
                    weekly_budget_limit REAL NOT NULL DEFAULT 1500.0,
                    weekly_savings_goal REAL NOT NULL DEFAULT 500.0,
                    monthly_budget_limit REAL NOT NULL DEFAULT 6000.0,
                    monthly_savings_goal REAL NOT NULL DEFAULT 2000.0,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS transactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    type TEXT NOT NULL CHECK (type IN ('ingreso', 'gasto')),
                    amount REAL NOT NULL,
                    category TEXT NOT NULL,
                    note TEXT NOT NULL DEFAULT '',
                    tx_date TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS budgets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    category TEXT UNIQUE NOT NULL,
                    weekly_limit REAL NOT NULL DEFAULT 500.0,
                    monthly_limit REAL NOT NULL DEFAULT 2000.0,
                    color TEXT NOT NULL DEFAULT '#10b981',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS notification_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sent_at TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    status TEXT NOT NULL,
                    details TEXT NOT NULL DEFAULT ''
                );
                """
            )

            # Detect brand-new database BEFORE inserting defaults so user deletions are never resurrected
            is_fresh = (
                conn.execute("SELECT COUNT(*) FROM settings").fetchone()[0] == 0
                and conn.execute("SELECT COUNT(*) FROM user_profile").fetchone()[0] == 0
                and conn.execute("SELECT COUNT(*) FROM budgets").fetchone()[0] == 0
            )

            # --- Non-destructive migration for user_profile ---
            profile_cols = _table_columns(conn, "user_profile")
            if "weekly_salary" not in profile_cols:
                conn.execute("ALTER TABLE user_profile ADD COLUMN weekly_salary REAL")
            if "weekly_budget_limit" not in profile_cols:
                conn.execute("ALTER TABLE user_profile ADD COLUMN weekly_budget_limit REAL")
            if "weekly_savings_goal" not in profile_cols:
                conn.execute("ALTER TABLE user_profile ADD COLUMN weekly_savings_goal REAL")

            # Backfill weekly columns cleanly on existing user_profile rows
            existing_profiles = conn.execute("SELECT * FROM user_profile").fetchall()
            for row in existing_profiles:
                m_budget = float(row["monthly_budget_limit"] or 0.0)
                m_savings = float(row["monthly_savings_goal"] or 0.0)
                w_budget = row["weekly_budget_limit"]
                w_savings = row["weekly_savings_goal"]
                w_salary = row["weekly_salary"]

                needs_update = False
                if w_budget is None or (float(w_budget) == 0.0 and m_budget > 0.0):
                    w_budget = round((m_budget or 4800.0) / 4.0, 2)
                    needs_update = True
                else:
                    w_budget = float(w_budget)

                if w_savings is None:
                    w_savings = round((m_savings / 4.0), 2) if m_savings > 0.0 else 500.0
                    needs_update = True
                else:
                    w_savings = float(w_savings)

                if w_salary is None or float(w_salary) == 0.0:
                    w_salary = round(max(w_budget + w_savings, w_budget * 1.25), 2)
                    needs_update = True
                else:
                    w_salary = float(w_salary)

                if needs_update:
                    conn.execute(
                        """
                        UPDATE user_profile
                        SET weekly_salary = ?, weekly_budget_limit = ?, weekly_savings_goal = ?
                        WHERE id = ?
                        """,
                        (w_salary, w_budget, w_savings, row["id"]),
                    )

            # --- Non-destructive migration for budgets ---
            budget_cols = _table_columns(conn, "budgets")
            if "weekly_limit" not in budget_cols:
                conn.execute("ALTER TABLE budgets ADD COLUMN weekly_limit REAL")

            existing_budgets = conn.execute("SELECT id, monthly_limit, weekly_limit FROM budgets").fetchall()
            for brow in existing_budgets:
                if brow["weekly_limit"] is None:
                    m_lim = float(brow["monthly_limit"] or 1000.0)
                    w_lim = round((m_lim or 1000.0) / 4.0, 2)
                    conn.execute(
                        "UPDATE budgets SET weekly_limit = ? WHERE id = ?",
                        (w_lim, brow["id"]),
                    )

            # --- Clean obsolete notification settings keys (keep all other user settings intact) ---
            conn.execute(
                "DELETE FROM settings WHERE key IN ('ntfy_enabled', 'ntfy_topic', 'web_push_enabled', 'school_platform')"
            )

            # Defaults de settings respetando variables de entorno en la nube (Telegram 24/7)
            initial_settings = dict(DEFAULT_SETTINGS)
            env_notif_time = os.environ.get("DAILY_NOTIFICATION_TIME", "").strip()
            if env_notif_time:
                initial_settings["daily_notification_time"] = env_notif_time
            if (
                os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
                and os.environ.get("TELEGRAM_CHAT_ID", "").strip()
            ):
                initial_settings["telegram_enabled"] = "true"

            for key, value in initial_settings.items():
                conn.execute(
                    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                    (key, value),
                )

            # Ensure user_profile row id=1 exists without overwriting existing user data
            now_str = _now_iso()
            conn.execute(
                """
                INSERT OR IGNORE INTO user_profile (
                    id, full_name, role_title, email, location, bio,
                    avatar_url, avatar_color, currency,
                    weekly_salary, weekly_budget_limit, weekly_savings_goal,
                    monthly_budget_limit, monthly_savings_goal, updated_at
                ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    DEFAULT_PROFILE["full_name"],
                    DEFAULT_PROFILE["role_title"],
                    DEFAULT_PROFILE["email"],
                    DEFAULT_PROFILE["location"],
                    DEFAULT_PROFILE["bio"],
                    DEFAULT_PROFILE["avatar_url"],
                    DEFAULT_PROFILE["avatar_color"],
                    DEFAULT_PROFILE["currency"],
                    DEFAULT_PROFILE["weekly_salary"],
                    DEFAULT_PROFILE["weekly_budget_limit"],
                    DEFAULT_PROFILE["weekly_savings_goal"],
                    DEFAULT_PROFILE["monthly_budget_limit"],
                    DEFAULT_PROFILE["monthly_savings_goal"],
                    now_str,
                ),
            )

            # Only seed demo rows on a brand-new database
            if is_fresh:
                _seed_core_productivity(conn)
                _seed_budgets(conn)
                _seed_transactions(conn)

            conn.commit()
        finally:
            conn.close()


def _seed_core_productivity(conn: sqlite3.Connection) -> None:
    today = _today()
    now_str = _now_iso()

    def day_offset(days: int) -> str:
        return (today + datetime.timedelta(days=days)).isoformat()

    tasks_seed = [
        (
            "Revisar presupuesto semanal y metas de ahorro",
            "Confirmar disponible hasta el domingo y revisar gastos hormiga.",
            "alta",
            "Finanzas",
            day_offset(1),
            0,
        ),
        (
            "Completar bloque prioritario de trabajo",
            "Cerrar entregables clave antes del cierre de semana.",
            "alta",
            "Trabajo",
            day_offset(2),
            0,
        ),
        (
            "Planificar despensa y comidas de la semana",
            "Mantener Comida dentro del límite semanal.",
            "media",
            "Personal",
            day_offset(2),
            0,
        ),
        (
            "Organizar respaldo de documentos personales",
            "Subir recibos y archivos importantes a respaldo seguro.",
            "baja",
            "Proyectos",
            day_offset(5),
            0,
        ),
        (
            "Registrar salario semanal en Life OS",
            "Ingreso de la semana capturado.",
            "media",
            "Finanzas",
            day_offset(0),
            1,
        ),
        (
            "Confirmar rutina de entrenamiento de la semana",
            "Calendario personal actualizado.",
            "baja",
            "Salud",
            day_offset(0),
            1,
        ),
    ]
    for title, desc, priority, subject, due_date, completed in tasks_seed:
        conn.execute(
            """
            INSERT INTO tasks (title, description, priority, subject, due_date, completed, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (title, desc, priority, subject, due_date, completed, now_str, now_str),
        )

    all_days_json = json.dumps(DEFAULT_ROUTINE_DAYS, ensure_ascii=False)
    weekday_json = json.dumps(["Lun", "Mar", "Mié", "Jue", "Vie"], ensure_ascii=False)
    routines_seed = [
        ("Bloque de enfoque profundo (90 min)", "Trabajo", "08:00", weekday_json, [-6, -5, -4, -3, -2, -1, 0]),
        ("Registrar gastos y revisar disponible MXN", "Finanzas", "09:30", all_days_json, [-5, -4, -3, -2, -1, 0]),
        ("Entrenamiento / Ejercicio (45 min)", "Salud", "18:00", all_days_json, [-6, -4, -3, -2, -1]),
        ("Lectura personal (25 min)", "Lectura", "20:30", all_days_json, [-5, -3, -2, -1]),
        ("Planificar las 3 prioridades de mañana", "Bienestar", "22:00", all_days_json, [-6, -5, -4, -2, -1]),
    ]
    for title, category, sched_time, days_json, logged_offsets in routines_seed:
        cur = conn.execute(
            """
            INSERT INTO routines (title, category, schedule_time, days, streak, created_at)
            VALUES (?, ?, ?, ?, 0, ?)
            """,
            (title, category, sched_time, days_json, now_str),
        )
        routine_id = cur.lastrowid
        for offset in logged_offsets:
            conn.execute(
                "INSERT OR IGNORE INTO routine_logs (routine_id, log_date) VALUES (?, ?)",
                (routine_id, day_offset(offset)),
            )
        streak = _compute_routine_streak(conn, routine_id)
        conn.execute("UPDATE routines SET streak = ? WHERE id = ?", (streak, routine_id))

    events_seed = [
        ("Bloque Deep Work: Proyecto Principal", day_offset(0), "09:00", "11:00", "Trabajo", "Home Office"),
        ("Llamada de seguimiento", day_offset(0), "12:00", "12:45", "Trabajo", "Google Meet"),
        ("Revisión rápida de flujo semanal", day_offset(0), "16:00", "16:30", "Finanzas", "Life OS"),
        ("Entrenamiento funcional", day_offset(0), "18:30", "19:30", "Salud", "Gimnasio"),
    ]
    for title, ev_date, start_t, end_t, category, location in events_seed:
        conn.execute(
            """
            INSERT INTO events (title, event_date, start_time, end_time, category, location)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (title, ev_date, start_t, end_t, category, location),
        )


def _seed_budgets(conn: sqlite3.Connection) -> None:
    now_str = _now_iso()
    budgets_seed = [
        ("Comida", 950.0, 3800.0, "#10b981"),
        ("Transporte", 450.0, 1800.0, "#64748b"),
        ("Suscripciones", 300.0, 1200.0, "#0ea5e9"),
        ("Ocio", 500.0, 2000.0, "#f59e0b"),
        ("Educación", 425.0, 1700.0, "#34d399"),
        ("Otros", 375.0, 1500.0, "#94a3b8"),
    ]
    for category, weekly_val, monthly_val, color in budgets_seed:
        conn.execute(
            """
            INSERT OR IGNORE INTO budgets (category, weekly_limit, monthly_limit, color, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (category, weekly_val, monthly_val, color, now_str),
        )


def _seed_transactions(conn: sqlite3.Connection) -> None:
    today = _today()
    now_str = _now_iso()
    week_start = today - datetime.timedelta(days=today.weekday())
    prev_week_start = week_start - datetime.timedelta(days=7)

    def cur_week_day(offset: int) -> str:
        d = week_start + datetime.timedelta(days=offset)
        return min(d, today).isoformat()

    def prev_week_day(offset: int) -> str:
        return (prev_week_start + datetime.timedelta(days=offset)).isoformat()

    txs_seed = [
        ("ingreso", 2500.0, "Salario", "Salario semanal", cur_week_day(0)),
        ("gasto", 520.0, "Comida", "Supermercado semanal", cur_week_day(0)),
        ("gasto", 240.0, "Transporte", "Gasolina / traslados", cur_week_day(1)),
        ("gasto", 125.0, "Comida", "Café y snack", cur_week_day(2)),
        ("gasto", 160.0, "Ocio", "Salida rápida", cur_week_day(3)),
        ("ingreso", 2500.0, "Salario", "Salario semana anterior", prev_week_day(0)),
        ("gasto", 680.0, "Comida", "Despensa semana anterior", prev_week_day(1)),
        ("gasto", 310.0, "Transporte", "Movilidad semana anterior", prev_week_day(2)),
        ("gasto", 220.0, "Suscripciones", "Servicios digitales", prev_week_day(3)),
        ("gasto", 140.0, "Comida", "Café express", prev_week_day(4)),
    ]
    for tx_type, amount, category, note, tx_date in txs_seed:
        conn.execute(
            """
            INSERT INTO transactions (type, amount, category, note, tx_date, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (tx_type, amount, category, note, tx_date, now_str, now_str),
        )


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------


def _parse_days(days_value: Any) -> list[str]:
    if isinstance(days_value, list):
        return [str(d) for d in days_value if str(d).strip()]
    if isinstance(days_value, str):
        try:
            parsed = json.loads(days_value)
            if isinstance(parsed, list):
                return [str(d) for d in parsed if str(d).strip()]
        except json.JSONDecodeError:
            parts = [p.strip() for p in days_value.split(",") if p.strip()]
            if parts:
                return parts
    return list(DEFAULT_ROUTINE_DAYS)


def _compute_routine_streak(conn: sqlite3.Connection, routine_id: int) -> int:
    rows = conn.execute(
        "SELECT log_date FROM routine_logs WHERE routine_id = ? ORDER BY log_date DESC",
        (routine_id,),
    ).fetchall()
    logged_dates = {row["log_date"] for row in rows}
    if not logged_dates:
        return 0

    today = _today()
    cursor = today if today.isoformat() in logged_dates else today - datetime.timedelta(days=1)
    if cursor.isoformat() not in logged_dates:
        return 0

    streak = 0
    while cursor.isoformat() in logged_dates:
        streak += 1
        cursor -= datetime.timedelta(days=1)
    return streak


def _row_to_task(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "description": row["description"],
        "priority": row["priority"],
        "subject": row["subject"],
        "due_date": row["due_date"],
        "completed": bool(row["completed"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_event(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "event_date": row["event_date"],
        "start_time": row["start_time"],
        "end_time": row["end_time"],
        "category": row["category"],
        "location": row["location"],
    }


def _row_to_profile(row: sqlite3.Row) -> dict[str, Any]:
    keys = set(row.keys())
    m_budget = round(float(row["monthly_budget_limit"] or 4800.0), 2)
    m_savings = round(float(row["monthly_savings_goal"] or 500.0), 2)
    w_budget = (
        round(float(row["weekly_budget_limit"]), 2)
        if "weekly_budget_limit" in keys and row["weekly_budget_limit"] is not None
        else round(m_budget / 4.0, 2)
    )
    w_savings = (
        round(float(row["weekly_savings_goal"]), 2)
        if "weekly_savings_goal" in keys and row["weekly_savings_goal"] is not None
        else (round(m_savings / 4.0, 2) if m_savings > 0 else 500.0)
    )
    w_salary = (
        round(float(row["weekly_salary"]), 2)
        if "weekly_salary" in keys and row["weekly_salary"] is not None
        else round(max(w_budget + w_savings, w_budget * 1.25), 2)
    )
    return {
        "id": row["id"],
        "full_name": row["full_name"],
        "role_title": row["role_title"],
        "email": row["email"],
        "location": row["location"],
        "bio": row["bio"],
        "avatar_url": row["avatar_url"],
        "avatar_color": row["avatar_color"],
        "currency": row["currency"],
        "weekly_salary": w_salary,
        "weekly_budget_limit": w_budget,
        "weekly_savings_goal": w_savings,
        "monthly_budget_limit": m_budget,
        "monthly_savings_goal": m_savings,
        "updated_at": row["updated_at"],
    }


def _row_to_transaction(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "type": row["type"],
        "amount": round(float(row["amount"]), 2),
        "category": row["category"],
        "note": row["note"],
        "tx_date": row["tx_date"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_budget(row: sqlite3.Row) -> dict[str, Any]:
    keys = set(row.keys())
    m_limit = round(float(row["monthly_limit"] or 1000.0), 2)
    w_limit = (
        round(float(row["weekly_limit"]), 2)
        if "weekly_limit" in keys and row["weekly_limit"] is not None
        else round(m_limit / 4.0, 2)
    )
    return {
        "id": row["id"],
        "category": row["category"],
        "weekly_limit": w_limit,
        "monthly_limit": m_limit,
        "color": row["color"],
        "updated_at": row["updated_at"],
    }


def _row_to_notification_log(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "sent_at": row["sent_at"],
        "channel": row["channel"],
        "title": row["title"],
        "body": row["body"],
        "status": row["status"],
        "details": row["details"],
    }


def _to_bool_int(val: Any) -> int:
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, (int, float)):
        return 1 if val else 0
    if isinstance(val, str):
        return 1 if val.strip().lower() in {"1", "true", "yes", "si", "sí"} else 0
    return 0


# ---------------------------------------------------------------------------
# User Profile
# ---------------------------------------------------------------------------


def get_profile() -> dict[str, Any]:
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone()
        if row:
            return _row_to_profile(row)
        return {
            "id": 1,
            **DEFAULT_PROFILE,
            "updated_at": _now_iso(),
        }
    finally:
        conn.close()


def update_profile(data: dict[str, Any]) -> dict[str, Any]:
    with _DB_LOCK:
        conn = get_connection()
        try:
            fields: list[str] = []
            params: list[Any] = []

            text_cols = ("full_name", "role_title", "email", "location", "bio", "avatar_url", "avatar_color", "currency")
            new_full_name: str | None = None
            for col in text_cols:
                if col in data:
                    val = str(data[col] if data[col] is not None else "").strip()
                    if col == "full_name":
                        if not val:
                            raise ValueError("El nombre completo no puede estar vacío.")
                        new_full_name = val
                    if col == "currency" and not val:
                        val = "MXN"
                    if col == "avatar_color" and not val:
                        val = "#10b981"
                    fields.append(f"{col} = ?")
                    params.append(val)

            num_updates: dict[str, float] = {}
            for num_col in (
                "weekly_salary",
                "weekly_budget_limit",
                "weekly_savings_goal",
                "monthly_budget_limit",
                "monthly_savings_goal",
            ):
                if num_col in data and data[num_col] not in (None, ""):
                    num_val = round(float(data[num_col]), 2)
                    if num_val < 0:
                        raise ValueError(f"{num_col} debe ser un número positivo.")
                    num_updates[num_col] = num_val

            # Keep weekly <-> monthly fields cleanly synced
            if "weekly_budget_limit" in num_updates and "monthly_budget_limit" not in num_updates:
                num_updates["monthly_budget_limit"] = round(num_updates["weekly_budget_limit"] * 4.0, 2)
            elif "monthly_budget_limit" in num_updates and "weekly_budget_limit" not in num_updates:
                num_updates["weekly_budget_limit"] = round(num_updates["monthly_budget_limit"] / 4.0, 2)

            if "weekly_savings_goal" in num_updates and "monthly_savings_goal" not in num_updates:
                num_updates["monthly_savings_goal"] = round(num_updates["weekly_savings_goal"] * 4.0, 2)
            elif "monthly_savings_goal" in num_updates and "weekly_savings_goal" not in num_updates:
                num_updates["weekly_savings_goal"] = round(num_updates["monthly_savings_goal"] / 4.0, 2)

            for col, val in num_updates.items():
                fields.append(f"{col} = ?")
                params.append(val)

            if fields:
                fields.append("updated_at = ?")
                params.append(_now_iso())
                conn.execute(f"UPDATE user_profile SET {', '.join(fields)} WHERE id = 1", params)

                if new_full_name is not None:
                    conn.execute(
                        """
                        INSERT INTO settings (key, value) VALUES ('user_name', ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value
                        """,
                        (new_full_name,),
                    )
                conn.commit()

            row = conn.execute("SELECT * FROM user_profile WHERE id = 1").fetchone()
            return _row_to_profile(row)
        finally:
            conn.close()


def is_task_for_today(task: dict[str, Any], today_iso: str) -> bool:
    """Return True strictly for tasks due today, overdue pending tasks, or overdue tasks completed today."""
    due = str(task.get("due_date") or "").strip()[:10]
    if not due:
        return False
    if due == today_iso:
        return True
    if due < today_iso:
        if not task.get("completed"):
            return True
        updated_day = str(task.get("updated_at") or "").strip()[:10]
        return updated_day == today_iso
    return False


def _compute_daily_score(
    tasks_done: int,
    tasks_total: int,
    routines_done: int,
    routines_total: int,
) -> tuple[int, int, int]:
    tasks_pct = round((tasks_done / tasks_total) * 100) if tasks_total > 0 else 100
    routines_pct = round((routines_done / routines_total) * 100) if routines_total > 0 else 100
    if tasks_total > 0 and routines_total > 0:
        total = round((tasks_pct + routines_pct) / 2)
    elif tasks_total > 0:
        total = tasks_pct
    elif routines_total > 0:
        total = routines_pct
    else:
        total = 100
    return tasks_pct, routines_pct, total


def get_profile_with_stats() -> dict[str, Any]:
    """Return user profile, personal productivity stats, and 7-day habit streak history."""
    today = _today()
    today_iso = today.isoformat()

    profile = get_profile()
    tasks = list_tasks()
    routines = list_routines()

    tasks_total = len(tasks)
    tasks_completed = sum(1 for t in tasks if t["completed"])
    today_tasks = [t for t in tasks if is_task_for_today(t, today_iso)]
    today_tasks_total = len(today_tasks)
    today_tasks_done = sum(1 for t in today_tasks if t["completed"])

    routines_total = len(routines)
    routines_done = sum(1 for r in routines if r["completed_today"])

    _, _, daily_score = _compute_daily_score(
        today_tasks_done,
        today_tasks_total,
        routines_done,
        routines_total,
    )

    best_streak = max((r["streak"] for r in routines), default=0)
    total_streak_days = sum(r["streak"] for r in routines)

    last_7_dates = [(today - datetime.timedelta(days=delta)).isoformat() for delta in range(6, -1, -1)]

    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT routine_id, log_date FROM routine_logs WHERE log_date >= ?",
            (last_7_dates[0],),
        ).fetchall()
    finally:
        conn.close()

    logs_by_routine: dict[int, set[str]] = {}
    for row in rows:
        logs_by_routine.setdefault(row["routine_id"], set()).add(row["log_date"])

    streak_history: list[dict[str, Any]] = []
    for r in routines:
        logged_set = logs_by_routine.get(r["id"], set())
        streak_history.append(
            {
                "id": r["id"],
                "title": r["title"],
                "category": r["category"],
                "streak": r["streak"],
                "completed_today": r["completed_today"],
                "last_7_days": [d in logged_set for d in last_7_dates],
            }
        )

    return {
        "profile": profile,
        "stats": {
            "total_tasks_completed": tasks_completed,
            "tasks_total": tasks_total,
            "active_routines": routines_total,
            "routines_done_today": routines_done,
            "best_streak": best_streak,
            "total_streak_days": total_streak_days,
            "daily_score": daily_score,
        },
        "streak_history": streak_history,
        "streak_day_labels": [
            SPANISH_WEEKDAYS[(today - datetime.timedelta(days=delta)).weekday()] for delta in range(6, -1, -1)
        ],
    }


# ---------------------------------------------------------------------------
# Transactions CRUD (MXN)
# ---------------------------------------------------------------------------


def list_transactions(filters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    filters = filters or {}
    clauses: list[str] = []
    params: list[Any] = []

    tx_type = str(filters.get("type") or "").strip().lower()
    if tx_type in VALID_TX_TYPES:
        clauses.append("type = ?")
        params.append(tx_type)

    category = str(filters.get("category") or "").strip()
    if category and category.lower() != "all":
        clauses.append("category = ?")
        params.append(category)

    month = str(filters.get("month") or "").strip()
    if month:
        clauses.append("substr(tx_date, 1, 7) = ?")
        params.append(month[:7])

    q = str(filters.get("q") or "").strip()
    if q:
        like_q = f"%{q}%"
        clauses.append("(note LIKE ? OR category LIKE ? OR tx_date LIKE ?)")
        params.extend([like_q, like_q, like_q])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT * FROM transactions
        {where_sql}
        ORDER BY tx_date DESC, id DESC
    """
    conn = get_connection()
    try:
        rows = conn.execute(sql, params).fetchall()
        return [_row_to_transaction(r) for r in rows]
    finally:
        conn.close()


def get_transaction(tx_id: int) -> dict[str, Any] | None:
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        return _row_to_transaction(row) if row else None
    finally:
        conn.close()


def create_transaction(data: dict[str, Any]) -> dict[str, Any]:
    tx_type = str(data.get("type", "gasto") or "gasto").strip().lower()
    if tx_type not in VALID_TX_TYPES:
        raise ValueError("Tipo de movimiento inválido. Usa 'ingreso' o 'gasto'.")

    raw_amount = data.get("amount")
    if raw_amount in (None, ""):
        raise ValueError("El monto en MXN es obligatorio.")
    amount = round(float(raw_amount), 2)
    if amount <= 0:
        raise ValueError("El monto debe ser mayor a 0.")

    category = str(data.get("category", "Otros") or "Otros").strip() or "Otros"
    note = str(data.get("note", "") or "").strip()
    tx_date = str(data.get("tx_date", "") or "").strip() or _today_iso()
    now_str = _now_iso()

    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute(
                """
                INSERT INTO transactions (type, amount, category, note, tx_date, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (tx_type, amount, category, note, tx_date, now_str, now_str),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM transactions WHERE id = ?", (cur.lastrowid,)).fetchone()
            return _row_to_transaction(row)
        finally:
            conn.close()


def update_transaction(tx_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            existing = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
            if not existing:
                return None

            fields: list[str] = []
            params: list[Any] = []

            if "type" in data:
                tx_type = str(data["type"]).strip().lower()
                if tx_type not in VALID_TX_TYPES:
                    raise ValueError("Tipo inválido. Usa 'ingreso' o 'gasto'.")
                fields.append("type = ?")
                params.append(tx_type)
            if "amount" in data and data["amount"] not in (None, ""):
                amount = round(float(data["amount"]), 2)
                if amount <= 0:
                    raise ValueError("El monto debe ser mayor a 0.")
                fields.append("amount = ?")
                params.append(amount)
            if "category" in data:
                cat = str(data["category"] or "Otros").strip() or "Otros"
                fields.append("category = ?")
                params.append(cat)
            if "note" in data:
                fields.append("note = ?")
                params.append(str(data["note"] or "").strip())
            if "tx_date" in data:
                tx_date = str(data["tx_date"] or "").strip()
                if not tx_date:
                    raise ValueError("La fecha del movimiento no puede estar vacía.")
                fields.append("tx_date = ?")
                params.append(tx_date)

            if fields:
                fields.append("updated_at = ?")
                params.append(_now_iso())
                params.append(tx_id)
                conn.execute(f"UPDATE transactions SET {', '.join(fields)} WHERE id = ?", params)
                conn.commit()

            row = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
            return _row_to_transaction(row)
        finally:
            conn.close()


def delete_transaction(tx_id: int) -> bool:
    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Budgets CRUD (Weekly-First)
# ---------------------------------------------------------------------------


def list_budgets() -> list[dict[str, Any]]:
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM budgets ORDER BY id ASC").fetchall()
        return [_row_to_budget(r) for r in rows]
    finally:
        conn.close()


def update_budget(budget_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            existing = conn.execute("SELECT * FROM budgets WHERE id = ?", (budget_id,)).fetchone()
            if not existing:
                return None

            fields: list[str] = []
            params: list[Any] = []

            has_weekly = "weekly_limit" in data and data["weekly_limit"] not in (None, "")
            has_monthly = "monthly_limit" in data and data["monthly_limit"] not in (None, "")

            if has_weekly:
                w_val = round(float(data["weekly_limit"]), 2)
                if w_val < 0:
                    raise ValueError("El límite semanal debe ser >= 0.")
                fields.append("weekly_limit = ?")
                params.append(w_val)
                if not has_monthly:
                    fields.append("monthly_limit = ?")
                    params.append(round(w_val * 4.0, 2))

            if has_monthly:
                m_val = round(float(data["monthly_limit"]), 2)
                if m_val < 0:
                    raise ValueError("El límite mensual debe ser >= 0.")
                fields.append("monthly_limit = ?")
                params.append(m_val)
                if not has_weekly:
                    fields.append("weekly_limit = ?")
                    params.append(round(m_val / 4.0, 2))

            if "color" in data:
                color = str(data["color"] or "#10b981").strip() or "#10b981"
                fields.append("color = ?")
                params.append(color)
            if "category" in data:
                cat = str(data["category"] or "").strip()
                if not cat:
                    raise ValueError("La categoría no puede estar vacía.")
                fields.append("category = ?")
                params.append(cat)

            if fields:
                fields.append("updated_at = ?")
                params.append(_now_iso())
                params.append(budget_id)
                conn.execute(f"UPDATE budgets SET {', '.join(fields)} WHERE id = ?", params)
                conn.commit()

            row = conn.execute("SELECT * FROM budgets WHERE id = ?", (budget_id,)).fetchone()
            return _row_to_budget(row)
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Settings Helpers
# ---------------------------------------------------------------------------


def get_all_settings() -> dict[str, str]:
    conn = get_connection()
    try:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        result = dict(DEFAULT_SETTINGS)
        for row in rows:
            result[row["key"]] = row["value"]
        return result
    finally:
        conn.close()


def get_setting(key: str, default: str = "") -> str:
    conn = get_connection()
    try:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        if row is not None:
            return row["value"]
        return DEFAULT_SETTINGS.get(key, default)
    finally:
        conn.close()


def set_setting(key: str, value: Any) -> None:
    str_val = ("true" if value else "false") if isinstance(value, bool) else str(value)
    with _DB_LOCK:
        conn = get_connection()
        try:
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (str(key), str_val),
            )
            conn.commit()
        finally:
            conn.close()


def update_settings(updates: dict[str, Any]) -> dict[str, str]:
    with _DB_LOCK:
        conn = get_connection()
        try:
            for key, value in updates.items():
                if not key:
                    continue
                str_val = ("true" if value else "false") if isinstance(value, bool) else str(value)
                conn.execute(
                    """
                    INSERT INTO settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                    """,
                    (str(key), str_val),
                )
            conn.commit()
        finally:
            conn.close()
    return get_all_settings()


# ---------------------------------------------------------------------------
# Tasks CRUD
# ---------------------------------------------------------------------------


def list_tasks(filters: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    filters = filters or {}
    clauses: list[str] = []
    params: list[Any] = []

    if "completed" in filters and filters["completed"] not in (None, "", "all"):
        clauses.append("completed = ?")
        params.append(_to_bool_int(filters["completed"]))
    if filters.get("priority") in VALID_PRIORITIES:
        clauses.append("priority = ?")
        params.append(filters["priority"])
    if filters.get("subject"):
        clauses.append("subject = ?")
        params.append(filters["subject"])
    if filters.get("q"):
        q = f"%{filters['q'].strip()}%"
        clauses.append("(title LIKE ? OR description LIKE ? OR subject LIKE ?)")
        params.extend([q, q, q])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"""
        SELECT * FROM tasks
        {where_sql}
        ORDER BY
            completed ASC,
            CASE priority WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END ASC,
            CASE WHEN due_date = '' THEN 1 ELSE 0 END ASC,
            due_date ASC,
            id DESC
    """
    conn = get_connection()
    try:
        rows = conn.execute(sql, params).fetchall()
        return [_row_to_task(r) for r in rows]
    finally:
        conn.close()


def get_task(task_id: int) -> dict[str, Any] | None:
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        return _row_to_task(row) if row else None
    finally:
        conn.close()


def create_task(data: dict[str, Any]) -> dict[str, Any]:
    title = str(data.get("title", "")).strip()
    if not title:
        raise ValueError("El título de la tarea es obligatorio.")
    description = str(data.get("description", "") or "").strip()
    priority = str(data.get("priority", "media") or "media").strip().lower()
    if priority not in VALID_PRIORITIES:
        priority = "media"
    subject = str(data.get("subject") or data.get("category") or "General").strip() or "General"
    due_date = str(data.get("due_date", "") or "").strip()
    completed = _to_bool_int(data.get("completed", 0))
    now_str = _now_iso()

    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute(
                """
                INSERT INTO tasks (
                    title, description, priority, subject, due_date,
                    completed, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (title, description, priority, subject, due_date, completed, now_str, now_str),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (cur.lastrowid,)).fetchone()
            return _row_to_task(row)
        finally:
            conn.close()


def update_task(task_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            existing = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            if not existing:
                return None

            fields: list[str] = []
            params: list[Any] = []

            if "title" in data:
                title = str(data["title"]).strip()
                if not title:
                    raise ValueError("El título de la tarea no puede estar vacío.")
                fields.append("title = ?")
                params.append(title)
            if "description" in data:
                fields.append("description = ?")
                params.append(str(data["description"] or "").strip())
            if "priority" in data:
                priority = str(data["priority"]).strip().lower()
                if priority not in VALID_PRIORITIES:
                    raise ValueError("Prioridad inválida. Usa 'alta', 'media' o 'baja'.")
                fields.append("priority = ?")
                params.append(priority)
            if "subject" in data or "category" in data:
                subj_val = data["subject"] if "subject" in data else data["category"]
                fields.append("subject = ?")
                params.append(str(subj_val or "General").strip() or "General")
            if "due_date" in data:
                fields.append("due_date = ?")
                params.append(str(data["due_date"] or "").strip())
            if "completed" in data:
                fields.append("completed = ?")
                params.append(_to_bool_int(data["completed"]))

            fields.append("updated_at = ?")
            params.append(_now_iso())
            params.append(task_id)

            conn.execute(f"UPDATE tasks SET {', '.join(fields)} WHERE id = ?", params)
            conn.commit()
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            return _row_to_task(row)
        finally:
            conn.close()


def delete_task(task_id: int) -> bool:
    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Routines & Logs CRUD
# ---------------------------------------------------------------------------


def _hydrate_routine(conn: sqlite3.Connection, row: sqlite3.Row, today_iso: str) -> dict[str, Any]:
    routine_id = row["id"]
    streak = _compute_routine_streak(conn, routine_id)
    if streak != row["streak"]:
        conn.execute("UPDATE routines SET streak = ? WHERE id = ?", (streak, routine_id))
    logged_today = (
        conn.execute(
            "SELECT 1 FROM routine_logs WHERE routine_id = ? AND log_date = ?",
            (routine_id, today_iso),
        ).fetchone()
        is not None
    )
    return {
        "id": routine_id,
        "title": row["title"],
        "category": row["category"],
        "schedule_time": row["schedule_time"],
        "days": _parse_days(row["days"]),
        "streak": streak,
        "completed_today": logged_today,
        "created_at": row["created_at"],
    }


def list_routines() -> list[dict[str, Any]]:
    today_iso = _today_iso()
    with _DB_LOCK:
        conn = get_connection()
        try:
            rows = conn.execute("SELECT * FROM routines ORDER BY schedule_time ASC, id ASC").fetchall()
            result = [_hydrate_routine(conn, r, today_iso) for r in rows]
            conn.commit()
            return result
        finally:
            conn.close()


def get_routine(routine_id: int) -> dict[str, Any] | None:
    today_iso = _today_iso()
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
            if not row:
                return None
            result = _hydrate_routine(conn, row, today_iso)
            conn.commit()
            return result
        finally:
            conn.close()


def create_routine(data: dict[str, Any]) -> dict[str, Any]:
    title = str(data.get("title", "")).strip()
    if not title:
        raise ValueError("El título de la rutina es obligatorio.")
    category = str(data.get("category", "Personal") or "Personal").strip() or "Personal"
    schedule_time = str(data.get("schedule_time", "08:00") or "08:00").strip() or "08:00"
    days_list = _parse_days(data.get("days", DEFAULT_ROUTINE_DAYS))
    days_json = json.dumps(days_list, ensure_ascii=False)
    now_str = _now_iso()

    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute(
                """
                INSERT INTO routines (title, category, schedule_time, days, streak, created_at)
                VALUES (?, ?, ?, ?, 0, ?)
                """,
                (title, category, schedule_time, days_json, now_str),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM routines WHERE id = ?", (cur.lastrowid,)).fetchone()
            return _hydrate_routine(conn, row, _today_iso())
        finally:
            conn.close()


def update_routine(routine_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            existing = conn.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
            if not existing:
                return None

            fields: list[str] = []
            params: list[Any] = []

            if "title" in data:
                title = str(data["title"]).strip()
                if not title:
                    raise ValueError("El título de la rutina no puede estar vacío.")
                fields.append("title = ?")
                params.append(title)
            if "category" in data:
                fields.append("category = ?")
                params.append(str(data["category"] or "Personal").strip() or "Personal")
            if "schedule_time" in data:
                fields.append("schedule_time = ?")
                params.append(str(data["schedule_time"] or "08:00").strip() or "08:00")
            if "days" in data:
                days_list = _parse_days(data["days"])
                fields.append("days = ?")
                params.append(json.dumps(days_list, ensure_ascii=False))

            if fields:
                params.append(routine_id)
                conn.execute(f"UPDATE routines SET {', '.join(fields)} WHERE id = ?", params)
                conn.commit()

            row = conn.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
            return _hydrate_routine(conn, row, _today_iso())
        finally:
            conn.close()


def toggle_routine(routine_id: int, log_date: str | None = None) -> dict[str, Any] | None:
    target_date = (log_date or "").strip() or _today_iso()
    with _DB_LOCK:
        conn = get_connection()
        try:
            row = conn.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
            if not row:
                return None

            existing_log = conn.execute(
                "SELECT id FROM routine_logs WHERE routine_id = ? AND log_date = ?",
                (routine_id, target_date),
            ).fetchone()
            if existing_log:
                conn.execute("DELETE FROM routine_logs WHERE id = ?", (existing_log["id"],))
            else:
                conn.execute(
                    "INSERT INTO routine_logs (routine_id, log_date) VALUES (?, ?)",
                    (routine_id, target_date),
                )

            streak = _compute_routine_streak(conn, routine_id)
            conn.execute("UPDATE routines SET streak = ? WHERE id = ?", (streak, routine_id))
            conn.commit()

            refreshed = conn.execute("SELECT * FROM routines WHERE id = ?", (routine_id,)).fetchone()
            result = _hydrate_routine(conn, refreshed, _today_iso())
            result["toggled_date"] = target_date
            return result
        finally:
            conn.close()


def delete_routine(routine_id: int) -> bool:
    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute("DELETE FROM routines WHERE id = ?", (routine_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Events (Agenda) CRUD
# ---------------------------------------------------------------------------


def list_events(event_date: str | None = None) -> list[dict[str, Any]]:
    conn = get_connection()
    try:
        if event_date:
            rows = conn.execute(
                "SELECT * FROM events WHERE event_date = ? ORDER BY start_time ASC, id ASC",
                (event_date.strip(),),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM events ORDER BY event_date ASC, start_time ASC, id ASC"
            ).fetchall()
        return [_row_to_event(r) for r in rows]
    finally:
        conn.close()


def get_event(event_id: int) -> dict[str, Any] | None:
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
        return _row_to_event(row) if row else None
    finally:
        conn.close()


def create_event(data: dict[str, Any]) -> dict[str, Any]:
    title = str(data.get("title", "")).strip()
    if not title:
        raise ValueError("El título del evento es obligatorio.")
    event_date = str(data.get("event_date", "") or "").strip() or _today_iso()
    start_time = str(data.get("start_time", "09:00") or "09:00").strip() or "09:00"
    end_time = str(data.get("end_time", "") or "").strip()
    category = str(data.get("category", "Personal") or "Personal").strip() or "Personal"
    location = str(data.get("location", "") or "").strip()

    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute(
                """
                INSERT INTO events (title, event_date, start_time, end_time, category, location)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (title, event_date, start_time, end_time, category, location),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM events WHERE id = ?", (cur.lastrowid,)).fetchone()
            return _row_to_event(row)
        finally:
            conn.close()


def update_event(event_id: int, data: dict[str, Any]) -> dict[str, Any] | None:
    with _DB_LOCK:
        conn = get_connection()
        try:
            existing = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
            if not existing:
                return None

            fields: list[str] = []
            params: list[Any] = []
            for col in ("title", "event_date", "start_time", "end_time", "category", "location"):
                if col in data:
                    val = str(data[col] or "").strip()
                    if col == "title" and not val:
                        raise ValueError("El título del evento no puede estar vacío.")
                    fields.append(f"{col} = ?")
                    params.append(val)

            if fields:
                params.append(event_id)
                conn.execute(f"UPDATE events SET {', '.join(fields)} WHERE id = ?", params)
                conn.commit()
            row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
            return _row_to_event(row)
        finally:
            conn.close()


def delete_event(event_id: int) -> bool:
    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute("DELETE FROM events WHERE id = ?", (event_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---------------------------------------------------------------------------
# Notification Logs (Telegram)
# ---------------------------------------------------------------------------


def add_notification_log(
    channel: str,
    title: str,
    body: str,
    status: str = "ok",
    details: str = "",
) -> dict[str, Any]:
    sent_at = _now_iso()
    with _DB_LOCK:
        conn = get_connection()
        try:
            cur = conn.execute(
                """
                INSERT INTO notification_logs (sent_at, channel, title, body, status, details)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (sent_at, str(channel), str(title), str(body), str(status), str(details or "")),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM notification_logs WHERE id = ?", (cur.lastrowid,)).fetchone()
            return _row_to_notification_log(row)
        finally:
            conn.close()


def list_notification_logs(limit: int = 15) -> list[dict[str, Any]]:
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM notification_logs ORDER BY id DESC LIMIT ?",
            (int(limit),),
        ).fetchall()
        return [_row_to_notification_log(r) for r in rows]
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Dashboard Aggregate (Daily Performance First + Weekly Finance Secondary)
# ---------------------------------------------------------------------------


def get_dashboard_data(finance_summary: dict[str, Any] | None = None) -> dict[str, Any]:
    today = _today()
    today_iso = today.isoformat()

    profile = get_profile()
    all_tasks = list_tasks()
    today_tasks = [t for t in all_tasks if is_task_for_today(t, today_iso)]
    routines = list_routines()
    today_events = list_events(event_date=today_iso)
    recent_transactions = list_transactions()[:8]
    settings = get_all_settings()

    tasks_total = len(today_tasks)
    tasks_done = sum(1 for t in today_tasks if t["completed"])
    routines_total = len(routines)
    routines_done = sum(1 for r in routines if r["completed_today"])
    best_streak = max((r["streak"] for r in routines), default=0)

    tasks_pct, routines_pct, total_score = _compute_daily_score(
        tasks_done,
        tasks_total,
        routines_done,
        routines_total,
    )

    conn = get_connection()
    try:
        weekly_performance: list[dict[str, Any]] = []
        for delta in range(6, -1, -1):
            d = today - datetime.timedelta(days=delta)
            d_iso = d.isoformat()
            label = SPANISH_WEEKDAYS[d.weekday()]

            if delta == 0:
                weekly_performance.append(
                    {
                        "date": d_iso,
                        "label": label,
                        "score": total_score,
                        "tasks_done": tasks_done,
                        "routines_done": routines_done,
                        "is_today": True,
                    }
                )
            else:
                r_done = conn.execute(
                    "SELECT COUNT(*) FROM routine_logs WHERE log_date = ?",
                    (d_iso,),
                ).fetchone()[0]
                t_done = conn.execute(
                    "SELECT COUNT(*) FROM tasks WHERE completed = 1 AND substr(updated_at, 1, 10) = ?",
                    (d_iso,),
                ).fetchone()[0]
                r_pct = round((r_done / routines_total) * 100) if routines_total > 0 else 100
                if t_done > 0 and tasks_total > 0:
                    t_pct = min(100, round((t_done / max(1, tasks_total)) * 100))
                    day_score = round((r_pct + t_pct) / 2)
                else:
                    day_score = r_pct
                weekly_performance.append(
                    {
                        "date": d_iso,
                        "label": label,
                        "score": day_score,
                        "tasks_done": t_done,
                        "routines_done": r_done,
                        "is_today": False,
                    }
                )
    finally:
        conn.close()

    fin = finance_summary or {}
    advisor = fin.get("advisor") or {"health_score": 100, "status_label": "Saludable", "alerts": []}
    flow = fin.get("flow") or {"weekly": [], "monthly": []}
    by_category = fin.get("by_category") or []
    currency = fin.get("currency", profile.get("currency", "MXN"))

    weekly_finance = {
        "currency": currency,
        "week_range_label": fin.get("week_range_label", ""),
        "weekly_salary": fin.get("weekly_salary", profile.get("weekly_salary", 2500.0)),
        "weekly_budget_limit": fin.get("weekly_budget_limit", profile.get("weekly_budget_limit", 1500.0)),
        "weekly_savings_goal": fin.get("weekly_savings_goal", profile.get("weekly_savings_goal", 500.0)),
        "week_income": fin.get("week_income", 0.0),
        "week_expense": fin.get("week_expense", 0.0),
        "budget_remaining": fin.get("budget_remaining", profile.get("weekly_budget_limit", 1500.0)),
        "budget_used_pct": fin.get("budget_used_pct", 0.0),
        "daily_safe_spend": fin.get("daily_safe_spend", 0.0),
        "projected_weekly_savings": fin.get("projected_weekly_savings", 0.0),
        "net_weekly_savings": fin.get("net_weekly_savings", 0.0),
        "savings_goal_pct": fin.get("savings_goal_pct", 0.0),
        "balance": fin.get("balance", 0.0),
        "advisor": advisor,
        "advisor_tips": advisor.get("alerts", []),
        "recent_transactions": recent_transactions,
        "flow": flow,
        "by_category": by_category,
    }

    priority_rank = {"alta": 0, "media": 1, "baja": 2}
    urgent_tasks = sorted(
        (t for t in today_tasks if not t["completed"]),
        key=lambda t: (
            0 if str(t.get("due_date") or "").strip()[:10] < today_iso else 1,
            priority_rank.get(str(t.get("priority") or "media").lower(), 1),
            str(t.get("due_date") or "").strip()[:10],
            -int(t.get("id") or 0),
        ),
    )
    upcoming_tasks_count = sum(
        1
        for t in all_tasks
        if not t["completed"] and (str(t.get("due_date") or "").strip()[:10] > today_iso)
    )

    return {
        "profile": profile,
        "score": {
            "total": total_score,
            "tasks_pct": tasks_pct,
            "routines_pct": routines_pct,
            "tasks_done": tasks_done,
            "tasks_total": tasks_total,
            "routines_done": routines_done,
            "routines_total": routines_total,
        },
        "kpis": {
            "score": total_score,
            "tasks_progress": {
                "done": tasks_done,
                "total": tasks_total,
                "pct": tasks_pct,
            },
            "routines_streak": {
                "done": routines_done,
                "total": routines_total,
                "pct": routines_pct,
                "best_streak": best_streak,
            },
            "weekly_available": {
                "value": weekly_finance["budget_remaining"],
                "daily_safe_spend": weekly_finance["daily_safe_spend"],
                "week_expense": weekly_finance["week_expense"],
                "weekly_budget_limit": weekly_finance["weekly_budget_limit"],
                "budget_used_pct": weekly_finance["budget_used_pct"],
                "currency": currency,
            },
        },
        "weekly_performance": weekly_performance,
        "weekly_history": weekly_performance,
        "weekly_finance": weekly_finance,
        "advisor_tips": advisor.get("alerts", []),
        "urgent_tasks": urgent_tasks,
        "upcoming_tasks_count": upcoming_tasks_count,
        "today_events": today_events,
        "recent_transactions": recent_transactions,
        "next_notification_time": settings.get("daily_notification_time", "07:30"),
    }
