"""Vercel Python Serverless Function entrypoint for Personal Life OS."""

from __future__ import annotations

import mimetypes
import sys
import threading
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlencode, urlparse

APP_ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = (APP_ROOT / "static").resolve()
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from backend import db
from backend.api import handle_api_request

_INIT_LOCK = threading.Lock()
_DB_READY = False

_EXPLICIT_MIMES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}


def _ensure_initialized() -> None:
    global _DB_READY
    if _DB_READY:
        return
    with _INIT_LOCK:
        if _DB_READY:
            return
        db.init_db()
        _DB_READY = True


def _reconstruct_api_path(raw_path: str) -> str:
    """Reconstruye `/api/<subruta>?...` cuando Vercel reescribe `/api/(.*)` -> `/api/index?__path=$1`."""
    parsed = urlparse(raw_path)
    pairs = parse_qsl(parsed.query, keep_blank_values=True)

    rewritten_subpath = None
    remaining: list[tuple[str, str]] = []
    for k, v in pairs:
        if k == "__path" and rewritten_subpath is None:
            rewritten_subpath = v
        else:
            remaining.append((k, v))

    if rewritten_subpath is not None:
        clean_sub = rewritten_subpath.lstrip("/")
        target_path = f"/api/{clean_sub}" if clean_sub else "/api"
    else:
        target_path = parsed.path or "/api"

    if remaining:
        return f"{target_path}?{urlencode(remaining)}"
    return target_path


def _serve_static(url_path: str) -> tuple[int, dict[str, str], bytes]:
    """Serve frontend files safely from STATIC_DIR for GET/HEAD fallback requests."""
    raw = unquote(urlparse(url_path or "/").path or "/")
    rel = "index.html" if raw in ("", "/", "/index.html") else raw.lstrip("/")

    try:
        candidate = (STATIC_DIR / rel).resolve()
        candidate.relative_to(STATIC_DIR)
    except (ValueError, OSError):
        return (
            404,
            {"Content-Type": "application/json; charset=utf-8"},
            b'{"error":"Archivo no encontrado"}',
        )

    if not candidate.is_file():
        return (
            404,
            {"Content-Type": "application/json; charset=utf-8"},
            b'{"error":"Archivo no encontrado"}',
        )

    ext = candidate.suffix.lower()
    mime = _EXPLICIT_MIMES.get(ext) or mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
    if mime.startswith("text/") and "charset=" not in mime:
        mime = f"{mime}; charset=utf-8"

    cache_control = "no-cache" if ext == ".html" else "public, max-age=300"
    return (
        200,
        {
            "Content-Type": mime,
            "Cache-Control": cache_control,
        },
        candidate.read_bytes(),
    )


class handler(BaseHTTPRequestHandler):
    def _read_body(self) -> bytes:
        length_header = self.headers.get("Content-Length")
        if not length_header:
            return b""
        try:
            length = int(length_header)
        except ValueError:
            return b""
        if length <= 0:
            return b""
        return self.rfile.read(length)

    def _dispatch(self, method: str) -> None:
        target_path = _reconstruct_api_path(self.path)
        parsed_path = urlparse(target_path).path or "/"

        if method in ("GET", "HEAD") and parsed_path != "/api" and not parsed_path.startswith("/api/"):
            status, resp_headers, body = _serve_static(target_path)
        else:
            _ensure_initialized()
            raw_body = self._read_body() if method in ("POST", "PATCH", "PUT") else b""
            headers_dict = {k: v for k, v in self.headers.items()}
            status, resp_headers, body = handle_api_request(
                method=method,
                raw_path=target_path,
                raw_body=raw_body,
                request_headers=headers_dict,
            )

        self.send_response(status)
        for k, v in resp_headers.items():
            self.send_header(k, v)
        self.end_headers()
        if method != "HEAD":
            self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._dispatch("OPTIONS")

    def do_HEAD(self) -> None:
        self._dispatch("HEAD")

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PATCH(self) -> None:
        self._dispatch("PATCH")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")
