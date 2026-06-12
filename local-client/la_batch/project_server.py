from __future__ import annotations

import argparse
import json
import secrets
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Mapping, Sequence
from urllib.parse import parse_qs, urlparse

from .manifest import read_jsonl
from .state import STATUSES, count_records, init_project

MAX_BODY_BYTES = 64 * 1024 * 1024
DEFAULT_ALLOWED_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
)
ALLOWED_PROJECT_FILE_EXACT = {
    "project.json",
    "manifest.jsonl",
    "predictions.jsonl",
    "failed.jsonl",
    "categories.yaml",
}
ALLOWED_PROJECT_FILE_PREFIXES = (
    "eval/",
    "review/",
    "manual_labels/",
    "final_labels/",
    "exports/",
    "run_state/",
    "xany_labels/",
)


class ProjectServiceError(Exception):
    def __init__(self, code: str, message: str, status: int = HTTPStatus.BAD_REQUEST) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


def summarize_project(project_dir: Path) -> dict[str, Any]:
    project_dir = project_dir.resolve()
    records = []
    run_state = project_dir / "run_state"
    for status in STATUSES:
        records.extend(read_jsonl(run_state / f"{status}.jsonl"))

    project_json = read_json(project_dir / "project.json")
    eval_report = read_json(project_dir / "eval" / "report.json")

    review: dict[str, Any] | None = None
    if isinstance(project_json, dict):
        manual_labels = project_json.get("manualLabels")
        decisions = project_json.get("decisions")
        review = {
            "saved_at": project_json.get("savedAt"),
            "iou_threshold": project_json.get("iouThreshold"),
            "quality_policy": project_json.get("qualityPolicy"),
            "manual_label_files": len(manual_labels) if isinstance(manual_labels, list) else 0,
            "decisions": len(decisions) if isinstance(decisions, list) else 0,
        }

    return {
        "project": str(project_dir),
        "exists": project_dir.exists(),
        "counts": count_records(records),
        "manifest_count": len(read_jsonl(project_dir / "manifest.jsonl")),
        "prediction_count": len(read_jsonl(project_dir / "predictions.jsonl")),
        "failed_count": len(read_jsonl(project_dir / "failed.jsonl")),
        "files": {
            "project_json": (project_dir / "project.json").exists(),
            "manifest": (project_dir / "manifest.jsonl").exists(),
            "predictions": (project_dir / "predictions.jsonl").exists(),
            "report": (project_dir / "eval" / "report.json").exists(),
            "validation": (project_dir / "eval" / "validation.json").exists(),
            "matches": (project_dir / "eval" / "matches.jsonl").exists(),
            "category_summary": (project_dir / "eval" / "category_summary.json").exists(),
        },
        "review": review,
        "evaluation": eval_report.get("totals") if isinstance(eval_report, dict) else None,
    }


def list_projects(root: Path) -> list[dict[str, Any]]:
    root = root.resolve()
    if not root.exists():
        return []
    projects: list[dict[str, Any]] = []
    for child in sorted(root.iterdir(), key=lambda item: item.name):
        if not child.is_dir():
            continue
        if not looks_like_project(child):
            continue
        summary = summarize_project(child)
        summary["name"] = child.name
        projects.append(summary)
    return projects


def write_project_files(root: Path, project: str, files: list[dict[str, Any]]) -> dict[str, Any]:
    project_dir = resolve_project_path(root, project)
    init_project(project_dir)

    written: list[str] = []
    for item in files:
        rel_path = item.get("path")
        content = item.get("content")
        if not isinstance(rel_path, str) or not rel_path.strip():
            raise ProjectServiceError("INVALID_FILE", "file path is required")
        if not isinstance(content, str):
            raise ProjectServiceError("INVALID_FILE", f"content for {rel_path} must be text")
        normalized = normalize_rel_path(rel_path)
        ensure_allowed_project_file(normalized)
        target = safe_child_path(project_dir, normalized)
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_name(f"{target.name}.tmp")
        tmp.write_text(content, encoding="utf-8")
        tmp.replace(target)
        written.append(normalized)

    return {
        "project": str(project_dir),
        "written": written,
        "summary": summarize_project(project_dir),
    }


def read_project_file(root: Path, project: str, rel_path: str) -> dict[str, Any]:
    project_dir = resolve_project_path(root, project)
    normalized = normalize_rel_path(rel_path)
    ensure_allowed_project_file(normalized)
    target = safe_child_path(project_dir, normalized)
    if not target.exists() or not target.is_file():
        raise ProjectServiceError("NOT_FOUND", f"file not found: {rel_path}", HTTPStatus.NOT_FOUND)
    return {
        "project": str(project_dir),
        "path": normalized,
        "content": target.read_text(encoding="utf-8"),
    }


def serve_project_api(
    root: Path,
    host: str = "127.0.0.1",
    port: int = 8765,
    *,
    token: str | None = None,
    allowed_origins: Sequence[str] = DEFAULT_ALLOWED_ORIGINS,
) -> None:
    root = root.resolve()
    root.mkdir(parents=True, exist_ok=True)
    active_token = token or generate_token()
    handler = make_handler(root, active_token, tuple(allowed_origins))
    server = ThreadingHTTPServer((host, port), handler)
    print(json.dumps({
        "service": "la-project",
        "root": str(root),
        "url": f"http://{host}:{port}",
        "token": active_token,
        "allowed_origins": list(allowed_origins),
    }, ensure_ascii=False))
    try:
        server.serve_forever()
    finally:
        server.server_close()


def make_handler(root: Path, token: str, allowed_origins: Sequence[str]) -> type[BaseHTTPRequestHandler]:
    class ProjectHandler(BaseHTTPRequestHandler):
        server_version = "LocateAnythingProject/0.1"

        def do_OPTIONS(self) -> None:
            try:
                self.check_origin()
                self.send_response(HTTPStatus.NO_CONTENT)
                self.send_cors_headers()
                self.end_headers()
            except ProjectServiceError as exc:
                self.send_error_json(exc.status, exc.code, str(exc))

        def do_GET(self) -> None:
            try:
                self.check_origin()
                self.require_auth()
                parsed = urlparse(self.path)
                query = parse_qs(parsed.query)
                if parsed.path == "/health":
                    self.send_json({"status": "ok", "service": "la-project", "root": str(root)})
                    return
                if parsed.path == "/projects":
                    self.send_json({"projects": list_projects(root)})
                    return
                if parsed.path == "/project":
                    project = one(query, "project") or one(query, "path")
                    if not project:
                        raise ProjectServiceError("MISSING_PROJECT", "project query parameter is required")
                    project_dir = resolve_project_path(root, project)
                    self.send_json(summarize_project(project_dir))
                    return
                if parsed.path == "/project/file":
                    project = one(query, "project") or one(query, "path")
                    if not project:
                        raise ProjectServiceError("MISSING_PROJECT", "project query parameter is required")
                    file_path = one(query, "file")
                    if not file_path:
                        raise ProjectServiceError("MISSING_FILE", "file query parameter is required")
                    self.send_json(read_project_file(root, project, file_path))
                    return
                raise ProjectServiceError("NOT_FOUND", f"unknown endpoint: {parsed.path}", HTTPStatus.NOT_FOUND)
            except ProjectServiceError as exc:
                self.send_error_json(exc.status, exc.code, str(exc))
            except Exception as exc:
                self.send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, "SERVER_ERROR", str(exc))

        def do_POST(self) -> None:
            try:
                self.check_origin()
                self.require_auth()
                parsed = urlparse(self.path)
                if parsed.path != "/project/save":
                    raise ProjectServiceError("NOT_FOUND", f"unknown endpoint: {parsed.path}", HTTPStatus.NOT_FOUND)
                body = self.read_json_body()
                project = body.get("project") or body.get("path")
                files = body.get("files")
                if not isinstance(project, str) or not project.strip():
                    raise ProjectServiceError("INVALID_PROJECT", "project must be a non-empty string")
                if not isinstance(files, list):
                    raise ProjectServiceError("INVALID_FILES", "files must be a list")
                self.send_json(write_project_files(root, project, files))
            except ProjectServiceError as exc:
                self.send_error_json(exc.status, exc.code, str(exc))
            except Exception as exc:
                self.send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, "SERVER_ERROR", str(exc))

        def read_json_body(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length") or "0")
            if length <= 0:
                raise ProjectServiceError("EMPTY_BODY", "request body is required")
            if length > MAX_BODY_BYTES:
                raise ProjectServiceError("BODY_TOO_LARGE", "request body is too large", HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict):
                raise ProjectServiceError("INVALID_JSON", "request body must be a JSON object")
            return data

        def check_origin(self) -> None:
            origin = self.headers.get("Origin")
            if origin and not is_origin_allowed(origin, allowed_origins):
                raise ProjectServiceError("ORIGIN_NOT_ALLOWED", "origin is not allowed", HTTPStatus.FORBIDDEN)

        def require_auth(self) -> None:
            if not is_authorized(self.headers, token):
                raise ProjectServiceError("UNAUTHORIZED", "valid project token is required", HTTPStatus.UNAUTHORIZED)

        def send_json(self, payload: dict[str, Any], status: int = HTTPStatus.OK) -> None:
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def send_error_json(self, status: int, code: str, message: str) -> None:
            self.send_json({"error": {"code": code, "message": message}}, status)

        def send_cors_headers(self) -> None:
            origin = self.headers.get("Origin")
            if origin and is_origin_allowed(origin, allowed_origins):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-LA-Project-Token")

    return ProjectHandler


def resolve_project_path(root: Path, value: str) -> Path:
    if not value or not value.strip():
        raise ProjectServiceError("INVALID_PROJECT", "project path is required")
    raw_value = value.replace("\\", "/").strip().strip("/")
    parts = [part for part in raw_value.split("/") if part not in {"", "."}]
    if any(part == ".." for part in parts):
        raise ProjectServiceError("INVALID_PROJECT", "project path must not contain '..'")
    normalized = "/".join(parts)
    if not normalized:
        raise ProjectServiceError("INVALID_PROJECT", "project must be an explicit directory under the service root")
    root = root.resolve()
    raw = Path(normalized)
    candidate = raw if raw.is_absolute() else root / raw
    resolved = candidate.resolve()
    if not is_relative_to(resolved, root):
        raise ProjectServiceError("PROJECT_OUTSIDE_ROOT", "project path must stay under the service root")
    return resolved


def safe_child_path(project_dir: Path, rel_path: str) -> Path:
    normalized = normalize_rel_path(rel_path)
    raw = Path(normalized)
    if raw.is_absolute():
        raise ProjectServiceError("INVALID_FILE", "file path must be relative")
    target = (project_dir / raw).resolve()
    if not is_relative_to(target, project_dir.resolve()):
        raise ProjectServiceError("INVALID_FILE", "file path must stay inside the project")
    return target


def ensure_allowed_project_file(path: str) -> None:
    if path in ALLOWED_PROJECT_FILE_EXACT:
        return
    if any(path.startswith(prefix) for prefix in ALLOWED_PROJECT_FILE_PREFIXES):
        return
    raise ProjectServiceError("INVALID_FILE", f"file path is not allowed: {path}")


def normalize_rel_path(value: str) -> str:
    normalized = value.replace("\\", "/").lstrip("/")
    parts = [part for part in normalized.split("/") if part not in {"", "."}]
    if any(part == ".." for part in parts):
        raise ProjectServiceError("INVALID_FILE", "file path must not contain '..'")
    clean = "/".join(parts)
    if not clean:
        raise ProjectServiceError("INVALID_FILE", "file path is required")
    return clean


def looks_like_project(path: Path) -> bool:
    return (
        (path / "project.json").exists()
        or (path / "manifest.jsonl").exists()
        or (path / "run_state").is_dir()
    )


def is_origin_allowed(origin: str, allowed_origins: Sequence[str]) -> bool:
    return "*" in allowed_origins or origin in allowed_origins


def is_authorized(headers: Mapping[str, str], token: str) -> bool:
    auth = headers.get("Authorization") or headers.get("authorization") or ""
    if auth.startswith("Bearer ") and secrets.compare_digest(auth.removeprefix("Bearer ").strip(), token):
        return True
    direct = headers.get("X-LA-Project-Token") or headers.get("x-la-project-token") or ""
    return bool(direct and secrets.compare_digest(direct, token))


def generate_token() -> str:
    return secrets.token_urlsafe(24)


def parse_allowed_origins(values: Sequence[str]) -> tuple[str, ...]:
    origins: list[str] = []
    for value in values:
        origins.extend(item.strip() for item in value.split(",") if item.strip())
    return tuple(origins or DEFAULT_ALLOWED_ORIGINS)


def read_json(path: Path) -> Any:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def one(query: dict[str, list[str]], key: str) -> str | None:
    values = query.get(key)
    return values[0] if values else None


def is_relative_to(path: Path, parent: Path) -> bool:
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="la-project-server")
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--token", help="Bearer token required by browser clients. Generated when omitted.")
    parser.add_argument(
        "--allow-origin",
        action="append",
        default=[],
        help="Allowed browser origin. May be repeated or comma-separated.",
    )
    args = parser.parse_args(argv)
    serve_project_api(
        args.root,
        args.host,
        args.port,
        token=args.token,
        allowed_origins=parse_allowed_origins(args.allow_origin),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
