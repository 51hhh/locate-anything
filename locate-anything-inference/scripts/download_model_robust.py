#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Robust resumable download for LocateAnything-3B via hf-mirror."""
import os
import sys
import time
import traceback
from pathlib import Path

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("HF_HUB_ENABLE_HF_TRANSFER", "0")

from huggingface_hub import snapshot_download


def repo_id_from_env() -> str:
    if os.environ.get("MODEL_ID"):
        return os.environ["MODEL_ID"]
    legacy = os.environ.get("MODEL_PATH")
    if legacy and not Path(legacy).is_absolute():
        return legacy
    return "nvidia/LocateAnything-3B"


MODEL = repo_id_from_env()
HF_HOME = os.environ.get("HF_HOME", str(Path.home() / ".cache" / "huggingface"))
MAX_WORKERS = int(os.environ.get("HF_MAX_WORKERS", "2"))

print(f"[robust-dl] model={MODEL}", flush=True)
print(f"[robust-dl] HF_ENDPOINT={os.environ.get('HF_ENDPOINT')}", flush=True)
print(f"[robust-dl] HF_HOME={HF_HOME}", flush=True)
print(f"[robust-dl] max_workers={MAX_WORKERS}", flush=True)

start = time.time()
try:
    path = snapshot_download(
        repo_id=MODEL,
        repo_type="model",
        local_dir=None,
        resume_download=True,
        max_workers=MAX_WORKERS,
    )
    print(f"[robust-dl] snapshot={path}", flush=True)
    print(f"[robust-dl] elapsed={time.time() - start:.1f}s", flush=True)
except Exception:
    print("[robust-dl][ERROR] snapshot_download failed", flush=True)
    traceback.print_exc()
    sys.exit(1)
