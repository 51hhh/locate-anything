# LocateAnything Inference Service

LocateAnything-3B 自动标注推理端。

## 目标

- GPU 设备只运行模型服务。
- 服务端暴露 HTTP API。
- 客户端上传图片并接收结构化 JSON。
- 服务端不返回可视化图片。
- 服务端不维护数据库。
- 服务端不提供画布或人工标注功能。

## 远端部署路径

```text
/home/nvidia/locate-anything/inference_api
```

## 目录结构

| 路径 | 说明 |
|---|---|
| `server/` | FastAPI 服务、LocateAnything worker、AGX 兼容 shim。 |
| `scripts/` | AGX 安装、模型下载、服务启动/停止/状态脚本。 |
| `tools/` | 本地 AGX CLI 推理和 Gradio 手工测试工具。 |
| `docs/remote-runbook.md` | 远端同步、启动、排障命令。 |
| `requirements-edge.txt` | Jetson/AGX Python 依赖清单，不包含 torch/torchvision。 |
| `logs/` | 运行时日志和 PID 文件，本地同步时可排除。 |

## 启动形式

在 AGX 上使用脚本启动：

```bash
cd /home/nvidia/locate-anything/inference_api
./scripts/start_api.sh
```

默认监听：

```text
http://0.0.0.0:8080
```

局域网访问：

```text
http://192.168.31.223:8080
```

## 首次安装 / 模型准备

```bash
cd /home/nvidia/locate-anything/inference_api
./scripts/setup_agx.sh
./scripts/download_model.sh
```

网络较差时可使用分片下载工具：

```bash
python3 scripts/fast_download_model.py
```

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| API_HOST | 0.0.0.0 | 监听地址 |
| API_PORT | 8080 | 监听端口 |
| MODEL_PATH | /home/nvidia/locate-anything/model/LocateAnything-3B | 模型路径 |
| MODEL_ID | nvidia/LocateAnything-3B | 下载模型时使用的 Hugging Face repo id |
| MAX_QUEUE_SIZE | 4 | 服务端短队列长度 |
| MAX_DECODE_PIXELS | 100000000 | 图片解码安全阈值 |
| CORS_ORIGINS | * | 允许浏览器客户端直连的来源，多个来源用逗号分隔 |
| HF_ENDPOINT | https://hf-mirror.com | Hugging Face mirror |

## API

```text
GET  /v1/health
GET  /v1/capabilities
POST /v1/infer/image
```

完整 API 合同见项目根目录的 `docs/api-spec.md`。

## 运维命令

```bash
./scripts/status_api.sh
./scripts/stop_api.sh
./scripts/start_api.sh
```

日志：

```text
logs/api_server.log
```

PID 文件：

```text
logs/api_server.pid
```

## 手工工具

CLI 推理：

```bash
python3 tools/infer_cli.py --image /path/to/image.jpg --task detection --category "person, car"
```

Gradio 手工测试：

```bash
python3 tools/web_demo.py
```

## 开发流程

1. 在本机修改代码和文档。
2. 使用 `rsync` 同步 `locate-anything-inference/` 到 AGX 的 `/home/nvidia/locate-anything/inference_api/`。
3. 使用 `sshpass` 远程检查、启动和验证。

不要直接在 AGX 上手工编辑项目文件。
