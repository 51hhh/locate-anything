#!/usr/bin/env bash
# setup_agx.sh - Prepare Jetson AGX Orin to run LocateAnything-3B.
#
# Run ON the AGX (synced via rsync). Steps:
#   0. show disk before
#   1. clean safe caches (pip/apt/Trash)  -- does NOT touch user project dirs
#   2. uninstall the wrong generic torch (cu130) + its cu13 nvidia libs
#   3. install Jetson CUDA-12.6 torch/torchvision from jetson-ai-lab.io
#   4. install remaining Python deps (requirements-edge.txt)
#   5. verify torch.cuda.is_available()
#
# Safe to re-run. Pass --no-clean to skip cache cleanup.
set -uo pipefail

JETSON_INDEX="https://pypi.jetson-ai-lab.io/jp6/cu126/+simple/"
TORCH_VER="2.8.0"
TV_VER="0.23.0"
PIP_MIRROR="https://pypi.tuna.tsinghua.edu.cn/simple"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

DO_CLEAN=1
[[ "${1:-}" == "--no-clean" ]] && DO_CLEAN=0

echo "==================== 0. DISK BEFORE ===================="
df -h / | tail -1

if [[ "$DO_CLEAN" == "1" ]]; then
  echo "==================== 1. CLEAN CACHES ===================="
  echo "[clean] pip cache ($(du -sh ~/.cache/pip 2>/dev/null | cut -f1))"
  rm -rf ~/.cache/pip 2>/dev/null
  echo "[clean] Trash ($(du -sh ~/.local/share/Trash 2>/dev/null | cut -f1))"
  rm -rf ~/.local/share/Trash/* 2>/dev/null
  echo "[clean] apt archives (uses passwordless sudo if available)"
  sudo -n apt-get clean 2>/dev/null && echo "[clean] apt clean ok" || echo "[clean] apt clean skipped"
  df -h / | tail -1
fi

echo "==================== 2. UNINSTALL GENERIC TORCH ===================="
python3 -c "import torch; print('current torch:', torch.__version__)" 2>/dev/null
pip3 uninstall -y torch torchvision 2>/dev/null
# generic torch pulls cu13 nvidia-* wheels + a huge triton; remove to reclaim space
pip3 uninstall -y triton 2>/dev/null
pip3 list 2>/dev/null | grep -iE "^nvidia-cu13|^nvidia-cuda|^nvidia-cublas|^nvidia-cudnn|^nvidia-cufft|^nvidia-cusparse|^nvidia-cusolver|^nvidia-nccl|^nvidia-nvjit|^nvidia-curand|^nvidia-nvtx" \
  | awk '{print $1}' | xargs -r pip3 uninstall -y 2>/dev/null
# stray cu13 dir if any remains
rm -rf ~/.local/lib/python3.10/site-packages/nvidia/cu13 2>/dev/null
df -h / | tail -1

echo "==================== 3. INSTALL JETSON TORCH (cu126) ===================="
pip3 install --no-cache-dir --index-url "$JETSON_INDEX" \
  "torch==${TORCH_VER}" "torchvision==${TV_VER}"
RC=$?
if [[ $RC -ne 0 ]]; then
  echo "[ERROR] jetson torch install failed (rc=$RC)"; exit $RC
fi

echo "==================== 4. INSTALL PYTHON DEPS ===================="
pip3 install --no-cache-dir -i "$PIP_MIRROR" -r "$PROJECT_DIR/requirements-edge.txt"

echo "==================== 5. VERIFY TORCH/CUDA ===================="
python3 - <<'PYEOF'
import torch
print("torch:", torch.__version__)
print("cuda_available:", torch.cuda.is_available())
if torch.cuda.is_available():
    print("device:", torch.cuda.get_device_name(0))
    print("capability:", torch.cuda.get_device_capability(0))
    print("bf16_supported:", torch.cuda.is_bf16_supported())
else:
    print("[ERROR] CUDA still unavailable - check driver/wheel match")
PYEOF

echo "==================== DISK AFTER ===================="
df -h / | tail -1
echo "[done] setup_agx.sh complete"
