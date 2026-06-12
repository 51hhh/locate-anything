#!/usr/bin/env bash
set -euo pipefail

SERVER="${SERVER:-http://192.168.31.223:8080}"
IMAGE="${1:-assets/examples/dense_object_detection.png}"
OUT="${2:-/tmp/locate-anything-smoke}"

PYTHONPATH=local-client python3 -m la_batch.cli smoke \
  --server "${SERVER}" \
  --image "${IMAGE}" \
  --out "${OUT}" \
  --task "${TASK:-OCR}" \
  --category "${CATEGORY:-text}" \
  --mode "${MODE:-hybrid}" \
  --max-new-tokens "${MAX_NEW_TOKENS:-4096}" \
  --min-marks "${MIN_MARKS:-1}"

PYTHONPATH=local-client python3 -m la_batch.cli validate-project \
  --project "${OUT}" \
  --format text
