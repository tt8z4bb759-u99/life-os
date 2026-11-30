"""REST API router for Personal Life OS (stdlib only, weekly MXN finance, Telegram-only notifications)."""

from __future__ import annotations

import json
import os
import re
from typing import Any
from urllib.parse import parse_qs, urlparse

from backend import auth, db
from backend.db_compat import get_db_engine
from backend.tz import get_timezone_name

try:
    from backend.integrations import financial_advisor
except Exception:
    financial_advisor = None  # type: ignore[assignment]

try:
    from backend.integrations import notifications as notifications_mod
except Exception:
    notifications_mod = None  # type: ignore[assignment]


def _ensure_integrations_loaded() -> None:
    """Retry importing integration modules if they were updated after initial import."""
    global financial_advisor, notifications_mod
    if financial_advisor is None:
        try:
            from backend.integrations import financial_advisor as _fa

            financial_advisor = _fa
        except Exception:
            pass
    if notifications_mod is None:
        try:
            from backend.integrations import notifications as _nm

            notifications_mod = _nm
        except Exception:
            pass


def _json_response(
    status: int,
    payload: Any,
    extra_headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, str], bytes]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": str(len(body)),
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, X-LifeOS-Token",
    }
    if extra_headers:
        headers.update(extra_headers)
    return status, headers, body


def _parse_json_body(raw_body: bytes) -> dict[str, Any]:
    if not raw_body or not raw_body.strip():
        return {}
    try:
        parsed = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"JSON inválido en la solicitud: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError("El cuerpo JSON debe ser un objeto.")
    return parsed


def _match_id(pattern: str, path: str) -> int | None:
    m = re.fullmatch(pattern, path)
    if not m:
        return None
    return int(m.group(1))


def _safe_analyze_finances() -> dict[str, Any]:
    if financial_advisor is None:
        return {}
    return financial_advisor.analyze_finances(db)


def _mask_token(token: str) -> str:
    clean = (token or "").strip()
    if not clean:
        return ""
    if len(clean) <= 10:
        return "•" * len(clean)
    return f"{clean[:6]}•••{clean[-4:]}"


def _build_enriched_profile() -> dict[str, Any]:
    data = db.get_profile_with_stats()
    fin = _safe_analyze_finances()
    current_week_savings = float(fin.get("projected_weekly_savings", fin.get("net_weekly_savings", 0.0))) if fin else 0.0
    savings_goal_pct = float(fin.get("savings_goal_pct", 0.0)) if fin else 0.0
    weekly_budget_remaining = float(fin.get("budget_remaining", 0.0)) if fin else 0.0

    data["current_week_savings"] = round(current_week_savings, 2)
    data["projected_weekly_savings"] = round(current_week_savings, 2)
    data["savings_goal_pct"] = round(savings_goal_pct, 1)
    data["weekly_budget_remaining"] = round(weekly_budget_remaining, 2)

    data["stats"]["current_week_savings"] = round(current_week_savings, 2)
    data["stats"]["projected_weekly_savings"] = round(current_week_savings, 2)
    data["stats"]["savings_goal_pct"] = round(savings_goal_pct, 1)
    data["stats"]["weekly_budget_remaining"] = round(weekly_budget_remaining, 2)
    return data


def _build_notification_settings_payload() -> dict[str, Any]:
    raw_settings = db.get_all_settings()
    runtime = (
        notifications_mod.get_notification_runtime_status(db)
        if notifications_mod is not None
        else {"scheduler_running": False}
    )

    ui_token = str(raw_settings.get("telegram_bot_token", "") or "").strip()
    env_token = str(os.environ.get("TELEGRAM_BOT_TOKEN", "") or "").strip()
    effective_token = ui_token or env_token
    ui_chat_id = str(raw_settings.get("telegram_chat_id", "") or "").strip()
    env_chat_id = str(os.environ.get("TELEGRAM_CHAT_ID", "") or "").strip()

    safe_settings = {
        "daily_notification_time": raw_settings.get("daily_notification_time", "07:30"),
        "telegram_enabled": raw_settings.get("telegram_enabled", "false"),
        "telegram_chat_id": ui_chat_id or env_chat_id,
        "telegram_bot_token_set": bool(effective_token),
        "telegram_bot_token_masked": _mask_token(effective_token),
        "last_digest_sent_date": raw_settings.get("last_digest_sent_date", ""),
        "user_name": raw_settings.get("user_name", "Jaziel Valenzuela"),
    }

    return {
        "settings": safe_settings,
        "runtime": runtime,
        "logs": db.list_notification_logs(limit=15),
    }


def handle_api_request(
    method: str,
    raw_path: str,
    raw_body: bytes = b"",
    request_headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, str], bytes]:
    """Dispatch an HTTP request targeting /api/* and return (status, headers, body_bytes)."""
    _ensure_integrations_loaded()
    method = method.upper()
    _ = request_headers or {}

    if method == "OPTIONS":
        return _json_response(200, {"ok": True})

    parsed_url = urlparse(raw_path)
    path = parsed_url.path.rstrip("/") or "/"
    query = parse_qs(parsed_url.query)

    def qparam(name: str, default: str = "") -> str:
        vals = query.get(name)
        return vals[0] if vals else default

    try:
        # ------------------------------------------------------------------
        # Public Health & Auth Endpoints (siempre accesibles para Railway/Render y Login)
        # ------------------------------------------------------------------
        if path == "/api/health" and method == "GET":
            engine = get_db_engine()
            return _json_response(
                200,
                {
                    "ok": True,
                    "status": "healthy",
                    "db_engine": engine,
                    "db_path": "DATABASE_URL (PostgreSQL)" if engine == "postgresql" else str(db.get_db_path()),
                    "timezone": get_timezone_name(),
                    "auth_required": auth.is_auth_enabled(),
                    "integrations": {
                        "financial_advisor": financial_advisor is not None,
                        "notifications": notifications_mod is not None,
                    },
                },
            )

        if path == "/api/auth/status" and method == "GET":
            return _json_response(
                200,
                {
                    "auth_required": auth.is_auth_enabled(),
                    "authenticated": auth.is_request_authenticated(request_headers),
                },
            )

        if path == "/api/auth/login" and method == "POST":
            if not auth.is_auth_enabled():
                return _json_response(200, {"ok": True, "auth_required": False, "authenticated": True, "token": ""})
            data = _parse_json_body(raw_body)
            candidate = str(data.get("password") or data.get("pin") or "")
            if not auth.verify_password(candidate):
                return _json_response(401, {"ok": False, "error": "PIN o contraseña incorrecta."})
            token = auth.create_session_token()
            cookie_val = auth.build_session_cookie_header(token, request_headers)
            return _json_response(
                200,
                {"ok": True, "auth_required": True, "authenticated": True, "token": token},
                extra_headers={"Set-Cookie": cookie_val},
            )

        if path == "/api/auth/logout" and method == "POST":
            return _json_response(
                200,
                {"ok": True, "authenticated": False},
                extra_headers={"Set-Cookie": auth.build_clear_cookie_header()},
            )

        # Endpoint programado para Vercel Schedules (07:30 AM America/Mexico_City)
        if path == "/api/cron/daily-digest" and method in ("GET", "POST"):
            cron_secret = os.environ.get("CRON_SECRET", "").strip()
            lower_hdrs = {k.lower(): v for k, v in (request_headers or {}).items()}
            auth_hdr = str(lower_hdrs.get("authorization", "") or "").strip()
            if not cron_secret or auth_hdr != f"Bearer {cron_secret}":
                return _json_response(401, {"ok": False, "error": "Unauthorized cron request."})
            if notifications_mod is None:
                return _json_response(503, {"ok": False, "error": "Módulo de notificaciones no disponible."})
            today_iso = db._today_iso()
            raw_settings = db.get_all_settings()
            if (raw_settings.get("last_digest_sent_date") or "").strip() == today_iso:
                return _json_response(200, {"ok": True, "skipped": True, "reason": "already_sent_today"})
            res = notifications_mod.send_notification(db, channel="telegram", is_test=False)
            if res.get("ok"):
                db.set_setting("last_digest_sent_date", today_iso)
            return _json_response(200 if res.get("ok") else 500, res)

        # Protección de todas las rutas /api/* cuando APP_PASSWORD está configurada
        if not auth.is_request_authenticated(request_headers):
            return _json_response(
                401,
                {
                    "error": "Sesión bloqueada. Ingresa tu PIN o contraseña.",
                    "auth_required": True,
                },
            )

        if path == "/api/dashboard" and method == "GET":
            fin_summary = _safe_analyze_finances()
            return _json_response(200, db.get_dashboard_data(finance_summary=fin_summary))

        # ------------------------------------------------------------------
        # Profile (Jaziel Valenzuela)
        # ------------------------------------------------------------------
        if path == "/api/profile":
            if method == "GET":
                return _json_response(200, _build_enriched_profile())
            if method in ("PATCH", "PUT"):
                data = _parse_json_body(raw_body)
                db.update_profile(data)
                return _json_response(200, _build_enriched_profile())

        # ------------------------------------------------------------------
        # Finance: Weekly Summary, Transactions, Budgets & Weekly Limits
        # ------------------------------------------------------------------
        if path == "/api/finance/summary" and method == "GET":
            if financial_advisor is None:
                return _json_response(503, {"error": "Módulo asesor financiero aún no disponible."})
            return _json_response(200, financial_advisor.analyze_finances(db))

        if path == "/api/finance/budget-limit" and method in ("PATCH", "PUT"):
            data = _parse_json_body(raw_body)
            profile_updates: dict[str, Any] = {}
            for key in (
                "weekly_salary",
                "weekly_budget_limit",
                "weekly_savings_goal",
                "monthly_budget_limit",
                "monthly_savings_goal",
            ):
                if key in data and data[key] not in (None, ""):
                    profile_updates[key] = data[key]
            if not profile_updates:
                raise ValueError("Envía 'weekly_salary', 'weekly_budget_limit' y/o 'weekly_savings_goal'.")
            updated_profile = db.update_profile(profile_updates)
            summary = _safe_analyze_finances()
            return _json_response(200, {"profile": updated_profile, "summary": summary})

        if path == "/api/transactions":
            if method == "GET":
                filters = {
                    "type": qparam("type") or None,
                    "category": qparam("category") or None,
                    "month": qparam("month") or None,
                    "q": qparam("q") or None,
                }
                return _json_response(200, db.list_transactions(filters))
            if method == "POST":
                data = _parse_json_body(raw_body)
                return _json_response(201, db.create_transaction(data))

        tx_id = _match_id(r"/api/transactions/(\d+)", path)
        if tx_id is not None:
            if method == "GET":
                tx = db.get_transaction(tx_id)
                return _json_response(200, tx) if tx else _json_response(404, {"error": "Movimiento no encontrado."})
            if method in ("PATCH", "PUT"):
                data = _parse_json_body(raw_body)
                updated = db.update_transaction(tx_id, data)
                return (
                    _json_response(200, updated)
                    if updated
                    else _json_response(404, {"error": "Movimiento no encontrado."})
                )
            if method == "DELETE":
                deleted = db.delete_transaction(tx_id)
                return (
                    _json_response(200, {"ok": True, "deleted": True, "id": tx_id})
                    if deleted
                    else _json_response(404, {"error": "Movimiento no encontrado."})
                )

        if path == "/api/budgets" and method == "GET":
            return _json_response(200, db.list_budgets())

        budget_id = _match_id(r"/api/budgets/(\d+)", path)
        if budget_id is not None and method in ("PATCH", "PUT"):
            data = _parse_json_body(raw_body)
            updated = db.update_budget(budget_id, data)
            return (
                _json_response(200, updated)
                if updated
                else _json_response(404, {"error": "Presupuesto no encontrado."})
            )

        # ------------------------------------------------------------------
        # Tasks
        # ------------------------------------------------------------------
        if path == "/api/tasks":
            if method == "GET":
                filters = {
                    "completed": qparam("completed") or None,
                    "priority": qparam("priority") or None,
                    "subject": qparam("subject") or None,
                    "q": qparam("q") or None,
                }
                return _json_response(200, db.list_tasks(filters))
            if method == "POST":
                data = _parse_json_body(raw_body)
                return _json_response(201, db.create_task(data))

        task_id = _match_id(r"/api/tasks/(\d+)", path)
        if task_id is not None:
            if method == "GET":
                task = db.get_task(task_id)
                return _json_response(200, task) if task else _json_response(404, {"error": "Tarea no encontrada."})
            if method in ("PATCH", "PUT"):
                data = _parse_json_body(raw_body)
                updated = db.update_task(task_id, data)
                return _json_response(200, updated) if updated else _json_response(404, {"error": "Tarea no encontrada."})
            if method == "DELETE":
                deleted = db.delete_task(task_id)
                return (
                    _json_response(200, {"ok": True, "deleted": True, "id": task_id})
                    if deleted
                    else _json_response(404, {"error": "Tarea no encontrada."})
                )

        # ------------------------------------------------------------------
        # Routines
        # ------------------------------------------------------------------
        if path == "/api/routines":
            if method == "GET":
                return _json_response(200, db.list_routines())
            if method == "POST":
                data = _parse_json_body(raw_body)
                return _json_response(201, db.create_routine(data))

        routine_toggle_id = _match_id(r"/api/routines/(\d+)/toggle", path)
        if routine_toggle_id is not None and method == "POST":
            data = _parse_json_body(raw_body)
            toggled = db.toggle_routine(routine_toggle_id, log_date=data.get("date"))
            return (
                _json_response(200, toggled)
                if toggled
                else _json_response(404, {"error": "Rutina no encontrada."})
            )

        routine_id = _match_id(r"/api/routines/(\d+)", path)
        if routine_id is not None:
            if method == "GET":
                routine = db.get_routine(routine_id)
                return _json_response(200, routine) if routine else _json_response(404, {"error": "Rutina no encontrada."})
            if method in ("PATCH", "PUT"):
                data = _parse_json_body(raw_body)
                updated = db.update_routine(routine_id, data)
                return _json_response(200, updated) if updated else _json_response(404, {"error": "Rutina no encontrada."})
            if method == "DELETE":
                deleted = db.delete_routine(routine_id)
                return (
                    _json_response(200, {"ok": True, "deleted": True, "id": routine_id})
                    if deleted
                    else _json_response(404, {"error": "Rutina no encontrada."})
                )

        # ------------------------------------------------------------------
        # Events (Agenda)
        # ------------------------------------------------------------------
        if path == "/api/events":
            if method == "GET":
                return _json_response(200, db.list_events(event_date=qparam("date") or None))
            if method == "POST":
                data = _parse_json_body(raw_body)
                return _json_response(201, db.create_event(data))

        event_id = _match_id(r"/api/events/(\d+)", path)
        if event_id is not None:
            if method == "GET":
                event = db.get_event(event_id)
                return _json_response(200, event) if event else _json_response(404, {"error": "Evento no encontrado."})
            if method in ("PATCH", "PUT"):
                data = _parse_json_body(raw_body)
                updated = db.update_event(event_id, data)
                return _json_response(200, updated) if updated else _json_response(404, {"error": "Evento no encontrado."})
            if method == "DELETE":
                deleted = db.delete_event(event_id)
                return (
                    _json_response(200, {"ok": True, "deleted": True, "id": event_id})
                    if deleted
                    else _json_response(404, {"error": "Evento no encontrado."})
                )

        # ------------------------------------------------------------------
        # Daily Notifications (100% Telegram-Only)
        # ------------------------------------------------------------------
        if path == "/api/notifications/digest" and method == "GET":
            if notifications_mod is None:
                return _json_response(503, {"error": "Módulo de notificaciones aún no disponible."})
            return _json_response(200, notifications_mod.build_daily_digest(db))

        if path == "/api/notifications/settings":
            if method == "GET":
                return _json_response(200, _build_notification_settings_payload())
            if method in ("PATCH", "PUT"):
                data = _parse_json_body(raw_body)
                incoming = data.get("settings") if isinstance(data.get("settings"), dict) else data
                updates: dict[str, Any] = {}

                if "daily_notification_time" in incoming and incoming["daily_notification_time"] not in (None, ""):
                    updates["daily_notification_time"] = str(incoming["daily_notification_time"]).strip()
                if "telegram_enabled" in incoming:
                    val = incoming["telegram_enabled"]
                    if isinstance(val, bool):
                        updates["telegram_enabled"] = "true" if val else "false"
                    else:
                        updates["telegram_enabled"] = (
                            "true" if str(val).strip().lower() in ("1", "true", "yes", "si", "sí") else "false"
                        )
                if "telegram_chat_id" in incoming:
                    updates["telegram_chat_id"] = str(incoming["telegram_chat_id"] or "").strip()

                if incoming.get("clear_token") is True:
                    updates["telegram_bot_token"] = ""
                elif "telegram_bot_token" in incoming:
                    tok = str(incoming["telegram_bot_token"] or "").strip()
                    if tok:
                        updates["telegram_bot_token"] = tok

                if updates:
                    db.update_settings(updates)
                return _json_response(200, _build_notification_settings_payload())

        if path == "/api/notifications/test" and method == "POST":
            if notifications_mod is None:
                return _json_response(503, {"error": "Módulo de notificaciones aún no disponible."})
            data = _parse_json_body(raw_body)
            override_token = str(data.get("telegram_bot_token") or "").strip() or None
            override_chat_id = str(data.get("telegram_chat_id") or "").strip() or None
            result = notifications_mod.send_notification(
                db,
                channel="telegram",
                is_test=True,
                override_token=override_token,
                override_chat_id=override_chat_id,
            )
            return _json_response(200, result)

        return _json_response(404, {"error": f"Ruta no encontrada: {method} {path}"})

    except ValueError as exc:
        return _json_response(400, {"error": str(exc)})
    except Exception as exc:
        return _json_response(500, {"error": f"Error interno del servidor: {exc}"})
