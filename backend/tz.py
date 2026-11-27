"""Utilidades de zona horaria para Life OS (por defecto America/Mexico_City)."""

from __future__ import annotations

import datetime
import os
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DEFAULT_TIMEZONE = "America/Mexico_City"


def get_timezone_name() -> str:
    return (
        os.environ.get("APP_TIMEZONE", "").strip()
        or os.environ.get("TZ", "").strip()
        or DEFAULT_TIMEZONE
    )


def get_timezone() -> datetime.tzinfo:
    tz_name = get_timezone_name()
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        # Respaldo seguro UTC-6 (hora estándar del centro de México)
        return datetime.timezone(datetime.timedelta(hours=-6), name=tz_name)


def now_local() -> datetime.datetime:
    """Devuelve datetime naive en la hora local de México (America/Mexico_City)."""
    return datetime.datetime.now(get_timezone()).replace(tzinfo=None)


def today_local() -> datetime.date:
    """Devuelve la fecha actual en la zona horaria de México (America/Mexico_City)."""
    return now_local().date()
