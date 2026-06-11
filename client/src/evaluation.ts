import type { BatchItem, ManifestEntry } from "./batch";
import type { Detection } from "./types";

export type Rect = [number, number, number, number];

export type EvalShape = {
  id: string;
  imageId: string;
  imagePath: string;
  label: string;
  source: "manual" | "model";
  shapeType: "rectangle" | "point";
  bbox?: Rect;
  point?: [number, number];
  imageWidth: number;
  imageHeight: number;
  raw?: unknown;
};

export type EvalLabelFile = {
  imageId: string;
  imagePath: string;
  imageWidth: number;
  imageHeight: number;
  fileName: string;
  shapes: EvalShape[];
};

export type ImportIssue = {
  file: string;
  message: string;
};

export type ImportSummary = {
  files: number;
  labels: number;
  shapes: number;
  issues: ImportIssue[];
};

export type ReviewDecisionType = "keep_manual" | "accept_model" | "reject_model" | "replace_manual";

export type ReviewDecision = {
  id: string;
  matchId: string;
  imageId: string;
  type: ReviewDecisionType;
  gtId?: string;
  predId?: string;
  createdAt: string;
};

export type EvalStatus = "tp" | "fp" | "fn" | "label_conflict";

export type EvalMatch = {
  id: string;
  imageId: string;
  label: string;
  status: EvalStatus;
  iou: number;
  gt?: EvalShape;
  pred?: EvalShape;
  decision?: ReviewDecision;
};

export type EvalTotals = {
  manualImages: number;
  modelImages: number;
  manualShapes: number;
  modelShapes: number;
  tp: number;
  fp: number;
  fn: number;
  conflicts: number;
  reviewed: number;
  precision: number;
  recall: number;
  meanIou: number;
};

export type EvaluationResult = {
  matches: EvalMatch[];
  totals: EvalTotals;
};

export type ReviewProjectSnapshot = {
  version: "locate-anything-review-v0.1";
  savedAt: string;
  iouThreshold: number;
  manualLabels: EvalLabelFile[];
  decisions: ReviewDecision[];
  evaluation: EvaluationResult;
};

type CocoPayload = {
  images?: Array<{ id: string | number; file_name?: string; width?: number; height?: number }>;
  categories?: Array<{ id: string | number; name?: string }>;
  annotations?: Array<{
    id?: string | number;
    image_id: string | number;
    category_id?: string | number;
    bbox?: [number, number, number, number];
  }>;
};

export async function importManualLabelFiles(files: File[], entries: ManifestEntry[]): Promise<{
  labels: EvalLabelFile[];
  summary: ImportSummary;
}> {
  const issues: ImportIssue[] = [];
  const labels: EvalLabelFile[] = [];
  const entryIndex = buildEntryIndex(entries);

  for (const file of files) {
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".jsonl") || file.name.toLowerCase().endsWith(".ndjson")) {
        labels.push(...parsePredictionsJsonl(text, file.name, entryIndex, issues));
        continue;
      }

      const payload = JSON.parse(text) as unknown;
      if (isCocoPayload(payload)) {
        labels.push(...parseCoco(payload, file.name, entryIndex, issues));
        continue;
      }
      labels.push(parseXAnyOrLabelMe(payload, file.name, entryIndex));
    } catch (err) {
      issues.push({ file: file.name, message: err instanceof Error ? err.message : "import failed" });
    }
  }

  const merged = mergeLabelFiles(labels);
  return {
    labels: merged,
    summary: {
      files: files.length,
      labels: merged.length,
      shapes: merged.reduce((sum, file) => sum + file.shapes.length, 0),
      issues,
    },
  };
}

export function modelLabelFilesFromBatch(items: BatchItem[]): EvalLabelFile[] {
  return items
    .filter((item) => item.result)
    .map((item) => {
      const result = item.result!;
      const imageWidth = result.image.source_width || result.image.width || item.entry.width || 1;
      const imageHeight = result.image.source_height || result.image.height || item.entry.height || 1;
      const detections = result.detections.map((det, index) =>
        shapeFromDetection(det, {
          imageId: item.entry.image_id,
          imagePath: item.entry.path,
          imageWidth,
          imageHeight,
          source: "model",
          index,
        }),
      );
      return {
        imageId: item.entry.image_id,
        imagePath: item.entry.path,
        imageWidth,
        imageHeight,
        fileName: item.entry.path,
        shapes: detections,
      };
    });
}

export function computeEvaluation(
  manualLabels: EvalLabelFile[],
  batchItems: BatchItem[],
  iouThreshold: number,
  decisions: ReviewDecision[],
): EvaluationResult {
  const modelLabels = modelLabelFilesFromBatch(batchItems);
  const manualByImage = new Map(manualLabels.map((file) => [file.imageId, file]));
  const modelByImage = new Map(modelLabels.map((file) => [file.imageId, file]));
  const decisionByMatch = new Map(decisions.map((decision) => [decision.matchId, decision]));
  const imageIds = new Set([...manualByImage.keys(), ...modelByImage.keys()]);
  const matches: EvalMatch[] = [];

  for (const imageId of [...imageIds].sort()) {
    const manual = (manualByImage.get(imageId)?.shapes ?? []).filter((shape) => shape.bbox);
    const model = (modelByImage.get(imageId)?.shapes ?? []).filter((shape) => shape.bbox);
    const usedGt = new Set<string>();
    const usedPred = new Set<string>();

    const sameLabelPairs = buildPairs(manual, model, (gt, pred) => gt.label === pred.label)
      .filter((pair) => pair.iou >= iouThreshold);

    for (const pair of sameLabelPairs) {
      if (usedGt.has(pair.gt.id) || usedPred.has(pair.pred.id)) continue;
      usedGt.add(pair.gt.id);
      usedPred.add(pair.pred.id);
      matches.push(withDecision({
        id: `tp:${pair.gt.id}:${pair.pred.id}`,
        imageId,
        label: pair.gt.label,
        status: "tp",
        iou: pair.iou,
        gt: pair.gt,
        pred: pair.pred,
      }, decisionByMatch));
    }

    const remainingGt = manual.filter((shape) => !usedGt.has(shape.id));
    const remainingPred = model.filter((shape) => !usedPred.has(shape.id));
    const conflictPairs = buildPairs(remainingGt, remainingPred, (gt, pred) => gt.label !== pred.label)
      .filter((pair) => pair.iou >= iouThreshold);

    for (const pair of conflictPairs) {
      if (usedGt.has(pair.gt.id) || usedPred.has(pair.pred.id)) continue;
      usedGt.add(pair.gt.id);
      usedPred.add(pair.pred.id);
      matches.push(withDecision({
        id: `conflict:${pair.gt.id}:${pair.pred.id}`,
        imageId,
        label: `${pair.gt.label} / ${pair.pred.label}`,
        status: "label_conflict",
        iou: pair.iou,
        gt: pair.gt,
        pred: pair.pred,
      }, decisionByMatch));
    }

    for (const gt of manual) {
      if (usedGt.has(gt.id)) continue;
      matches.push(withDecision({
        id: `fn:${gt.id}`,
        imageId,
        label: gt.label,
        status: "fn",
        iou: 0,
        gt,
      }, decisionByMatch));
    }

    for (const pred of model) {
      if (usedPred.has(pred.id)) continue;
      matches.push(withDecision({
        id: `fp:${pred.id}`,
        imageId,
        label: pred.label,
        status: "fp",
        iou: 0,
        pred,
      }, decisionByMatch));
    }
  }

  matches.sort((a, b) => {
    const rank = statusRank(a.status) - statusRank(b.status);
    if (rank !== 0) return rank;
    return a.imageId.localeCompare(b.imageId) || b.iou - a.iou;
  });

  const tpMatches = matches.filter((match) => match.status === "tp");
  const tp = tpMatches.length;
  const fp = matches.filter((match) => match.status === "fp").length;
  const fn = matches.filter((match) => match.status === "fn").length;
  const conflicts = matches.filter((match) => match.status === "label_conflict").length;
  return {
    matches,
    totals: {
      manualImages: manualLabels.length,
      modelImages: modelLabels.length,
      manualShapes: manualLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox).length, 0),
      modelShapes: modelLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox).length, 0),
      tp,
      fp,
      fn,
      conflicts,
      reviewed: decisions.length,
      precision: tp + fp > 0 ? tp / (tp + fp) : 0,
      recall: tp + fn > 0 ? tp / (tp + fn) : 0,
      meanIou: tpMatches.length ? tpMatches.reduce((sum, match) => sum + match.iou, 0) / tpMatches.length : 0,
    },
  };
}

export function buildDecision(match: EvalMatch, type: ReviewDecisionType): ReviewDecision {
  return {
    id: crypto.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(16).slice(2)}`,
    matchId: match.id,
    imageId: match.imageId,
    type,
    gtId: match.gt?.id,
    predId: match.pred?.id,
    createdAt: new Date().toISOString(),
  };
}

export function buildFinalLabelFiles(manualLabels: EvalLabelFile[], matches: EvalMatch[]): EvalLabelFile[] {
  const byImage = new Map<string, EvalLabelFile>();
  for (const file of manualLabels) {
    byImage.set(file.imageId, { ...file, shapes: [...file.shapes] });
  }

  for (const match of matches) {
    const decision = match.decision;
    if (!decision) continue;
    const base = byImage.get(match.imageId) ?? fileFromMatch(match);
    if (decision.type === "replace_manual" && match.gt) {
      base.shapes = base.shapes.filter((shape) => shape.id !== match.gt!.id);
    }
    if ((decision.type === "replace_manual" || decision.type === "accept_model") && match.pred) {
      base.shapes = upsertShape(base.shapes, { ...match.pred, source: "manual", id: `final:${match.pred.id}` });
    }
    byImage.set(match.imageId, base);
  }

  return [...byImage.values()].sort((a, b) => a.imageId.localeCompare(b.imageId));
}

export function labelFileToXAny(file: EvalLabelFile) {
  return {
    version: "locate-anything-review-v0.1",
    flags: {},
    checked: true,
    shapes: file.shapes.map((shape) => {
      if (shape.bbox) {
        return {
          label: shape.label,
          points: [
            [shape.bbox[0], shape.bbox[1]],
            [shape.bbox[2], shape.bbox[3]],
          ],
          group_id: null,
          description: "",
          difficult: false,
          shape_type: "rectangle",
          flags: {},
          attributes: {
            source: shape.source,
            bbox_xyxy: shape.bbox,
          },
        };
      }
      return {
        label: shape.label,
        points: [shape.point ?? [0, 0]],
        group_id: null,
        description: "",
        difficult: false,
        shape_type: "point",
        flags: {},
        attributes: { source: shape.source },
      };
    }),
    imagePath: file.imagePath,
    imageData: null,
    imageHeight: file.imageHeight,
    imageWidth: file.imageWidth,
    metadata: {
      image_id: file.imageId,
      source: "review_final",
      created_at: new Date().toISOString(),
    },
  };
}

export function buildReviewReport(result: EvaluationResult, decisions: ReviewDecision[]) {
  return {
    version: "locate-anything-eval-v0.1",
    created_at: new Date().toISOString(),
    totals: result.totals,
    decisions,
    matches: result.matches.map((match) => ({
      id: match.id,
      image_id: match.imageId,
      label: match.label,
      status: match.status,
      iou: match.iou,
      gt_id: match.gt?.id,
      pred_id: match.pred?.id,
      gt_label: match.gt?.label,
      pred_label: match.pred?.label,
      decision: match.decision?.type,
    })),
  };
}

export function createReviewSnapshot(
  iouThreshold: number,
  manualLabels: EvalLabelFile[],
  decisions: ReviewDecision[],
  evaluation: EvaluationResult,
): ReviewProjectSnapshot {
  return {
    version: "locate-anything-review-v0.1",
    savedAt: new Date().toISOString(),
    iouThreshold,
    manualLabels,
    decisions,
    evaluation,
  };
}

export function serializeJsonl(rows: unknown[]) {
  return rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : "");
}

function parseXAnyOrLabelMe(payload: unknown, fileName: string, entryIndex: Map<string, ManifestEntry>): EvalLabelFile {
  if (!payload || typeof payload !== "object") {
    throw new Error("label JSON must be an object");
  }
  const data = payload as Record<string, unknown>;
  const imagePath = stringValue(data.imagePath) || fileName.replace(/\.json$/i, "");
  const meta = data.metadata && typeof data.metadata === "object" ? data.metadata as Record<string, unknown> : {};
  const imageId = stringValue(meta.image_id) || imageIdFromPath(imagePath);
  const entry = entryIndex.get(imageId) || entryIndex.get(normalizePath(imagePath)) || entryIndex.get(basename(imagePath));
  const imageWidth = numberValue(data.imageWidth) || entry?.width || 1;
  const imageHeight = numberValue(data.imageHeight) || entry?.height || 1;
  const shapesRaw = Array.isArray(data.shapes) ? data.shapes : [];
  const shapes: EvalShape[] = [];

  shapesRaw.forEach((shapeRaw, index) => {
    if (!shapeRaw || typeof shapeRaw !== "object") return;
    const shape = shapeRaw as Record<string, unknown>;
    const label = stringValue(shape.label) || "object";
    const points = Array.isArray(shape.points) ? shape.points : [];
    const attrs = shape.attributes && typeof shape.attributes === "object" ? shape.attributes as Record<string, unknown> : {};
    const bbox = rectFromUnknown(attrs.bbox_xyxy) || rectFromPoints(points, imageWidth, imageHeight);
    if (!bbox) return;
    shapes.push({
      id: `manual:${imageId}:${index}:${label}`,
      imageId,
      imagePath: entry?.path || normalizePath(imagePath),
      label,
      source: "manual",
      shapeType: "rectangle",
      bbox,
      imageWidth,
      imageHeight,
      raw: shape,
    });
  });

  return {
    imageId,
    imagePath: entry?.path || normalizePath(imagePath),
    imageWidth,
    imageHeight,
    fileName,
    shapes,
  };
}

function parsePredictionsJsonl(
  text: string,
  fileName: string,
  entryIndex: Map<string, ManifestEntry>,
  issues: ImportIssue[],
): EvalLabelFile[] {
  const files: EvalLabelFile[] = [];
  for (const [lineIndex, line] of text.split(/\r?\n/).entries()) {
    const clean = line.trim();
    if (!clean) continue;
    try {
      const row = JSON.parse(clean) as Record<string, unknown>;
      const imageId = stringValue(row.image_id) || stringValue(row.request_id) || `row_${lineIndex + 1}`;
      const entry = entryIndex.get(imageId);
      const imagePath = entry?.path || imageId;
      const detections = Array.isArray(row.detections) ? row.detections as Detection[] : [];
      const imageWidth = entry?.width || 1;
      const imageHeight = entry?.height || 1;
      files.push({
        imageId,
        imagePath,
        imageWidth,
        imageHeight,
        fileName,
        shapes: detections.map((det, index) =>
          shapeFromDetection(det, { imageId, imagePath, imageWidth, imageHeight, source: "manual", index })),
      });
    } catch (err) {
      issues.push({ file: fileName, message: `line ${lineIndex + 1}: ${err instanceof Error ? err.message : "invalid JSON"}` });
    }
  }
  return files;
}

function parseCoco(payload: CocoPayload, fileName: string, entryIndex: Map<string, ManifestEntry>, issues: ImportIssue[]): EvalLabelFile[] {
  const categories = new Map((payload.categories ?? []).map((item) => [String(item.id), item.name || String(item.id)]));
  const images = new Map((payload.images ?? []).map((image) => [String(image.id), image]));
  const files = new Map<string, EvalLabelFile>();

  for (const [index, ann] of (payload.annotations ?? []).entries()) {
    const image = images.get(String(ann.image_id));
    if (!image) {
      issues.push({ file: fileName, message: `annotation ${index + 1}: image_id not found` });
      continue;
    }
    if (!ann.bbox) continue;
    const imagePath = normalizePath(image.file_name || String(image.id));
    const imageId = imageIdFromPath(imagePath);
    const entry = entryIndex.get(imageId) || entryIndex.get(imagePath) || entryIndex.get(basename(imagePath));
    const width = image.width || entry?.width || 1;
    const height = image.height || entry?.height || 1;
    const label = categories.get(String(ann.category_id)) || String(ann.category_id ?? "object");
    const [x, y, w, h] = ann.bbox;
    const file = files.get(imageId) ?? {
      imageId,
      imagePath: entry?.path || imagePath,
      imageWidth: width,
      imageHeight: height,
      fileName,
      shapes: [],
    };
    file.shapes.push({
      id: `manual:${imageId}:${ann.id ?? index}:${label}`,
      imageId,
      imagePath: file.imagePath,
      label,
      source: "manual",
      shapeType: "rectangle",
      bbox: clipRect([x, y, x + w, y + h], width, height),
      imageWidth: width,
      imageHeight: height,
      raw: ann,
    });
    files.set(imageId, file);
  }

  return [...files.values()];
}

function shapeFromDetection(
  det: Detection,
  context: {
    imageId: string;
    imagePath: string;
    imageWidth: number;
    imageHeight: number;
    source: "manual" | "model";
    index: number;
  },
): EvalShape {
  return {
    id: `${context.source}:${context.imageId}:${context.index}:${det.label}`,
    imageId: context.imageId,
    imagePath: context.imagePath,
    label: det.label || "object",
    source: context.source,
    shapeType: "rectangle",
    bbox: clipRect(det.bbox_xyxy, context.imageWidth, context.imageHeight),
    imageWidth: context.imageWidth,
    imageHeight: context.imageHeight,
    raw: det,
  };
}

function buildPairs(gt: EvalShape[], pred: EvalShape[], predicate: (gt: EvalShape, pred: EvalShape) => boolean) {
  const pairs: Array<{ gt: EvalShape; pred: EvalShape; iou: number }> = [];
  for (const gtShape of gt) {
    for (const predShape of pred) {
      if (!predicate(gtShape, predShape) || !gtShape.bbox || !predShape.bbox) continue;
      pairs.push({ gt: gtShape, pred: predShape, iou: iou(gtShape.bbox, predShape.bbox) });
    }
  }
  return pairs.sort((a, b) => b.iou - a.iou);
}

function iou(a: Rect, b: Rect) {
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(a[2], b[2]);
  const iy2 = Math.min(a[3], b[3]);
  const intersection = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - intersection;
  return union > 0 ? intersection / union : 0;
}

function rectFromPoints(points: unknown[], width: number, height: number): Rect | null {
  if (points.length < 2) return null;
  const first = points[0];
  const second = points[1];
  if (!Array.isArray(first) || !Array.isArray(second)) return null;
  const rect = [Number(first[0]), Number(first[1]), Number(second[0]), Number(second[1])] as Rect;
  if (!rect.every(Number.isFinite)) return null;
  return clipRect(rect, width, height);
}

function rectFromUnknown(value: unknown): Rect | null {
  if (!Array.isArray(value) || value.length < 4) return null;
  const rect = [Number(value[0]), Number(value[1]), Number(value[2]), Number(value[3])] as Rect;
  return rect.every(Number.isFinite) ? rect : null;
}

function clipRect(rect: Rect, width: number, height: number): Rect {
  const x1 = Math.min(rect[0], rect[2]);
  const x2 = Math.max(rect[0], rect[2]);
  const y1 = Math.min(rect[1], rect[3]);
  const y2 = Math.max(rect[1], rect[3]);
  return [
    Math.max(0, Math.min(width, x1)),
    Math.max(0, Math.min(height, y1)),
    Math.max(0, Math.min(width, x2)),
    Math.max(0, Math.min(height, y2)),
  ];
}

function buildEntryIndex(entries: ManifestEntry[]) {
  const index = new Map<string, ManifestEntry>();
  for (const entry of entries) {
    index.set(entry.image_id, entry);
    index.set(normalizePath(entry.path), entry);
    index.set(basename(entry.path), entry);
  }
  return index;
}

function mergeLabelFiles(files: EvalLabelFile[]) {
  const merged = new Map<string, EvalLabelFile>();
  for (const file of files) {
    const existing = merged.get(file.imageId);
    if (!existing) {
      merged.set(file.imageId, { ...file, shapes: [...file.shapes] });
      continue;
    }
    existing.shapes.push(...file.shapes);
  }
  return [...merged.values()].sort((a, b) => a.imageId.localeCompare(b.imageId));
}

function withDecision(match: EvalMatch, decisions: Map<string, ReviewDecision>) {
  return { ...match, decision: decisions.get(match.id) };
}

function fileFromMatch(match: EvalMatch): EvalLabelFile {
  const shape = match.gt || match.pred;
  return {
    imageId: match.imageId,
    imagePath: shape?.imagePath || match.imageId,
    imageWidth: shape?.imageWidth || 1,
    imageHeight: shape?.imageHeight || 1,
    fileName: `${match.imageId}.json`,
    shapes: [],
  };
}

function upsertShape(shapes: EvalShape[], next: EvalShape) {
  const without = shapes.filter((shape) => shape.id !== next.id);
  return [...without, next];
}

function isCocoPayload(payload: unknown): payload is CocoPayload {
  return Boolean(
    payload &&
      typeof payload === "object" &&
      Array.isArray((payload as CocoPayload).images) &&
      Array.isArray((payload as CocoPayload).annotations),
  );
}

function statusRank(status: EvalStatus) {
  if (status === "label_conflict") return 0;
  if (status === "fp") return 1;
  if (status === "fn") return 2;
  return 3;
}

function imageIdFromPath(path: string) {
  return basename(path).replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "_") || "image";
}

function basename(path: string) {
  return normalizePath(path).split("/").filter(Boolean).pop() || path;
}

function normalizePath(path: string) {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
