#!/usr/bin/env bash
# download_model.sh - Fetch nvidia/LocateAnything-3B from the HF mirror.
#
# Run ON the AGX. Downloads into the HF cache (default ~/.cache/huggingface,
# override with HF_HOME=/path/to/big/disk to use external storage).
# Designed to run in the background; progress goes to stdout.
set -uo pipefail

export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"
MODEL="${MODEL_ID:-nvidia/LocateAnything-3B}"

echo "[dl] HF_ENDPOINT=$HF_ENDPOINT"
echo "[dl] HF_HOME=${HF_HOME:-$HOME/.cache/huggingface}"
echo "[dl] model_id=$MODEL"
df -h / | tail -1

# Prefer the modern 'hf' CLI; fall back to huggingface-cli, then python.
if command -v hf >/dev/null 2>&1; then
  hf download "$MODEL" --quiet=false
elif command -v huggingface-cli >/dev/null 2>&1; then
  huggingface-cli download "$MODEL"
else
  python3 - <<PYEOF
import os
from huggingface_hub import snapshot_download
p = snapshot_download(os.environ.get("MODEL_ID", "nvidia/LocateAnything-3B"))
print("[dl] snapshot at:", p)
PYEOF
fi

RC=$?
echo "[dl] done rc=$RC"
df -h / | tail -1
exit $RC
