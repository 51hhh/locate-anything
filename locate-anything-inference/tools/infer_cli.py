#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
infer_cli.py - Command-line inference for LocateAnything-3B on Jetson AGX Orin.

Usage examples:
  python3 tools/infer_cli.py --image /path/to/person.jpg --task detection --category "person,car"
  python3 tools/infer_cli.py --image /path/to/ocr.jpg --task ocr
  python3 tools/infer_cli.py --image /path/to/book.jpg --task grounding --category "the red book"
  python3 tools/infer_cli.py --image /path/to/ui.png --task gui --category "search button" --point

The model is downloaded from the HF mirror on first run (set via HF_ENDPOINT).
"""
import argparse
import os
import sys
import time
from pathlib import Path

# Default to the mirror reachable from this device; can be overridden in env.
os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

SERVER_DIR = Path(__file__).resolve().parents[1] / "server"
sys.path.insert(0, str(SERVER_DIR))

import torch
from PIL import Image, ImageDraw, ImageFont

from locateanything_worker import LocateAnythingWorker


def build_prompt(task: str, category: str, point: bool) -> str:
    cats = "</c>".join(c.strip() for c in category.split(",") if c.strip())
    if not cats:
        cats = "objects"
    if task == "detection":
        return f"Locate all the instances that matches the following description: {cats}."
    if task == "grounding":
        return f"Locate all the instances that match the following description: {cats}."
    if task == "ocr":
        return "Detect all the text in box format."
    if task == "gui":
        if point:
            return f"Point to: {cats}."
        return f"Locate the region that matches the following description: {cats}."
    if task == "pointing":
        return f"Point to: {cats}."
    return f"Locate all the instances that matches the following description: {cats}."


def draw(image: Image.Image, answer: str):
    """Draw boxes and points parsed from the answer onto a copy of image."""
    img = image.convert("RGB").copy()
    d = ImageDraw.Draw(img)
    w, h = img.size
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", 18)
    except Exception:
        font = ImageFont.load_default()

    boxes = LocateAnythingWorker.parse_boxes(answer, w, h)
    for b in boxes:
        d.rectangle([b["x1"], b["y1"], b["x2"], b["y2"]], outline=(220, 38, 38), width=3)

    # Points use a 2-int <box> pattern; only draw those not already part of a 4-int box.
    import re
    point_spans = []
    for m in re.finditer(r"<box><(\d+)><(\d+)></box>", answer):
        x = int(m.group(1)) / 1000 * w
        y = int(m.group(2)) / 1000 * h
        point_spans.append((x, y))
    for (x, y) in point_spans:
        r = 8
        d.ellipse([x - r, y - r, x + r, y + r], fill=(37, 99, 235), outline="white", width=2)

    return img, boxes, point_spans


def main():
    ap = argparse.ArgumentParser(description="LocateAnything CLI inference")
    ap.add_argument("--image", required=True, help="path to input image")
    ap.add_argument("--task", default="detection",
                    choices=["detection", "grounding", "ocr", "gui", "pointing"])
    ap.add_argument("--category", default="objects",
                    help="comma-separated categories / phrase")
    ap.add_argument("--point", action="store_true", help="GUI: output point instead of box")
    ap.add_argument("--mode", default="hybrid", choices=["fast", "slow", "hybrid"])
    ap.add_argument("--model", default=os.environ.get("MODEL_PATH", "nvidia/LocateAnything-3B"))
    ap.add_argument("--max-new-tokens", type=int, default=2048)
    ap.add_argument("--out", default="output.png", help="path to save visualization")
    args = ap.parse_args()

    if not os.path.exists(args.image):
        print(f"[ERROR] image not found: {args.image}", file=sys.stderr)
        sys.exit(1)

    print(f"[info] HF_ENDPOINT={os.environ.get('HF_ENDPOINT')}")
    print(f"[info] torch={torch.__version__} cuda_available={torch.cuda.is_available()}")
    if torch.cuda.is_available():
        print(f"[info] device={torch.cuda.get_device_name(0)}")
    else:
        print("[warn] CUDA not available - inference will be very slow on CPU")

    print(f"[info] loading model: {args.model}")
    t0 = time.time()
    worker = LocateAnythingWorker(args.model)
    print(f"[info] model loaded in {time.time() - t0:.1f}s")

    image = Image.open(args.image).convert("RGB")
    prompt = build_prompt(args.task, args.category, args.point)
    print(f"[info] prompt: {prompt}")

    t1 = time.time()
    result = worker.predict(image, prompt, generation_mode=args.mode,
                            max_new_tokens=args.max_new_tokens)
    dt = time.time() - t1
    answer = result["answer"]

    print("\n===== RAW ANSWER =====")
    print(answer)
    print("======================")
    if "stats" in result:
        print(f"[stats] {result['stats']}")
    print(f"[info] inference took {dt:.2f}s")

    vis, boxes, points = draw(image, answer)
    vis.save(args.out)
    print(f"[info] parsed {len(boxes)} boxes, {len(points)} points")
    print(f"[info] visualization saved to: {args.out}")


if __name__ == "__main__":
    main()
