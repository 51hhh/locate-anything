#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_FILE="${PROJECT_DIR}/logs/api_server.pid"
PORT="${API_PORT:-8080}"

is_api_process() {
  local pid="$1"
  local cmd
  cmd="$(ps -p "${pid}" -o args= 2>/dev/null || true)"
  [[ "${cmd}" == *"server/api_server.py"* ]]
}

if [[ -f "${PID_FILE}" ]]; then
  PID="$(cat "${PID_FILE}")"
  if [[ -n "${PID}" ]] && kill -0 "${PID}" 2>/dev/null; then
    if is_api_process "${PID}"; then
      ps -p "${PID}" -o pid,etime,%cpu,%mem,rss,cmd
    else
      echo "pid file points to another process: ${PID}"
      ps -p "${PID}" -o pid,etime,%cpu,%mem,rss,cmd || true
    fi
  else
    echo "pid file exists but process is not running: ${PID}"
  fi
else
  echo "no pid file"
fi

ss -ltnp 2>/dev/null | grep ":${PORT}" || true
