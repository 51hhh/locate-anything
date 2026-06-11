# LocateAnything Local Batch Client

Persistent local batch runner for the LocateAnything inference API.

It writes dataset state to disk so a failed or interrupted run can resume:

```text
project/
  manifest.jsonl
  predictions.jsonl
  failed.jsonl
  categories.yaml
  xany_labels/
  exports/
  run_state/
    pending.jsonl
    running.jsonl
    completed.jsonl
    failed.jsonl
    skipped.jsonl
    image_hash_index.json
```

## Run A Dataset

Install the small client dependency set first:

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

With an explicit manifest:

```bash
PYTHONPATH=local-client python3 -m la_batch.cli infer-dataset \
  --server http://192.168.31.223:8080 \
  --manifest dataset.jsonl \
  --images ./images \
  --task Grounding \
  --category "the red book" \
  --out ./runs/books
```

## Export Existing Run

```bash
PYTHONPATH=local-client python3 -m la_batch.cli export \
  --project ./runs/demo \
  --task Detection \
  --category "person, car" \
  --formats xany,yolo,coco,voc,labelme,csv
```

## Smoke Check

```bash
PYTHONPATH=local-client python3 -m la_batch.cli smoke \
  --server http://192.168.31.223:8080 \
  --image assets/examples/dense_object_detection.png \
  --out /tmp/la-smoke \
  --task OCR \
  --category text \
  --mode hybrid \
  --max-new-tokens 4096 \
  --min-marks 1
```

Or use the wrapper script from the workspace root:

```bash
./local-client/scripts/smoke_agx.sh
```
