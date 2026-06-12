from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from la_batch.api import LocateApiError
from la_batch.cli import main
from la_batch.exporters import export_all
from la_batch.manifest import entries_from_images, load_manifest, read_jsonl, resolve_image_path
from la_batch.project_server import (
    ProjectServiceError,
    is_authorized,
    is_origin_allowed,
    list_projects,
    make_handler,
    summarize_project,
    write_project_files,
)
from la_batch.project_validation import validate_project
from la_batch.state import init_project, make_record, save_state


class BatchCoreTest(unittest.TestCase):
    def test_entries_from_images_are_unique(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            images = tmp_path / "images"
            (images / "a").mkdir(parents=True)
            (images / "b").mkdir(parents=True)
            (images / "a" / "same.png").write_bytes(b"a")
            (images / "b" / "same.png").write_bytes(b"b")

            entries = entries_from_images(images)

            self.assertEqual([item["image_id"] for item in entries], ["same", "same_2"])
            self.assertEqual(entries[0]["path"], "a/same.png")

    def test_entries_from_images_keep_trashed_named_images(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            images = tmp_path / "images"
            images.mkdir()
            (images / ".trashed-123-image.jpg").write_bytes(b"image")
            (images / "good.jpg").write_bytes(b"good")

            entries = entries_from_images(images)

            self.assertEqual(
                entries,
                [
                    {"image_id": "trashed-123-image", "path": ".trashed-123-image.jpg"},
                    {"image_id": "good", "path": "good.jpg"},
                ],
            )

    def test_manifest_missing_id_uses_path_and_resolves_image(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            manifest = tmp_path / "manifest.jsonl"
            manifest.write_text('{"path":"nested/image.png"}\n', encoding="utf-8")
            image_root = tmp_path / "images"
            (image_root / "nested").mkdir(parents=True)
            image = image_root / "nested" / "image.png"
            image.write_bytes(b"img")

            entries = load_manifest(manifest)

            self.assertEqual(entries[0]["image_id"], "image")
            self.assertEqual(resolve_image_path(entries[0], image_root), image)

    def test_state_running_returns_pending_on_resume(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            project = tmp_path / "project"
            init_project(project)
            record = make_record({"image_id": "one", "path": "one.png"}, tmp_path / "one.png")
            record["status"] = "running"
            save_state(project, [record])

            resumed = make_record({"image_id": "one", "path": "one.png"}, tmp_path / "one.png", record)

            self.assertEqual(resumed["status"], "pending")

    def test_exporters_write_expected_files(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            project = tmp_path / "project"
            init_project(project)
            record = {
                "image_id": "img1",
                "path": "img1.png",
                "status": "completed",
                "source_image_sha256": "source",
                "inference_image_sha256": "infer",
                "result": {
                    "request_id": "img1",
                    "status": "ok",
                    "image": {"source_width": 100, "source_height": 80, "width": 100, "height": 80},
                    "input": {"task": "Detection", "category": "cat", "mode": "fast", "max_new_tokens": 256},
                    "metadata": {"model_name": "LocateAnything-3B", "api_version": "v1"},
                    "detections": [
                        {
                            "type": "box",
                            "label": "cat",
                            "bbox_xyxy": [10.0, 20.0, 50.0, 60.0],
                            "bbox_norm_1000": [100.0, 250.0, 500.0, 750.0],
                            "score": None,
                        }
                    ],
                    "points": [],
                    "raw": "<ref>cat</ref><box><100><250><500><750></box>",
                    "timing": {"total_ms": 1},
                },
            }

            export_all(project, [record], category="cat", task="Detection", formats={"xany", "yolo", "coco", "voc", "labelme", "csv"})

            self.assertTrue((project / "xany_labels" / "img1.json").exists())
            self.assertTrue((project / "exports" / "yolo" / "labels" / "img1.txt").read_text(encoding="utf-8").startswith("0 "))
            self.assertTrue((project / "exports" / "coco" / "instances.json").exists())
            self.assertTrue((project / "exports" / "voc" / "img1.xml").exists())
            self.assertTrue((project / "exports" / "labelme" / "img1.json").exists())
            self.assertIn("cat", (project / "exports" / "annotations.csv").read_text(encoding="utf-8"))

            xany = json.loads((project / "xany_labels" / "img1.json").read_text(encoding="utf-8"))
            self.assertEqual(xany["shapes"][0]["attributes"]["bbox_yolo"], [0.3, 0.5, 0.4, 0.5])

    def test_infer_dataset_reuses_duplicate_image_hash(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            images = tmp_path / "images"
            images.mkdir()
            (images / "one.png").write_bytes(b"same image bytes")
            (images / "two.png").write_bytes(b"same image bytes")
            project = tmp_path / "project"

            calls: list[str] = []

            def fake_infer_image(*args, **kwargs):
                calls.append(kwargs["request_id"])
                return {
                    "request_id": kwargs["request_id"],
                    "status": "ok",
                    "image": {
                        "source_width": 10,
                        "source_height": 10,
                        "inference_image_sha256": "model-input-hash",
                    },
                    "input": {"task": kwargs["task"], "category": kwargs["category"], "mode": kwargs["mode"]},
                    "metadata": {"model_name": "LocateAnything-3B", "api_version": "v1"},
                    "detections": [],
                    "points": [],
                    "parse_warnings": [],
                    "raw": "",
                    "timing": {"total_ms": 1},
                }

            with patch("la_batch.cli.infer_image", side_effect=fake_infer_image), redirect_stdout(StringIO()):
                code = main(
                    [
                        "infer-dataset",
                        "--server",
                        "http://example.test",
                        "--images",
                        str(images),
                        "--out",
                        str(project),
                        "--category",
                        "cat",
                        "--max-attempts",
                        "1",
                    ]
                )

            self.assertEqual(code, 0)
            self.assertEqual(calls, ["one"])
            completed = read_jsonl(project / "run_state" / "completed.jsonl")
            skipped = read_jsonl(project / "run_state" / "skipped.jsonl")
            self.assertEqual([record["image_id"] for record in completed], ["one"])
            self.assertEqual([record["image_id"] for record in skipped], ["two"])
            self.assertEqual(skipped[0]["result"]["request_id"], "two")
            self.assertEqual(skipped[0]["inference_image_sha256"], "model-input-hash")

    def test_failed_record_waits_for_retry_failed_flag(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            image = tmp_path / "image.png"
            image.write_bytes(b"image bytes")
            project = tmp_path / "project"

            def run(*extra_args: str) -> int:
                with redirect_stdout(StringIO()):
                    return main(
                        [
                            "infer-dataset",
                            "--server",
                            "http://example.test",
                            "--images",
                            str(image),
                            "--out",
                            str(project),
                            "--category",
                            "cat",
                            "--max-attempts",
                            "1",
                            *extra_args,
                        ]
                    )

            with patch(
                "la_batch.cli.infer_image",
                side_effect=LocateApiError("server down", "SERVER_ERROR", True, 500),
            ):
                self.assertEqual(run(), 0)

            failed = read_jsonl(project / "run_state" / "failed.jsonl")
            self.assertEqual(failed[0]["attempts"], 1)

            with patch("la_batch.cli.infer_image") as infer_mock:
                self.assertEqual(run(), 0)
                infer_mock.assert_not_called()

            with patch(
                "la_batch.cli.infer_image",
                return_value={
                    "request_id": "image",
                    "status": "ok",
                    "image": {"source_width": 10, "source_height": 10},
                    "input": {"task": "Detection", "category": "cat", "mode": "fast"},
                    "metadata": {"model_name": "LocateAnything-3B", "api_version": "v1"},
                    "detections": [],
                    "points": [],
                    "parse_warnings": [],
                    "raw": "",
                    "timing": {"total_ms": 1},
                },
            ) as infer_mock:
                self.assertEqual(run("--retry-failed"), 0)
                infer_mock.assert_called_once()

            self.assertEqual(read_jsonl(project / "run_state" / "failed.jsonl"), [])
            self.assertEqual(read_jsonl(project / "run_state" / "completed.jsonl")[0]["image_id"], "image")

    def test_completed_record_reruns_when_source_hash_changes(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            image = tmp_path / "image.png"
            image.write_bytes(b"first image bytes")
            project = tmp_path / "project"
            calls: list[str] = []

            def fake_infer_image(*args, **kwargs):
                calls.append(kwargs["request_id"])
                return {
                    "request_id": kwargs["request_id"],
                    "status": "ok",
                    "image": {"source_width": 10, "source_height": 10},
                    "input": {"task": kwargs["task"], "category": kwargs["category"], "mode": kwargs["mode"]},
                    "metadata": {"model_name": "LocateAnything-3B", "api_version": "v1"},
                    "detections": [],
                    "points": [],
                    "parse_warnings": [],
                    "raw": "",
                    "timing": {"total_ms": 1},
                }

            def run() -> int:
                with redirect_stdout(StringIO()):
                    return main(
                        [
                            "infer-dataset",
                            "--server",
                            "http://example.test",
                            "--images",
                            str(image),
                            "--out",
                            str(project),
                            "--category",
                            "cat",
                            "--max-attempts",
                            "1",
                        ]
                    )

            with patch("la_batch.cli.infer_image", side_effect=fake_infer_image):
                self.assertEqual(run(), 0)
                image.write_bytes(b"second image bytes")
                self.assertEqual(run(), 0)

            self.assertEqual(calls, ["image", "image"])

    def test_smoke_min_marks_fails_empty_result(self) -> None:
        with TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            image = tmp_path / "image.png"
            image.write_bytes(b"image bytes")
            project = tmp_path / "project"

            with (
                patch("la_batch.cli.get_health", return_value={"status": "ok"}),
                patch("la_batch.cli.get_capabilities", return_value={"tasks": ["OCR"]}),
                patch(
                    "la_batch.cli.infer_image",
                    return_value={
                        "request_id": "image",
                        "status": "ok",
                        "image": {"source_width": 10, "source_height": 10},
                        "input": {"task": "OCR", "category": "text", "mode": "hybrid"},
                        "metadata": {"model_name": "LocateAnything-3B", "api_version": "v1"},
                        "detections": [],
                        "points": [],
                        "parse_warnings": [],
                        "raw": "",
                        "timing": {"total_ms": 1},
                    },
                ),
                redirect_stdout(StringIO()),
                redirect_stderr(StringIO()),
            ):
                code = main(
                    [
                        "smoke",
                        "--server",
                        "http://example.test",
                        "--image",
                        str(image),
                        "--out",
                        str(project),
                        "--task",
                        "OCR",
                        "--category",
                        "text",
                        "--mode",
                        "hybrid",
                        "--min-marks",
                        "1",
                    ]
                )

            self.assertEqual(code, 1)

    def test_project_server_writes_files_and_summarizes_project(self) -> None:
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            payload = {
                "version": "locate-anything-review-v0.1",
                "savedAt": "2026-06-12T00:00:00+08:00",
                "iouThreshold": 0.5,
                "qualityPolicy": {"autoAcceptIou": 0.8, "minBoxArea": 64},
                "manualLabels": [{"imageId": "img"}],
                "decisions": [{"matchId": "m1"}],
            }

            result = write_project_files(root, "demo", [
                {"path": "project.json", "content": json.dumps(payload)},
                {"path": "manifest.jsonl", "content": '{"image_id":"img","path":"img.png"}\n'},
            ])

            self.assertEqual(result["written"], ["project.json", "manifest.jsonl"])
            self.assertTrue((root / "demo" / "project.json").exists())
            summary = summarize_project(root / "demo")
            self.assertEqual(summary["manifest_count"], 1)
            self.assertEqual(summary["review"]["manual_label_files"], 1)
            self.assertEqual(summary["review"]["quality_policy"], {"autoAcceptIou": 0.8, "minBoxArea": 64})
            self.assertEqual([project["name"] for project in list_projects(root)], ["demo"])

    def test_project_server_rejects_path_traversal(self) -> None:
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with self.assertRaises(ProjectServiceError):
                write_project_files(root, "demo", [{"path": "../escape.txt", "content": "bad"}])
            with self.assertRaises(ProjectServiceError):
                write_project_files(root, "demo", [{"path": "/", "content": "bad"}])
            with self.assertRaises(ProjectServiceError):
                write_project_files(root, "demo", [{"path": "notes.txt", "content": "bad"}])
            with self.assertRaises(ProjectServiceError):
                write_project_files(root, ".", [{"path": "project.json", "content": "{}"}])
            with self.assertRaises(ProjectServiceError):
                write_project_files(root, "../outside", [{"path": "project.json", "content": "{}"}])
            with self.assertRaises(ProjectServiceError):
                write_project_files(root, "demo/..", [{"path": "project.json", "content": "{}"}])

    def test_project_server_auth_and_origin_helpers(self) -> None:
        self.assertTrue(is_origin_allowed("http://localhost:5173", ("http://localhost:5173",)))
        self.assertFalse(is_origin_allowed("https://example.test", ("http://localhost:5173",)))
        self.assertTrue(is_authorized({"Authorization": "Bearer secret"}, "secret"))
        self.assertTrue(is_authorized({"X-LA-Project-Token": "secret"}, "secret"))
        self.assertFalse(is_authorized({"Authorization": "Bearer wrong"}, "secret"))

    def test_project_server_http_requires_token(self) -> None:
        from http.server import ThreadingHTTPServer

        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            handler = make_handler(root, "secret", ("http://localhost:5173",))
            try:
                server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            except PermissionError as exc:
                self.skipTest(f"local sockets are unavailable: {exc}")
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            url = f"http://127.0.0.1:{server.server_port}/health"
            try:
                request = Request(url, headers={"Origin": "http://localhost:5173", "Authorization": "Bearer secret"})
                with urlopen(request, timeout=5) as response:
                    payload = json.loads(response.read().decode("utf-8"))
                self.assertEqual(payload["status"], "ok")

                with self.assertRaises(HTTPError) as ctx:
                    urlopen(Request(url, headers={"Origin": "http://localhost:5173"}), timeout=5)
                self.assertEqual(ctx.exception.code, 401)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)

    def test_validate_project_reports_mismatched_request_id(self) -> None:
        with TemporaryDirectory() as tmp:
            project = Path(tmp) / "project"
            init_project(project)
            (project / "manifest.jsonl").write_text('{"image_id":"img","path":"img.png"}\n', encoding="utf-8")
            record = {
                "image_id": "img",
                "path": "img.png",
                "entry": {"image_id": "img", "path": "img.png"},
                "status": "completed",
                "attempts": 1,
                "result": {"request_id": "wrong", "detections": [], "points": []},
            }
            save_state(project, [record])
            (project / "predictions.jsonl").write_text(
                '{"image_id":"img","request_id":"wrong","detections":[],"points":[]}\n',
                encoding="utf-8",
            )

            report = validate_project(project)

            self.assertEqual(report["status"], "error")
            self.assertIn("RESULT_IMAGE_ID_MISMATCH", [issue["code"] for issue in report["issues"]])

    def test_validate_project_warns_stale_decisions(self) -> None:
        with TemporaryDirectory() as tmp:
            project = Path(tmp) / "project"
            init_project(project)
            (project / "manifest.jsonl").write_text('{"image_id":"img","path":"img.png"}\n', encoding="utf-8")
            (project / "project.json").write_text(
                json.dumps({"decisions": [{"matchId": "missing"}]}),
                encoding="utf-8",
            )
            (project / "eval").mkdir(exist_ok=True)
            (project / "eval" / "matches.jsonl").write_text('{"id":"active"}\n', encoding="utf-8")

            report = validate_project(project)

            self.assertEqual(report["status"], "warning")
            self.assertIn("STALE_DECISION", [issue["code"] for issue in report["issues"]])


if __name__ == "__main__":
    unittest.main()
