#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${PORT:-8765}"
HOST="${HOST:-0.0.0.0}"
URL="http://127.0.0.1:${PORT}"

echo "Iniciando Life OS en ${HOST}:${PORT} (Local: ${URL}) ..."

# Abrir navegador en macOS después de 1 segundo (sin bloquear si no hay entorno gráfico)
if command -v open >/dev/null 2>&1; then
  (sleep 1 && open "${URL}" >/dev/null 2>&1 || true) &
fi

exec python3 "${SCRIPT_DIR}/server.py"
