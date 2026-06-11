from __future__ import annotations

from pathlib import Path
from typing import Any

import requests


class LocateApiError(RuntimeError):
    def __init__(self, message: str, code: str, retryable: bool, status_code: int):
        super().__init__(message)
        self.code = code
        self.retryable = retryable
        self.status_code = status_code


def normalize_server(server: str) -> str:
    return server.rstrip("/")


def get_health(server: str, timeout: float = 10) -> dict[str, Any]:
    response = requests.get(f"{normalize_server(server)}/v1/health", timeout=timeout)
    return parse_response(response)


def get_capabilities(server: str, timeout: float = 10) -> dict[str, Any]:
    response = requests.get(f"{normalize_server(server)}/v1/capabilities", timeout=timeout)
    return parse_response(response)


def infer_image(
    server: str,
    image_path: Path,
    *,
    request_id: str,
    task: str,
    category: str,
    mode: str,
    point_mode: bool,
    max_new_tokens: int,
    source_hash: str | None,
    source_width: int | None = None,
    source_height: int | None = None,
    timeout: float = 300,
) -> dict[str, Any]:
    data: dict[str, str] = {
        "request_id": request_id,
        "task": task,
        "category": category,
        "mode": mode,
        "point_mode": str(point_mode).lower(),
        "max_new_tokens": str(max_new_tokens),
        "return_raw": "true",
    }
    if source_hash:
        data["source_image_sha256"] = source_hash
    if source_width:
        data["source_width"] = str(source_width)
    if source_height:
        data["source_height"] = str(source_height)

    with image_path.open("rb") as handle:
        files = {"image": (image_path.name, handle, guess_content_type(image_path))}
        response = requests.post(
            f"{normalize_server(server)}/v1/infer/image",
            data=data,
            files=files,
            timeout=timeout,
        )
    return parse_response(response)


def parse_response(response: requests.Response) -> dict[str, Any]:
    try:
        payload = response.json()
    except ValueError as exc:
        raise LocateApiError(
            f"response body is not JSON: HTTP {response.status_code}",
            f"HTTP_{response.status_code}",
            retryable=response.status_code >= 500,
            status_code=response.status_code,
        ) from exc

    if response.ok:
        return payload

    error = payload.get("error") if isinstance(payload, dict) else None
    raise LocateApiError(
        (error or {}).get("message") or f"HTTP {response.status_code}",
        (error or {}).get("code") or f"HTTP_{response.status_code}",
        bool((error or {}).get("retryable")),
        response.status_code,
    )


def guess_content_type(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix in {".jpg", ".jpeg"}:
        return "image/jpeg"
    if suffix == ".png":
        return "image/png"
    if suffix == ".webp":
        return "image/webp"
    if suffix == ".bmp":
        return "image/bmp"
    if suffix in {".tif", ".tiff"}:
        return "image/tiff"
    return "application/octet-stream"
