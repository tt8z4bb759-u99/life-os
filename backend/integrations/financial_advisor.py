"""Asesor Financiero Semanal (Lunes a Domingo, MXN) y cargador `.env` para Personal Life OS.

Implementación 100% en biblioteca estándar de Python: analiza el salario semanal,
presupuestos semanales por categoría, transacciones y gasto hormiga en SQLite para
generar métricas prácticas, flujo de 6 semanas/6 meses y consejos accionables.
"""

from __future__ import annotations

import datetime
import os
import re
from pathlib import Path

from backend.tz import today_local

_DEFAULT_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_DEFAULT_ENV_PATH = _DEFAULT_PROJECT_ROOT / ".env"

_HORMIGA_MAX_AMOUNT = 180.0
_HORMIGA_CATEGORIES = {"Comida", "Ocio", "Transporte", "Otros"}

_SPANISH_MONTH_SHORT = [
    "Ene",
    "Feb",
    "Mar",
    "Abr",
    "May",
    "Jun",
    "Jul",
    "Ago",
    "Sep",
    "Oct",
    "Nov",
    "Dic",
]

_DEFAULT_CATEGORY_COLORS = {
    "Comida": "#10b981",
    "Transporte": "#38bdf8",
    "Suscripciones": "#a78bfa",
    "Ocio": "#f59e0b",
    "Educación": "#34d399",
    "Otros": "#94a3b8",
    "Salud": "#10b981",
    "Hogar": "#f59e0b",
}

_SEVERITY_ORDER = {"danger": 0, "warning": 1, "success": 2, "info": 3}


def load_dotenv(env_path: str | None = None) -> dict:
    """Carga variables desde `.env` hacia `os.environ` sin sobrescribir las existentes."""
    path = Path(env_path) if env_path else _DEFAULT_ENV_PATH
    loaded: dict[str, str] = {}
    if not path.is_file():
        return loaded

    try:
        content = path.read_text(encoding="utf-8")
    except OSError:
        return loaded

    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        if "=" not in line:
            continue

        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if not key or not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", key):
            continue

        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            quote = value[0]
            value = value[1:-1]
            if quote == '"':
                value = value.replace("\\n", "\n").replace('\\"', '"')
        else:
            value = re.sub(r"\s+#.*$", "", value).strip()

        loaded[key] = value
        if key not in os.environ:
            os.environ[key] = value

    return loaded


def _fmt_mxn(amount: float) -> str:
    """Formatea un monto MXN de forma limpia (ej. $1,250 o $1,250.50)."""
    val = round(float(amount or 0.0), 2)
    if abs(val - round(val)) < 0.005:
        return f"${round(val):,}"
    return f"${val:,.2f}"


def _parse_tx_date(raw: str) -> datetime.date | None:
    text = str(raw or "").strip()[:10]
    if not text:
        return None
    try:
        return datetime.date.fromisoformat(text)
    except ValueError:
        return None


def _shift_month(year: int, month: int, delta_months: int) -> tuple[int, int]:
    total = year * 12 + (month - 1) + delta_months
    return total // 12, (total % 12) + 1


def _pct_delta(current: float, previous: float) -> float:
    if previous > 0:
        return round(((current - previous) / previous) * 100.0, 1)
    if current > 0:
        return 100.0
    return 0.0


def _build_weekly_flow(txs: list[dict], current_week_start: datetime.date) -> list[dict]:
    """Construye flujo de las últimas 6 semanas calendario (Lunes a Domingo)."""
    buckets: list[dict] = []
    for i in range(5, -1, -1):
        ws = current_week_start - datetime.timedelta(days=i * 7)
        we = ws + datetime.timedelta(days=6)
        label = f"{ws.day} {_SPANISH_MONTH_SHORT[ws.month - 1]}"
        buckets.append(
            {
                "label": label,
                "week_start": ws.isoformat(),
                "week_end": we.isoformat(),
                "start": ws,
                "end": we,
                "income": 0.0,
                "expense": 0.0,
            }
        )

    for tx in txs:
        d = _parse_tx_date(tx.get("tx_date") or "")
        if d is None:
            continue
        amt = float(tx.get("amount") or 0.0)
        tx_type = str(tx.get("type") or "").strip().lower()
        for b in buckets:
            if b["start"] <= d <= b["end"]:
                if tx_type == "ingreso":
                    b["income"] += amt
                elif tx_type == "gasto":
                    b["expense"] += amt
                break

    return [
        {
            "label": b["label"],
            "week_start": b["week_start"],
            "week_end": b["week_end"],
            "income": round(b["income"], 2),
            "expense": round(b["expense"], 2),
            "net": round(b["income"] - b["expense"], 2),
        }
        for b in buckets
    ]


def _build_monthly_flow(txs: list[dict], today: datetime.date) -> list[dict]:
    """Construye flujo de ingresos/gastos de los últimos 6 meses."""
    month_keys: list[tuple[str, str]] = []
    for offset in range(-5, 1):
        y, m = _shift_month(today.year, today.month, offset)
        month_keys.append((f"{y:04d}-{m:02d}", _SPANISH_MONTH_SHORT[m - 1]))

    totals: dict[str, dict[str, float]] = {
        ym: {"income": 0.0, "expense": 0.0} for ym, _ in month_keys
    }

    for tx in txs:
        ym = str(tx.get("tx_date") or "").strip()[:7]
        if ym not in totals:
            continue
        amt = float(tx.get("amount") or 0.0)
        tx_type = str(tx.get("type") or "").strip().lower()
        if tx_type == "ingreso":
            totals[ym]["income"] += amt
        elif tx_type == "gasto":
            totals[ym]["expense"] += amt

    return [
        {
            "label": label,
            "month": ym,
            "income": round(totals[ym]["income"], 2),
            "expense": round(totals[ym]["expense"], 2),
            "net": round(totals[ym]["income"] - totals[ym]["expense"], 2),
        }
        for ym, label in month_keys
    ]


def _build_weekly_advisor_report(
    *,
    currency: str,
    days_remaining: int,
    weekly_budget_limit: float,
    weekly_savings_goal: float,
    week_expense: float,
    budget_remaining: float,
    budget_used_pct: float,
    daily_safe_spend: float,
    projected_weekly_savings: float,
    savings_goal_pct: float,
    hormiga_current: float,
    hormiga_prev: float,
    hormiga_delta_pct: float,
    hormiga_count: int,
    by_category: list[dict],
) -> dict:
    """Motor de diagnóstico semanal en español (Lunes a Domingo)."""
    alerts: list[dict] = []
    score = 100

    # --- Regla A: Presupuesto semanal disponible y gasto diario seguro ---
    if weekly_budget_limit > 0:
        if budget_remaining < 0:
            score -= 28
            alerts.append(
                {
                    "id": "week-budget-over",
                    "severity": "danger",
                    "title": "Presupuesto semanal excedido",
                    "message": (
                        f"Superaste tu límite semanal por {_fmt_mxn(abs(budget_remaining))} {currency} "
                        f"({_fmt_mxn(week_expense)} de {_fmt_mxn(weekly_budget_limit)} {currency})."
                    ),
                    "category": "Presupuesto",
                    "metric": f"{budget_used_pct:.0f}%",
                }
            )
        elif week_expense == 0:
            alerts.append(
                {
                    "id": "week-clean-start",
                    "severity": "success",
                    "title": "Semana limpia sin gastos",
                    "message": (
                        f"Aún no registras gastos esta semana. Te quedan {_fmt_mxn(budget_remaining)} {currency} "
                        f"disponibles (~{_fmt_mxn(daily_safe_spend)} {currency}/día hasta el domingo)."
                    ),
                    "category": "Presupuesto",
                    "metric": f"{_fmt_mxn(daily_safe_spend)}/día",
                }
            )
        elif budget_used_pct >= 85.0:
            score -= 18
            alerts.append(
                {
                    "id": "week-budget-critical",
                    "severity": "danger",
                    "title": "Presupuesto semanal casi al límite",
                    "message": (
                        f"Llevas el {budget_used_pct:.1f}% de tu límite semanal; "
                        f"te quedan {_fmt_mxn(budget_remaining)} {currency} "
                        f"(~{_fmt_mxn(daily_safe_spend)} {currency}/día hasta el domingo)."
                    ),
                    "category": "Presupuesto",
                    "metric": f"{_fmt_mxn(daily_safe_spend)}/día",
                }
            )
        elif budget_used_pct >= 65.0:
            score -= 8
            alerts.append(
                {
                    "id": "week-budget-watch",
                    "severity": "warning",
                    "title": "Ritmo semanal moderado-alto",
                    "message": (
                        f"Te quedan {_fmt_mxn(budget_remaining)} {currency} para el resto de la semana "
                        f"(~{_fmt_mxn(daily_safe_spend)} {currency}/día hasta el domingo)."
                    ),
                    "category": "Presupuesto",
                    "metric": f"{_fmt_mxn(daily_safe_spend)}/día",
                }
            )
        else:
            alerts.append(
                {
                    "id": "week-budget-healthy",
                    "severity": "success",
                    "title": "Presupuesto semanal bajo control",
                    "message": (
                        f"Te quedan {_fmt_mxn(budget_remaining)} {currency} para el resto de la semana "
                        f"(~{_fmt_mxn(daily_safe_spend)} {currency}/día hasta el domingo)."
                    ),
                    "category": "Presupuesto",
                    "metric": f"{_fmt_mxn(daily_safe_spend)}/día",
                }
            )

    # --- Regla B: Alertas por límite semanal de cada categoría ---
    overspent_cats = 0
    near_limit_cats = 0
    for cat in by_category:
        limit = float(cat["weekly_limit"] or 0.0)
        spent = float(cat["spent"] or 0.0)
        pct = float(cat["pct"] or 0.0)
        name = cat["category"]
        if limit <= 0 or spent <= 0:
            continue
        if pct >= 100.0:
            overspent_cats += 1
            excess = spent - limit
            alerts.append(
                {
                    "id": f"cat-over-{name.lower()}",
                    "severity": "danger",
                    "title": f"Límite semanal excedido en {name}",
                    "message": (
                        f"Superaste tu presupuesto semanal de {name} en {_fmt_mxn(excess)} {currency} "
                        f"({_fmt_mxn(spent)} de {_fmt_mxn(limit)} {currency})."
                    ),
                    "category": name,
                    "metric": f"{pct:.0f}%",
                }
            )
        elif pct >= 70.0:
            near_limit_cats += 1
            alerts.append(
                {
                    "id": f"cat-near-{name.lower()}",
                    "severity": "warning",
                    "title": f"Atención en {name}",
                    "message": (
                        f"Has gastado el {pct:.0f}% de tu presupuesto semanal de {name} "
                        f"({_fmt_mxn(spent)} de {_fmt_mxn(limit)} {currency})."
                    ),
                    "category": name,
                    "metric": f"{pct:.0f}%",
                }
            )

    score -= min(24, overspent_cats * 12)
    score -= min(10, near_limit_cats * 5)

    # --- Regla C: Proyección de ahorro semanal vs meta ---
    if projected_weekly_savings < 0:
        score -= 22
        alerts.append(
            {
                "id": "week-savings-negative",
                "severity": "danger",
                "title": "Riesgo de déficit semanal",
                "message": (
                    f"Al ritmo actual tus gastos superarían tu ingreso semanal por "
                    f"{_fmt_mxn(abs(projected_weekly_savings))} {currency}."
                ),
                "category": "Ahorro",
                "metric": f"-{_fmt_mxn(abs(projected_weekly_savings))}",
            }
        )
    elif weekly_savings_goal > 0:
        if projected_weekly_savings >= weekly_savings_goal:
            score += 5
            severity = "success"
            title = "Meta de ahorro semanal en camino"
        elif savings_goal_pct >= 60.0:
            severity = "info"
            title = "Proyección de ahorro semanal"
        else:
            score -= 8
            severity = "warning"
            title = "Ahorro semanal por debajo de tu meta"

        alerts.append(
            {
                "id": "week-savings-proj",
                "severity": severity,
                "title": title,
                "message": (
                    f"Vas en camino a ahorrar {_fmt_mxn(projected_weekly_savings)} {currency} esta semana "
                    f"({savings_goal_pct:.0f}% de tu meta de {_fmt_mxn(weekly_savings_goal)} {currency})."
                ),
                "category": "Ahorro",
                "metric": f"{savings_goal_pct:.0f}%",
            }
        )

    # --- Regla D: Comparativa de gasto hormiga semanal (<= $180 MXN) ---
    if hormiga_prev > 0 and hormiga_delta_pct > 5.0:
        score -= 8 if hormiga_delta_pct > 15.0 else 4
        alerts.append(
            {
                "id": "week-hormiga-up",
                "severity": "warning",
                "title": "Gasto hormiga semanal al alza",
                "message": (
                    f"Tu gasto hormiga subió {hormiga_delta_pct:.1f}% vs la semana pasada "
                    f"({_fmt_mxn(hormiga_current)} {currency} en {hormiga_count} compras menores a $180)."
                ),
                "category": "Gasto hormiga",
                "metric": f"+{hormiga_delta_pct:.0f}%",
            }
        )
    elif hormiga_prev > 0 and hormiga_delta_pct < -5.0:
        alerts.append(
            {
                "id": "week-hormiga-down",
                "severity": "success",
                "title": "Buen control del gasto hormiga",
                "message": (
                    f"Redujiste tu gasto hormiga semanal {abs(hormiga_delta_pct):.1f}% respecto a la semana pasada "
                    f"({_fmt_mxn(hormiga_current)} {currency} en {hormiga_count} compras)."
                ),
                "category": "Gasto hormiga",
                "metric": f"{hormiga_delta_pct:.0f}%",
            }
        )
    elif hormiga_current > 0:
        alerts.append(
            {
                "id": "week-hormiga-info",
                "severity": "info",
                "title": "Gasto hormiga esta semana",
                "message": (
                    f"Llevas {_fmt_mxn(hormiga_current)} {currency} en {hormiga_count} compras menores a $180 esta semana."
                ),
                "category": "Gasto hormiga",
                "metric": _fmt_mxn(hormiga_current),
            }
        )

    # --- Regla E: Consejo práctico cuando la semana está limpia o faltan alertas ---
    if week_expense == 0:
        alerts.append(
            {
                "id": "week-zero-tip",
                "severity": "info",
                "title": "Aparta tu ahorro primero",
                "message": (
                    f"Al iniciar semana sin gastos es el mejor momento para separar tu meta de "
                    f"{_fmt_mxn(weekly_savings_goal)} {currency} y dejar {_fmt_mxn(weekly_budget_limit)} {currency} para tus gastos."
                ),
                "category": "Hábito",
                "metric": f"{days_remaining}d rest.",
            }
        )

    if len(alerts) < 3:
        fallback_tips = [
            {
                "id": "tip-daily-cap",
                "severity": "info",
                "title": "Tope diario recomendado",
                "message": (
                    f"Mantener tus gastos cerca de {_fmt_mxn(daily_safe_spend)} {currency}/día "
                    "te permitirá cerrar el domingo dentro de tu presupuesto semanal."
                ),
                "category": "Control",
                "metric": f"{_fmt_mxn(daily_safe_spend)}/día",
            },
            {
                "id": "tip-log-instant",
                "severity": "info",
                "title": "Registra cada movimiento al instante",
                "message": (
                    "Capturar tus compras pequeñas el mismo día mantiene preciso tu cálculo de gasto hormiga semanal."
                ),
                "category": "Hábito",
                "metric": "Lun–Dom",
            },
        ]
        existing_ids = {a["id"] for a in alerts}
        for tip in fallback_tips:
            if len(alerts) >= 3:
                break
            if tip["id"] not in existing_ids:
                alerts.append(tip)

    alerts.sort(key=lambda a: _SEVERITY_ORDER.get(a["severity"], 9))

    health_score = max(0, min(100, int(round(score))))
    if health_score >= 75:
        status_label = "Saludable"
    elif health_score >= 50:
        status_label = "Atención"
    else:
        status_label = "En riesgo"

    return {
        "health_score": health_score,
        "status_label": status_label,
        "alerts": alerts,
    }


def analyze_finances(db_module, reference_date: datetime.date | None = None) -> dict:
    """Analiza finanzas semanales (Lunes a Domingo) en MXN con asesor inteligente."""
    today = reference_date or today_local()

    # Semana ISO actual (Lunes = 0 ... Domingo = 6)
    week_start_dt = today - datetime.timedelta(days=today.weekday())
    week_end_dt = week_start_dt + datetime.timedelta(days=6)
    prev_week_start_dt = week_start_dt - datetime.timedelta(days=7)
    prev_week_end_dt = week_start_dt - datetime.timedelta(days=1)

    days_elapsed = today.weekday() + 1  # 1..7
    days_remaining = 7 - today.weekday()  # 7..1 (incluyendo hoy)
    week_range_label = (
        f"Lun {week_start_dt.day} {_SPANISH_MONTH_SHORT[week_start_dt.month - 1]} – "
        f"Dom {week_end_dt.day} {_SPANISH_MONTH_SHORT[week_end_dt.month - 1]}"
    )

    profile: dict = {}
    if hasattr(db_module, "get_profile"):
        try:
            profile = db_module.get_profile() or {}
        except Exception:
            profile = {}

    txs: list[dict] = []
    if hasattr(db_module, "list_transactions"):
        try:
            txs = db_module.list_transactions() or []
        except Exception:
            txs = []

    budgets: list[dict] = []
    if hasattr(db_module, "list_budgets"):
        try:
            budgets = db_module.list_budgets() or []
        except Exception:
            budgets = []

    currency = str(profile.get("currency") or "MXN").strip() or "MXN"

    raw_weekly_budget = profile.get("weekly_budget_limit")
    if raw_weekly_budget is not None and float(raw_weekly_budget) > 0:
        weekly_budget_limit = float(raw_weekly_budget)
    elif profile.get("monthly_budget_limit") and float(profile["monthly_budget_limit"]) > 0:
        weekly_budget_limit = round(float(profile["monthly_budget_limit"]) / 4.0, 2)
    else:
        weekly_budget_limit = 1500.0

    raw_weekly_goal = profile.get("weekly_savings_goal")
    if raw_weekly_goal is not None and float(raw_weekly_goal) > 0:
        weekly_savings_goal = float(raw_weekly_goal)
    elif profile.get("monthly_savings_goal") and float(profile["monthly_savings_goal"]) > 0:
        weekly_savings_goal = round(float(profile["monthly_savings_goal"]) / 4.0, 2)
    else:
        weekly_savings_goal = 500.0

    raw_weekly_salary = profile.get("weekly_salary")
    if raw_weekly_salary is not None and float(raw_weekly_salary) > 0:
        weekly_salary = float(raw_weekly_salary)
    else:
        weekly_salary = 2500.0

    all_income = 0.0
    all_expense = 0.0
    week_income = 0.0
    week_expense = 0.0
    prev_week_expense = 0.0

    hormiga_current = 0.0
    hormiga_prev = 0.0
    hormiga_count = 0

    cat_spent_week: dict[str, float] = {}

    for tx in txs:
        tx_type = str(tx.get("type") or "").strip().lower()
        amt = float(tx.get("amount") or 0.0)
        cat = str(tx.get("category") or "Otros").strip() or "Otros"
        d = _parse_tx_date(tx.get("tx_date") or "")

        if tx_type == "ingreso":
            all_income += amt
            if d is not None and week_start_dt <= d <= week_end_dt:
                week_income += amt
        elif tx_type == "gasto":
            all_expense += amt
            if d is not None and week_start_dt <= d <= week_end_dt:
                week_expense += amt
                cat_spent_week[cat] = cat_spent_week.get(cat, 0.0) + amt
                if amt <= _HORMIGA_MAX_AMOUNT and cat in _HORMIGA_CATEGORIES:
                    hormiga_current += amt
                    hormiga_count += 1
            elif d is not None and prev_week_start_dt <= d <= prev_week_end_dt:
                prev_week_expense += amt
                if amt <= _HORMIGA_MAX_AMOUNT and cat in _HORMIGA_CATEGORIES:
                    hormiga_prev += amt

    week_income = round(week_income, 2)
    week_expense = round(week_expense, 2)
    prev_week_expense = round(prev_week_expense, 2)
    balance = round(all_income - all_expense, 2)
    expense_delta_pct = _pct_delta(week_expense, prev_week_expense)

    budget_remaining = round(weekly_budget_limit - week_expense, 2)
    budget_used_pct = (
        round((week_expense / weekly_budget_limit) * 100.0, 1)
        if weekly_budget_limit > 0
        else 0.0
    )
    daily_safe_spend = round(max(0.0, budget_remaining) / max(1, days_remaining), 2)

    effective_weekly_income = max(week_income, weekly_salary)
    net_weekly_savings = round(effective_weekly_income - week_expense, 2)
    if week_expense > 0 and days_elapsed < 7:
        projected_week_spend = (week_expense / float(days_elapsed)) * 7.0
        projected_weekly_savings = round(effective_weekly_income - projected_week_spend, 2)
    else:
        projected_weekly_savings = net_weekly_savings

    savings_goal_pct = (
        round((max(0.0, projected_weekly_savings) / weekly_savings_goal) * 100.0, 1)
        if weekly_savings_goal > 0
        else 0.0
    )

    hormiga_current = round(hormiga_current, 2)
    hormiga_prev = round(hormiga_prev, 2)
    hormiga_delta_pct = _pct_delta(hormiga_current, hormiga_prev)

    # Mezclar budgets configurados + cualquier categoría adicional con gasto esta semana
    by_category: list[dict] = []
    seen_cats: set[str] = set()
    for b in budgets:
        cat_name = str(b.get("category") or "").strip()
        if not cat_name:
            continue
        seen_cats.add(cat_name)
        raw_lim = b.get("weekly_limit")
        if raw_lim is not None and float(raw_lim) > 0:
            w_limit = float(raw_lim)
        elif b.get("monthly_limit") and float(b["monthly_limit"]) > 0:
            w_limit = round(float(b["monthly_limit"]) / 4.0, 2)
        else:
            w_limit = 0.0
        spent = round(cat_spent_week.get(cat_name, 0.0), 2)
        pct = round((spent / w_limit) * 100.0, 1) if w_limit > 0 else 0.0
        by_category.append(
            {
                "id": b.get("id"),
                "category": cat_name,
                "spent": spent,
                "weekly_limit": round(w_limit, 2),
                "pct": pct,
                "color": str(b.get("color") or _DEFAULT_CATEGORY_COLORS.get(cat_name, "#10b981")),
            }
        )

    for cat_name, spent_val in cat_spent_week.items():
        if cat_name in seen_cats:
            continue
        by_category.append(
            {
                "id": None,
                "category": cat_name,
                "spent": round(spent_val, 2),
                "weekly_limit": 0.0,
                "pct": 0.0,
                "color": _DEFAULT_CATEGORY_COLORS.get(cat_name, "#10b981"),
            }
        )

    by_category.sort(key=lambda c: (-c["spent"], c["category"]))

    flow = {
        "weekly": _build_weekly_flow(txs, week_start_dt),
        "monthly": _build_monthly_flow(txs, today),
    }

    advisor = _build_weekly_advisor_report(
        currency=currency,
        days_remaining=days_remaining,
        weekly_budget_limit=weekly_budget_limit,
        weekly_savings_goal=weekly_savings_goal,
        week_expense=week_expense,
        budget_remaining=budget_remaining,
        budget_used_pct=budget_used_pct,
        daily_safe_spend=daily_safe_spend,
        projected_weekly_savings=projected_weekly_savings,
        savings_goal_pct=savings_goal_pct,
        hormiga_current=hormiga_current,
        hormiga_prev=hormiga_prev,
        hormiga_delta_pct=hormiga_delta_pct,
        hormiga_count=hormiga_count,
        by_category=by_category,
    )

    return {
        "currency": currency,
        "week_start": week_start_dt.isoformat(),
        "week_end": week_end_dt.isoformat(),
        "week_range_label": week_range_label,
        "days_elapsed": days_elapsed,
        "days_remaining": days_remaining,
        "weekly_salary": round(weekly_salary, 2),
        "weekly_budget_limit": round(weekly_budget_limit, 2),
        "weekly_savings_goal": round(weekly_savings_goal, 2),
        "week_income": week_income,
        "week_expense": week_expense,
        "prev_week_expense": prev_week_expense,
        "expense_delta_pct": expense_delta_pct,
        "balance": balance,
        "budget_remaining": budget_remaining,
        "budget_used_pct": budget_used_pct,
        "daily_safe_spend": daily_safe_spend,
        "net_weekly_savings": net_weekly_savings,
        "projected_weekly_savings": projected_weekly_savings,
        "savings_goal_pct": savings_goal_pct,
        "hormiga_current": hormiga_current,
        "hormiga_prev": hormiga_prev,
        "hormiga_delta_pct": hormiga_delta_pct,
        "hormiga_count": hormiga_count,
        "flow": flow,
        "by_category": by_category,
        "advisor": advisor,
    }
