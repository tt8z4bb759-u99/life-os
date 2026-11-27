"""Sistema de notificaciones diarias 100% vía Telegram (07:30 AM) para Personal Life OS.

Compila el resumen matutino de Jaziel Valenzuela con:
1) Top 3 tareas prioritarias del día
2) Rutinas programadas para hoy
3) Mini-resumen financiero semanal (Lunes a Domingo, MXN) + consejo del asesor

Resuelve credenciales de Telegram desde:
1) Override explícito (prueba rápida)
2) Configuración local en SQLite (Mi Perfil)
3) Variables de entorno (.env)
"""

from __future__ import annotations

import datetime
import json
import os
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request

from backend.tz import get_timezone_name, now_local
from .financial_advisor import analyze_finances, load_dotenv

_SPANISH_WEEKDAYS = [
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
    "Domingo",
]
_SPANISH_WEEKDAY_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
_SPANISH_MONTHS = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
]

_PRIORITY_ORDER = {"alta": 0, "media": 1, "baja": 2}
_PRIORITY_ICON = {"alta": "🔴", "media": "🟡", "baja": "🟢"}

_scheduler_lock = threading.Lock()
_scheduler_thread: threading.Thread | None = None


def _format_spanish_date(dt: datetime.date) -> str:
    return f"{_SPANISH_WEEKDAYS[dt.weekday()]} {dt.day} de {_SPANISH_MONTHS[dt.month - 1]}"


def _fmt_mxn(amount: float) -> str:
    val = round(float(amount or 0.0), 2)
    if abs(val - round(val)) < 0.005:
        return f"${round(val):,}"
    return f"${val:,.2f}"


def _mask_token(token: str) -> str:
    clean = (token or "").strip()
    if not clean:
        return ""
    if len(clean) <= 10:
        return "••••••"
    return f"{clean[:6]}••••••{clean[-4:]}"


def _safe_get_settings(db_module) -> dict[str, str]:
    if hasattr(db_module, "get_all_settings"):
        try:
            data = db_module.get_all_settings()
            if isinstance(data, dict):
                return {str(k): str(v) for k, v in data.items()}
        except Exception:
            pass
    return {}


def _safe_get_profile(db_module) -> dict:
    if hasattr(db_module, "get_profile"):
        try:
            data = db_module.get_profile()
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _safe_add_log(
    db_module,
    channel: str,
    title: str,
    body: str,
    status: str,
    details: str = "",
) -> int | None:
    if not hasattr(db_module, "add_notification_log"):
        return None
    try:
        res = db_module.add_notification_log(
            channel=channel,
            title=title,
            body=body,
            status=status,
            details=details,
        )
        if isinstance(res, dict):
            return res.get("id")
        if isinstance(res, int):
            return res
    except TypeError:
        try:
            res = db_module.add_notification_log(channel, title, body, status, details)
            if isinstance(res, dict):
                return res.get("id")
            if isinstance(res, int):
                return res
        except Exception:
            return None
    except Exception:
        return None
    return None


def _parse_hhmm(time_str: str) -> tuple[int, int]:
    try:
        parts = (time_str or "07:30").strip().split(":")
        h = int(parts[0])
        m = int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h, m
    except (ValueError, IndexError):
        pass
    return 7, 30


def get_telegram_credentials(
    db_module,
    override_token: str | None = None,
    override_chat_id: str | None = None,
) -> dict:
    """Resuelve credenciales de Telegram: 1) override -> 2) SQLite settings -> 3) env."""
    load_dotenv()
    settings = _safe_get_settings(db_module)

    ovr_token = (override_token or "").strip()
    ovr_chat = (override_chat_id or "").strip()
    ui_token = (settings.get("telegram_bot_token") or "").strip()
    ui_chat = (settings.get("telegram_chat_id") or "").strip()
    env_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    env_chat = os.environ.get("TELEGRAM_CHAT_ID", "").strip()

    bot_token = ovr_token or ui_token or env_token
    chat_id = ovr_chat or ui_chat or env_chat

    if ui_token or ui_chat:
        source = "ui"
    elif env_token or env_chat:
        source = "env"
    else:
        source = "none"

    if (ovr_token or ovr_chat) and source == "none":
        source = "ui"

    return {
        "bot_token": bot_token,
        "chat_id": chat_id,
        "configured": bool(bot_token and chat_id),
        "token_set": bool(bot_token),
        "token_masked": _mask_token(bot_token),
        "source": source,
    }


def build_daily_digest(db_module) -> dict:
    """Compila el resumen matutino semanal para Telegram (07:30 AM hora de México)."""
    now = now_local()
    today = now.date()
    today_iso = today.isoformat()
    today_label = _format_spanish_date(today)
    today_short = _SPANISH_WEEKDAY_SHORT[today.weekday()]

    settings = _safe_get_settings(db_module)
    profile = _safe_get_profile(db_module)
    user_name = (
        str(profile.get("full_name") or "").strip()
        or str(settings.get("user_name") or "").strip()
        or "Jaziel Valenzuela"
    )

    # 1. Top 3 tareas prioritarias pendientes estrictamente de hoy o vencidas
    tasks: list[dict] = []
    if hasattr(db_module, "list_tasks"):
        try:
            tasks = db_module.list_tasks() or []
        except Exception:
            tasks = []

    pending_tasks = []
    for t in tasks:
        if t.get("completed"):
            continue
        due_str = str(t.get("due_date") or "").strip()[:10]
        if not due_str or due_str > today_iso:
            continue
        pending_tasks.append(t)

    pending_tasks.sort(
        key=lambda t: (
            0 if str(t.get("due_date") or "").strip()[:10] < today_iso else 1,
            _PRIORITY_ORDER.get(str(t.get("priority") or "media").lower(), 1),
            str(t.get("due_date") or "").strip()[:10],
            int(t.get("id") or 0),
        )
    )
    top_tasks = [
        {
            "id": t.get("id"),
            "title": t.get("title", ""),
            "priority": str(t.get("priority") or "media").lower(),
            "subject": t.get("subject") or "Personal",
            "due_date": t.get("due_date") or "",
        }
        for t in pending_tasks[:3]
    ]

    # 2. Rutinas programadas para hoy
    routines: list[dict] = []
    if hasattr(db_module, "list_routines"):
        try:
            routines = db_module.list_routines() or []
        except Exception:
            routines = []

    today_routines: list[dict] = []
    for r in routines:
        days = r.get("days")
        if isinstance(days, str):
            try:
                days = json.loads(days)
            except json.JSONDecodeError:
                days = []
        if isinstance(days, list) and days and today_short not in days:
            continue
        done_today = bool(r.get("completed_today") or r.get("done_today"))
        today_routines.append(
            {
                "id": r.get("id"),
                "title": r.get("title", ""),
                "schedule_time": r.get("schedule_time") or "08:00",
                "category": r.get("category") or "Personal",
                "streak": int(r.get("streak") or 0),
                "completed_today": done_today,
            }
        )
    today_routines.sort(key=lambda r: (r["completed_today"], r["schedule_time"]))
    pending_routines = [r for r in today_routines if not r["completed_today"]]

    # 3. Mini-resumen financiero semanal (MXN)
    finance = analyze_finances(db_module, reference_date=today)
    alerts = (finance.get("advisor") or {}).get("alerts") or []
    top_tip = (
        alerts[0]["message"]
        if alerts
        else "Registra tus movimientos de hoy para mantener tu presupuesto semanal bajo control."
    )
    currency = finance.get("currency", "MXN")
    finance_brief = {
        "currency": currency,
        "week_range_label": finance["week_range_label"],
        "weekly_salary": finance["weekly_salary"],
        "weekly_budget_limit": finance["weekly_budget_limit"],
        "week_expense": finance["week_expense"],
        "budget_remaining": finance["budget_remaining"],
        "budget_used_pct": finance["budget_used_pct"],
        "daily_safe_spend": finance["daily_safe_spend"],
        "projected_weekly_savings": finance["projected_weekly_savings"],
        "top_tip": top_tip,
    }

    greeting = f"☀️ Buenos días, {user_name}"
    lines: list[str] = [f"{greeting} ({today_label})", ""]

    # Sección Tareas
    lines.append(f"📌 Top 3 tareas prioritarias ({len(pending_tasks)} pendientes):")
    if top_tasks:
        for idx, t in enumerate(top_tasks, start=1):
            icon = _PRIORITY_ICON.get(t["priority"], "🟡")
            due_part = f" · vence {t['due_date']}" if t["due_date"] else ""
            cat_part = f" [{t['subject']}]" if t["subject"] and t["subject"] != "General" else ""
            lines.append(f"  {idx}. {icon} {t['title']}{cat_part}{due_part}")
    else:
        lines.append("  ✅ Sin tareas pendientes por ahora.")

    # Sección Rutinas
    lines.append("")
    lines.append(
        f"🔥 Rutinas de hoy ({len(pending_routines)} pendientes de {len(today_routines)}):"
    )
    if today_routines:
        for r in today_routines[:6]:
            mark = "✅" if r["completed_today"] else "•"
            streak_part = f" (racha {r['streak']}d)" if r["streak"] > 0 else ""
            lines.append(f"  {mark} {r['schedule_time']} — {r['title']}{streak_part}")
    else:
        lines.append("  ✨ No hay rutinas programadas para hoy.")

    # Sección Mini-resumen financiero semanal
    lines.append("")
    lines.append(f"💰 Finanzas de la semana ({finance_brief['week_range_label']}):")
    lines.append(
        f"  • Gastado: {_fmt_mxn(finance_brief['week_expense'])} / "
        f"{_fmt_mxn(finance_brief['weekly_budget_limit'])} {currency} "
        f"({finance_brief['budget_used_pct']:.1f}%)"
    )
    if finance_brief["budget_remaining"] >= 0:
        lines.append(
            f"  • Disponible: {_fmt_mxn(finance_brief['budget_remaining'])} {currency} "
            f"(~{_fmt_mxn(finance_brief['daily_safe_spend'])}/día hasta el domingo)"
        )
    else:
        lines.append(
            f"  • Presupuesto excedido por: {_fmt_mxn(abs(finance_brief['budget_remaining']))} {currency}"
        )
    lines.append(
        f"  • Ahorro proyectado: {_fmt_mxn(finance_brief['projected_weekly_savings'])} {currency}"
    )
    lines.append(f"  💡 {top_tip}")

    plain_text = "\n".join(lines).strip()

    return {
        "title": "☀️ Resumen Matutino — Life OS",
        "greeting": greeting,
        "date": today.isoformat(),
        "date_label": today_label,
        "top_tasks": top_tasks,
        "today_routines": today_routines,
        "finance_brief": finance_brief,
        "stats": {
            "tasks_pending": len(pending_tasks),
            "routines_today": len(today_routines),
            "routines_pending": len(pending_routines),
            "budget_used_pct": finance_brief["budget_used_pct"],
        },
        "plain_text": plain_text,
        "generated_at": now.isoformat(timespec="seconds"),
    }


def _clean_cred(value: str | None) -> str:
    """Limpia espacios, saltos de línea y caracteres invisibles de credenciales."""
    return "".join((value or "").split()).strip()


def _parse_telegram_http_error(http_code: int, raw_body: str, reason: str = "") -> str:
    detail = ""
    try:
        err_json = json.loads(raw_body)
        detail = str(err_json.get("description") or "")
    except Exception:
        detail = reason or raw_body[:160].strip()

    if http_code in (401, 404):
        return f"Token de Bot de Telegram inválido ({detail or f'HTTP {http_code}'}). Verifícalo en @BotFather."
    if http_code == 400:
        return (
            f"Chat ID inválido o aún no has iniciado chat con tu bot ({detail or 'HTTP 400'}). "
            "Abre tu bot en Telegram y pulsa Iniciar (/start)."
        )
    return f"Error HTTP {http_code} de Telegram: {detail or reason or 'Error desconocido'}"


def _send_telegram_via_curl(url: str, payload_str: str) -> dict | None:
    """Envía el JSON a Telegram usando `curl` del sistema (DNS y TLS nativos de macOS)."""
    curl_bin = shutil.which("curl")
    if not curl_bin:
        return None

    try:
        proc = subprocess.run(
            [
                curl_bin,
                "-sS",
                "--max-time",
                "12",
                "-X",
                "POST",
                url,
                "-H",
                "Content-Type: application/json",
                "--data-raw",
                payload_str,
                "-w",
                "\n%{http_code}",
            ],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {
            "ok": False,
            "configured": True,
            "error": f"No se pudo ejecutar curl hacia Telegram: {exc}",
        }

    if proc.returncode != 0:
        stderr_clean = (proc.stderr or "").strip()
        if proc.returncode == 6:
            return {
                "ok": False,
                "configured": True,
                "error": (
                    "Sin resolución DNS / acceso externo a api.telegram.org "
                    f"(curl exit 6: {stderr_clean or 'Could not resolve host'}). "
                    "Si el servidor corre en un sandbox sin internet, inícialo desde tu Terminal de Mac."
                ),
            }
        return {
            "ok": False,
            "configured": True,
            "error": f"Error de red al conectar con Telegram (curl {proc.returncode}): {stderr_clean}",
        }

    stdout = proc.stdout or ""
    body_text, _, code_str = stdout.rpartition("\n")
    try:
        http_code = int(code_str.strip())
    except ValueError:
        http_code = 0
        body_text = stdout

    if 200 <= http_code < 300:
        try:
            body = json.loads(body_text)
        except json.JSONDecodeError:
            return {
                "ok": False,
                "configured": True,
                "error": "Respuesta JSON inválida de Telegram.",
            }
        if body.get("ok"):
            return {
                "ok": True,
                "configured": True,
                "message": "Mensaje enviado correctamente a tu Telegram.",
            }
        return {
            "ok": False,
            "configured": True,
            "error": str(body.get("description") or "Respuesta inesperada de Telegram."),
        }

    return {
        "ok": False,
        "configured": True,
        "error": _parse_telegram_http_error(http_code, body_text),
    }


def send_telegram(
    text: str,
    bot_token: str | None = None,
    chat_id: str | None = None,
) -> dict:
    """Envía un mensaje directo a Telegram vía Bot API (`curl` nativo con respaldo `urllib`)."""
    load_dotenv()
    token = _clean_cred(
        bot_token if bot_token is not None else os.environ.get("TELEGRAM_BOT_TOKEN", "")
    )
    cid = _clean_cred(
        chat_id if chat_id is not None else os.environ.get("TELEGRAM_CHAT_ID", "")
    )

    if not token or not cid:
        missing = []
        if not token:
            missing.append("TELEGRAM_BOT_TOKEN")
        if not cid:
            missing.append("TELEGRAM_CHAT_ID")
        return {
            "ok": False,
            "configured": False,
            "error": (
                f"Falta configurar {', '.join(missing)}. "
                "Guárdalo en Mi Perfil -> Notificaciones Telegram o en .env."
            ),
        }

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload_str = json.dumps(
        {
            "chat_id": cid,
            "text": text,
            "disable_web_page_preview": True,
        },
        ensure_ascii=False,
    )

    # 1) Preferir curl nativo del sistema (evita problemas de DNS/certificados de urllib en macOS)
    curl_res = _send_telegram_via_curl(url, payload_str)
    if curl_res is not None:
        return curl_res

    # 2) Respaldo con urllib.request si curl no está disponible
    req = urllib.request.Request(
        url,
        data=payload_str.encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        if body.get("ok"):
            return {
                "ok": True,
                "configured": True,
                "message": "Mensaje enviado correctamente a tu Telegram.",
            }
        return {
            "ok": False,
            "configured": True,
            "error": str(body.get("description") or "Respuesta inesperada de Telegram."),
        }
    except urllib.error.HTTPError as exc:
        raw_err = exc.read().decode("utf-8", errors="replace")
        return {
            "ok": False,
            "configured": True,
            "error": _parse_telegram_http_error(exc.code, raw_err, str(exc.reason or "")),
        }
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as exc:
        return {
            "ok": False,
            "configured": True,
            "error": f"No se pudo conectar con Telegram: {exc}",
        }


def send_notification(
    db_module,
    channel: str = "telegram",
    is_test: bool = False,
    override_token: str | None = None,
    override_chat_id: str | None = None,
) -> dict:
    """Compila el resumen diario y lo envía exclusivamente por Telegram."""
    digest = build_daily_digest(db_module)
    creds = get_telegram_credentials(
        db_module,
        override_token=override_token,
        override_chat_id=override_chat_id,
    )

    title = (
        "🔔 [Prueba] Resumen Diario — Life OS"
        if is_test
        else "☀️ Resumen Matutino — Life OS"
    )
    full_text = f"🔔 [PRUEBA]\n{digest['plain_text']}" if is_test else digest["plain_text"]

    tg_res = send_telegram(
        full_text,
        bot_token=creds["bot_token"],
        chat_id=creds["chat_id"],
    )
    ok = bool(tg_res.get("ok"))
    status = "ok" if ok else "error"
    details = tg_res.get("message") or tg_res.get("error") or ""

    # Cuerpo resumido para el historial de envíos
    summary_body = (
        f"{digest['stats']['tasks_pending']} tareas · "
        f"{digest['stats']['routines_pending']} rutinas · "
        f"Disponible: {_fmt_mxn(digest['finance_brief']['budget_remaining'])} {digest['finance_brief']['currency']}"
    )
    _safe_add_log(db_module, "telegram", title, summary_body, status, details)

    return {
        "ok": ok,
        "channel": "telegram",
        "is_test": is_test,
        "title": title,
        "message": tg_res.get("message", ""),
        "error": tg_res.get("error", ""),
        "configured": bool(tg_res.get("configured")),
        "digest": digest,
        "result": tg_res,
    }


def _scheduler_loop(db_module) -> None:
    """Verifica cada 25 s si corresponde despachar el resumen diario por Telegram."""
    while True:
        try:
            settings = _safe_get_settings(db_module)
            telegram_enabled = settings.get("telegram_enabled", "false").lower() == "true"
            creds = get_telegram_credentials(db_module)

            if telegram_enabled and creds["configured"]:
                daily_time = (
                    settings.get("daily_notification_time")
                    or os.environ.get("DAILY_NOTIFICATION_TIME")
                    or "07:30"
                ).strip()
                hour, minute = _parse_hhmm(daily_time)

                now = now_local()
                today_iso = now.date().isoformat()
                last_sent = (settings.get("last_digest_sent_date") or "").strip()

                if last_sent != today_iso:
                    target_dt = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
                    delta_seconds = (now - target_dt).total_seconds()
                    if 0 <= delta_seconds <= 300:
                        send_notification(db_module, channel="telegram", is_test=False)
                        if hasattr(db_module, "set_setting"):
                            db_module.set_setting("last_digest_sent_date", today_iso)
        except Exception:
            pass

        time.sleep(25)


def start_notification_scheduler(db_module) -> threading.Thread:
    """Inicia un único hilo daemon encargado del resumen matutino automático por Telegram."""
    global _scheduler_thread
    with _scheduler_lock:
        if _scheduler_thread is not None and _scheduler_thread.is_alive():
            return _scheduler_thread
        thread = threading.Thread(
            target=_scheduler_loop,
            args=(db_module,),
            name="lifeos-telegram-scheduler",
            daemon=True,
        )
        thread.start()
        _scheduler_thread = thread
        return thread


def get_notification_runtime_status(db_module) -> dict:
    """Devuelve el estado del planificador y credenciales de Telegram."""
    load_dotenv()
    settings = _safe_get_settings(db_module)
    creds = get_telegram_credentials(db_module)

    daily_time = (
        settings.get("daily_notification_time")
        or os.environ.get("DAILY_NOTIFICATION_TIME")
        or "07:30"
    ).strip()
    hour, minute = _parse_hhmm(daily_time)
    normalized_time = f"{hour:02d}:{minute:02d}"

    now = now_local()
    today_iso = now.date().isoformat()
    last_sent = (settings.get("last_digest_sent_date") or "").strip()

    next_run = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if next_run <= now or last_sent == today_iso:
        next_run = next_run + datetime.timedelta(days=1)

    telegram_enabled = settings.get("telegram_enabled", "false").lower() == "true"

    return {
        "scheduler_running": bool(_scheduler_thread and _scheduler_thread.is_alive()),
        "timezone": get_timezone_name(),
        "daily_notification_time": normalized_time,
        "next_run_iso": next_run.isoformat(timespec="seconds"),
        "telegram_configured": creds["configured"],
        "telegram_bot_token_set": creds["token_set"],
        "telegram_bot_token_masked": creds["token_masked"],
        "telegram_chat_id": creds["chat_id"],
        "telegram_enabled": telegram_enabled,
        "credential_source": creds["source"],
    }
