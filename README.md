# LocateAnything Workspace

This workspace is split into a browser client and an AGX inference service.

## Layout

| Path | Purpose |
|---|---|
| `client/` | React/Vite browser UI for single-image inference, batch queues, previews, standard-label review, history, and exports. |
| `local-client/` | Persistent Python batch runner, run-state writer, and dataset exporters. |
| `locate-anything-inference/` | FastAPI inference service and AGX operational scripts. Sync this directory to the AGX. |
| `docs/` | Shared project documentation, including the API contract used by both sides. |
| `assets/examples/` | Local example outputs and screenshots used for reference. |

## Client

```bash
cd client
npm install
npm run dev
```

The dev server proxies `/gpu-api` to `http://192.168.31.223:8080`.

## Local Batch Client

Install the local client dependency:

```bash
python3 -m pip install -r local-client/requirements.txt
```

```bash
PYTHONPATH=local-client python3 -m la_batch.cli infer-dataset \
  --server http://192.168.31.223:8080 \
  --images ./images \
  --task Detection \
  --category "person, car" \
  --out ./runs/demo
```

Run local checks:

```bash
./local-client/scripts/run_tests.sh
```

Run a real AGX smoke check with the bundled table image:

```bash
./local-client/scripts/smoke_agx.sh
```

## Inference Service

The AGX service directory is expected at:

```text
/home/nvidia/locate-anything/inference_api
```

Start it on the AGX:

```bash
cd /home/nvidia/locate-anything/inference_api
./scripts/start_api.sh
```

Check it from the AGX:

```bash
./scripts/status_api.sh
curl -s http://127.0.0.1:8080/v1/health
```

## Shared API Contract

See `docs/api-spec.md`.
