from __future__ import annotations

import json
from pathlib import Path
from typing import Iterable

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}


def load_manifest(path: Path) -> list[dict]:
    entries: list[dict] = []
    used: set[str] = set()
    with path.open("r", encoding="utf-8") as handle:
        for line_no, line in enumerate(handle, start=1):
            line = line.strip()
            if not line:
                continue
            try:
                parsed = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f"manifest line {line_no} is not valid JSON: {exc}") from exc
            if not parsed.get("path"):
                raise ValueError(f"manifest line {line_no} missing path")
            image_id = parsed.get("image_id") or image_id_from_path(str(parsed["path"]))
            parsed["image_id"] = unique_id(image_id, used)
            parsed["path"] = normalize_path(str(parsed["path"]))
            entries.append(parsed)
    return entries


def entries_from_images(path: Path) -> list[dict]:
    files = list(image_files(path))
    used: set[str] = set()
    root = path if path.is_dir() else path.parent
    entries: list[dict] = []
    for file_path in files:
        relative = normalize_path(str(file_path.relative_to(root) if path.is_dir() else file_path.name))
        entries.append(
            {
                "image_id": unique_id(image_id_from_path(relative), used),
                "path": relative,
            }
        )
    return entries


def image_files(path: Path) -> Iterable[Path]:
    if path.is_file():
        if path.suffix.lower() in IMAGE_EXTENSIONS:
            yield path
        return
    if not path.exists():
        raise FileNotFoundError(path)
    for file_path in sorted(path.rglob("*")):
        if file_path.is_file() and file_path.suffix.lower() in IMAGE_EXTENSIONS:
            yield file_path


def resolve_image_path(entry: dict, image_root: Path | None) -> Path:
    raw = Path(str(entry["path"]))
    candidates: list[Path] = []
    if raw.is_absolute():
        candidates.append(raw)
    if image_root:
        candidates.append(image_root / raw)
        candidates.append(image_root / raw.name)
        if image_root.is_file():
            candidates.append(image_root)
    candidates.append(raw)

    for candidate in candidates:
        if candidate.exists() and candidate.is_file():
            return candidate

    if image_root and image_root.exists() and image_root.is_dir():
        suffix = normalize_path(str(raw))
        for file_path in image_files(image_root):
            rel = normalize_path(str(file_path.relative_to(image_root)))
            if rel.endswith(suffix) or suffix.endswith(rel):
                return file_path

    raise FileNotFoundError(str(entry["path"]))


def write_jsonl(path: Path, rows: Iterable[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")))
            handle.write("\n")
    tmp.replace(path)


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    rows: list[dict] = []
    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def normalize_path(value: str) -> str:
    return value.replace("\\", "/").removeprefix("./")


def image_id_from_path(value: str) -> str:
    return safe_name(Path(normalize_path(value)).stem)


def safe_name(value: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in value).strip("_")
    return cleaned or "image"


def unique_id(base: str, used: set[str]) -> str:
    clean = safe_name(base)
    if clean not in used:
        used.add(clean)
        return clean
    index = 2
    while f"{clean}_{index}" in used:
        index += 1
    candidate = f"{clean}_{index}"
    used.add(candidate)
    return candidate
