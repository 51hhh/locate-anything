#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT_DIR="/home/nvidia/locate-anything"
LOG_DIR="${PROJECT_DIR}/logs"
PID_FILE="${LOG_DIR}/api_server.pid"
LOG_FILE="${LOG_DIR}/api_server.log"

mkdir -p "${LOG_DIR}"

is_api_process() {
  local pid="$1"
  local cmd
  cmd="$(ps -p "${pid}" -o args= 2>/dev/null || true)"
  [[ "${cmd}" == *"server/api_server.py"* ]]
}

if [[ -f "${PID_FILE}" ]]; then
  OLD_PID="$(cat "${PID_FILE}")"
  if [[ -n "${OLD_PID}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
    if is_api_process "${OLD_PID}"; then
      echo "api already running: pid=${OLD_PID}"
      exit 0
    fi
    echo "stale pid file points to another process: pid=${OLD_PID}"
  fi
  rm -f "${PID_FILE}"
fi

if ss -ltnp 2>/dev/null | grep -q ":${API_PORT:-8080}"; then
  echo "port ${API_PORT:-8080} is already listening"
  ss -ltnp 2>/dev/null | grep ":${API_PORT:-8080}" || true
  exit 1
fi

cd "${PROJECT_DIR}"
nohup env \
  PYTHONUNBUFFERED="${PYTHONUNBUFFERED:-1}" \
  PYTHONPATH="${PROJECT_DIR}/server:${PROJECT_DIR}:${ROOT_DIR}:${PYTHONPATH:-}" \
  HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}" \
  TOKENIZERS_PARALLELISM="${TOKENIZERS_PARALLELISM:-false}" \
  MODEL_PATH="${MODEL_PATH:-${ROOT_DIR}/model/LocateAnything-3B}" \
  API_HOST="${API_HOST:-0.0.0.0}" \
  API_PORT="${API_PORT:-8080}" \
  MAX_QUEUE_SIZE="${MAX_QUEUE_SIZE:-4}" \
  MAX_DECODE_PIXELS="${MAX_DECODE_PIXELS:-100000000}" \
  MAX_INFERENCE_PIXELS="${MAX_INFERENCE_PIXELS:-2500000}" \
  MAX_INFERENCE_SIDE="${MAX_INFERENCE_SIDE:-2048}" \
  LOG_LEVEL="${LOG_LEVEL:-INFO}" \
  python3 server/api_server.py > "${LOG_FILE}" 2>&1 &

PID="$!"
echo "${PID}" > "${PID_FILE}"
sleep 1
if ! kill -0 "${PID}" 2>/dev/null; then
  rm -f "${PID_FILE}"
  echo "api failed to start; recent log:"
  tail -n 80 "${LOG_FILE}" 2>/dev/null || true
  exit 1
fi
echo "started api pid=${PID}"
echo "log=${LOG_FILE}"
