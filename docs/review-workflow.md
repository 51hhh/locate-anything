# Review Workflow

This workflow compares existing standard labels with LocateAnything inference output, then exports corrected final labels.

## Data Sources

Use stable `image_id` values as the join key. The client resolves labels through the loaded manifest first, then falls back to normalized paths and basenames. Duplicate basenames are safe when the manifest path is unique.

Supported standard-label imports:

| Format | Files | Notes |
|---|---|---|
| X-Any / LabelMe | `*.json` | Uses `metadata.image_id` or `imagePath` when present. |
| COCO | `instances.json` | Uses `images[].file_name` and category ids. |
| YOLO | `labels/*.txt` plus `classes.txt` or `*.yaml` | Class ids must exist in the category map. Unknown ids are imported as issues. |
| VOC | `*.xml` | Uses `<path>` or `<filename>` and bbox object tags. |
| Predictions JSONL | `*.jsonl` / `*.ndjson` | Useful for reimporting model output as labels. |

## Persistence

The Web client stores review state in IndexedDB under `locate-anything-review`, not localStorage. This state includes:

- manual standard labels
- review decisions and undo history
- category mappings
- final-label edits
- IoU threshold
- quality policy (`autoAcceptIou`, `minBoxArea`)

Use **Save project** to write a portable project directory when the browser supports the File System Access API. Otherwise the client downloads a project ZIP with the same structure.

```text
project/
  project.json
  manifest.jsonl
  predictions.jsonl
  failed.jsonl
  eval/
    report.json
    validation.json
    matches.jsonl
    category_summary.json
  review/
    decisions.jsonl
    decision_history.json
    category_mapping.json
  manual_labels/xany/
  final_labels/xany/
  exports/
    yolo/
    coco/
    voc/
    labelme/
    annotations.csv
```

## Local Project Sidecar

For local disk integration without browser directory access, start the stdlib sidecar:

```bash
PYTHONPATH=local-client python3 -m la_batch.cli project-server \
  --root ./runs \
  --host 127.0.0.1 \
  --port 8765 \
  --allow-origin http://localhost:5173
```

The service prints a JSON line with a generated `token`. Paste the sidecar URL, token, and project name into the Web client's **Projects** page. Use `--token` when you want a stable token.

Project files loaded from the sidecar cannot carry browser `File` handles. After loading a project, use **Bind images** on the Projects page and choose the local image directory. The client rebinds files by manifest path, basename, and suffix while preserving queue status and existing inference results.

Endpoints:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Service health and root directory. |
| `GET` | `/projects` | List projects under the service root. |
| `GET` | `/project?project=demo` | Project summary, queue counts, review metadata, eval totals. |
| `GET` | `/project/file?project=demo&file=project.json` | Read one text file inside the project. |
| `POST` | `/project/save` | Write text files under a project directory. |

All endpoints require `Authorization: Bearer <token>` or `X-LA-Project-Token`, and browser origins must match the configured `--allow-origin` list.

`POST /project/save` body:

```json
{
  "project": "demo",
  "files": [
    { "path": "project.json", "content": "{...}\n" },
    { "path": "eval/report.json", "content": "{...}\n" }
  ]
}
```

All paths are constrained under `--root` and the target project.

## Evaluation Logic

Evaluation runs after category mapping and quality filtering:

1. Category mappings rename equivalent labels or mark labels ignored.
2. Model boxes smaller than `qualityPolicy.minBoxArea` are ignored before FP accounting.
3. Greedy one-to-one matching is done by IoU.
4. Same-label pairs above threshold become TP.
5. Different-label pairs above threshold become `label_conflict`, counted as one strict FP and one strict FN.
6. Unmatched model boxes become FP unless they overlap ignored GT.
7. Unmatched standard boxes become FN.

Reports include totals, per-image stats, per-category stats, status counts, IoU buckets, threshold summaries, and a conflict matrix.

Use the Projects page validation panel or the CLI to check saved project consistency:

```bash
PYTHONPATH=local-client python3 -m la_batch.cli validate-project \
  --project ./runs/demo \
  --format text
```

## Review Decisions

Use the Review page to choose the final label source:

| Decision | Result |
|---|---|
| Keep manual | Keeps the standard label. |
| Accept model | Adds the model prediction to final labels. |
| Replace | Replaces the manual box with the model box. |
| Reject model | Drops the model prediction. |

Keyboard shortcuts are active when focus is not in an input:

- `1`: keep manual
- `2`: accept model
- `3`: replace manual
- `4`: reject model

Use **Accept high IoU** to batch-review TP matches above `qualityPolicy.autoAcceptIou`. Use **Image errors** to focus only on FP/FN/conflict rows for the currently selected image.

The right preview panel has **Compare** and **Final** modes. Compare overlays manual and model boxes. Final overlays the final label set and lets you edit labels, toggle ignore/difficult/crowd, or delete a final shape. These edits are stored separately from the original standards and are included in project saves and final exports.

## AGX End To End

Start the inference API on AGX:

```bash
ssh nvidia@192.168.31.223
cd locate-anything-inference
./scripts/start_api.sh
```

Run a local CLI smoke check:

```bash
./local-client/scripts/smoke_agx.sh
```

Then run the Web client against `/gpu-api` or the direct AGX URL if the environment allows it:

```bash
cd client
npm run dev
```
