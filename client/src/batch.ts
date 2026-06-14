import type { InferenceResponse, TaskName } from "./types";

export type ManifestEntry = {
  image_id: string;
  path: string;
  width?: number;
  height?: number;
  source_image_sha256?: string;
  video_id?: string;
  frame_index?: number;
  timestamp_ms?: number;
};

export type BatchStatus = "pending" | "running" | "completed" | "failed" | "skipped";

export type BatchItem = {
  id: string;
  entry: ManifestEntry;
  status: BatchStatus;
  attempts: number;
  file?: File;
  sourceHash?: string;
  inferenceHash?: string;
  stage?: string;
  rerunRequest?: {
    maxInferencePixels: number;
    maxInferenceSide: number;
  };
  rerunRequestId?: string;
  result?: InferenceResponse;
  error?: string;
};

export type CategoryRecord = {
  id: number;
  name: string;
};

type FileWithRelativePath = File & {
  webkitRelativePath?: string;
};

export function parseManifestJsonl(text: string): ManifestEntry[] {
  const generatedIds = new Set<string>();
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const parsed = JSON.parse(line) as Partial<ManifestEntry>;
      if (!parsed.path) {
        throw new Error(`manifest line ${index + 1} missing path`);
      }
      return {
        ...parsed,
        image_id: uniqueImageId(parsed.image_id || imageIdFromPath(parsed.path), generatedIds),
        path: parsed.path,
      };
    });
}

export function entriesFromFiles(files: File[]): ManifestEntry[] {
  const generatedIds = new Set<string>();
  return [...files].sort((a, b) => fileRelativePath(a).localeCompare(fileRelativePath(b))).map((file) => {
    const relative = fileRelativePath(file);
    return {
      image_id: uniqueImageId(imageIdFromPath(relative), generatedIds),
      path: relative,
    };
  });
}

export function hydrateBatchItems(entries: ManifestEntry[], files: File[]): BatchItem[] {
  const index = indexImageFiles(files);
  return entries.map((entry, entryIndex) => {
    const file = findImageFile(entry, index);
    return {
      id: `${safeName(entry.image_id)}_${entryIndex}`,
      entry,
      file,
      status: file ? "pending" : "failed",
      attempts: 0,
      error: file ? undefined : `image not selected: ${entry.path}`,
    };
  });
}

export function indexImageFiles(files: File[]) {
  const map = new Map<string, File>();
  for (const file of files) {
    const relative = fileRelativePath(file);
    map.set(relative, file);
    map.set(file.name, file);
    if (!map.has(basename(relative))) {
      map.set(basename(relative), file);
    }
  }
  return map;
}

export function findImageFile(entry: ManifestEntry, index: Map<string, File>) {
  const path = normalizePath(entry.path);
  const name = basename(path);
  return index.get(path) || index.get(name) || findBySuffix(path, index);
}

export async function sha256File(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function buildPredictionsJsonl(items: BatchItem[]) {
  return items
    .filter((item) => item.result)
    .map((item) =>
      JSON.stringify({
        image_id: item.entry.image_id,
        path: item.entry.path,
        request_id: item.result?.request_id,
        status: item.result?.status,
        stage: item.stage,
        image: {
          path: item.entry.path,
          width: item.result?.image.width ?? item.entry.width,
          height: item.result?.image.height ?? item.entry.height,
          source_width: item.result?.image.source_width ?? item.entry.width,
          source_height: item.result?.image.source_height ?? item.entry.height,
          inference_width: item.result?.image.inference_width,
          inference_height: item.result?.image.inference_height,
        },
        source_image_sha256: item.sourceHash || item.entry.source_image_sha256,
        inference_image_sha256: item.inferenceHash || item.result?.image.inference_image_sha256,
        detections: item.result?.detections ?? [],
        points: item.result?.points ?? [],
        parse_warnings: item.result?.parse_warnings ?? [],
        timing: item.result?.timing ?? {},
      }),
    )
    .join("\n");
}

export function buildFailedJsonl(items: BatchItem[]) {
  return items
    .filter((item) => item.status === "failed")
    .map((item) =>
      JSON.stringify({
        image_id: item.entry.image_id,
        path: item.entry.path,
        attempt: item.attempts,
        stage: item.stage,
        error: {
          message: item.error || "failed",
        },
        created_at: new Date().toISOString(),
      }),
    )
    .join("\n");
}

export function buildCategoryRecords(categoryInput: string, items: BatchItem[]) {
  const names = new Map<string, CategoryRecord>();
  const add = (name?: string) => {
    const clean = name?.trim();
    if (!clean || names.has(clean)) return;
    names.set(clean, { id: names.size, name: clean });
  };

  categoryInput
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .forEach(add);

  for (const item of items) {
    item.result?.detections.forEach((det) => add(det.label));
    item.result?.points.forEach((point) => add(point.label));
  }

  return [...names.values()];
}

export function buildCategoriesYaml(records: CategoryRecord[]) {
  const lines = ["categories:"];
  for (const record of records) {
    lines.push(`  - id: ${record.id}`);
    lines.push(`    name: ${quoteYaml(record.name)}`);
  }
  return `${lines.join("\n")}\n`;
}

export async function buildXAnyZip(items: BatchItem[], categoryInput: string, task: TaskName, modelName: string) {
  const { default: JSZip } = await import("jszip");
  const categories = buildCategoryRecords(categoryInput, items);
  const categoryIds = new Map(categories.map((item) => [item.name, item.id]));
  const zip = new JSZip();

  zip.file("predictions.jsonl", buildPredictionsJsonl(items));
  zip.file("failed.jsonl", buildFailedJsonl(items));
  zip.file("categories.yaml", buildCategoriesYaml(categories));

  const folder = zip.folder("xany_labels");
  const labelNames = new Set<string>();
  for (const item of items) {
    if (!item.result) continue;
    const label = buildXAnyLabel(item, categoryIds, task, categoryInput, modelName);
    folder?.file(`${uniqueImageId(safeName(item.entry.image_id), labelNames)}.json`, JSON.stringify(label, null, 2));
  }

  return zip.generateAsync({ type: "blob" });
}

export function downloadBlob(filename: string, blobPart: BlobPart, type: string) {
  const blob = blobPart instanceof Blob ? blobPart : new Blob([blobPart], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function buildXAnyLabel(
  item: BatchItem,
  categoryIds: Map<string, number>,
  task: TaskName,
  categoryInput: string,
  modelName: string,
) {
  const result = item.result!;
  const imageWidth = result.image.source_width || result.image.width;
  const imageHeight = result.image.source_height || result.image.height;
  const raw = result.raw || "";
  const shapes = [
    ...result.detections.map((det) => {
      const [x1, y1, x2, y2] = det.bbox_xyxy;
      const width = Math.max(0, x2 - x1);
      const height = Math.max(0, y2 - y1);
      return {
        label: det.label,
        score: det.score,
        points: [
          [x1, y1],
          [x2, y2],
        ],
        group_id: null,
        description: "",
        difficult: false,
        shape_type: "rectangle",
        flags: {},
        attributes: {
          source: "model",
          model: modelName,
          task,
          category: categoryInput,
          category_id: categoryIds.get(det.label) ?? null,
          bbox_xyxy: det.bbox_xyxy,
          bbox_xywh: [x1, y1, width, height],
          bbox_yolo: [(x1 + x2) / 2 / imageWidth, (y1 + y2) / 2 / imageHeight, width / imageWidth, height / imageHeight],
          bbox_norm_1000: det.bbox_norm_1000,
          raw,
        },
      };
    }),
    ...result.points.map((point) => {
      const [x, y] = point.point_xy ?? [
        (point.point_norm_1000[0] / 1000) * imageWidth,
        (point.point_norm_1000[1] / 1000) * imageHeight,
      ];
      return {
        label: point.label,
        score: point.score ?? null,
        points: [[x, y]],
        group_id: null,
        description: "",
        difficult: false,
        shape_type: "point",
        flags: {},
        attributes: {
          source: "model",
          model: modelName,
          task,
          category: categoryInput,
          category_id: categoryIds.get(point.label) ?? null,
          point_xy: [x, y],
          point_norm_1000: point.point_norm_1000,
          raw,
        },
      };
    }),
  ];

  return {
    version: "locate-anything-auto-label-v0.1",
    flags: {},
    checked: false,
    shapes,
    imagePath: item.entry.path,
    imageData: null,
    imageHeight,
    imageWidth,
    metadata: {
      model_name: modelName,
      api_version: "v1",
      created_at: new Date().toISOString(),
      source_image_sha256: item.sourceHash || item.entry.source_image_sha256 || null,
      inference_image_sha256: item.inferenceHash || result.image.inference_image_sha256 || null,
      timing: result.timing,
      image_id: item.entry.image_id,
      request_id: result.request_id,
      video_id: item.entry.video_id,
      frame_index: item.entry.frame_index,
      timestamp_ms: item.entry.timestamp_ms,
    },
  };
}

function normalizePath(path: string) {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}

function fileRelativePath(file: File) {
  return normalizePath((file as FileWithRelativePath).webkitRelativePath || file.name);
}

function basename(path: string) {
  return normalizePath(path).split("/").filter(Boolean).pop() || path;
}

function imageIdFromPath(path: string) {
  return basename(path).replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "_");
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9_-]+/g, "_") || "image";
}

function uniqueImageId(base: string, used: Set<string>) {
  const clean = safeName(base);
  if (!used.has(clean)) {
    used.add(clean);
    return clean;
  }

  let index = 2;
  let candidate = `${clean}_${index}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${clean}_${index}`;
  }
  used.add(candidate);
  return candidate;
}

function findBySuffix(path: string, index: Map<string, File>) {
  for (const [key, file] of index) {
    if (key.endsWith(path) || path.endsWith(key)) return file;
  }
  return undefined;
}

function quoteYaml(value: string) {
  return JSON.stringify(value);
}
