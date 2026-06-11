#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}/.."

PYTHONPATH=local-client python3 -m py_compile \
  local-client/la_batch/api.py \
  local-client/la_batch/cli.py \
  local-client/la_batch/exporters.py \
  local-client/la_batch/manifest.py \
  local-client/la_batch/state.py

PYTHONPATH=local-client python3 -m unittest discover -s local-client/tests -p 'test_*.py'
