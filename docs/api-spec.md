# LocateAnything 自动标注推理接口规范草案

版本：v0.1  
日期：2026-06-10  
状态：草案，待逐项确认

## 1. 项目边界

本项目只做模型自动标注和质量验证，不做人工标注 UI。

GPU 推理端职责：

- 常驻加载 LocateAnything-3B 模型。
- 暴露 HTTP API。
- 接收图片和推理参数。
- 返回结构化预测结果。
- 不保存数据集。
- 不维护数据库。
- 不提供画布或标注功能。
- 不负责 IoU 评测。

本地客户端职责：

- 读取本地图片、视频和人工标注。
- 调用 GPU 推理端 API。
- 保存模型预测结果。
- 与人工标注做 IoU 对比和质量验证。
- 生成评测报告。

## 2. 当前 Gradio 页面字段确认

当前页面地址：

```text
http://192.168.31.223:7860/
```

当前 Gradio API 元数据地址：

```text
http://192.168.31.223:7860/gradio_api/info
```

当前公开端点：

```text
api_name: /run
```

当前输入字段：

| 页面字段 | Gradio 参数名 | 类型 | 默认值 | 允许值/范围 |
|---|---|---:|---|---|
| Input Image | image | image file | 无 | 图片 |
| Task | task | string | Detection | Detection, Grounding, OCR, GUI, Pointing |
| Category / Phrase (comma-separated) | category | string | person, car | 任意字符串，逗号分隔 |
| Decoding mode | mode | string | hybrid | hybrid, fast, slow |
| GUI: output point instead of box | point_mode | bool | false | true, false |
| Max new tokens | max_new_tokens | number | 2048 | 256 到 4096，步长 128 |

当前输出字段：

| 页面字段 | 类型 | 说明 |
|---|---|---|
| Result | image | 画好框/点的可视化图片 |
| Info | string | prompt、耗时、box/point 数量 |
| Raw model output | string | 模型原始文本输出 |

当前 Gradio 接口适合人工测试，不作为正式批量自动标注接口。

## 3. Task 语义规范

正式 API 保持与当前页面一致的 task 枚举。

```text
Detection
Grounding
OCR
GUI
Pointing
```

### 3.1 Detection

用途：按类别检测一个或多个目标。

输入：

```json
{
  "task": "Detection",
  "category": "person, car"
}
```

内部 prompt：

```text
Locate all the instances that matches the following description: person</c>car.
```

期望输出：box。

### 3.2 Grounding

用途：按自然语言短语定位目标。

输入：

```json
{
  "task": "Grounding",
  "category": "the red book"
}
```

内部 prompt：

```text
Locate all the instances that match the following description: the red book.
```

期望输出：box。

### 3.3 OCR

用途：检测图中文字区域。

输入：

```json
{
  "task": "OCR",
  "category": ""
}
```

内部 prompt：

```text
Detect all the text in box format.
```

期望输出：box。

说明：OCR 任务可能输出大量 token，推理时间显著长于 Detection/Grounding。

### 3.4 GUI

用途：定位 GUI 元素。

输入：

```json
{
  "task": "GUI",
  "category": "search button",
  "point_mode": false
}
```

内部 prompt：

```text
Locate the region that matches the following description: search button.
```

当 `point_mode=true` 时：

```text
Point to: search button.
```

期望输出：box 或 point。

### 3.5 Pointing

用途：返回目标点位。

输入：

```json
{
  "task": "Pointing",
  "category": "the ball"
}
```

内部 prompt：

```text
Point to: the ball.
```

期望输出：point。

## 4. Decoding mode 规范

允许值：

```text
fast
hybrid
slow
```

推荐策略：

| mode | 用途 | 建议 |
|---|---|---|
| fast | 简单目标、批量初筛 | 批量自动标注优先使用 |
| hybrid | 稳定性和速度平衡 | 默认模式 |
| slow | 更稳但更慢 | 仅用于疑难样本复核 |

正式客户端默认值：

```text
按 Task 推荐默认参数表决定。
```

说明：当前 Gradio 页面默认值是 `hybrid`，但正式客户端以 `4.1 Task 推荐默认参数` 为准。

### 4.1 Task 推荐默认参数

正式客户端在用户未显式指定参数时，按下表使用默认值。

| Task | 默认 mode | 默认 max_new_tokens | 默认 point_mode | 默认输出 |
|---|---|---:|---:|---|
| Detection | fast | 512 | false | rectangle |
| Grounding | hybrid | 512 | false | rectangle |
| OCR | hybrid | 4096 | false | rectangle |
| GUI | hybrid | 512 | false | rectangle |
| Pointing | fast | 256 | true | point |

说明：

- Detection 默认使用 `fast`，优先提高批量自动标注速度。
- Grounding/GUI 默认使用 `hybrid`，优先稳定性。
- OCR 默认 `4096`，避免密集文本输出被过早截断。
- Pointing 默认输出 point。
- 用户显式传入的参数优先级高于默认值。

## 5. 正式 GPU 推理端 API

基础地址示例：

```text
http://192.168.31.223:8080
```

正式推理端默认使用 `8080`。Gradio 的 `7860` 端口只保留给人工测试。

### 5.0 技术路线

第一版采用纯 HTTP API，不使用 gRPC。

推理端推荐技术栈：

```text
FastAPI + Uvicorn + Pydantic + asyncio.Queue
```

客户端推荐技术栈：

```text
httpx + JSONL 状态文件 + X-AnyLabeling 风格中间 JSON
```

版本边界：

- v1 只支持 HTTP multipart 单图同步推理。
- v1 不支持 gRPC。
- v1 不支持推理端批量并行。
- v1 不支持推理端视频流。
- gRPC、流式推理、Triton 作为后续阶段考虑。

服务端推理规则：

- GPU 端只加载一个模型实例。
- 同一时刻只执行一个模型推理任务。
- API 请求进入服务端 FIFO 队列。
- 服务端 FIFO 队列只用于吸收短时并发，不作为批量任务队列。
- 服务端默认最大队列长度为 `4`。
- 队列满时返回 `MODEL_BUSY`。
- 批量任务主队列必须放在本地客户端。

### 5.1 健康检查

```http
GET /v1/health
```

响应：

```json
{
  "status": "ok",
  "model_loaded": true,
  "model_name": "LocateAnything-3B",
  "device": "cuda",
  "queue_depth": 0
}
```

### 5.2 能力查询

```http
GET /v1/capabilities
```

响应：

```json
{
  "model": {
    "name": "LocateAnything-3B",
    "version": null
  },
  "tasks": ["Detection", "Grounding", "OCR", "GUI", "Pointing"],
  "decoding_modes": ["fast", "hybrid", "slow"],
  "max_new_tokens": {
    "min": 256,
    "max": 4096,
    "step": 128
  },
  "task_defaults": {
    "Detection": {
      "mode": "fast",
      "max_new_tokens": 512,
      "point_mode": false,
      "output": "rectangle"
    },
    "Grounding": {
      "mode": "hybrid",
      "max_new_tokens": 512,
      "point_mode": false,
      "output": "rectangle"
    },
    "OCR": {
      "mode": "hybrid",
      "max_new_tokens": 4096,
      "point_mode": false,
      "output": "rectangle"
    },
    "GUI": {
      "mode": "hybrid",
      "max_new_tokens": 512,
      "point_mode": false,
      "output": "rectangle"
    },
    "Pointing": {
      "mode": "fast",
      "max_new_tokens": 256,
      "point_mode": true,
      "output": "point"
    }
  },
  "supports_batch": false,
  "supports_video": false,
  "output_types": ["box", "point", "raw_text", "parsed_annotation"]
}
```

### 5.3 单图推理

```http
POST /v1/infer/image
Content-Type: multipart/form-data
```

表单字段：

| 字段 | 类型 | 必填 | 默认值 | 说明 |
|---|---:|---:|---|---|
| image | file | 是 | 无 | 输入图片 |
| request_id | string | 否 | 服务端生成 | 客户端图片 ID |
| task | string | 是 | Detection | Task 枚举 |
| category | string | 否 | objects | 逗号分隔类别或短语 |
| mode | string | 否 | 按 task 默认 | fast/hybrid/slow |
| point_mode | bool | 否 | 按 task 默认 | GUI 和 Pointing 任务生效 |
| max_new_tokens | int | 否 | 按 task 默认 | 256 到 4096 |
| return_raw | bool | 否 | true | 是否返回模型原始文本 |
| max_inference_pixels | int | 否 | 服务端配置 | 单次请求的推理像素上限，0 表示不按像素上限缩放 |
| max_inference_side | int | 否 | 服务端配置 | 单次请求的推理长边上限，0 表示不按长边上限缩放 |

图片输入规则：

- 业务层不限制图片格式、尺寸和宽高比例。
- 推理端只要求图片能够被正常解码为 RGB 图像。
- 推理端可按 `MAX_INFERENCE_PIXELS` / `MAX_INFERENCE_SIDE` 做内存保护缩放，但不裁剪原图。
- 客户端可在单次请求中传 `max_inference_pixels` / `max_inference_side` 覆盖默认值，用于低分辨率快跑和高分辨率重跑。
- 如果图片无法解码，返回 `INVALID_IMAGE`。
- 客户端也可自行做压缩或 resize，但必须记录原始图片尺寸和推理图片尺寸。
- 返回坐标映射到 `source_width` / `source_height`，用于直接叠加到本地原图预览。
- 必须区分原始图片和实际推理图片。
- `source_image_sha256` 表示本地原始文件 hash。
- `inference_image_sha256` 表示实际送入模型的 RGB 图像 hash。
- 只要发生服务端缩放、解码重采样或 hash 口径不同，两者就应不同。

实现层安全护栏：

- 必须捕获解码异常，不能让坏图导致服务崩溃。
- 必须限制单请求读取时间和解码时间。
- 必须对超大图做内存保护，避免 OOM。
- 推荐配置 `MAX_DECODE_PIXELS=100000000`。
- 如果超过安全阈值，返回 `INVALID_IMAGE`，错误消息说明图片超过服务端安全阈值。
- 安全阈值是服务稳定性保护，不是业务数据格式限制。

类别规则：

- `category` 允许自定义文本。
- Detection 可以传逗号分隔类别，例如 `person, car, volleyball`。
- Grounding/GUI/Pointing 可以传自然语言短语。
- 默认不做 alias 合并，不做同义词归一化。
- 模型输出的 `label` 与输入标签或模型 raw output 对应。
- 导出时的 `category_id` 由客户端根据最终类别表生成。

类别 ID 规则：

- 客户端维护 `categories.yaml`。
- 如果用户提供 `categories.yaml`，以用户文件为准。
- 如果用户未提供，客户端根据 manifest 顺序和任务输入自动生成。
- 自动生成时，按 manifest 顺序扫描输入 category/phrase，并按首次出现顺序分配 `category_id`。
- 不允许按推理完成顺序生成 `category_id`。
- 如果模型输出了输入类别之外的新 label，追加到 `categories.yaml` 末尾。
- 生成后必须写入 `categories.yaml`，后续导出和评测都以该文件为准。

示例：

```yaml
categories:
  - id: 0
    name: volleyball
  - id: 1
    name: person
```

请求示例：

```bash
curl -X POST http://192.168.31.223:8080/v1/infer/image \
  -F "image=@/path/to/image.jpg" \
  -F "request_id=image_000001" \
  -F "task=Detection" \
  -F "category=person, car" \
  -F "mode=fast" \
  -F "point_mode=false" \
  -F "max_new_tokens=512" \
  -F "max_inference_pixels=900000" \
  -F "max_inference_side=1280" \
  -F "return_raw=true"
```

响应示例：

```json
{
  "request_id": "image_000001",
  "status": "ok",
  "image": {
    "width": 1920,
    "height": 1080,
    "source_width": 1920,
    "source_height": 1080,
    "inference_width": 1920,
    "inference_height": 1080,
    "source_image_sha256": "...",
    "inference_image_sha256": "..."
  },
  "input": {
    "task": "Detection",
    "category": "volleyball",
    "mode": "fast",
    "point_mode": false,
    "max_new_tokens": 512,
    "max_inference_pixels": 900000,
    "max_inference_side": 1280
  },
  "prompt": "Locate all the instances that matches the following description: volleyball.",
  "detections": [
    {
      "type": "box",
      "label": "volleyball",
      "bbox_xyxy": [378.24, 766.8, 668.16, 976.32],
      "bbox_norm_1000": [197.0, 710.0, 348.0, 904.0],
      "score": null
    }
  ],
  "points": [],
  "raw": "<ref>volleyball</ref><box><197><710><348><904></box><|im_end|>",
  "parse_warnings": [],
  "timing": {
    "total_ms": 1290,
    "model_ms": 1290
  },
  "error": null
}
```

说明：

- `bbox_xyxy` 使用像素坐标。
- `bbox_norm_1000` 保留模型原始 0 到 1000 坐标系。
- LocateAnything 当前没有标准检测置信度，`score` 统一为 `null`。
- 正式接口默认不返回可视化图片。
- 客户端必须使用本地原始图片绘制标注框，不要求推理端返回画框后的图片。
- `raw` 用于审计、复现和调试；正式批量任务默认保留。

### 5.4 Raw output 解析规范

模型原始输出示例：

```text
<ref>volleyball</ref><box><197><710><348><904></box><|im_end|>
```

解析结果：

```json
{
  "type": "box",
  "label": "volleyball",
  "bbox_norm_1000": [197.0, 710.0, 348.0, 904.0]
}
```

归一化坐标到像素坐标的转换公式：

```text
x1 = norm_x1 / 1000 * image_width
y1 = norm_y1 / 1000 * image_height
x2 = norm_x2 / 1000 * image_width
y2 = norm_y2 / 1000 * image_height
```

例如原图为 `1920x1080`：

```text
<197><710><348><904>
=> [378.24, 766.8, 668.16, 976.32]
```

点位输出示例：

```text
<ref>volleyball</ref><box><260><300></box><|im_end|>
```

解析结果：

```json
{
  "type": "point",
  "label": "volleyball",
  "point_norm_1000": [260.0, 300.0]
}
```

点位到像素坐标的转换公式：

```text
x = norm_x / 1000 * image_width
y = norm_y / 1000 * image_height
```

解析约束：

- `<ref>...</ref>` 后接的 `<box>...</box>` 归属该 label。
- 4 个数字表示 box。
- 2 个数字表示 point。
- `<box>None</box>` 表示该 label 未检测到目标。
- 服务端应返回解析后的结构化结果，客户端不应该只依赖 raw 文本。
- 如果模型推理成功但 raw 解析失败，响应仍可为 `status=ok`，但必须返回 `parse_warnings`。
- 解析失败时 `detections=[]`、`points=[]`，并保留 `raw`。
- 像素坐标必须裁剪到图片边界内。
- `x1/x2` 范围必须在 `[0, image_width]`。
- `y1/y2` 范围必须在 `[0, image_height]`。
- 如果模型返回 `x2 < x1` 或 `y2 < y1`，服务端必须先交换顺序再裁剪。
- 不省略小数，不强制取整。
- 内部中间格式保留浮点精度。
- 只有在导出到特定格式时，才按目标格式要求做取整或字符串格式化。

## 6. 本地客户端规范

本地客户端不是 Web 服务，优先做命令行工具。

### 6.1 数据集 manifest

建议输入为 JSONL：

```json
{"image_id":"image_000001","path":"/data/images/000001.jpg","width":1920,"height":1080}
{"image_id":"image_000002","path":"/data/images/000002.jpg","width":1920,"height":1080}
```

字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---:|---:|---|
| image_id | string | 是 | 全局唯一图片 ID |
| path | string | 是 | 本地图片路径 |
| width | int | 否 | 图片宽度 |
| height | int | 否 | 图片高度 |
| source_image_sha256 | string | 否 | 原始图片 hash，客户端可预先计算 |
| video_id | string | 否 | 来自视频时填写 |
| frame_index | int | 否 | 来自视频时填写 |
| timestamp_ms | int | 否 | 来自视频时填写 |

### 6.2 批量推理命令

建议命令：

```bash
la-infer-dataset \
  --server http://192.168.31.223:8080 \
  --manifest dataset.jsonl \
  --task Detection \
  --category "person, car" \
  --mode fast \
  --max-new-tokens 512 \
  --out predictions.jsonl \
  --concurrency 2
```

客户端行为：

- 逐图读取。
- 发送 HTTP 请求。
- 每完成一张立即追加写入 `predictions.jsonl`。
- 根据 `image_id` 支持断点续跑。
- GPU 模型推理不并行，推理端按队列串行执行。
- 客户端可以并发做文件读取、哈希计算、请求准备，但实际推理任务进入服务端队列。
- 客户端维护已完成队列、未完成队列、错误队列。
- 失败任务按策略重试，超过重试次数后进入错误队列。
- 相同 `source_image_sha256` 的图片去重，避免重复推理。

推荐客户端项目目录：

```text
project/
  images/
  xany_labels/
  exports/
  run_state/
    pending.jsonl
    running.jsonl
    completed.jsonl
    failed.jsonl
    skipped.jsonl
    image_hash_index.json
  predictions.jsonl
  categories.yaml
  manifest.jsonl
```

目录说明：

| 路径 | 说明 |
|---|---|
| images/ | 本地原始图片 |
| xany_labels/ | X-AnyLabeling 风格中间 JSON，每图一个 |
| exports/ | YOLO/COCO/VOC/LabelMe 等导出结果 |
| run_state/ | 批量推理队列状态 |
| predictions.jsonl | 批量推理原始结果日志 |
| categories.yaml | 类别名到 category_id 的映射 |
| manifest.jsonl | 数据集输入清单 |

### 6.2.1 客户端队列规范

客户端必须维护以下状态集合：

| 队列 | 状态 | 说明 |
|---|---|---|
| pending | 未完成 | 尚未推理或等待重试 |
| running | 进行中 | 已发送到推理端，等待结果 |
| completed | 已完成 | 推理成功并已写入中间格式 |
| failed | 错误 | 超过重试次数或不可恢复错误 |
| skipped | 跳过 | 因哈希去重或已存在结果而跳过 |

推荐本地状态文件：

```text
run_state/
  pending.jsonl
  running.jsonl
  completed.jsonl
  failed.jsonl
  skipped.jsonl
  image_hash_index.json
```

队列规则：

- 每个任务必须有稳定的 `image_id`。
- 每个任务必须计算 `source_image_sha256`。
- 每次上传推理前必须计算 `inference_image_sha256`。
- 如果 `source_image_sha256` 已有成功结果，直接复用模型结果并写入 `skipped`。
- 复用结果时必须为当前 `image_id` 生成独立的中间 JSON。
- 复用结果时必须重写 `imagePath`、`metadata`、`source_image_sha256` 和 `image_id` 相关字段。
- `running` 中的任务在客户端重启后应回到 `pending`。
- `completed` 中的任务不重复推理。
- `failed` 中记录完整错误信息。
- 可重试错误：`MODEL_BUSY`、`MODEL_ERROR`、`TIMEOUT`、网络超时。
- 不可重试错误：`INVALID_TASK`、`INVALID_MODE`、`INVALID_IMAGE`、`INVALID_MAX_NEW_TOKENS`。

重试规则：

- 默认最大重试次数固定为 `3`。
- 使用指数退避。
- 推荐退避间隔为 `2s -> 5s -> 10s`。
- 每次失败必须记录 attempt、错误码、错误消息和时间。
- 超过最大重试次数后进入 `failed` 队列。
- `MODEL_BUSY` 必须重试，不直接判定失败。

错误记录示例：

```json
{
  "image_id": "image_000001",
  "source_image_sha256": "...",
  "inference_image_sha256": "...",
  "attempt": 3,
  "error": {
    "code": "TIMEOUT",
    "message": "request timeout after 60s",
    "retryable": true
  },
  "created_at": "2026-06-10T17:30:00+08:00"
}
```

### 6.3 预测结果 JSONL

每行保存一个推理结果：

```json
{
  "image_id": "image_000001",
  "request_id": "image_000001",
  "status": "ok",
  "source_image_sha256": "...",
  "inference_image_sha256": "...",
  "detections": [
    {
      "type": "box",
      "label": "person",
      "bbox_xyxy": [100.0, 120.0, 300.0, 640.0],
      "bbox_norm_1000": [52.1, 111.1, 156.3, 592.6],
      "score": null
    }
  ],
  "points": [],
  "parse_warnings": [],
  "timing": {
    "total_ms": 6820
  }
}
```

### 6.4 客户端本地显示标注框

客户端显示标注结果时，必须使用本地原始图片和推理端返回的结构化坐标进行绘制。

禁止方案：

- 推理端返回可视化图片。
- 推理端把原图和结果图都传回客户端。
- 客户端只保存截图，不保存结构化框信息。

推荐方案：

1. 客户端读取原始图片。
2. 客户端读取 `predictions.jsonl` 中的 `bbox_xyxy` 或 `point_xy`。
3. 客户端在本地渲染矩形框、点和 label。
4. 客户端保存结构化标注结果。
5. 需要预览图时，由客户端本地临时生成。

这样可以避免网络传输可视化图片，同时保证后续能导出 YOLO、COCO、VOC 等格式。

### 6.5 中间标注格式

中间标注格式参考 X-AnyLabeling 的实现，采用每张图片一个 JSON 文件的结构。

JSONL 仍可作为批处理日志和索引使用，但不作为最终中间标注格式。正式中间产物应为 X-AnyLabeling 风格 JSON，便于后续统一导出 YOLO、COCO、VOC、LabelMe 等格式。

原则：

- 参考 X-AnyLabeling/LabelMe 风格，而不是完全受单一工具限制。
- 中间格式优先保证精度、可追溯性和可导出性。
- 所有坐标使用 float 保存，不截断小数。
- `shapes.points` 用于兼容显示和编辑。
- `attributes.bbox_*` 用于无损评测、统计和导出。
- `imageData` 默认保持 `null`，不把图片内嵌进 JSON。

参考项目：

```text
https://github.com/CVHub520/X-AnyLabeling
```

单图中间标注文件示例：

```json
{
  "version": "locate-anything-auto-label-v0.1",
  "flags": {},
  "checked": false,
  "shapes": [
    {
      "label": "volleyball",
      "score": null,
      "points": [
        [378.24, 766.8],
        [668.16, 976.32]
      ],
      "group_id": null,
      "description": "",
      "difficult": false,
      "shape_type": "rectangle",
      "flags": {},
      "attributes": {
        "source": "model",
        "model": "LocateAnything-3B",
        "task": "Detection",
        "category": "volleyball",
        "category_id": 1,
        "bbox_xyxy": [378.24, 766.8, 668.16, 976.32],
        "bbox_xywh": [378.24, 766.8, 289.92, 209.52],
        "bbox_yolo": [0.2725, 0.8070, 0.1510, 0.1940],
        "bbox_norm_1000": [197.0, 710.0, 348.0, 904.0],
        "raw": "<ref>volleyball</ref><box><197><710><348><904></box><|im_end|>"
      }
    }
  ],
  "imagePath": "000001.jpg",
  "imageData": null,
  "imageHeight": 1080,
  "imageWidth": 1920,
  "metadata": {
    "model_name": "LocateAnything-3B",
    "model_path": "/home/nvidia/locate-anything/model/LocateAnything-3B",
    "api_version": "v1",
    "created_at": "2026-06-10T17:30:00+08:00",
    "source_image_sha256": "...",
    "inference_image_sha256": "...",
    "timing": {
      "total_ms": 1290,
      "model_ms": 1290
    }
  }
}
```

字段说明：

| 字段 | 说明 |
|---|---|
| version | 中间格式版本 |
| flags | 图片级标记，默认空对象 |
| checked | 是否人工审核过，自动标注默认 `false` |
| shapes | 标注数组 |
| imagePath | 原始图片相对路径或文件名 |
| imageData | 默认 `null`，不内嵌图片，避免文件变大 |
| imageHeight/imageWidth | 原图尺寸 |
| metadata | 本项目扩展元数据，用于复现和审计 |
| shape.label | 类别或短语 |
| shape.score | LocateAnything 暂无置信度，填 `null` |
| shape.points | rectangle 使用两个对角点；point 使用一个点 |
| shape.group_id | 分组 ID，默认 `null` |
| shape.description | 备注，默认空字符串 |
| shape.difficult | 是否困难样本，默认 `false` |
| shape.shape_type | `rectangle` 或 `point` |
| shape.flags | shape 级标记，默认空对象 |
| shape.attributes | 扩展元数据，保存导出和评测所需字段 |

矩形框 shape 约定：

```json
{
  "label": "volleyball",
  "points": [[378.24, 766.8], [668.16, 976.32]],
  "shape_type": "rectangle"
}
```

点位 shape 约定：

```json
{
  "label": "volleyball",
  "points": [[499.2, 324.0]],
  "shape_type": "point"
}
```

扩展元数据统一放在 `attributes` 中：

| attributes 字段 | 说明 |
|---|---|
| source | `model` 或 `manual` |
| model | 模型名 |
| task | Detection/Grounding/OCR/GUI/Pointing |
| category | 原始 category/phrase |
| category_id | 导出 YOLO/COCO 时使用 |
| bbox_xyxy | 像素坐标 `[x1, y1, x2, y2]` |
| bbox_xywh | 像素坐标 `[x, y, width, height]` |
| bbox_yolo | YOLO 归一化 `[cx, cy, w, h]` |
| bbox_norm_1000 | LocateAnything 原始 0 到 1000 坐标 |
| raw | 可选，模型原始输出片段 |

YOLO 坐标转换：

```text
cx = ((x1 + x2) / 2) / image_width
cy = ((y1 + y2) / 2) / image_height
w = (x2 - x1) / image_width
h = (y2 - y1) / image_height
```

COCO bbox 转换：

```text
x = x1
y = y1
width = x2 - x1
height = y2 - y1
```

### 6.6 导出格式

X-AnyLabeling 兼容中间格式应支持导出：

| 格式 | 用途 | box 表示 |
|---|---|---|
| YOLO v5/v8 | 训练 YOLO 系列检测模型 | `class_id cx cy w h`，均为 0 到 1 归一化 |
| COCO | 标准检测评测和训练 | `instances_train.json` / `instances_val.json`，`bbox: [x, y, width, height]` |
| VOC | XML 标注格式 | 每图一个 XML，`xmin, ymin, xmax, ymax` |
| LabelMe | 普通 LabelMe 兼容交换 | rectangle points |
| CSV | 快速检查和统计 | 一行一个框 |

导出约束：

- 导出时必须使用统一的 `category_id` 映射表。
- 不同任务输出的 label 需要先映射到规范类别名。
- `Pointing` 结果默认不导出到 YOLO/COCO 检测格式，除非指定点转框策略。
- OCR 框可导出为 COCO/VOC/CSV，但不一定适合 YOLO 检测训练。
- `imageData` 默认保持 `null`，导出器从 `imagePath` 找原图。
- 导出器以 `shapes` 为主，不依赖 `attributes.bbox_*`；`attributes` 中的 bbox 字段用于评测、调试和快速统计。

### 6.7 可追溯性字段

为了以后复现推理结果，每个中间标注文件或每个 shape 的 `attributes` 中必须记录以下字段：

| 字段 | 建议位置 | 说明 |
|---|---|---|
| model_name | image-level 或 shape.attributes | 模型名称 |
| model_path | image-level 或 shape.attributes | 模型路径 |
| api_version | image-level 或 shape.attributes | 推理 API 版本 |
| task | shape.attributes | Task |
| category | shape.attributes | 输入 category/phrase |
| mode | shape.attributes | Decoding mode |
| max_new_tokens | shape.attributes | 生成 token 上限 |
| raw | shape.attributes | 模型原始输出 |
| timing | image-level 或 shape.attributes | 推理耗时 |
| created_at | image-level 或 shape.attributes | 生成时间 |
| source_image_sha256 | image-level | 原始图片哈希 |
| inference_image_sha256 | image-level | 实际推理图片哈希 |

推荐 image-level 元数据：

```json
{
  "metadata": {
    "model_name": "LocateAnything-3B",
    "model_path": "/home/nvidia/locate-anything/model/LocateAnything-3B",
    "api_version": "v1",
    "created_at": "2026-06-10T17:30:00+08:00",
    "source_image_sha256": "...",
    "inference_image_sha256": "...",
    "timing": {
      "total_ms": 1290,
      "model_ms": 1290
    }
  }
}
```

说明：

- `metadata` 是本项目扩展字段。
- 导出 YOLO/COCO/VOC 时可以忽略 `metadata`。
- 保留 `metadata` 不影响中间格式的可读性和可追溯性。
- 如果需要导出严格 LabelMe 兼容 JSON，可以移除 top-level `metadata`，或将必要信息折叠到 `flags` 中。
- 本项目内部读写必须保留 `metadata`。

## 7. IoU 评测规范

IoU 评测属于后续阶段，不作为第一版推理 API 和批量自动标注的阻塞项。

本地评测命令建议：

```bash
la-eval-iou \
  --gt manual_labels.jsonl \
  --pred predictions.jsonl \
  --iou-thresholds 0.5,0.75 \
  --out eval_report.json
```

评测流程：

1. 按 `image_id` 对齐人工标注和模型预测。
2. 按 `label` 分组。
3. 计算预测框与 GT 框的 IoU 矩阵。
4. 做一对一匹配。
5. 输出 TP、FP、FN、precision、recall、mean IoU。

基础评测指标：

| 指标 | 说明 |
|---|---|
| IoU@0.5 TP/FP/FN | 阈值 0.5 下匹配结果 |
| IoU@0.75 TP/FP/FN | 阈值 0.75 下匹配结果 |
| precision | TP / (TP + FP) |
| recall | TP / (TP + FN) |
| mean_iou_matched | 成功匹配样本的平均 IoU |

后续可选：

- COCO AP。
- 按类别统计。
- 按图片统计。
- 按任务统计。
- 错误样本列表。

## 8. 视频输入规范

当前正式 API v1 不直接支持视频推理。

推荐做法：

1. 本地客户端从视频抽帧。
2. 每个抽出的帧作为普通图片调用 `/v1/infer/image`。
3. 使用 `video_id`、`frame_index`、`timestamp_ms` 保留来源信息。
4. 结果仍保存到 `predictions.jsonl`。

不建议将图片数据集编码成视频流后发送。

原因：

- 会丢失图片级 ID。
- 会增加帧号和原图映射复杂度。
- 视频压缩可能影响框位置。
- 当前模型推理速度远慢于网络传输，视频流不能解决主要瓶颈。

## 9. 错误响应规范

失败响应：

```json
{
  "request_id": "image_000001",
  "status": "error",
  "error": {
    "code": "INVALID_TASK",
    "message": "task must be one of Detection, Grounding, OCR, GUI, Pointing",
    "retryable": false
  }
}
```

错误码：

| HTTP status | code | retryable | 说明 |
|---:|---|---:|---|
| 400 | INVALID_TASK | false | task 不合法 |
| 400 | INVALID_MODE | false | mode 不合法 |
| 400 | INVALID_IMAGE | false | 图片无法解码或超过安全阈值 |
| 400 | INVALID_MAX_NEW_TOKENS | false | token 范围不合法 |
| 429 | MODEL_BUSY | true | 队列满或服务繁忙 |
| 500 | MODEL_ERROR | true | 模型推理异常 |
| 504 | TIMEOUT | true | 推理超时 |

客户端重试判断规则：

- 优先读取 JSON 中的 `error.retryable`。
- 如果响应不是合法 JSON，则根据 HTTP status 判断。
- `429`、`500`、`502`、`503`、`504` 可重试。
- `400` 不重试。

## 10. 后续阶段事项

以下内容不阻塞第一版推理端和客户端实现：

1. IoU 评测阶段再确定 greedy 或 Hungarian 匹配。
2. gRPC 或流式推理作为 v2 能力评估。
3. Triton Python backend 作为生产化部署选项评估。
4. 视频抽帧策略在视频数据集接入时再定。
