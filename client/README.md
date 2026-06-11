# LocateAnything Client

React/Vite UI for the LocateAnything GPU inference API.

The AGX inference service lives in `../locate-anything-inference/`. The shared
HTTP contract lives in `../docs/api-spec.md`.

## Stack

- React 19 + TypeScript + Vite for the UI shell.
- `@cloudflare/kumo` for Cloudflare-style components and tokens. The app imports `@cloudflare/kumo/styles/standalone` because this project does not run its own Tailwind pipeline.
- `lucide-react` for compact tool icons.
- Direct HTTP multipart calls to the GPU API v1. In dev, Vite proxies `/gpu-api` to `http://192.168.31.223:8080` to avoid browser CORS blocking.

Visible buttons, text inputs, selects, checkboxes, tabs, and tables use Kumo components.

The browser UI covers service connection, capabilities, single-image inference, local overlay rendering, manifest-driven batch inference, hash-based duplicate skipping, standard-label review, and export downloads for:

- `predictions.jsonl`
- `categories.yaml`
- X-AnyLabeling-style JSON files packed into `locate-anything-labels.zip`
- IoU review reports and final reviewed X-AnyLabeling labels

Browser exports are download-based. If the workflow must write directly into an existing dataset directory without browser prompts, add a Python local client core in the next phase.

The Queue page shows the active batch queue, processing state, unfinished items, completed/skipped items, errors, and recent processing history.

The Review page imports existing standard labels from X-AnyLabeling/LabelMe JSON,
COCO JSON, or prediction-style JSONL, computes label-aware IoU against current
batch model predictions, and stores review decisions in browser local storage.
Use `Save project` to write a persistent local folder through the browser File
System Access API when available; otherwise the app downloads a project JSON
snapshot that can be imported again through `Import labels`.

## Commands

```bash
cd client
npm install
npm run dev
```

The default GPU API target is `/gpu-api`, proxied by Vite to `http://192.168.31.223:8080`.
