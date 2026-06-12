from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from .api import LocateApiError, get_capabilities, get_health, infer_image
from .exporters import export_all
from .manifest import entries_from_images, load_manifest, resolve_image_path
from .state import (
    count_records,
    init_project,
    load_existing_records,
    load_hash_index,
    make_record,
    now_iso,
    save_hash_index,
    save_manifest,
    save_state,
    sha256_file,
)

DEFAULT_RETRY_DELAYS = (2.0, 5.0, 10.0)
DEFAULT_FORMATS = {"xany", "yolo", "coco", "voc", "labelme", "csv"}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="la-batch")
    sub = parser.add_subparsers(dest="command", required=True)

    infer = sub.add_parser("infer-dataset", help="Run persistent dataset inference")
    add_infer_args(infer)
    infer.set_defaults(func=cmd_infer_dataset)

    export = sub.add_parser("export", help="Export an existing project")
    export.add_argument("--project", required=True, type=Path)
    export.add_argument("--task", required=True)
    export.add_argument("--category", default="")
    export.add_argument("--formats", default="xany,yolo,coco,voc,labelme,csv")
    export.set_defaults(func=cmd_export)

    smoke = sub.add_parser("smoke", help="Run one-image API and export smoke check")
    smoke.add_argument("--server", default="http://192.168.31.223:8080")
    smoke.add_argument("--image", required=True, type=Path)
    smoke.add_argument("--out", required=True, type=Path)
    smoke.add_argument("--task", default="Detection")
    smoke.add_argument("--category", default="person")
    smoke.add_argument("--mode", default="fast")
    smoke.add_argument("--max-new-tokens", type=positive_int, default=256)
    smoke.add_argument("--timeout", type=positive_float, default=300)
    smoke.add_argument("--min-marks", type=nonnegative_int, default=0, help="Fail unless at least N boxes/points are produced")
    smoke.set_defaults(func=cmd_smoke)

    project_server = sub.add_parser("project-server", help="Serve local project save/load endpoints")
    project_server.add_argument("--root", type=Path, default=Path.cwd(), help="Project root directory")
    project_server.add_argument("--host", default="127.0.0.1")
    project_server.add_argument("--port", type=positive_int, default=8765)
    project_server.add_argument("--token", help="Bearer token required by browser clients. Generated when omitted.")
    project_server.add_argument("--allow-origin", action="append", default=[], help="Allowed browser origin. May be repeated or comma-separated.")
    project_server.set_defaults(func=cmd_project_server)

    validate = sub.add_parser("validate-project", help="Validate a saved project directory")
    validate.add_argument("--project", required=True, type=Path)
    validate.add_argument("--format", choices=("json", "text"), default="json")
    validate.set_defaults(func=cmd_validate_project)

    args = parser.parse_args(argv)
    return int(args.func(args) or 0)


def add_infer_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--server", default="http://192.168.31.223:8080")
    parser.add_argument("--manifest", type=Path)
    parser.add_argument("--images", type=Path, help="Image directory or one image file")
    parser.add_argument("--out", required=True, type=Path, help="Project output directory")
    parser.add_argument("--task", default="Detection")
    parser.add_argument("--category", default="person, car")
    parser.add_argument("--mode", default="fast")
    parser.add_argument("--point-mode", action="store_true")
    parser.add_argument("--max-new-tokens", type=positive_int, default=512)
    parser.add_argument("--max-attempts", type=positive_int, default=3)
    parser.add_argument("--timeout", type=positive_float, default=300)
    parser.add_argument("--limit", type=nonnegative_int, help="Process at most N pending images")
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--no-export", action="store_true")
    parser.add_argument("--formats", default="xany,yolo,coco,voc,labelme,csv")


def cmd_infer_dataset(args: argparse.Namespace) -> int:
    if not args.manifest and not args.images:
        raise SystemExit("--manifest or --images is required")

    project_dir: Path = args.out
    init_project(project_dir)
    entries = load_manifest(args.manifest) if args.manifest else entries_from_images(args.images)
    save_manifest(project_dir, entries)

    existing = load_existing_records(project_dir)
    records: list[dict] = []
    for entry in entries:
        image_path = None
        try:
            image_path = resolve_image_path(entry, args.images)
        except FileNotFoundError:
            pass
        record_entry = dict(entry)
        if image_path and image_path.exists():
            record_entry["source_image_sha256"] = sha256_file(image_path)
        records.append(make_record(record_entry, image_path, existing.get(entry["image_id"]), args.retry_failed))

    hash_index = load_hash_index(project_dir)
    for record in records:
        if record.get("result") and record.get("source_image_sha256"):
            hash_index.setdefault(record["source_image_sha256"], record["result"])

    save_hash_index(project_dir, hash_index)
    save_state(project_dir, records)

    processed = 0
    for record in records:
        if args.limit is not None and processed >= args.limit:
            break
        if record["status"] not in {"pending", "running"}:
            continue
        processed += 1
        run_record(args, project_dir, record, records, hash_index)

    for record in records:
        if record["status"] == "running":
            record["status"] = "pending"
            record["updated_at"] = now_iso()

    save_hash_index(project_dir, hash_index)
    save_state(project_dir, records)

    if not args.no_export:
        export_all(project_dir, records, category=args.category, task=args.task, formats=parse_formats(args.formats))

    print(json.dumps({"project": str(project_dir), "counts": count_records(records)}, ensure_ascii=False))
    return 0


def run_record(args: argparse.Namespace, project_dir: Path, record: dict, records: list[dict], hash_index: dict) -> None:
    image_path = Path(record["local_path"]) if record.get("local_path") else None
    if not image_path or not image_path.exists():
        record.update(
            {
                "status": "failed",
                "error": {"code": "IMAGE_NOT_FOUND", "message": f"image not found: {record['path']}", "retryable": False},
                "updated_at": now_iso(),
            }
        )
        save_state(project_dir, records)
        return

    source_hash = sha256_file(image_path)
    record["source_image_sha256"] = source_hash
    cached = hash_index.get(source_hash)
    if cached:
        reused = dict(cached)
        reused["request_id"] = record["image_id"]
        inference_hash = reused.get("image", {}).get("inference_image_sha256") or source_hash
        record.update(
            {
                "status": "skipped",
                "attempts": 0,
                "result": reused,
                "inference_image_sha256": inference_hash,
                "error": None,
                "updated_at": now_iso(),
            }
        )
        save_state(project_dir, records)
        return

    last_error: dict | None = None
    for attempt in range(1, args.max_attempts + 1):
        record.update({"status": "running", "attempts": attempt, "error": None, "updated_at": now_iso()})
        save_state(project_dir, records)
        try:
            result = infer_image(
                args.server,
                image_path,
                request_id=record["image_id"],
                task=args.task,
                category=args.category,
                mode=args.mode,
                point_mode=bool(args.point_mode or args.task == "Pointing"),
                max_new_tokens=args.max_new_tokens,
                source_hash=source_hash,
                source_width=record["entry"].get("width"),
                source_height=record["entry"].get("height"),
                timeout=args.timeout,
            )
            record.update(
                {
                    "status": "completed",
                    "result": result,
                    "inference_image_sha256": result.get("image", {}).get("inference_image_sha256") or source_hash,
                    "error": None,
                    "updated_at": now_iso(),
                }
            )
            hash_index[source_hash] = result
            save_hash_index(project_dir, hash_index)
            save_state(project_dir, records)
            return
        except LocateApiError as exc:
            last_error = {
                "code": exc.code,
                "message": str(exc),
                "retryable": exc.retryable,
                "status_code": exc.status_code,
            }
            if not exc.retryable or attempt >= args.max_attempts:
                break
            time.sleep(DEFAULT_RETRY_DELAYS[min(attempt - 1, len(DEFAULT_RETRY_DELAYS) - 1)])
        except Exception as exc:
            last_error = {"code": "CLIENT_ERROR", "message": str(exc), "retryable": True}
            if attempt >= args.max_attempts:
                break
            time.sleep(DEFAULT_RETRY_DELAYS[min(attempt - 1, len(DEFAULT_RETRY_DELAYS) - 1)])

    record.update({"status": "failed", "error": last_error, "updated_at": now_iso()})
    save_state(project_dir, records)


def cmd_export(args: argparse.Namespace) -> int:
    from .manifest import read_jsonl

    records = []
    for status in ("completed", "skipped", "failed", "pending", "running"):
        records.extend(read_jsonl(args.project / "run_state" / f"{status}.jsonl"))
    export_all(args.project, records, category=args.category, task=args.task, formats=parse_formats(args.formats))
    print(json.dumps({"project": str(args.project), "counts": count_records(records)}, ensure_ascii=False))
    return 0


def cmd_smoke(args: argparse.Namespace) -> int:
    health = get_health(args.server, timeout=10)
    capabilities = get_capabilities(args.server, timeout=10)
    print(json.dumps({"health": health, "tasks": capabilities.get("tasks")}, ensure_ascii=False))
    infer_args = argparse.Namespace(
        server=args.server,
        manifest=None,
        images=args.image,
        out=args.out,
        task=args.task,
        category=args.category,
        mode=args.mode,
        point_mode=args.task == "Pointing",
        max_new_tokens=args.max_new_tokens,
        max_attempts=1,
        timeout=args.timeout,
        limit=1,
        retry_failed=True,
        no_export=False,
        formats="xany,yolo,coco,voc,labelme,csv",
    )
    code = cmd_infer_dataset(infer_args)
    if args.min_marks > 0:
        from .manifest import read_jsonl

        rows = read_jsonl(args.out / "predictions.jsonl")
        marks = sum(len(row.get("detections", [])) + len(row.get("points", [])) for row in rows)
        if marks < args.min_marks:
            print(
                json.dumps(
                    {
                        "smoke": "failed",
                        "reason": "not_enough_marks",
                        "marks": marks,
                        "min_marks": args.min_marks,
                    },
                    ensure_ascii=False,
                ),
                file=sys.stderr,
            )
            return 1
        print(json.dumps({"smoke": "ok", "marks": marks, "min_marks": args.min_marks}, ensure_ascii=False))
    return code


def cmd_project_server(args: argparse.Namespace) -> int:
    from .project_server import parse_allowed_origins, serve_project_api

    serve_project_api(
        args.root,
        args.host,
        args.port,
        token=args.token,
        allowed_origins=parse_allowed_origins(args.allow_origin),
    )
    return 0


def cmd_validate_project(args: argparse.Namespace) -> int:
    from .project_validation import validate_project

    report = validate_project(args.project)
    if args.format == "text":
        print(f"{report['status']}: {report['errors']} errors / {report['warnings']} warnings")
        for issue in report["issues"]:
            print(f"{issue['severity']} {issue['code']}: {issue['message']}")
    else:
        print(json.dumps(report, ensure_ascii=False))
    return 1 if report["status"] == "error" else 0


def parse_formats(value: str) -> set[str]:
    formats = {item.strip().lower() for item in value.split(",") if item.strip()}
    unknown = formats - DEFAULT_FORMATS
    if unknown:
        raise SystemExit(f"unknown export format(s): {', '.join(sorted(unknown))}")
    return formats


def positive_int(value: str) -> int:
    parsed = int(value)
    if parsed <= 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return parsed


def nonnegative_int(value: str) -> int:
    parsed = int(value)
    if parsed < 0:
        raise argparse.ArgumentTypeError("must be 0 or greater")
    return parsed


def positive_float(value: str) -> float:
    parsed = float(value)
    if parsed <= 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return parsed


if __name__ == "__main__":
    sys.exit(main())
