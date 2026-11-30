"""Vercel Python Serverless Function entrypoint for Personal Life OS."""

from __future__ import annotations

import os
import sys
import threading
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse

APP_ROOT = Path(__file__).resolve().parent.parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from backend import db
from backend.api import handle_api_request

_INIT_LOCK = threading.Lock()
_DB_READY = False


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
        _ensure_initialized()
        raw_body = self._read_body() if method in ("POST", "PATCH", "PUT") else b""
        headers_dict = {k: v for k, v in self.headers.items()}
        target_path = _reconstruct_api_path(self.path)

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
