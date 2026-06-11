from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

from .manifest import read_jsonl, write_jsonl

STATUSES = ("pending", "running", "completed", "failed", "skipped")


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def init_project(project_dir: Path) -> None:
    (project_dir / "run_state").mkdir(parents=True, exist_ok=True)
    (project_dir / "xany_labels").mkdir(parents=True, exist_ok=True)
    (project_dir / "exports").mkdir(parents=True, exist_ok=True)


def make_record(entry: dict, image_path: Path | None, previous: dict | None = None, retry_failed: bool = False) -> dict:
    status = "pending"
    attempts = 0
    result = None
    error = None
    source_hash = entry.get("source_image_sha256")
    inference_hash = None

    if previous:
        old_status = previous.get("status")
        previous_hash = previous.get("source_image_sha256")
        current_file_changed = bool(source_hash and previous_hash != source_hash)
        if current_file_changed:
            attempts = 0
        elif old_status in {"completed", "skipped"} and previous.get("result"):
            status = old_status
            result = previous.get("result")
        elif old_status == "failed" and not retry_failed:
            status = "failed"
            error = previous.get("error")
        elif old_status == "running":
            status = "pending"
        if not current_file_changed:
            attempts = int(previous.get("attempts") or 0)
            source_hash = previous_hash or source_hash
            inference_hash = previous.get("inference_image_sha256")

    return {
        "image_id": entry["image_id"],
        "path": entry["path"],
        "entry": entry,
        "local_path": str(image_path) if image_path else None,
        "status": status,
        "attempts": attempts,
        "source_image_sha256": source_hash,
        "inference_image_sha256": inference_hash,
        "result": result,
        "error": error,
        "updated_at": now_iso(),
    }


def load_existing_records(project_dir: Path) -> dict[str, dict]:
    existing: dict[str, dict] = {}
    state_dir = project_dir / "run_state"
    for status in STATUSES:
        for record in read_jsonl(state_dir / f"{status}.jsonl"):
            existing[record["image_id"]] = record
    return existing


def load_hash_index(project_dir: Path) -> dict[str, dict]:
    path = project_dir / "run_state" / "image_hash_index.json"
    if not path.exists():
        return {}
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def save_hash_index(project_dir: Path, index: dict[str, dict]) -> None:
    path = project_dir / "run_state" / "image_hash_index.json"
    tmp = path.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as handle:
        json.dump(index, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    tmp.replace(path)


def save_manifest(project_dir: Path, entries: list[dict]) -> None:
    write_jsonl(project_dir / "manifest.jsonl", entries)


def save_state(project_dir: Path, records: list[dict]) -> None:
    state_dir = project_dir / "run_state"
    for status in STATUSES:
        rows = [compact_record(record) for record in records if record["status"] == status]
        write_jsonl(state_dir / f"{status}.jsonl", rows)
    write_jsonl(project_dir / "predictions.jsonl", prediction_rows(records))
    write_jsonl(project_dir / "failed.jsonl", failed_rows(records))


def compact_record(record: dict) -> dict:
    return {
        "image_id": record["image_id"],
        "path": record["path"],
        "entry": record["entry"],
        "local_path": record.get("local_path"),
        "status": record["status"],
        "attempts": record.get("attempts", 0),
        "source_image_sha256": record.get("source_image_sha256"),
        "inference_image_sha256": record.get("inference_image_sha256"),
        "result": record.get("result"),
        "error": record.get("error"),
        "updated_at": record.get("updated_at"),
    }


def prediction_rows(records: Iterable[dict]) -> Iterable[dict]:
    for record in records:
        result = record.get("result")
        if not result:
            continue
        yield {
            "image_id": record["image_id"],
            "request_id": result.get("request_id"),
            "status": result.get("status"),
            "source_image_sha256": record.get("source_image_sha256")
            or result.get("image", {}).get("source_image_sha256"),
            "inference_image_sha256": record.get("inference_image_sha256")
            or result.get("image", {}).get("inference_image_sha256"),
            "detections": result.get("detections", []),
            "points": result.get("points", []),
            "parse_warnings": result.get("parse_warnings", []),
            "timing": result.get("timing", {}),
        }


def failed_rows(records: Iterable[dict]) -> Iterable[dict]:
    for record in records:
        if record.get("status") == "failed":
            yield {
                "image_id": record["image_id"],
                "path": record["path"],
                "attempt": record.get("attempts", 0),
                "source_image_sha256": record.get("source_image_sha256"),
                "inference_image_sha256": record.get("inference_image_sha256"),
                "error": record.get("error") or {"message": "failed"},
                "created_at": record.get("updated_at") or now_iso(),
            }


def count_records(records: Iterable[dict]) -> dict[str, int]:
    counts = {status: 0 for status in STATUSES}
    for record in records:
        counts[record.get("status", "pending")] += 1
    return counts
