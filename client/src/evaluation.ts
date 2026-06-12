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
  ignored?: boolean;
  difficult?: boolean;
  crowd?: boolean;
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

export type ReviewDecisionHistoryEntry = {
  id: string;
  createdAt: string;
  action: string;
  type: ReviewDecisionType;
  matchIds: string[];
  applied: ReviewDecision[];
  replaced: ReviewDecision[];
};

export type CategoryMappingAction = "map" | "ignore";

export type CategoryMappingEntry = {
  sourceLabel: string;
  targetLabel: string;
  categoryId: number;
  action: CategoryMappingAction;
};

export type ReviewQualityPolicy = {
  autoAcceptIou: number;
  minBoxArea: number;
};

export type FinalLabelEdit = {
  shapeId: string;
  label?: string;
  ignored?: boolean;
  difficult?: boolean;
  crowd?: boolean;
  deleted?: boolean;
  updatedAt: string;
};

export type FinalLabelEditPatch = Partial<Omit<FinalLabelEdit, "shapeId" | "updatedAt">>;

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
  unmatchedFp: number;
  unmatchedFn: number;
  conflicts: number;
  ignoredManual: number;
  ignoredPredictions: number;
  difficultManual: number;
  crowdManual: number;
  reviewed: number;
  precision: number;
  recall: number;
  meanIou: number;
};

export type EvaluationResult = {
  matches: EvalMatch[];
  totals: EvalTotals;
  thresholdSummary: EvalThresholdSummary[];
};

export type EvalThresholdSummary = {
  iou_threshold: number;
  tp: number;
  fp: number;
  fn: number;
  conflicts: number;
  precision: number;
  recall: number;
  mean_iou: number;
};

export type EvalImageSummary = {
  image_id: string;
  manual_shapes: number;
  model_shapes: number;
  tp: number;
  fp: number;
  fn: number;
  conflicts: number;
  reviewed: number;
  precision: number;
  recall: number;
  mean_iou: number;
};

export type EvalCategorySummary = {
  label: string;
  manual_shapes: number;
  model_shapes: number;
  tp: number;
  fp: number;
  fn: number;
  conflicts: number;
  precision: number;
  recall: number;
  mean_iou: number;
};

export type EvalStatusSummary = {
  status: EvalStatus;
  count: number;
};

export type EvalIouBucket = {
  bucket: string;
  min: number | null;
  max: number | null;
  count: number;
};

export type EvalConfusionCell = {
  gt_label: string;
  pred_label: string;
  count: number;
  mean_iou: number;
};

export type ReviewReport = {
  version: "locate-anything-eval-v0.3";
  created_at: string;
  totals: EvalTotals;
  decisions: ReviewDecision[];
  matches: ReturnType<typeof buildMatchRows>;
  image_summary: EvalImageSummary[];
  category_summary: EvalCategorySummary[];
  status_summary: EvalStatusSummary[];
  iou_buckets: EvalIouBucket[];
  threshold_summary: EvalThresholdSummary[];
  confusion_matrix: EvalConfusionCell[];
};

export type ReviewProjectSnapshot = {
  version: "locate-anything-review-v0.1";
  savedAt: string;
  iouThreshold: number;
  qualityPolicy: ReviewQualityPolicy;
  manualLabels: EvalLabelFile[];
  decisions: ReviewDecision[];
  decisionHistory: ReviewDecisionHistoryEntry[];
  categoryMappings: CategoryMappingEntry[];
  finalLabelEdits?: FinalLabelEdit[];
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
    iscrowd?: number | boolean;
    ignore?: number | boolean;
  }>;
};

type EntryIndex = {
  entries: ManifestEntry[];
  byImageId: Map<string, ManifestEntry>;
  byPath: Map<string, ManifestEntry>;
  byBasename: Map<string, ManifestEntry>;
  duplicateBasenames: Set<string>;
  byStem: Map<string, ManifestEntry>;
  duplicateStems: Set<string>;
};

type FileWithRelativePath = File & {
  webkitRelativePath?: string;
};

type YoloCategoryMap = {
  labels: Map<number, string>;
  files: Set<string>;
};

export async function importManualLabelFiles(files: File[], entries: ManifestEntry[]): Promise<{
  labels: EvalLabelFile[];
  summary: ImportSummary;
}> {
  const issues: ImportIssue[] = [];
  const labels: EvalLabelFile[] = [];
  const entryIndex = buildEntryIndex(entries);
  const consumedFiles = new Set<string>();

  const yoloLabels = await parseYoloFiles(files, entryIndex, issues);
  labels.push(...yoloLabels.labels);
  for (const name of yoloLabels.consumedFiles) consumedFiles.add(name);

  for (const file of files) {
    const fileKey = filePath(file);
    if (consumedFiles.has(fileKey)) continue;
    try {
      const text = await file.text();
      const lower = file.name.toLowerCase();

      if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) {
        labels.push(...parsePredictionsJsonl(text, fileKey, entryIndex, issues));
        continue;
      }

      if (lower.endsWith(".xml")) {
        labels.push(parseVoc(text, fileKey, entryIndex, issues));
        continue;
      }

      if (lower.endsWith(".json")) {
        const payload = JSON.parse(text) as unknown;
        if (isCocoPayload(payload)) {
          labels.push(...parseCoco(payload, fileKey, entryIndex, issues));
          continue;
        }
        labels.push(parseXAnyOrLabelMe(payload, fileKey, entryIndex));
        continue;
      }

      if (lower.endsWith(".yaml") || lower.endsWith(".yml") || lower.endsWith(".txt")) {
        continue;
      }

      issues.push({ file: fileKey, message: "unsupported label format" });
    } catch (err) {
      issues.push({ file: fileKey, message: err instanceof Error ? err.message : "import failed" });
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
  options: {
    categoryMappings?: CategoryMappingEntry[];
    iouThresholds?: number[];
    qualityPolicy?: ReviewQualityPolicy;
  } = {},
): EvaluationResult {
  const modelLabels = modelLabelFilesFromBatch(batchItems);
  const normalizedManualLabels = normalizeLabelFilesForEvaluation(manualLabels, options.categoryMappings ?? [], options.qualityPolicy, "manual");
  const normalizedModelLabels = normalizeLabelFilesForEvaluation(modelLabels, options.categoryMappings ?? [], options.qualityPolicy, "model");
  const main = computeEvaluationCore(normalizedManualLabels, normalizedModelLabels, iouThreshold, decisions);
  const thresholds = uniqueThresholds([...(options.iouThresholds ?? [0.5, 0.75, 0.9]), iouThreshold]);
  return {
    ...main,
    thresholdSummary: thresholds.map((threshold) => {
      const result = threshold === iouThreshold
        ? main
        : computeEvaluationCore(normalizedManualLabels, normalizedModelLabels, threshold, decisions);
      return {
        iou_threshold: threshold,
        tp: result.totals.tp,
        fp: result.totals.fp,
        fn: result.totals.fn,
        conflicts: result.totals.conflicts,
        precision: result.totals.precision,
        recall: result.totals.recall,
        mean_iou: result.totals.meanIou,
      };
    }),
  };
}

function computeEvaluationCore(
  manualLabels: EvalLabelFile[],
  modelLabels: EvalLabelFile[],
  iouThreshold: number,
  decisions: ReviewDecision[],
): Omit<EvaluationResult, "thresholdSummary"> {
  const manualByImage = new Map(manualLabels.map((file) => [file.imageId, file]));
  const modelByImage = new Map(modelLabels.map((file) => [file.imageId, file]));
  const decisionByMatch = decisionsByMatchId(decisions);
  const imageIds = new Set([...manualByImage.keys(), ...modelByImage.keys()]);
  const matches: EvalMatch[] = [];
  let ignoredPredictions = 0;

  for (const imageId of [...imageIds].sort()) {
    const allManual = (manualByImage.get(imageId)?.shapes ?? []).filter((shape) => shape.bbox);
    const ignoredManual = allManual.filter(isIgnoredForEvaluation);
    const manual = allManual.filter((shape) => !isIgnoredForEvaluation(shape));
    const allModel = (modelByImage.get(imageId)?.shapes ?? []).filter((shape) => shape.bbox);
    const ignoredModel = allModel.filter(isIgnoredForEvaluation);
    const model = allModel.filter((shape) => !isIgnoredForEvaluation(shape));
    ignoredPredictions += ignoredModel.length;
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
      if (ignoredManual.some((gt) => gt.bbox && pred.bbox && iou(gt.bbox, pred.bbox) >= iouThreshold)) {
        ignoredPredictions += 1;
        continue;
      }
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
    return a.imageId.localeCompare(b.imageId) || b.iou - a.iou || a.label.localeCompare(b.label);
  });

  const tpMatches = matches.filter((match) => match.status === "tp");
  const unmatchedFp = matches.filter((match) => match.status === "fp").length;
  const unmatchedFn = matches.filter((match) => match.status === "fn").length;
  const conflicts = matches.filter((match) => match.status === "label_conflict").length;
  const tp = tpMatches.length;
  const fp = unmatchedFp + conflicts;
  const fn = unmatchedFn + conflicts;
  const ignoredManual = manualLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox && shape.ignored).length, 0);
  const difficultManual = manualLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox && shape.difficult).length, 0);
  const crowdManual = manualLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox && shape.crowd).length, 0);
  return {
    matches,
    totals: {
      manualImages: manualLabels.length,
      modelImages: modelLabels.length,
      manualShapes: manualLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox && !isIgnoredForEvaluation(shape)).length, 0),
      modelShapes: modelLabels.reduce((sum, file) => sum + file.shapes.filter((shape) => shape.bbox && !isIgnoredForEvaluation(shape)).length, 0),
      tp,
      fp,
      fn,
      unmatchedFp,
      unmatchedFn,
      conflicts,
      ignoredManual,
      ignoredPredictions,
      difficultManual,
      crowdManual,
      reviewed: matches.filter((match) => match.decision).length,
      precision: tp + fp > 0 ? tp / (tp + fp) : 0,
      recall: tp + fn > 0 ? tp / (tp + fn) : 0,
      meanIou: tpMatches.length ? tpMatches.reduce((sum, match) => sum + match.iou, 0) / tpMatches.length : 0,
    },
  };
}

export function buildDecision(match: EvalMatch, type: ReviewDecisionType): ReviewDecision {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(16).slice(2)}`,
    matchId: match.id,
    imageId: match.imageId,
    type,
    gtId: match.gt?.id,
    predId: match.pred?.id,
    createdAt: new Date().toISOString(),
  };
}

export function buildFinalLabelFiles(
  manualLabels: EvalLabelFile[],
  matches: EvalMatch[],
  edits: FinalLabelEdit[] = [],
): EvalLabelFile[] {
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

  return applyFinalLabelEdits([...byImage.values()], edits)
    .sort((a, b) => a.imageId.localeCompare(b.imageId));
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
            bbox_xywh: [
              shape.bbox[0],
              shape.bbox[1],
              Math.max(0, shape.bbox[2] - shape.bbox[0]),
              Math.max(0, shape.bbox[3] - shape.bbox[1]),
            ],
            ignored: Boolean(shape.ignored),
            difficult: Boolean(shape.difficult),
            crowd: Boolean(shape.crowd),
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
        attributes: {
          source: shape.source,
          ignored: Boolean(shape.ignored),
          difficult: Boolean(shape.difficult),
          crowd: Boolean(shape.crowd),
        },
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

export function buildReviewReport(result: EvaluationResult, decisions: ReviewDecision[]): ReviewReport {
  const activeDecisions = filterActiveReviewDecisions(decisions, result.matches);
  return {
    version: "locate-anything-eval-v0.3",
    created_at: new Date().toISOString(),
    totals: result.totals,
    decisions: activeDecisions,
    matches: buildMatchRows(result.matches),
    image_summary: buildImageSummary(result.matches),
    category_summary: buildCategorySummary(result.matches),
    status_summary: buildStatusSummary(result.matches),
    iou_buckets: buildIouBuckets(result.matches),
    threshold_summary: result.thresholdSummary,
    confusion_matrix: buildConfusionMatrix(result.matches),
  };
}

export function filterActiveReviewDecisions(decisions: ReviewDecision[], matches: EvalMatch[]) {
  const activeMatchIds = new Set(matches.map((match) => match.id));
  return decisions.filter((decision) => activeMatchIds.has(decision.matchId));
}

export function buildMatchRows(matches: EvalMatch[]) {
  return matches.map((match) => ({
    id: match.id,
    image_id: match.imageId,
    label: match.label,
    status: match.status,
    iou: match.iou,
    gt_id: match.gt?.id,
    pred_id: match.pred?.id,
    gt_label: match.gt?.label,
    pred_label: match.pred?.label,
    gt_bbox: match.gt?.bbox,
    pred_bbox: match.pred?.bbox,
    decision: match.decision?.type,
  }));
}

export function buildImageSummary(matches: EvalMatch[]): EvalImageSummary[] {
  const byImage = new Map<string, EvalImageSummary & { iouSum: number; iouCount: number }>();
  for (const match of matches) {
    const row = byImage.get(match.imageId) ?? {
      image_id: match.imageId,
      manual_shapes: 0,
      model_shapes: 0,
      tp: 0,
      fp: 0,
      fn: 0,
      conflicts: 0,
      reviewed: 0,
      precision: 0,
      recall: 0,
      mean_iou: 0,
      iouSum: 0,
      iouCount: 0,
    };
    if (match.gt) row.manual_shapes += 1;
    if (match.pred) row.model_shapes += 1;
    applyMatchCounts(row, match);
    if (match.decision) row.reviewed += 1;
    if (match.status === "tp") {
      row.iouSum += match.iou;
      row.iouCount += 1;
    }
    byImage.set(match.imageId, row);
  }
  return [...byImage.values()].sort((a, b) => a.image_id.localeCompare(b.image_id)).map(finalizeSummaryRow);
}

export function buildCategorySummary(matches: EvalMatch[]): EvalCategorySummary[] {
  const byLabel = new Map<string, EvalCategorySummary & { iouSum: number; iouCount: number }>();
  const ensure = (label: string) => {
    const clean = label || "object";
    const row = byLabel.get(clean) ?? {
      label: clean,
      manual_shapes: 0,
      model_shapes: 0,
      tp: 0,
      fp: 0,
      fn: 0,
      conflicts: 0,
      precision: 0,
      recall: 0,
      mean_iou: 0,
      iouSum: 0,
      iouCount: 0,
    };
    byLabel.set(clean, row);
    return row;
  };

  for (const match of matches) {
    if (match.status === "label_conflict") {
      const gtRow = ensure(match.gt?.label || match.label);
      gtRow.manual_shapes += match.gt ? 1 : 0;
      gtRow.fn += 1;
      gtRow.conflicts += 1;
      const predRow = ensure(match.pred?.label || match.label);
      predRow.model_shapes += match.pred ? 1 : 0;
      predRow.fp += 1;
      predRow.conflicts += 1;
      continue;
    }

    const row = ensure(match.label);
    if (match.gt) row.manual_shapes += 1;
    if (match.pred) row.model_shapes += 1;
    if (match.status === "tp") {
      row.tp += 1;
      row.iouSum += match.iou;
      row.iouCount += 1;
    } else if (match.status === "fp") {
      row.fp += 1;
    } else if (match.status === "fn") {
      row.fn += 1;
    }
  }

  return [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label)).map(finalizeSummaryRow);
}

export function buildStatusSummary(matches: EvalMatch[]): EvalStatusSummary[] {
  const counts = new Map<EvalStatus, number>();
  for (const match of matches) counts.set(match.status, (counts.get(match.status) ?? 0) + 1);
  return (["label_conflict", "fp", "fn", "tp"] satisfies EvalStatus[])
    .map((status) => ({ status, count: counts.get(status) ?? 0 }));
}

export function buildIouBuckets(matches: EvalMatch[]): EvalIouBucket[] {
  const buckets: EvalIouBucket[] = [
    { bucket: "no_iou", min: null, max: null, count: 0 },
    { bucket: "[0,0.25)", min: 0, max: 0.25, count: 0 },
    { bucket: "[0.25,0.5)", min: 0.25, max: 0.5, count: 0 },
    { bucket: "[0.5,0.75)", min: 0.5, max: 0.75, count: 0 },
    { bucket: "[0.75,0.9)", min: 0.75, max: 0.9, count: 0 },
    { bucket: "[0.9,1]", min: 0.9, max: 1, count: 0 },
  ];
  for (const match of matches) {
    if (!match.iou) {
      buckets[0].count += 1;
      continue;
    }
    const bucket = buckets.find((item) => item.min !== null && item.max !== null && match.iou >= item.min && (match.iou < item.max || (item.max === 1 && match.iou <= 1)));
    if (bucket) bucket.count += 1;
  }
  return buckets;
}

export function buildConfusionMatrix(matches: EvalMatch[]): EvalConfusionCell[] {
  const cells = new Map<string, EvalConfusionCell & { iouSum: number }>();
  for (const match of matches) {
    if (match.status !== "label_conflict" || !match.gt || !match.pred) continue;
    const key = `${match.gt.label}\u0000${match.pred.label}`;
    const cell = cells.get(key) ?? {
      gt_label: match.gt.label,
      pred_label: match.pred.label,
      count: 0,
      mean_iou: 0,
      iouSum: 0,
    };
    cell.count += 1;
    cell.iouSum += match.iou;
    cells.set(key, cell);
  }
  return [...cells.values()]
    .sort((a, b) => b.count - a.count || a.gt_label.localeCompare(b.gt_label) || a.pred_label.localeCompare(b.pred_label))
    .map(({ iouSum, ...cell }) => ({
      ...cell,
      mean_iou: cell.count ? iouSum / cell.count : 0,
    }));
}

export function createReviewSnapshot(
  iouThreshold: number,
  manualLabels: EvalLabelFile[],
  decisions: ReviewDecision[],
  evaluation: EvaluationResult,
  categoryMappings: CategoryMappingEntry[] = [],
  decisionHistory: ReviewDecisionHistoryEntry[] = [],
  qualityPolicy: ReviewQualityPolicy = { autoAcceptIou: 0.75, minBoxArea: 0 },
  finalLabelEdits: FinalLabelEdit[] = [],
): ReviewProjectSnapshot {
  return {
    version: "locate-anything-review-v0.1",
    savedAt: new Date().toISOString(),
    iouThreshold,
    qualityPolicy,
    manualLabels,
    decisions,
    decisionHistory,
    categoryMappings,
    finalLabelEdits,
    evaluation,
  };
}

function applyFinalLabelEdits(files: EvalLabelFile[], edits: FinalLabelEdit[]) {
  const editByShapeId = new Map(edits.map((edit) => [edit.shapeId, edit]));
  if (!editByShapeId.size) {
    return files.map((file) => ({ ...file, shapes: [...file.shapes] }));
  }

  return files.map((file) => ({
    ...file,
    shapes: file.shapes.flatMap((shape) => {
      const edit = editByShapeId.get(shape.id);
      if (!edit) return [{ ...shape }];
      if (edit.deleted) return [];
      return [{
        ...shape,
        label: edit.label !== undefined ? edit.label : shape.label,
        ignored: edit.ignored !== undefined ? edit.ignored : shape.ignored,
        difficult: edit.difficult !== undefined ? edit.difficult : shape.difficult,
        crowd: edit.crowd !== undefined ? edit.crowd : shape.crowd,
      }];
    }),
  }));
}

export function serializeJsonl(rows: unknown[]) {
  return rows.map((row) => JSON.stringify(row)).join("\n") + (rows.length ? "\n" : "");
}

function normalizeLabelFilesForEvaluation(
  files: EvalLabelFile[],
  mappings: CategoryMappingEntry[],
  qualityPolicy: ReviewQualityPolicy | undefined,
  source: "manual" | "model",
) {
  const bySource = new Map(mappings.map((item) => [item.sourceLabel, item]));
  return files.map((file) => ({
    ...file,
    shapes: file.shapes.map((shape) => {
      const mapping = bySource.get(shape.label);
      const withQuality = applyQualityPolicy(shape, qualityPolicy, source);
      if (!mapping) return withQuality;
      if (mapping.action === "ignore") {
        return { ...withQuality, ignored: true };
      }
      return { ...withQuality, label: mapping.targetLabel || shape.label };
    }),
  }));
}

function applyQualityPolicy(shape: EvalShape, qualityPolicy: ReviewQualityPolicy | undefined, source: "manual" | "model") {
  if (!qualityPolicy || source !== "model" || !shape.bbox || qualityPolicy.minBoxArea <= 0) return shape;
  const area = Math.max(0, shape.bbox[2] - shape.bbox[0]) * Math.max(0, shape.bbox[3] - shape.bbox[1]);
  return area < qualityPolicy.minBoxArea ? { ...shape, ignored: true } : shape;
}

function isIgnoredForEvaluation(shape: EvalShape) {
  return Boolean(shape.ignored || shape.difficult || shape.crowd);
}

function uniqueThresholds(values: number[]) {
  return [...new Set(values.map((value) => Number(value.toFixed(3))).filter((value) => Number.isFinite(value) && value > 0 && value <= 1))]
    .sort((a, b) => a - b);
}

function parseXAnyOrLabelMe(payload: unknown, fileName: string, entryIndex: EntryIndex): EvalLabelFile {
  if (!payload || typeof payload !== "object") {
    throw new Error("label JSON must be an object");
  }
  const data = payload as Record<string, unknown>;
  const imagePath = stringValue(data.imagePath) || fileName.replace(/\.json$/i, "");
  const meta = data.metadata && typeof data.metadata === "object" ? data.metadata as Record<string, unknown> : {};
  const metaImageId = stringValue(meta.image_id);
  const entry = resolveEntry(entryIndex, {
    imageId: metaImageId,
    paths: [imagePath, fileName],
  });
  const imageId = entry?.image_id || metaImageId || imageIdFromPath(imagePath);
  const resolvedPath = entry?.path || normalizePath(imagePath);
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
    const flags = shape.flags && typeof shape.flags === "object" ? shape.flags as Record<string, unknown> : {};
    const bbox = rectFromUnknown(attrs.bbox_xyxy) || rectFromXywh(attrs.bbox_xywh) || rectFromPoints(points, imageWidth, imageHeight);
    const point = pointFromUnknown(attrs.point_xy) || pointFromPoints(points);
    if (!bbox && !point) return;
    const difficult = booleanValue(shape.difficult) || booleanValue(attrs.difficult);
    const ignored = booleanValue(attrs.ignored) || booleanValue(attrs.ignore) || booleanValue(flags.ignored) || booleanValue(flags.ignore);
    const crowd = booleanValue(attrs.crowd) || booleanValue(attrs.iscrowd) || booleanValue(attrs.is_crowd) || booleanValue(flags.crowd);
    shapes.push({
      id: `manual:${imageId}:${index}:${safeName(label)}`,
      imageId,
      imagePath: resolvedPath,
      label,
      source: "manual",
      shapeType: bbox ? "rectangle" : "point",
      bbox: bbox ? clipRect(bbox, imageWidth, imageHeight) : undefined,
      point,
      imageWidth,
      imageHeight,
      ignored,
      difficult,
      crowd,
      raw: shape,
    });
  });

  return {
    imageId,
    imagePath: resolvedPath,
    imageWidth,
    imageHeight,
    fileName,
    shapes,
  };
}

function parsePredictionsJsonl(
  text: string,
  fileName: string,
  entryIndex: EntryIndex,
  issues: ImportIssue[],
): EvalLabelFile[] {
  const files: EvalLabelFile[] = [];
  for (const [lineIndex, line] of text.split(/\r?\n/).entries()) {
    const clean = line.trim();
    if (!clean) continue;
    try {
      const row = JSON.parse(clean) as Record<string, unknown>;
      const imageObject = row.image && typeof row.image === "object" ? row.image as Record<string, unknown> : {};
      const rowImageId = stringValue(row.image_id) || stringValue(row.request_id);
      const rowPath = stringValue(row.path) || stringValue(row.image_path) || stringValue(imageObject.path) || stringValue(imageObject.file_name);
      const entry = resolveEntry(entryIndex, { imageId: rowImageId, paths: [rowPath].filter(Boolean) });
      const imageId = entry?.image_id || rowImageId || `row_${lineIndex + 1}`;
      const imagePath = entry?.path || rowPath || imageId;
      const imageWidth = numberValue(imageObject.source_width) || numberValue(imageObject.width) || numberValue(row.image_width) || entry?.width || 1;
      const imageHeight = numberValue(imageObject.source_height) || numberValue(imageObject.height) || numberValue(row.image_height) || entry?.height || 1;
      const detections = Array.isArray(row.detections) ? row.detections as Detection[] : [];
      const points = Array.isArray(row.points) ? row.points as unknown[] : [];
      files.push({
        imageId,
        imagePath,
        imageWidth,
        imageHeight,
        fileName,
        shapes: [
          ...detections.map((det, index) =>
            shapeFromDetection(det, { imageId, imagePath, imageWidth, imageHeight, source: "manual", index })),
          ...points.map((point, index) =>
            shapeFromPoint(point, { imageId, imagePath, imageWidth, imageHeight, source: "manual", index })),
        ].filter((shape): shape is EvalShape => Boolean(shape)),
      });
    } catch (err) {
      issues.push({ file: fileName, message: `line ${lineIndex + 1}: ${err instanceof Error ? err.message : "invalid JSON"}` });
    }
  }
  return files;
}

function parseCoco(payload: CocoPayload, fileName: string, entryIndex: EntryIndex, issues: ImportIssue[]): EvalLabelFile[] {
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
    const entry = resolveEntry(entryIndex, { imageId: String(image.id), paths: [imagePath] });
    const imageId = entry?.image_id || (image.file_name ? imageIdFromPath(image.file_name) : String(image.id));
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
      id: `manual:${imageId}:${ann.id ?? index}:${safeName(label)}`,
      imageId,
      imagePath: file.imagePath,
      label,
      source: "manual",
      shapeType: "rectangle",
      bbox: clipRect([x, y, x + w, y + h], width, height),
      imageWidth: width,
      imageHeight: height,
      ignored: booleanValue(ann.ignore),
      difficult: false,
      crowd: booleanValue(ann.iscrowd),
      raw: ann,
    });
    files.set(imageId, file);
  }

  return [...files.values()];
}

function parseVoc(text: string, fileName: string, entryIndex: EntryIndex, issues: ImportIssue[]): EvalLabelFile {
  const imagePath = normalizePath(
    xmlText(text, "path") ||
      xmlText(text, "filename") ||
      fileName.replace(/\.xml$/i, ""),
  );
  const entry = resolveEntry(entryIndex, { paths: [imagePath, fileName.replace(/\.xml$/i, "")] });
  const imageId = entry?.image_id || imageIdFromPath(imagePath);
  const width = Number(xmlText(text, "width")) || entry?.width || 1;
  const height = Number(xmlText(text, "height")) || entry?.height || 1;
  const objectBlocks = [...text.matchAll(/<object\b[^>]*>([\s\S]*?)<\/object>/gi)];
  const shapes: EvalShape[] = [];

  objectBlocks.forEach((match, index) => {
    const block = match[1];
    const label = xmlText(block, "name") || "object";
    const xmin = Number(xmlText(block, "xmin"));
    const ymin = Number(xmlText(block, "ymin"));
    const xmax = Number(xmlText(block, "xmax"));
    const ymax = Number(xmlText(block, "ymax"));
    const difficult = xmlText(block, "difficult") === "1";
    if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) {
      issues.push({ file: fileName, message: `object ${index + 1}: invalid bndbox` });
      return;
    }
    shapes.push({
      id: `manual:${imageId}:voc:${index}:${safeName(label)}`,
      imageId,
      imagePath: entry?.path || imagePath,
      label,
      source: "manual",
      shapeType: "rectangle",
      bbox: clipRect([xmin, ymin, xmax, ymax], width, height),
      imageWidth: width,
      imageHeight: height,
      ignored: false,
      difficult,
      crowd: false,
      raw: block,
    });
  });

  return {
    imageId,
    imagePath: entry?.path || imagePath,
    imageWidth: width,
    imageHeight: height,
    fileName,
    shapes,
  };
}

async function parseYoloFiles(files: File[], entryIndex: EntryIndex, issues: ImportIssue[]) {
  const consumedFiles = new Set<string>();
  const labelFiles = files.filter((file) => {
    const lowerName = file.name.toLowerCase();
    return lowerName.endsWith(".txt") && lowerName !== "classes.txt";
  });
  if (!labelFiles.length) return { labels: [] as EvalLabelFile[], consumedFiles };

  const categoryMap = await parseYoloCategoryMap(files, issues);
  for (const fileName of categoryMap.files) consumedFiles.add(fileName);
  if (!categoryMap.labels.size) {
    for (const file of labelFiles) {
      consumedFiles.add(filePath(file));
      issues.push({ file: filePath(file), message: "YOLO labels require classes.txt, categories.yaml, or dataset.yaml names" });
    }
    return { labels: [] as EvalLabelFile[], consumedFiles };
  }

  const labels: EvalLabelFile[] = [];
  for (const file of labelFiles) {
    const labelPath = filePath(file);
    consumedFiles.add(labelPath);
    const entry = resolveYoloEntry(labelPath, entryIndex);
    if (!entry) {
      issues.push({ file: labelPath, message: "could not align YOLO label file to manifest image" });
      continue;
    }
    if (!entry.width || !entry.height) {
      issues.push({ file: labelPath, message: "YOLO import requires image width/height in manifest" });
      continue;
    }
    const shapes: EvalShape[] = [];
    const text = await file.text();
    for (const [lineIndex, line] of text.split(/\r?\n/).entries()) {
      const clean = line.trim();
      if (!clean) continue;
      const parts = clean.split(/\s+/);
      if (parts.length < 5) {
        issues.push({ file: labelPath, message: `line ${lineIndex + 1}: expected class_id cx cy w h` });
        continue;
      }
      const classId = Number(parts[0]);
      const label = categoryMap.labels.get(classId);
      if (!Number.isInteger(classId) || !label) {
        issues.push({ file: labelPath, message: `line ${lineIndex + 1}: class id ${parts[0]} not found in category map` });
        continue;
      }
      const cx = Number(parts[1]);
      const cy = Number(parts[2]);
      const w = Number(parts[3]);
      const h = Number(parts[4]);
      if (![cx, cy, w, h].every(Number.isFinite)) {
        issues.push({ file: labelPath, message: `line ${lineIndex + 1}: invalid YOLO bbox` });
        continue;
      }
      const x1 = (cx - w / 2) * entry.width;
      const y1 = (cy - h / 2) * entry.height;
      const x2 = (cx + w / 2) * entry.width;
      const y2 = (cy + h / 2) * entry.height;
      shapes.push({
        id: `manual:${entry.image_id}:yolo:${lineIndex}:${safeName(label)}`,
        imageId: entry.image_id,
        imagePath: entry.path,
        label,
        source: "manual",
        shapeType: "rectangle",
        bbox: clipRect([x1, y1, x2, y2], entry.width, entry.height),
        imageWidth: entry.width,
        imageHeight: entry.height,
        raw: clean,
      });
    }
    labels.push({
      imageId: entry.image_id,
      imagePath: entry.path,
      imageWidth: entry.width,
      imageHeight: entry.height,
      fileName: labelPath,
      shapes,
    });
  }

  return { labels, consumedFiles };
}

async function parseYoloCategoryMap(files: File[], issues: ImportIssue[]): Promise<YoloCategoryMap> {
  const result: YoloCategoryMap = { labels: new Map(), files: new Set() };
  const add = (file: string, id: number, label: string) => {
    const clean = label.trim();
    if (!Number.isInteger(id) || !clean) return;
    const existing = result.labels.get(id);
    if (existing && existing !== clean) {
      issues.push({ file, message: `category id ${id} maps to both "${existing}" and "${clean}"` });
      return;
    }
    result.labels.set(id, clean);
  };

  for (const file of files) {
    const lower = file.name.toLowerCase();
    const path = filePath(file);
    if (lower === "classes.txt") {
      result.files.add(path);
      const text = await file.text();
      text.split(/\r?\n/).forEach((line, index) => {
        const clean = line.trim();
        if (!clean || clean.startsWith("#")) return;
        const explicit = clean.match(/^(\d+)\s+(.+)$/);
        if (explicit) {
          add(path, Number(explicit[1]), unquote(explicit[2]));
          return;
        }
        add(path, index, unquote(clean));
      });
      continue;
    }
    if (lower.endsWith(".yaml") || lower.endsWith(".yml")) {
      result.files.add(path);
      parseCategoryYaml(await file.text()).forEach((label, id) => add(path, id, label));
    }
  }

  return result;
}

function parseCategoryYaml(text: string) {
  const labels = new Map<number, string>();
  const arrayNames = text.match(/\bnames\s*:\s*\[([^\]]*)\]/);
  if (arrayNames) {
    arrayNames[1]
      .split(",")
      .map((item) => unquote(item.trim()))
      .filter(Boolean)
      .forEach((label, index) => labels.set(index, label));
  }

  for (const match of text.matchAll(/^\s*(\d+)\s*:\s*["']?([^"'\n#]+)["']?\s*(?:#.*)?$/gm)) {
    labels.set(Number(match[1]), unquote(match[2].trim()));
  }

  let currentId: number | null = null;
  for (const line of text.split(/\r?\n/)) {
    const inline = line.match(/-\s*id\s*:\s*(\d+).*name\s*:\s*["']?([^"']+)["']?/);
    if (inline) {
      labels.set(Number(inline[1]), unquote(inline[2].trim()));
      currentId = null;
      continue;
    }
    const idMatch = line.match(/-\s*id\s*:\s*(\d+)|^\s*id\s*:\s*(\d+)/);
    if (idMatch) {
      currentId = Number(idMatch[1] ?? idMatch[2]);
      continue;
    }
    const nameMatch = line.match(/^\s*name\s*:\s*["']?([^"'\n#]+)["']?/);
    if (currentId !== null && nameMatch) {
      labels.set(currentId, unquote(nameMatch[1].trim()));
      currentId = null;
    }
  }

  return labels;
}

function resolveYoloEntry(labelPath: string, entryIndex: EntryIndex) {
  const normalized = normalizePath(labelPath);
  const noExtension = normalized.replace(/\.[^.]+$/, "");
  const baseCandidates = [
    noExtension,
    noExtension.replace(/^labels\//, "images/"),
    noExtension.replace(/\/labels\//, "/images/"),
    noExtension.replace(/^labels\//, ""),
  ];
  const paths: string[] = [];
  for (const candidate of baseCandidates) {
    paths.push(candidate);
    for (const ext of [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"]) {
      paths.push(`${candidate}${ext}`);
    }
  }
  return resolveEntry(entryIndex, { paths });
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
    id: `${context.source}:${context.imageId}:${context.index}:${safeName(det.label || "object")}`,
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

function shapeFromPoint(
  pointRaw: unknown,
  context: {
    imageId: string;
    imagePath: string;
    imageWidth: number;
    imageHeight: number;
    source: "manual" | "model";
    index: number;
  },
): EvalShape | null {
  if (!pointRaw || typeof pointRaw !== "object") return null;
  const point = pointRaw as Record<string, unknown>;
  const label = stringValue(point.label) || "object";
  const pixel = pointFromUnknown(point.point_xy) ?? pointFromNorm1000(point.point_norm_1000, context.imageWidth, context.imageHeight);
  if (!pixel) return null;
  return {
    id: `${context.source}:${context.imageId}:point:${context.index}:${safeName(label)}`,
    imageId: context.imageId,
    imagePath: context.imagePath,
    label,
    source: context.source,
    shapeType: "point",
    point: pixel,
    imageWidth: context.imageWidth,
    imageHeight: context.imageHeight,
    raw: pointRaw,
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

function rectFromXywh(value: unknown): Rect | null {
  if (!Array.isArray(value) || value.length < 4) return null;
  const x = Number(value[0]);
  const y = Number(value[1]);
  const width = Number(value[2]);
  const height = Number(value[3]);
  if (![x, y, width, height].every(Number.isFinite)) return null;
  return [x, y, x + width, y + height];
}

function pointFromUnknown(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const point: [number, number] = [Number(value[0]), Number(value[1])];
  return point.every(Number.isFinite) ? point : undefined;
}

function pointFromNorm1000(value: unknown, width: number, height: number): [number, number] | undefined {
  const norm = pointFromUnknown(value);
  if (!norm) return undefined;
  return [(norm[0] / 1000) * width, (norm[1] / 1000) * height];
}

function pointFromPoints(points: unknown[]): [number, number] | undefined {
  if (points.length !== 1) return undefined;
  return pointFromUnknown(points[0]);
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

function buildEntryIndex(entries: ManifestEntry[]): EntryIndex {
  const byBasename = new Map<string, ManifestEntry>();
  const duplicateBasenames = new Set<string>();
  const byStem = new Map<string, ManifestEntry>();
  const duplicateStems = new Set<string>();
  const index: EntryIndex = {
    entries,
    byImageId: new Map(),
    byPath: new Map(),
    byBasename,
    duplicateBasenames,
    byStem,
    duplicateStems,
  };

  for (const entry of entries) {
    const path = normalizePath(entry.path);
    index.byImageId.set(entry.image_id, entry);
    index.byPath.set(path, entry);
    setUniqueIndex(byBasename, duplicateBasenames, basename(path), entry);
    setUniqueIndex(byStem, duplicateStems, stem(path), entry);
  }
  return index;
}

function resolveEntry(
  index: EntryIndex,
  input: {
    imageId?: string;
    paths?: string[];
  },
) {
  if (input.imageId) {
    const byId = index.byImageId.get(input.imageId);
    if (byId) return byId;
  }

  const paths = (input.paths ?? []).map(normalizePath).filter(Boolean);
  for (const path of paths) {
    const exact = index.byPath.get(path);
    if (exact) return exact;
  }

  for (const path of paths) {
    const suffix = findUniqueSuffixMatch(index.entries, path);
    if (suffix) return suffix;
  }

  for (const path of paths) {
    const name = basename(path);
    if (!index.duplicateBasenames.has(name)) {
      const byName = index.byBasename.get(name);
      if (byName) return byName;
    }
  }

  for (const path of paths) {
    const stemValue = stem(path);
    if (!index.duplicateStems.has(stemValue)) {
      const byStem = index.byStem.get(stemValue);
      if (byStem) return byStem;
    }
  }

  return undefined;
}

function findUniqueSuffixMatch(entries: ManifestEntry[], path: string) {
  const normalized = normalizePath(path);
  if (!normalized || normalized === ".") return undefined;
  const matches = entries.filter((entry) => {
    const entryPath = normalizePath(entry.path);
    return entryPath.endsWith(`/${normalized}`) || normalized.endsWith(`/${entryPath}`) || entryPath === normalized;
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function setUniqueIndex(
  map: Map<string, ManifestEntry>,
  duplicates: Set<string>,
  key: string,
  entry: ManifestEntry,
) {
  if (!key) return;
  if (duplicates.has(key)) return;
  if (map.has(key)) {
    map.delete(key);
    duplicates.add(key);
    return;
  }
  map.set(key, entry);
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
    existing.imageWidth = Math.max(existing.imageWidth, file.imageWidth);
    existing.imageHeight = Math.max(existing.imageHeight, file.imageHeight);
  }
  return [...merged.values()].sort((a, b) => a.imageId.localeCompare(b.imageId));
}

function decisionsByMatchId(decisions: ReviewDecision[]) {
  const byMatch = new Map<string, ReviewDecision>();
  for (const decision of decisions) {
    if (!byMatch.has(decision.matchId)) byMatch.set(decision.matchId, decision);
  }
  return byMatch;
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

function applyMatchCounts(
  row: { tp: number; fp: number; fn: number; conflicts: number },
  match: EvalMatch,
) {
  if (match.status === "tp") {
    row.tp += 1;
    return;
  }
  if (match.status === "fp") {
    row.fp += 1;
    return;
  }
  if (match.status === "fn") {
    row.fn += 1;
    return;
  }
  row.conflicts += 1;
  row.fp += 1;
  row.fn += 1;
}

function finalizeSummaryRow<T extends {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  mean_iou: number;
  iouSum: number;
  iouCount: number;
}>(row: T): Omit<T, "iouSum" | "iouCount"> {
  const { iouSum, iouCount, ...rest } = row;
  return {
    ...rest,
    precision: rest.tp + rest.fp > 0 ? rest.tp / (rest.tp + rest.fp) : 0,
    recall: rest.tp + rest.fn > 0 ? rest.tp / (rest.tp + rest.fn) : 0,
    mean_iou: iouCount ? iouSum / iouCount : 0,
  };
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
  return stem(path).replace(/[^a-zA-Z0-9_-]+/g, "_") || "image";
}

function basename(path: string) {
  return normalizePath(path).split("/").filter(Boolean).pop() || path;
}

function stem(path: string) {
  return basename(path).replace(/\.[^.]+$/, "");
}

function normalizePath(path: string) {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}

function filePath(file: File) {
  return normalizePath((file as FileWithRelativePath).webkitRelativePath || file.name);
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9_-]+/g, "_") || "object";
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function booleanValue(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const clean = value.trim().toLowerCase();
    return clean === "1" || clean === "true" || clean === "yes";
  }
  return false;
}

function xmlText(text: string, tag: string) {
  const match = text.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? decodeXml(match[1].trim()) : "";
}

function decodeXml(value: string) {
  return value
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function unquote(value: string) {
  return value.trim().replace(/^["']|["']$/g, "");
}
