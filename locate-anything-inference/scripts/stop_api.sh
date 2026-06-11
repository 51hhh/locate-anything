#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_FILE="${PROJECT_DIR}/logs/api_server.pid"

is_api_process() {
  local pid="$1"
  local cmd
  cmd="$(ps -p "${pid}" -o args= 2>/dev/null || true)"
  [[ "${cmd}" == *"server/api_server.py"* ]]
}

if [[ -f "${PID_FILE}" ]]; then
  PID="$(cat "${PID_FILE}")"
  if [[ -n "${PID}" ]] && kill -0 "${PID}" 2>/dev/null; then
    if ! is_api_process "${PID}"; then
      echo "pid file points to another process, not stopping: ${PID}"
      rm -f "${PID_FILE}"
      exit 1
    fi
    kill "${PID}"
    sleep 1
    if kill -0 "${PID}" 2>/dev/null; then
      kill -9 "${PID}"
    fi
    echo "stopped api pid=${PID}"
  else
    echo "pid file exists but process is not running: ${PID}"
  fi
  rm -f "${PID_FILE}"
else
  echo "no pid file"
fi
