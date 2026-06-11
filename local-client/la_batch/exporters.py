from __future__ import annotations

import csv
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Iterable

from .manifest import safe_name, unique_id


def export_all(project_dir: Path, records: list[dict], *, category: str, task: str, formats: set[str]) -> None:
    categories = build_categories(category, records)
    write_categories_yaml(project_dir / "categories.yaml", categories)

    if "xany" in formats:
        export_xany(project_dir, records, categories, category, task)
    if "labelme" in formats:
        export_labelme(project_dir, records)
    if "csv" in formats:
        export_csv(project_dir, records, categories)
    if "yolo" in formats:
        export_yolo(project_dir, records, categories)
    if "coco" in formats:
        export_coco(project_dir, records, categories)
    if "voc" in formats:
        export_voc(project_dir, records)


def build_categories(category: str, records: Iterable[dict]) -> list[dict]:
    names: dict[str, dict] = {}

    def add(name: str | None) -> None:
        clean = (name or "").strip()
        if clean and clean not in names:
            names[clean] = {"id": len(names), "name": clean}

    for item in category.split(","):
        add(item)
    for record in records:
        result = record.get("result") or {}
        for det in result.get("detections", []):
            add(det.get("label"))
        for point in result.get("points", []):
            add(point.get("label"))
    return list(names.values())


def write_categories_yaml(path: Path, categories: list[dict]) -> None:
    lines = ["categories:"]
    for item in categories:
        lines.append(f"  - id: {item['id']}")
        lines.append(f"    name: {json.dumps(item['name'], ensure_ascii=False)}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def export_xany(project_dir: Path, records: list[dict], categories: list[dict], category: str, task: str) -> None:
    folder = project_dir / "xany_labels"
    folder.mkdir(parents=True, exist_ok=True)
    category_ids = {item["name"]: item["id"] for item in categories}
    used: set[str] = set()
    for record in completed_records(records):
        label = build_xany_label(record, category_ids, category, task, include_metadata=True)
        name = unique_id(safe_name(record["image_id"]), used)
        write_json(folder / f"{name}.json", label)


def export_labelme(project_dir: Path, records: list[dict]) -> None:
    folder = project_dir / "exports" / "labelme"
    folder.mkdir(parents=True, exist_ok=True)
    used: set[str] = set()
    for record in completed_records(records):
        xany = build_xany_label(record, {}, "", "", include_metadata=False)
        label = {
            "version": "5.0.0",
            "flags": xany["flags"],
            "shapes": [
                {
                    "label": shape["label"],
                    "points": shape["points"],
                    "group_id": shape["group_id"],
                    "description": shape["description"],
                    "shape_type": shape["shape_type"],
                    "flags": shape["flags"],
                }
                for shape in xany["shapes"]
            ],
            "imagePath": xany["imagePath"],
            "imageData": None,
            "imageHeight": xany["imageHeight"],
            "imageWidth": xany["imageWidth"],
        }
        name = unique_id(safe_name(record["image_id"]), used)
        write_json(folder / f"{name}.json", label)


def export_csv(project_dir: Path, records: list[dict], categories: list[dict]) -> None:
    folder = project_dir / "exports"
    folder.mkdir(parents=True, exist_ok=True)
    category_ids = {item["name"]: item["id"] for item in categories}
    path = folder / "annotations.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=[
                "image_id",
                "path",
                "label",
                "category_id",
                "shape_type",
                "x1",
                "y1",
                "x2",
                "y2",
                "x",
                "y",
                "width",
                "height",
                "status",
            ],
        )
        writer.writeheader()
        for record in completed_records(records):
            result = record["result"]
            image_width, image_height = image_size(result)
            for det in result.get("detections", []):
                x1, y1, x2, y2 = det["bbox_xyxy"]
                writer.writerow(
                    {
                        "image_id": record["image_id"],
                        "path": record["path"],
                        "label": det.get("label"),
                        "category_id": category_ids.get(det.get("label")),
                        "shape_type": "rectangle",
                        "x1": x1,
                        "y1": y1,
                        "x2": x2,
                        "y2": y2,
                        "x": "",
                        "y": "",
                        "width": image_width,
                        "height": image_height,
                        "status": record["status"],
                    }
                )
            for point in result.get("points", []):
                x, y = point_xy(point, image_width, image_height)
                writer.writerow(
                    {
                        "image_id": record["image_id"],
                        "path": record["path"],
                        "label": point.get("label"),
                        "category_id": category_ids.get(point.get("label")),
                        "shape_type": "point",
                        "x1": "",
                        "y1": "",
                        "x2": "",
                        "y2": "",
                        "x": x,
                        "y": y,
                        "width": image_width,
                        "height": image_height,
                        "status": record["status"],
                    }
                )


def export_yolo(project_dir: Path, records: list[dict], categories: list[dict]) -> None:
    folder = project_dir / "exports" / "yolo"
    labels = folder / "labels"
    labels.mkdir(parents=True, exist_ok=True)
    (folder / "classes.txt").write_text("\n".join(item["name"] for item in categories) + "\n", encoding="utf-8")
    (folder / "dataset.yaml").write_text(
        "path: .\n"
        "train: images\n"
        "val: images\n"
        f"nc: {len(categories)}\n"
        f"names: {[item['name'] for item in categories]!r}\n",
        encoding="utf-8",
    )
    category_ids = {item["name"]: item["id"] for item in categories}
    used: set[str] = set()
    for record in completed_records(records):
        result = record["result"]
        image_width, image_height = image_size(result)
        rows: list[str] = []
        for det in result.get("detections", []):
            label = det.get("label")
            if label not in category_ids:
                continue
            x1, y1, x2, y2 = det["bbox_xyxy"]
            width = max(0.0, x2 - x1)
            height = max(0.0, y2 - y1)
            cx = ((x1 + x2) / 2) / image_width
            cy = ((y1 + y2) / 2) / image_height
            rows.append(f"{category_ids[label]} {cx:.8f} {cy:.8f} {width / image_width:.8f} {height / image_height:.8f}")
        name = unique_id(safe_name(record["image_id"]), used)
        (labels / f"{name}.txt").write_text("\n".join(rows) + ("\n" if rows else ""), encoding="utf-8")


def export_coco(project_dir: Path, records: list[dict], categories: list[dict]) -> None:
    folder = project_dir / "exports" / "coco"
    folder.mkdir(parents=True, exist_ok=True)
    category_ids = {item["name"]: item["id"] for item in categories}
    images: list[dict] = []
    annotations: list[dict] = []
    ann_id = 1
    for image_index, record in enumerate(completed_records(records), start=1):
        result = record["result"]
        image_width, image_height = image_size(result)
        images.append(
            {
                "id": image_index,
                "file_name": record["path"],
                "width": image_width,
                "height": image_height,
            }
        )
        for det in result.get("detections", []):
            label = det.get("label")
            if label not in category_ids:
                continue
            x1, y1, x2, y2 = det["bbox_xyxy"]
            width = max(0.0, x2 - x1)
            height = max(0.0, y2 - y1)
            annotations.append(
                {
                    "id": ann_id,
                    "image_id": image_index,
                    "category_id": category_ids[label],
                    "bbox": [x1, y1, width, height],
                    "area": width * height,
                    "iscrowd": 0,
                }
            )
            ann_id += 1
    write_json(
        folder / "instances.json",
        {
            "images": images,
            "annotations": annotations,
            "categories": [{"id": item["id"], "name": item["name"]} for item in categories],
        },
    )


def export_voc(project_dir: Path, records: list[dict]) -> None:
    folder = project_dir / "exports" / "voc"
    folder.mkdir(parents=True, exist_ok=True)
    used: set[str] = set()
    for record in completed_records(records):
        result = record["result"]
        image_width, image_height = image_size(result)
        root = ET.Element("annotation")
        ET.SubElement(root, "filename").text = Path(record["path"]).name
        size = ET.SubElement(root, "size")
        ET.SubElement(size, "width").text = str(int(round(image_width)))
        ET.SubElement(size, "height").text = str(int(round(image_height)))
        ET.SubElement(size, "depth").text = "3"
        for det in result.get("detections", []):
            x1, y1, x2, y2 = det["bbox_xyxy"]
            obj = ET.SubElement(root, "object")
            ET.SubElement(obj, "name").text = str(det.get("label") or "object")
            ET.SubElement(obj, "difficult").text = "0"
            box = ET.SubElement(obj, "bndbox")
            ET.SubElement(box, "xmin").text = str(int(round(x1)))
            ET.SubElement(box, "ymin").text = str(int(round(y1)))
            ET.SubElement(box, "xmax").text = str(int(round(x2)))
            ET.SubElement(box, "ymax").text = str(int(round(y2)))
        name = unique_id(safe_name(record["image_id"]), used)
        ET.ElementTree(root).write(folder / f"{name}.xml", encoding="utf-8", xml_declaration=True)


def build_xany_label(
    record: dict,
    category_ids: dict[str, int],
    category: str,
    task: str,
    *,
    include_metadata: bool,
) -> dict:
    result = record["result"]
    image_width, image_height = image_size(result)
    raw = result.get("raw") or ""
    input_payload = result.get("input", {})
    model_meta = result.get("metadata", {})
    shapes = []

    for det in result.get("detections", []):
        x1, y1, x2, y2 = det["bbox_xyxy"]
        width = max(0.0, x2 - x1)
        height = max(0.0, y2 - y1)
        shapes.append(
            {
                "label": det.get("label") or "object",
                "score": det.get("score"),
                "points": [[x1, y1], [x2, y2]],
                "group_id": None,
                "description": "",
                "difficult": False,
                "shape_type": "rectangle",
                "flags": {},
                "attributes": {
                    "source": "model",
                    "model": model_meta.get("model_name") or "LocateAnything-3B",
                    "task": input_payload.get("task") or task,
                    "category": input_payload.get("category") or category,
                    "mode": input_payload.get("mode"),
                    "max_new_tokens": input_payload.get("max_new_tokens"),
                    "category_id": category_ids.get(det.get("label")),
                    "bbox_xyxy": det.get("bbox_xyxy"),
                    "bbox_xywh": [x1, y1, width, height],
                    "bbox_yolo": [(x1 + x2) / 2 / image_width, (y1 + y2) / 2 / image_height, width / image_width, height / image_height],
                    "bbox_norm_1000": det.get("bbox_norm_1000"),
                    "raw": raw,
                },
            }
        )

    for point in result.get("points", []):
        x, y = point_xy(point, image_width, image_height)
        shapes.append(
            {
                "label": point.get("label") or "point",
                "score": point.get("score"),
                "points": [[x, y]],
                "group_id": None,
                "description": "",
                "difficult": False,
                "shape_type": "point",
                "flags": {},
                "attributes": {
                    "source": "model",
                    "model": model_meta.get("model_name") or "LocateAnything-3B",
                    "task": input_payload.get("task") or task,
                    "category": input_payload.get("category") or category,
                    "mode": input_payload.get("mode"),
                    "max_new_tokens": input_payload.get("max_new_tokens"),
                    "category_id": category_ids.get(point.get("label")),
                    "point_xy": [x, y],
                    "point_norm_1000": point.get("point_norm_1000"),
                    "raw": raw,
                },
            }
        )

    label = {
        "version": "locate-anything-auto-label-v0.1",
        "flags": {},
        "checked": False,
        "shapes": shapes,
        "imagePath": record["path"],
        "imageData": None,
        "imageHeight": image_height,
        "imageWidth": image_width,
    }
    if include_metadata:
        label["metadata"] = {
            "model_name": model_meta.get("model_name") or "LocateAnything-3B",
            "model_path": model_meta.get("model_path"),
            "api_version": model_meta.get("api_version") or "v1",
            "created_at": model_meta.get("created_at"),
            "source_image_sha256": record.get("source_image_sha256"),
            "inference_image_sha256": record.get("inference_image_sha256"),
            "timing": result.get("timing", {}),
            "image_id": record["image_id"],
            "request_id": result.get("request_id"),
        }
    return label


def completed_records(records: Iterable[dict]) -> Iterable[dict]:
    for record in records:
        if record.get("result") and record.get("status") in {"completed", "skipped"}:
            yield record


def image_size(result: dict) -> tuple[float, float]:
    image = result.get("image", {})
    width = image.get("source_width") or image.get("width") or image.get("inference_width") or 1
    height = image.get("source_height") or image.get("height") or image.get("inference_height") or 1
    return float(width), float(height)


def point_xy(point: dict, width: float, height: float) -> tuple[float, float]:
    if point.get("point_xy"):
        return float(point["point_xy"][0]), float(point["point_xy"][1])
    norm = point.get("point_norm_1000") or [0, 0]
    return float(norm[0]) / 1000 * width, float(norm[1]) / 1000 * height


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
