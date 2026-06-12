from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .manifest import read_jsonl
from .state import STATUSES


def validate_project(project_dir: Path) -> dict[str, Any]:
    project_dir = project_dir.resolve()
    issues: list[dict[str, str]] = []
    manifest = read_jsonl(project_dir / "manifest.jsonl")
    predictions = read_jsonl(project_dir / "predictions.jsonl")
    project_json = read_json(project_dir / "project.json")
    matches = read_jsonl(project_dir / "eval" / "matches.jsonl")
    report = read_json(project_dir / "eval" / "report.json")
    records = []

    for status in STATUSES:
        for record in read_jsonl(project_dir / "run_state" / f"{status}.jsonl"):
            records.append(record)
            if record.get("status") and record.get("status") != status:
                add_issue(issues, "warning", "RUN_STATE_STATUS_MISMATCH", f"{record.get('image_id')} is in {status}.jsonl but status={record.get('status')}")

    if not project_dir.exists():
        add_issue(issues, "error", "PROJECT_NOT_FOUND", f"project does not exist: {project_dir}")
    if not manifest:
        add_issue(issues, "warning", "EMPTY_MANIFEST", "manifest.jsonl is missing or empty")

    manifest_ids = [str(item.get("image_id") or "") for item in manifest]
    duplicate_ids = sorted({image_id for image_id in manifest_ids if image_id and manifest_ids.count(image_id) > 1})
    for image_id in duplicate_ids:
        add_issue(issues, "error", "DUPLICATE_IMAGE_ID", f"duplicate image_id: {image_id}")

    manifest_id_set = set(manifest_ids)
    for item in manifest:
        if not item.get("image_id"):
            add_issue(issues, "error", "MISSING_IMAGE_ID", f"manifest row missing image_id for path={item.get('path')}")
        if not item.get("path"):
            add_issue(issues, "error", "MISSING_PATH", f"manifest row missing path for image_id={item.get('image_id')}")

    for record in records:
        image_id = str(record.get("image_id") or "")
        if manifest_id_set and image_id not in manifest_id_set:
            add_issue(issues, "warning", "RUN_STATE_WITHOUT_MANIFEST", f"run_state record not in manifest: {image_id}")
        result = record.get("result")
        if isinstance(result, dict) and result.get("request_id") and result.get("request_id") != image_id:
            add_issue(issues, "error", "RESULT_IMAGE_ID_MISMATCH", f"{image_id} result request_id={result.get('request_id')}")
        if record.get("status") in {"completed", "skipped"} and not result:
            add_issue(issues, "error", "COMPLETED_WITHOUT_RESULT", f"{image_id} is {record.get('status')} but has no result")

    for row in predictions:
        image_id = str(row.get("image_id") or "")
        if manifest_id_set and image_id not in manifest_id_set:
            add_issue(issues, "warning", "PREDICTION_WITHOUT_MANIFEST", f"prediction not in manifest: {image_id}")
        request_id = row.get("request_id")
        if request_id and request_id != image_id:
            add_issue(issues, "error", "PREDICTION_IMAGE_ID_MISMATCH", f"{image_id} prediction request_id={request_id}")

    match_ids = {str(item.get("id")) for item in matches if item.get("id")}
    decisions = project_json.get("decisions") if isinstance(project_json, dict) else []
    if isinstance(decisions, list):
        stale = [item for item in decisions if isinstance(item, dict) and str(item.get("matchId")) not in match_ids]
        for decision in stale[:20]:
            add_issue(issues, "warning", "STALE_DECISION", f"decision no longer matches eval row: {decision.get('matchId')}")
        if len(stale) > 20:
            add_issue(issues, "warning", "STALE_DECISION_OVERFLOW", f"{len(stale) - 20} more stale decisions omitted")

    if isinstance(report, dict):
        totals = report.get("totals")
        if isinstance(totals, dict) and totals.get("modelImages") is not None and totals.get("modelImages") != len(predictions):
            add_issue(
                issues,
                "warning",
                "MODEL_IMAGE_COUNT_MISMATCH",
                f"report modelImages={totals.get('modelImages')} predictions={len(predictions)}",
            )

    errors = sum(1 for item in issues if item["severity"] == "error")
    warnings = sum(1 for item in issues if item["severity"] == "warning")
    return {
        "status": "error" if errors else "warning" if warnings else "ok",
        "project": str(project_dir),
        "errors": errors,
        "warnings": warnings,
        "issues": issues,
        "summary": {
            "manifest": len(manifest),
            "run_state": len(records),
            "predictions": len(predictions),
            "matches": len(matches),
            "decisions": len(decisions) if isinstance(decisions, list) else 0,
        },
    }


def add_issue(issues: list[dict[str, str]], severity: str, code: str, message: str) -> None:
    issues.append({"severity": severity, "code": code, "message": message})


def read_json(path: Path) -> Any:
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None
