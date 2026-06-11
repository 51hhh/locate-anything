#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fast/resumable LocateAnything model downloader for poor single-connection links.

It downloads small repo files with huggingface_hub, then downloads large
safetensors files with concurrent HTTP Range requests. The final model lives in:

  ~/locate-anything/model/LocateAnything-3B

Run on AGX:
  HF_ENDPOINT=https://hf-mirror.com python3 scripts/fast_download_model.py
"""
import concurrent.futures as futures
import os
import sys
import time
from pathlib import Path
from urllib.parse import quote

import requests
from huggingface_hub import snapshot_download


def repo_id_from_env():
    if os.environ.get("MODEL_ID"):
        return os.environ["MODEL_ID"]
    legacy = os.environ.get("MODEL_PATH")
    if legacy and not Path(legacy).is_absolute():
        return legacy
    return "nvidia/LocateAnything-3B"


REPO_ID = repo_id_from_env()
HF_ENDPOINT = os.environ.get("HF_ENDPOINT", "https://hf-mirror.com").rstrip("/")
OUT_DIR = Path(os.environ.get("LOCAL_MODEL_DIR", str(Path.home() / "locate-anything" / "model" / "LocateAnything-3B"))).expanduser()
WORKERS = int(os.environ.get("RANGE_WORKERS", "12"))
CHUNK_MB = int(os.environ.get("RANGE_CHUNK_MB", "32"))
CHUNK = CHUNK_MB * 1024 * 1024
FILES = [
    "model-00001-of-00002.safetensors",
    "model-00002-of-00002.safetensors",
]
UA = "Mozilla/5.0 LocateAnythingDownloader/1.0"


def log(msg):
    print(msg, flush=True)


def resolve_file(filename):
    repo = quote(REPO_ID, safe="/")
    name = quote(filename, safe="")
    url = f"{HF_ENDPOINT}/{repo}/resolve/main/{name}"
    with requests.get(url, headers={"User-Agent": UA}, allow_redirects=False, stream=True, timeout=30) as r:
        if r.status_code in (301, 302, 303, 307, 308):
            loc = r.headers["Location"]
            size = int(r.headers.get("x-linked-size") or 0)
            if not size:
                with requests.head(loc, headers={"User-Agent": UA}, allow_redirects=True, timeout=30) as h:
                    h.raise_for_status()
                    size = int(h.headers.get("content-length") or 0)
            return loc, size
        r.raise_for_status()
        size = int(r.headers.get("content-length") or 0)
        return r.url, size


def download_range(filename, part_idx, start, end, dest, part_dir):
    marker = part_dir / f"{filename}.part{part_idx:05d}.done"
    if marker.exists():
        return end - start + 1

    last_error = None
    for attempt in range(1, 8):
        try:
            url, _ = resolve_file(filename)
            headers = {"User-Agent": UA, "Range": f"bytes={start}-{end}"}
            with requests.get(url, headers=headers, stream=True, timeout=(20, 120)) as r:
                if r.status_code == 416:
                    marker.touch()
                    return 0
                if r.status_code not in (200, 206):
                    raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
                if r.status_code == 200 and start != 0:
                    raise RuntimeError("server ignored Range request")

                tmp = part_dir / f"{filename}.part{part_idx:05d}.tmp"
                got = 0
                with tmp.open("wb") as f:
                    for block in r.iter_content(chunk_size=1024 * 1024):
                        if block:
                            f.write(block)
                            got += len(block)
                expected = end - start + 1
                if got != expected:
                    raise RuntimeError(f"short read: got {got}, expected {expected}")

                fd = os.open(dest, os.O_RDWR)
                try:
                    with tmp.open("rb") as f:
                        offset = start
                        while True:
                            block = f.read(1024 * 1024)
                            if not block:
                                break
                            os.pwrite(fd, block, offset)
                            offset += len(block)
                finally:
                    os.close(fd)
                tmp.unlink(missing_ok=True)
                marker.touch()
                return got
        except Exception as e:
            last_error = e
            time.sleep(min(2 * attempt, 20))
    raise RuntimeError(f"failed {filename} part {part_idx} bytes {start}-{end}: {last_error}")


def download_file(filename):
    dest = OUT_DIR / filename
    part_dir = OUT_DIR / ".range_parts"
    part_dir.mkdir(parents=True, exist_ok=True)

    _, size = resolve_file(filename)
    if size <= 0:
        raise RuntimeError(f"could not determine size for {filename}")
    log(f"[range-dl] {filename} size={size/1024/1024:.1f}MB workers={WORKERS} chunk={CHUNK_MB}MB")

    parts = []
    idx = 0
    for start in range(0, size, CHUNK):
        end = min(size - 1, start + CHUNK - 1)
        parts.append((idx, start, end))
        idx += 1

    done_before = sum(1 for i, _, _ in parts if (part_dir / f"{filename}.part{i:05d}.done").exists())
    log(f"[range-dl] {filename} parts={len(parts)} already_done={done_before}")

    if dest.exists() and dest.stat().st_size == size and done_before == len(parts):
        log(f"[range-dl] {filename} already complete")
        return

    with dest.open("ab") as f:
        f.truncate(size)

    started = time.time()
    completed = done_before
    completed_bytes = sum((end - start + 1) for i, start, end in parts if (part_dir / f"{filename}.part{i:05d}.done").exists())

    def report(force=False):
        elapsed = max(time.time() - started, 1)
        pct = completed / len(parts) * 100
        speed = completed_bytes / elapsed / 1024 / 1024
        if force or completed % max(1, len(parts) // 20) == 0:
            log(f"[range-dl] {filename} {completed}/{len(parts)} parts {pct:.1f}% avg={speed:.2f}MB/s")

    with futures.ThreadPoolExecutor(max_workers=WORKERS) as ex:
        future_map = {
            ex.submit(download_range, filename, i, start, end, str(dest), part_dir): (i, start, end)
            for i, start, end in parts
            if not (part_dir / f"{filename}.part{i:05d}.done").exists()
        }
        report(force=True)
        for fut in futures.as_completed(future_map):
            i, start, end = future_map[fut]
            fut.result()
            completed += 1
            completed_bytes += end - start + 1
            report()

    if dest.stat().st_size != size:
        raise RuntimeError(f"bad final size for {filename}: {dest.stat().st_size} != {size}")
    log(f"[range-dl] {filename} complete")


def main():
    os.environ.setdefault("HF_ENDPOINT", HF_ENDPOINT)
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    os.environ.setdefault("HF_HUB_ENABLE_HF_TRANSFER", "0")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    log(f"[range-dl] repo={REPO_ID}")
    log(f"[range-dl] endpoint={HF_ENDPOINT}")
    log(f"[range-dl] out={OUT_DIR}")

    log("[range-dl] downloading small files (excluding safetensors)")
    snapshot_download(
        repo_id=REPO_ID,
        repo_type="model",
        local_dir=str(OUT_DIR),
        ignore_patterns=["*.safetensors"],
        max_workers=4,
    )

    for filename in FILES:
        download_file(filename)

    log("[range-dl] all files complete")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise
    except Exception as e:
        log(f"[range-dl][ERROR] {type(e).__name__}: {e}")
        raise
