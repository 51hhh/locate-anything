#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FastAPI inference service for LocateAnything-3B."""

import asyncio
import hashlib
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, List, Optional

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from PIL import Image
import torch

from locateanything_worker import LocateAnythingWorker


API_VERSION = "v1"
MODEL_NAME = "LocateAnything-3B"
MODEL_PATH = os.environ.get(
    "MODEL_PATH", "/home/nvidia/locate-anything/model/LocateAnything-3B"
)
HOST = os.environ.get("API_HOST", "0.0.0.0")
PORT = int(os.environ.get("API_PORT", "8080"))
MAX_QUEUE_SIZE = int(os.environ.get("MAX_QUEUE_SIZE", "4"))
MAX_DECODE_PIXELS = int(os.environ.get("MAX_DECODE_PIXELS", "100000000"))
MAX_INFERENCE_PIXELS = int(os.environ.get("MAX_INFERENCE_PIXELS", "2500000"))
MAX_INFERENCE_SIDE = int(os.environ.get("MAX_INFERENCE_SIDE", "2048"))
CORS_ORIGINS = [origin.strip() for origin in os.environ.get("CORS_ORIGINS", "*").split(",") if origin.strip()]

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(message)s",
)
LOGGER = logging.getLogger("locateanything.api")

TASKS = ("Detection", "Grounding", "OCR", "GUI", "Pointing")
MODES = ("fast", "hybrid", "slow")
TASK_DEFAULTS: Dict[str, Dict[str, Any]] = {
    "Detection": {"mode": "fast", "max_new_tokens": 512, "point_mode": False, "output": "rectangle"},
    "Grounding": {"mode": "hybrid", "max_new_tokens": 512, "point_mode": False, "output": "rectangle"},
    "OCR": {"mode": "hybrid", "max_new_tokens": 4096, "point_mode": False, "output": "rectangle"},
    "GUI": {"mode": "hybrid", "max_new_tokens": 512, "point_mode": False, "output": "rectangle"},
    "Pointing": {"mode": "fast", "max_new_tokens": 256, "point_mode": True, "output": "point"},
}

app = FastAPI(title="LocateAnything Inference API", version=API_VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

_worker: Optional[LocateAnythingWorker] = None
_worker_lock = asyncio.Lock()
_model_lock = asyncio.Lock()
_queue_slots = asyncio.Semaphore(MAX_QUEUE_SIZE)
_last_error: Optional[Dict[str, Any]] = None
_last_success_at: Optional[str] = None
_request_count = 0


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def queue_depth() -> int:
    return MAX_QUEUE_SIZE - getattr(_queue_slots, "_value", 0)


def log_event(level: int, event: str, **fields: Any) -> None:
    payload = {
        "event": event,
        "created_at": now_iso(),
        **fields,
    }
    LOGGER.log(level, json.dumps(payload, ensure_ascii=False, default=str))


def error_response(
    request_id: Optional[str],
    status_code: int,
    code: str,
    message: str,
    retryable: bool,
) -> JSONResponse:
    global _last_error
    _last_error = {
        "request_id": request_id,
        "status_code": status_code,
        "code": code,
        "message": message,
        "retryable": retryable,
        "created_at": now_iso(),
    }
    log_event(
        logging.ERROR if status_code >= 500 else logging.WARNING,
        "request_error",
        request_id=request_id,
        status_code=status_code,
        code=code,
        message=message,
        retryable=retryable,
        queue_depth=queue_depth(),
    )
    return JSONResponse(
        status_code=status_code,
        content={
            "request_id": request_id,
            "status": "error",
            "error": {
                "code": code,
                "message": message,
                "retryable": retryable,
            },
        },
    )


def build_prompt(task: str, category: str, point_mode: bool) -> str:
    cats = "</c>".join(c.strip() for c in category.split(",") if c.strip()) or "objects"
    if task == "Detection":
        return f"Locate all the instances that matches the following description: {cats}."
    if task == "Grounding":
        return f"Locate all the instances that match the following description: {cats}."
    if task == "OCR":
        return "Detect all the text in box format."
    if task == "GUI":
        if point_mode:
            return f"Point to: {cats}."
        return f"Locate the region that matches the following description: {cats}."
    if task == "Pointing":
        return f"Point to: {cats}."
    return f"Locate all the instances that matches the following description: {cats}."


def _clip(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def parse_results(raw: str, image_width: int, image_height: int, category: str) -> Dict[str, Any]:
    detections: List[Dict[str, Any]] = []
    points: List[Dict[str, Any]] = []
    warnings: List[str] = []
    expected = [c.strip() for c in category.split(",") if c.strip()]
    current_label: Optional[str] = None
    found_box_token = False

    pattern = r"(<ref>.*?</ref>)|(<box>.*?</box>)"
    for match in re.finditer(pattern, raw, flags=re.IGNORECASE | re.DOTALL):
        token = match.group(0)
        if token.lower().startswith("<ref>"):
            label = re.sub(r"</?ref>", "", token, flags=re.IGNORECASE).strip()
            current_label = label or current_label
            continue

        found_box_token = True
        label = current_label or (expected[0] if expected else "object")
        content = re.sub(r"</?box>", "", token, flags=re.IGNORECASE).strip()
        if content.lower() == "none":
            warnings.append(f"{label}: not detected")
            continue

        nums = re.findall(r"<\s*([0-9]+(?:\.[0-9]+)?)\s*>", content)
        coords = [float(n) for n in nums]
        if len(coords) == 4:
            x1, y1, x2, y2 = coords
            if x2 < x1:
                x1, x2 = x2, x1
            if y2 < y1:
                y1, y2 = y2, y1
            norm = [
                _clip(x1, 0.0, 1000.0),
                _clip(y1, 0.0, 1000.0),
                _clip(x2, 0.0, 1000.0),
                _clip(y2, 0.0, 1000.0),
            ]
            px = [
                _clip(norm[0] / 1000.0 * image_width, 0.0, float(image_width)),
                _clip(norm[1] / 1000.0 * image_height, 0.0, float(image_height)),
                _clip(norm[2] / 1000.0 * image_width, 0.0, float(image_width)),
                _clip(norm[3] / 1000.0 * image_height, 0.0, float(image_height)),
            ]
            detections.append(
                {
                    "type": "box",
                    "label": label,
                    "bbox_xyxy": px,
                    "bbox_norm_1000": norm,
                    "score": None,
                }
            )
        elif len(coords) == 2:
            x, y = coords
            norm_pt = [_clip(x, 0.0, 1000.0), _clip(y, 0.0, 1000.0)]
            pt = [
                _clip(norm_pt[0] / 1000.0 * image_width, 0.0, float(image_width)),
                _clip(norm_pt[1] / 1000.0 * image_height, 0.0, float(image_height)),
            ]
            points.append(
                {
                    "type": "point",
                    "label": label,
                    "point_xy": pt,
                    "point_norm_1000": norm_pt,
                    "score": None,
                }
            )
        else:
            warnings.append(f"{label}: unsupported box token {content!r}")

    if raw and not found_box_token:
        warnings.append("raw output contains no <box> token")

    return {"detections": detections, "points": points, "parse_warnings": warnings}


def decode_image(image_bytes: bytes) -> Image.Image:
    if not image_bytes:
        raise ValueError("empty image file")
    if MAX_DECODE_PIXELS > 0:
        Image.MAX_IMAGE_PIXELS = MAX_DECODE_PIXELS
    img = Image.open(BytesIO(image_bytes))
    img.load()
    if MAX_DECODE_PIXELS > 0 and img.width * img.height > MAX_DECODE_PIXELS:
        raise ValueError(
            f"image has {img.width * img.height} pixels, exceeds MAX_DECODE_PIXELS={MAX_DECODE_PIXELS}"
        )
    return img.convert("RGB")


def resize_for_inference(
    img: Image.Image,
    max_inference_pixels: int,
    max_inference_side: int,
) -> tuple[Image.Image, bool]:
    width, height = img.size
    scale = 1.0
    if max_inference_side > 0:
        scale = min(scale, max_inference_side / max(width, height))
    if max_inference_pixels > 0 and width * height > max_inference_pixels:
        scale = min(scale, (max_inference_pixels / float(width * height)) ** 0.5)
    if scale >= 1.0:
        return img, False
    next_size = (
        max(1, int(round(width * scale))),
        max(1, int(round(height * scale))),
    )
    return img.resize(next_size, Image.Resampling.LANCZOS), True


def hash_inference_image(img: Image.Image) -> str:
    payload = f"{img.mode}:{img.width}x{img.height}\0".encode("utf-8") + img.tobytes()
    return hashlib.sha256(payload).hexdigest()


async def get_worker() -> LocateAnythingWorker:
    global _worker
    if _worker is None:
        async with _worker_lock:
            if _worker is None:
                _worker = await asyncio.to_thread(LocateAnythingWorker, MODEL_PATH)
    return _worker


def run_inference_sync(
    worker: LocateAnythingWorker,
    image: Image.Image,
    prompt: str,
    mode: str,
    max_new_tokens: int,
) -> Dict[str, Any]:
    return worker.predict(
        image,
        prompt,
        generation_mode=mode,
        max_new_tokens=max_new_tokens,
        verbose=False,
    )


def gpu_diagnostics() -> Dict[str, Any]:
    available = torch.cuda.is_available()
    info: Dict[str, Any] = {"available": available}
    if not available:
        return info
    try:
        device_index = torch.cuda.current_device()
        props = torch.cuda.get_device_properties(device_index)
        info.update(
            {
                "device_index": device_index,
                "name": torch.cuda.get_device_name(device_index),
                "capability": list(torch.cuda.get_device_capability(device_index)),
                "memory_allocated_mb": round(torch.cuda.memory_allocated(device_index) / 1024 / 1024, 2),
                "memory_reserved_mb": round(torch.cuda.memory_reserved(device_index) / 1024 / 1024, 2),
                "memory_total_mb": round(props.total_memory / 1024 / 1024, 2),
            }
        )
    except Exception as exc:
        info["error"] = str(exc)
    return info


def health_payload() -> Dict[str, Any]:
    gpu = gpu_diagnostics()
    return {
        "status": "ok",
        "api_version": API_VERSION,
        "time": now_iso(),
        "model_loaded": _worker is not None,
        "model_name": MODEL_NAME,
        "model_path": MODEL_PATH,
        "model_exists": Path(MODEL_PATH).exists(),
        "device": "cuda" if gpu.get("available") else "cpu",
        "cuda_available": bool(gpu.get("available")),
        "gpu": gpu,
        "queue_depth": queue_depth(),
        "max_queue_size": MAX_QUEUE_SIZE,
        "max_decode_pixels": MAX_DECODE_PIXELS,
        "max_inference_pixels": MAX_INFERENCE_PIXELS,
        "max_inference_side": MAX_INFERENCE_SIDE,
        "request_count": _request_count,
        "last_success_at": _last_success_at,
        "last_error": _last_error,
    }


@app.get("/v1/health")
async def health() -> Dict[str, Any]:
    return health_payload()


@app.get("/v1/diagnostics")
async def diagnostics() -> Dict[str, Any]:
    return {
        **health_payload(),
        "capabilities": {
            "tasks": list(TASKS),
            "decoding_modes": list(MODES),
            "max_new_tokens": {"min": 256, "max": 4096, "step": 128},
            "task_defaults": TASK_DEFAULTS,
            "output_types": ["box", "point", "raw_text", "parsed_annotation"],
        },
        "env": {
            "api_host": HOST,
            "api_port": PORT,
            "cors_origins": CORS_ORIGINS,
            "hf_endpoint": os.environ.get("HF_ENDPOINT"),
            "tokenizers_parallelism": os.environ.get("TOKENIZERS_PARALLELISM"),
        },
    }


@app.get("/v1/capabilities")
async def capabilities() -> Dict[str, Any]:
    return {
        "model": {"name": MODEL_NAME, "path": MODEL_PATH, "version": None},
        "api_version": API_VERSION,
        "tasks": list(TASKS),
        "decoding_modes": list(MODES),
        "max_new_tokens": {"min": 256, "max": 4096, "step": 128},
        "task_defaults": TASK_DEFAULTS,
        "supports_batch": False,
        "supports_video": False,
        "output_types": ["box", "point", "raw_text", "parsed_annotation"],
    }


@app.post("/v1/infer/image")
async def infer_image(
    image: UploadFile = File(...),
    request_id: Optional[str] = Form(None),
    task: str = Form("Detection"),
    category: str = Form("objects"),
    mode: Optional[str] = Form(None),
    point_mode: Optional[bool] = Form(None),
    max_new_tokens: Optional[int] = Form(None),
    return_raw: bool = Form(True),
    source_image_sha256: Optional[str] = Form(None),
    source_width: Optional[int] = Form(None),
    source_height: Optional[int] = Form(None),
    max_inference_pixels: Optional[int] = Form(None),
    max_inference_side: Optional[int] = Form(None),
) -> JSONResponse:
    global _last_success_at, _request_count
    request_id = request_id or f"req_{int(time.time() * 1000)}"
    _request_count += 1
    filename = image.filename or ""

    if task not in TASKS:
        return error_response(request_id, 400, "INVALID_TASK", f"task must be one of {TASKS}", False)

    defaults = TASK_DEFAULTS[task]
    mode = mode or defaults["mode"]
    point_mode = defaults["point_mode"] if point_mode is None else point_mode
    max_new_tokens = max_new_tokens or defaults["max_new_tokens"]

    if mode not in MODES:
        return error_response(request_id, 400, "INVALID_MODE", f"mode must be one of {MODES}", False)
    if max_new_tokens < 256 or max_new_tokens > 4096:
        return error_response(
            request_id,
            400,
            "INVALID_MAX_NEW_TOKENS",
            "max_new_tokens must be between 256 and 4096",
            False,
        )
    request_max_inference_pixels = max_inference_pixels if max_inference_pixels is not None else MAX_INFERENCE_PIXELS
    request_max_inference_side = max_inference_side if max_inference_side is not None else MAX_INFERENCE_SIDE
    if request_max_inference_pixels < 0 or request_max_inference_pixels > MAX_DECODE_PIXELS:
        return error_response(
            request_id,
            400,
            "INVALID_MAX_INFERENCE_PIXELS",
            f"max_inference_pixels must be between 0 and MAX_DECODE_PIXELS={MAX_DECODE_PIXELS}",
            False,
        )
    if request_max_inference_side < 0 or request_max_inference_side > 8192:
        return error_response(
            request_id,
            400,
            "INVALID_MAX_INFERENCE_SIDE",
            "max_inference_side must be between 0 and 8192",
            False,
        )

    try:
        await asyncio.wait_for(_queue_slots.acquire(), timeout=0.001)
    except asyncio.TimeoutError:
        return error_response(request_id, 429, "MODEL_BUSY", "inference queue is full", True)

    started = time.time()
    source_width_actual = 0
    source_height_actual = 0
    inference_width = 0
    inference_height = 0
    try:
        log_event(
            logging.INFO,
            "infer_start",
            request_id=request_id,
            filename=filename,
            content_type=image.content_type,
            task=task,
            category=category,
            mode=mode,
            point_mode=bool(point_mode),
            max_new_tokens=int(max_new_tokens),
            max_inference_pixels=request_max_inference_pixels,
            max_inference_side=request_max_inference_side,
            queue_depth=queue_depth(),
        )
        image_bytes = await image.read()
        uploaded_hash = hashlib.sha256(image_bytes).hexdigest()
        source_hash = source_image_sha256 or uploaded_hash
        try:
            source_img = await asyncio.to_thread(decode_image, image_bytes)
        except Exception as exc:
            log_event(
                logging.WARNING,
                "invalid_image",
                request_id=request_id,
                filename=filename,
                bytes=len(image_bytes),
                message=str(exc),
            )
            return error_response(request_id, 400, "INVALID_IMAGE", str(exc), False)

        source_width_actual, source_height_actual = source_img.size
        pil_img, resized = resize_for_inference(
            source_img,
            request_max_inference_pixels,
            request_max_inference_side,
        )
        inference_hash = hash_inference_image(pil_img)
        inference_width, inference_height = pil_img.size
        prompt = build_prompt(task, category, bool(point_mode))
        log_event(
            logging.INFO,
            "image_decoded",
            request_id=request_id,
            filename=filename,
            bytes=len(image_bytes),
            source_width=source_width_actual,
            source_height=source_height_actual,
            inference_width=inference_width,
            inference_height=inference_height,
            resized=resized,
            max_inference_pixels=request_max_inference_pixels,
            max_inference_side=request_max_inference_side,
            source_image_sha256=source_hash,
        )

        async with _model_lock:
            worker = await get_worker()
            model_started = time.time()
            try:
                result = await asyncio.to_thread(
                    run_inference_sync,
                    worker,
                    pil_img,
                    prompt,
                    mode,
                    int(max_new_tokens),
                )
            except Exception as exc:
                log_event(
                    logging.ERROR,
                    "model_error",
                    request_id=request_id,
                    filename=filename,
                    source_width=source_width_actual,
                    source_height=source_height_actual,
                    inference_width=inference_width,
                    inference_height=inference_height,
                    message=str(exc),
                    exception_type=type(exc).__name__,
                )
                LOGGER.exception("model_error request_id=%s filename=%s", request_id, filename)
                if torch.cuda.is_available():
                    try:
                        torch.cuda.empty_cache()
                    except Exception:
                        LOGGER.exception("cuda_empty_cache_failed request_id=%s", request_id)
                return error_response(request_id, 500, "MODEL_ERROR", str(exc), True)
            model_ms = int((time.time() - model_started) * 1000)

        raw = result.get("answer", "")
        parsed = parse_results(raw, source_width_actual, source_height_actual, category)
        total_ms = int((time.time() - started) * 1000)

        content: Dict[str, Any] = {
            "request_id": request_id,
            "status": "ok",
            "image": {
                "width": source_width_actual,
                "height": source_height_actual,
                "source_width": source_width or source_width_actual,
                "source_height": source_height or source_height_actual,
                "inference_width": inference_width,
                "inference_height": inference_height,
                "source_image_sha256": source_hash,
                "inference_image_sha256": inference_hash,
            },
            "input": {
                "task": task,
                "category": category,
                "mode": mode,
                "point_mode": bool(point_mode),
                "max_new_tokens": int(max_new_tokens),
                "max_inference_pixels": request_max_inference_pixels,
                "max_inference_side": request_max_inference_side,
            },
            "prompt": prompt,
            "detections": parsed["detections"],
            "points": parsed["points"],
            "parse_warnings": parsed["parse_warnings"],
            "raw": raw if return_raw else None,
            "timing": {
                "total_ms": total_ms,
                "model_ms": model_ms,
            },
            "metadata": {
                "model_name": MODEL_NAME,
                "model_path": MODEL_PATH,
                "api_version": API_VERSION,
                "created_at": now_iso(),
                "source_image_sha256": source_hash,
                "inference_image_sha256": inference_hash,
            },
            "error": None,
        }
        _last_success_at = now_iso()
        log_event(
            logging.INFO,
            "infer_complete",
            request_id=request_id,
            filename=filename,
            detections=len(parsed["detections"]),
            points=len(parsed["points"]),
            warnings=len(parsed["parse_warnings"]),
            total_ms=total_ms,
            model_ms=model_ms,
            source_width=source_width_actual,
            source_height=source_height_actual,
            inference_width=inference_width,
            inference_height=inference_height,
            max_inference_pixels=request_max_inference_pixels,
            max_inference_side=request_max_inference_side,
        )
        return JSONResponse(status_code=200, content=content)
    finally:
        _queue_slots.release()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT)
