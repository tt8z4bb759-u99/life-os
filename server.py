#!/usr/bin/env python3
"""Local HTTP server for Personal Life OS (Python 3.13 standard library only)."""

from __future__ import annotations

import mimetypes
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

APP_ROOT = Path(__file__).resolve().parent
STATIC_DIR = APP_ROOT / "static"

if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from backend import auth, db
from backend.api import handle_api_request
from backend.db_compat import get_db_engine
from backend.tz import get_timezone_name

mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("application/javascript; charset=utf-8", ".mjs")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("application/manifest+json; charset=utf-8", ".webmanifest")
mimetypes.add_type("application/json; charset=utf-8", ".json")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("image/png", ".png")


def _load_env_safely() -> None:
    try:
        from backend.integrations import load_dotenv

        load_dotenv(str(APP_ROOT / ".env"))
        return
    except Exception:
        pass
    try:
        from backend.integrations.financial_advisor import load_dotenv

        load_dotenv(str(APP_ROOT / ".env"))
        return
    except Exception:
        pass
    try:
        from backend.integrations.notifications import load_dotenv

        load_dotenv(str(APP_ROOT / ".env"))
    except Exception as exc:
        print(f"[Life OS] Aviso al cargar .env: {exc}", file=sys.stderr)


def _bootstrap_integrations() -> None:
    _load_env_safely()
    db.init_db()

    try:
        from backend.integrations.notifications import start_notification_scheduler

        start_notification_scheduler(db)
    except Exception as exc:
        print(f"[Life OS] Aviso al iniciar programador de notificaciones: {exc}", file=sys.stderr)


class LifeOSHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        sys.stdout.write(f"[Life OS] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()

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

    def _dispatch_api(self, method: str) -> None:
        raw_body = self._read_body() if method in ("POST", "PATCH", "PUT") else b""
        headers_dict = {k: v for k, v in self.headers.items()}
        status, resp_headers, body = handle_api_request(
            method=method,
            raw_path=self.path,
            raw_body=raw_body,
            request_headers=headers_dict,
        )
        self.send_response(status)
        for k, v in resp_headers.items():
            self.send_header(k, v)
        self.end_headers()
        if method != "HEAD":
            self.wfile.write(body)

    def _serve_static(self, head_only: bool = False) -> None:
        parsed = urlparse(self.path)
        rel_path = parsed.path.lstrip("/")
        if not rel_path:
            rel_path = "index.html"

        static_root = STATIC_DIR.resolve()
        candidate = (static_root / rel_path).resolve()

        if not str(candidate).startswith(str(static_root)):
            self.send_error(403, "Forbidden")
            return

        if candidate.is_dir():
            candidate = candidate / "index.html"

        if not candidate.exists():
            if "." not in Path(rel_path).name:
                candidate = static_root / "index.html"
            if not candidate.exists():
                self.send_error(404, "Archivo no encontrado")
                return

        content = candidate.read_bytes()
        mime_type, _ = mimetypes.guess_type(str(candidate))
        if not mime_type:
            mime_type = "application/octet-stream"
        elif mime_type.startswith("text/") and "charset" not in mime_type:
            mime_type = f"{mime_type}; charset=utf-8"

        self.send_response(200)
        self.send_header("Content-Type", mime_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if not head_only:
            self.wfile.write(content)

    def do_OPTIONS(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("OPTIONS")
        else:
            self.send_response(204)
            self.send_header("Content-Length", "0")
            self.end_headers()

    def do_HEAD(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("HEAD")
        else:
            self._serve_static(head_only=True)

    def do_GET(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("GET")
        else:
            self._serve_static(head_only=False)

    def do_POST(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("POST")
        else:
            self.send_error(405, "Method Not Allowed")

    def do_PATCH(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("PATCH")
        else:
            self.send_error(405, "Method Not Allowed")

    def do_PUT(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("PUT")
        else:
            self.send_error(405, "Method Not Allowed")

    def do_DELETE(self) -> None:
        if self.path.startswith("/api/"):
            self._dispatch_api("DELETE")
        else:
            self.send_error(405, "Method Not Allowed")


def _get_local_lan_ip() -> str:
    import socket

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"


def run_server() -> None:
    _bootstrap_integrations()
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8765"))

    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer((host, port), LifeOSHandler)
    lan_ip = _get_local_lan_ip()
    engine = get_db_engine()
    db_info = "PostgreSQL (DATABASE_URL)" if engine == "postgresql" else f"SQLite ({db.get_db_path()})"
    auth_info = "PIN/Password activo" if auth.is_auth_enabled() else "Sin bloqueo (local)"
    print(
        f"Life OS activo en http://{host}:{port} "
        f"(Local: http://127.0.0.1:{port} | Red Wi-Fi / iPhone: http://{lan_ip}:{port} | "
        f"DB: {db_info} | TZ: {get_timezone_name()} | Auth: {auth_info})"
    )
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDeteniendo Life OS...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
