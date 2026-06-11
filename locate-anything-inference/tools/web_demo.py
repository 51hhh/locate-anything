#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
web_demo.py - Gradio web demo for LocateAnything-3B on Jetson AGX Orin.

A clean re-implementation of the official HF Space demo WITHOUT the ZeroGPU
("spaces") dependency, so it runs on a local GPU and is reachable over LAN:

    http://<device-ip>:7860

Launch:
    python3 tools/web_demo.py
    # or pick a port:  GRADIO_PORT=7861 python3 tools/web_demo.py
"""
import os
import re
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

SERVER_DIR = Path(__file__).resolve().parents[1] / "server"
sys.path.insert(0, str(SERVER_DIR))

import numpy as np
import torch
import gradio as gr
from PIL import Image, ImageDraw, ImageFont

from locateanything_worker import LocateAnythingWorker

MODEL_PATH = os.environ.get("MODEL_PATH", "nvidia/LocateAnything-3B")
PORT = int(os.environ.get("GRADIO_PORT", "7860"))

# ---- lazy global worker (load once) ----
_WORKER = None


def get_worker():
    global _WORKER
    if _WORKER is None:
        print(f"[info] loading model {MODEL_PATH} ...")
        t0 = time.time()
        _WORKER = LocateAnythingWorker(MODEL_PATH)
        print(f"[info] model loaded in {time.time() - t0:.1f}s")
    return _WORKER


_COLORS = [
    (8, 145, 178), (220, 38, 38), (22, 163, 74), (37, 99, 235),
    (217, 119, 6), (147, 51, 234),
]


def _color(label: str):
    return _COLORS[sum(ord(c) for c in label) % len(_COLORS)]


def _font(size=20):
    for name in ("DejaVuSans-Bold.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except Exception:
            continue
    return ImageFont.load_default()


def parse_results(text: str, category_str: str = ""):
    """Parse <ref>label</ref> + <box>...</box> (4-int box or 2-int point)."""
    results = []
    expected = [c.strip() for c in category_str.split("</c>") if c.strip()]
    pattern = r"(<ref>.*?</ref>)|(<box>.*?</box>)"
    current_label = None
    for m in re.finditer(pattern, text, flags=re.IGNORECASE | re.DOTALL):
        token = m.group(0)
        if token.lower().startswith("<ref>"):
            lab = re.sub(r"</?ref>", "", token, flags=re.IGNORECASE).strip()
            if lab:
                current_label = lab
        else:
            content = re.sub(r"</?box>", "", token, flags=re.IGNORECASE)
            nums = re.findall(r"<\s*([0-9]+(?:\.[0-9]+)?)\s*>", content)
            coords = [float(n) for n in nums]
            if not coords:
                continue
            label = current_label or (expected[0] if expected else "object")
            if len(coords) == 4:
                results.append({"type": "box", "coords": coords, "label": label})
            elif len(coords) == 2:
                results.append({"type": "point", "coords": coords, "label": label})
    return results


def draw_on_image(pil_img: Image.Image, results):
    img = pil_img.convert("RGBA")
    overlay = Image.new("RGBA", img.size, (255, 255, 255, 0))
    d = ImageDraw.Draw(overlay)
    font = _font(20)
    w, h = img.size

    for res in results:
        label = res.get("label", "object")
        color = _color(label)
        if res["type"] == "point":
            cx = max(0, min(w, res["coords"][0] * w / 1000))
            cy = max(0, min(h, res["coords"][1] * h / 1000))
            r = 9
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color + (255,), outline="white", width=2)
            d.text((cx + 12, cy - 10), label, fill="white", font=font)
        else:
            c = res["coords"]
            if len(c) < 4:
                continue
            x1 = max(0, min(w, c[0] * w / 1000))
            y1 = max(0, min(h, c[1] * h / 1000))
            x2 = max(0, min(w, c[2] * w / 1000))
            y2 = max(0, min(h, c[3] * h / 1000))
            x1, x2 = min(x1, x2), max(x1, x2)
            y1, y2 = min(y1, y2), max(y1, y2)
            d.rectangle([x1, y1, x2, y2], fill=color + (60,), outline=color + (255,), width=4)
            tb = d.textbbox((0, 0), label, font=font)
            tw, th = tb[2] - tb[0], tb[3] - tb[1]
            ty = y1 - th - 8 if y1 - th - 8 > 0 else y2 + 2
            d.rectangle([x1, ty, x1 + tw + 10, ty + th + 8], fill=color + (255,))
            d.text((x1 + 5, ty + 3), label, fill="white", font=font)

    return Image.alpha_composite(img, overlay).convert("RGB")


def build_prompt(task: str, category: str, point_mode: bool) -> str:
    cats = "</c>".join(c.strip() for c in category.split(",") if c.strip()) or "objects"
    if task == "Detection":
        return f"Locate all the instances that matches the following description: {cats}."
    if task == "Grounding":
        return f"Locate all the instances that match the following description: {cats}."
    if task == "OCR":
        return "Detect all the text in box format."
    if task == "GUI":
        return f"Point to: {cats}." if point_mode else f"Locate the region that matches the following description: {cats}."
    if task == "Pointing":
        return f"Point to: {cats}."
    return f"Locate all the instances that matches the following description: {cats}."


def run(image, task, category, mode, point_mode, max_new_tokens):
    if image is None:
        return None, "Please upload an image.", ""
    pil = image if isinstance(image, Image.Image) else Image.fromarray(image)
    pil = pil.convert("RGB")

    prompt = build_prompt(task, category, point_mode)
    category_str = "</c>".join(c.strip() for c in category.split(",") if c.strip())

    worker = get_worker()
    t0 = time.time()
    result = worker.predict(pil, prompt, generation_mode=mode, max_new_tokens=int(max_new_tokens))
    dt = time.time() - t0
    answer = result["answer"]

    parsed = parse_results(answer, category_str)
    vis = draw_on_image(pil, parsed)

    n_box = sum(1 for r in parsed if r["type"] == "box")
    n_pt = sum(1 for r in parsed if r["type"] == "point")
    info = f"prompt: {prompt}\ntime: {dt:.2f}s | boxes: {n_box} | points: {n_pt}"
    if "stats" in result:
        info += f"\nstats: {result['stats']}"
    return vis, info, answer


def build_ui():
    with gr.Blocks(title="LocateAnything-3B (AGX Orin)") as demo:
        gr.Markdown("# LocateAnything-3B - Visual Grounding Demo\nRunning locally on Jetson AGX Orin.")
        with gr.Row():
            with gr.Column(scale=1):
                image_in = gr.Image(type="pil", label="Input Image")
                task = gr.Radio(
                    ["Detection", "Grounding", "OCR", "GUI", "Pointing"],
                    value="Detection", label="Task",
                )
                category = gr.Textbox(
                    label="Category / Phrase (comma-separated)",
                    value="person, car",
                    placeholder="e.g. person, car  OR  the red book",
                )
                mode = gr.Radio(["hybrid", "fast", "slow"], value="hybrid", label="Decoding mode")
                point_mode = gr.Checkbox(label="GUI: output point instead of box", value=False)
                max_new_tokens = gr.Slider(256, 4096, value=2048, step=128, label="Max new tokens")
                run_btn = gr.Button("Run Inference", variant="primary")
            with gr.Column(scale=1):
                image_out = gr.Image(type="pil", label="Result")
                info_out = gr.Textbox(label="Info", lines=4)
                raw_out = gr.Textbox(label="Raw model output", lines=6)

        run_btn.click(
            run,
            inputs=[image_in, task, category, mode, point_mode, max_new_tokens],
            outputs=[image_out, info_out, raw_out],
        )
    return demo


if __name__ == "__main__":
    print(f"[info] torch={torch.__version__} cuda_available={torch.cuda.is_available()}")
    demo = build_ui()
    demo.queue().launch(server_name="0.0.0.0", server_port=PORT, show_error=True)
