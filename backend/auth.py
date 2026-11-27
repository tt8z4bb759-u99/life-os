"""Autenticación ligera con PIN/Contraseña (APP_PASSWORD) y sesión persistente HMAC."""

from __future__ import annotations

import hashlib
import hmac
import os
import time
from http.cookies import SimpleCookie

SESSION_COOKIE_NAME = "lifeos_session"
SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 90  # 90 días (sin pedir PIN cada vez en iPhone)


def get_app_password() -> str:
    return os.environ.get("APP_PASSWORD", "").strip()


def is_auth_enabled() -> bool:
    return bool(get_app_password())


def _signing_key() -> bytes:
    secret = os.environ.get("APP_SECRET_KEY", "").strip()
    pwd = get_app_password()
    material = f"lifeos-v1:{secret}:{pwd}".encode("utf-8")
    return hashlib.sha256(material).digest()


def _password_fingerprint() -> str:
    return hashlib.sha256(get_app_password().encode("utf-8")).hexdigest()[:16]


def create_session_token() -> str:
    """Genera un token HMAC sin estado válido por 90 días (sobrevive reinicios en Railway/Render)."""
    issued_at = str(int(time.time()))
    fp = _password_fingerprint()
    payload = f"{issued_at}.{fp}"
    sig = hmac.new(_signing_key(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def verify_session_token(token: str | None) -> bool:
    if not is_auth_enabled():
        return True
    raw = (token or "").strip()
    if not raw:
        return False
    parts = raw.split(".")
    if len(parts) != 3:
        return False
    issued_str, fp, sig = parts
    try:
        issued_at = int(issued_str)
    except ValueError:
        return False
    if int(time.time()) - issued_at > SESSION_MAX_AGE_SECONDS:
        return False
    if not hmac.compare_digest(fp, _password_fingerprint()):
        return False
    expected_sig = hmac.new(
        _signing_key(),
        f"{issued_str}.{fp}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(sig, expected_sig)


def verify_password(candidate: str | None) -> bool:
    configured = get_app_password()
    if not configured:
        return True
    provided = (candidate or "").strip()
    if not provided:
        return False
    return hmac.compare_digest(provided, configured)


def extract_token_from_headers(request_headers: dict[str, str] | None) -> str:
    if not request_headers:
        return ""
    lower_headers = {k.lower(): v for k, v in request_headers.items()}

    # 1) Authorization: Bearer <token>
    auth_hdr = str(lower_headers.get("authorization", "") or "").strip()
    if auth_hdr.lower().startswith("bearer "):
        tok = auth_hdr[7:].strip()
        if tok:
            return tok

    # 2) X-LifeOS-Token header
    x_tok = str(lower_headers.get("x-lifeos-token", "") or "").strip()
    if x_tok:
        return x_tok

    # 3) Cookie: lifeos_session=<token>
    cookie_hdr = str(lower_headers.get("cookie", "") or "").strip()
    if cookie_hdr:
        cookie = SimpleCookie()
        try:
            cookie.load(cookie_hdr)
            morsel = cookie.get(SESSION_COOKIE_NAME)
            if morsel and morsel.value:
                return morsel.value.strip()
        except Exception:
            pass

    return ""


def is_request_authenticated(request_headers: dict[str, str] | None) -> bool:
    if not is_auth_enabled():
        return True
    return verify_session_token(extract_token_from_headers(request_headers))


def build_session_cookie_header(token: str, request_headers: dict[str, str] | None = None) -> str:
    lower = {k.lower(): v for k, v in (request_headers or {}).items()}
    is_https = lower.get("x-forwarded-proto", "").lower() == "https"
    parts = [
        f"{SESSION_COOKIE_NAME}={token}",
        "Path=/",
        f"Max-Age={SESSION_MAX_AGE_SECONDS}",
        "HttpOnly",
        "SameSite=Lax",
    ]
    if is_https:
        parts.append("Secure")
    return "; ".join(parts)


def build_clear_cookie_header() -> str:
    return f"{SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax"
