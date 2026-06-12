import type { BatchItem } from "./batch";
import type {
  CategoryMappingEntry,
  EvalLabelFile,
  EvalMatch,
  EvalTotals,
  FinalLabelEdit,
  ReviewDecision,
  ReviewQualityPolicy,
} from "./evaluation";

export type ProjectValidationSeverity = "error" | "warning" | "info";

export type ProjectValidationIssue = {
  severity: ProjectValidationSeverity;
  code: string;
  message: string;
  detail?: string;
};

export type ProjectValidationReport = {
  status: "ok" | "warning" | "error";
  errors: number;
  warnings: number;
  infos: number;
  issues: ProjectValidationIssue[];
  summary: {
    manifestImages: number;
    localImages: number;
    predictions: number;
    manualLabels: number;
    finalLabels: number;
    activeDecisions: number;
    staleDecisions: number;
  };
};

export function validateReviewProject(input: {
  batchItems: BatchItem[];
  manualLabels: EvalLabelFile[];
  finalLabels: EvalLabelFile[];
  matches: EvalMatch[];
  totals: EvalTotals;
  decisions: ReviewDecision[];
  activeDecisions: ReviewDecision[];
  categoryMappings: CategoryMappingEntry[];
  finalLabelEdits: FinalLabelEdit[];
  qualityPolicy: ReviewQualityPolicy;
}): ProjectValidationReport {
  const issues: ProjectValidationIssue[] = [];
  const manifestIds = new Set<string>();
  const manifestPaths = new Set<string>();
  const matchIds = new Set(input.matches.map((match) => match.id));
  const resultItems = input.batchItems.filter((item) => item.result);
  const activeDecisionIds = new Set(input.activeDecisions.map((decision) => decision.matchId));

  input.batchItems.forEach((item, index) => {
    if (!item.entry.image_id) {
      issues.push(issue("error", "MISSING_IMAGE_ID", `Batch row ${index + 1} has no image_id.`));
    } else if (manifestIds.has(item.entry.image_id)) {
      issues.push(issue("error", "DUPLICATE_IMAGE_ID", `Duplicate image_id: ${item.entry.image_id}`));
    }
    manifestIds.add(item.entry.image_id);

    if (!item.entry.path) {
      issues.push(issue("error", "MISSING_PATH", `Batch row ${item.entry.image_id || index + 1} has no path.`));
    } else if (manifestPaths.has(normalizePath(item.entry.path))) {
      issues.push(issue("warning", "DUPLICATE_PATH", `Duplicate manifest path: ${item.entry.path}`));
    }
    manifestPaths.add(normalizePath(item.entry.path));

    if (item.result?.request_id && item.result.request_id !== item.entry.image_id) {
      issues.push(issue(
        "error",
        "RESULT_IMAGE_ID_MISMATCH",
        `Result request_id does not match image_id for ${item.entry.image_id}.`,
        `request_id=${item.result.request_id}`,
      ));
    }

    if ((item.status === "completed" || item.status === "skipped") && !item.result) {
      issues.push(issue("error", "COMPLETED_WITHOUT_RESULT", `${item.entry.image_id} is ${item.status} but has no result.`));
    }
    if (item.result && item.status !== "completed" && item.status !== "skipped") {
      issues.push(issue("warning", "RESULT_WITH_UNFINISHED_STATUS", `${item.entry.image_id} has a result but status is ${item.status}.`));
    }
  });

  for (const file of input.manualLabels) {
    if (input.batchItems.length && !manifestIds.has(file.imageId)) {
      issues.push(issue("warning", "MANUAL_LABEL_WITHOUT_MANIFEST", `Manual label has no matching manifest image: ${file.imageId}`));
    }
    validateLabelFile(file, "manual", issues);
  }

  for (const file of input.finalLabels) {
    if (input.batchItems.length && !manifestIds.has(file.imageId)) {
      issues.push(issue("warning", "FINAL_LABEL_WITHOUT_MANIFEST", `Final label has no matching manifest image: ${file.imageId}`));
    }
    validateLabelFile(file, "final", issues);
  }

  const staleDecisions = input.decisions.filter((decision) => !matchIds.has(decision.matchId));
  for (const decision of staleDecisions.slice(0, 20)) {
    issues.push(issue("warning", "STALE_DECISION", `Decision no longer matches an active row: ${decision.matchId}`));
  }
  if (staleDecisions.length > 20) {
    issues.push(issue("warning", "STALE_DECISION_OVERFLOW", `${staleDecisions.length - 20} more stale decisions were omitted.`));
  }

  for (const decision of input.activeDecisions) {
    if (!activeDecisionIds.has(decision.matchId)) continue;
    const match = input.matches.find((item) => item.id === decision.matchId);
    if (!match) continue;
    if ((decision.type === "keep_manual" || decision.type === "replace_manual") && !match.gt) {
      issues.push(issue("error", "DECISION_REQUIRES_GT", `${decision.type} has no manual shape: ${decision.matchId}`));
    }
    if ((decision.type === "accept_model" || decision.type === "replace_manual" || decision.type === "reject_model") && !match.pred) {
      issues.push(issue("error", "DECISION_REQUIRES_PRED", `${decision.type} has no model shape: ${decision.matchId}`));
    }
  }

  const editShapeIds = new Set(input.finalLabelEdits.map((edit) => edit.shapeId));
  const finalShapeIds = new Set(input.finalLabels.flatMap((file) => file.shapes.map((shape) => shape.id)));
  for (const editId of editShapeIds) {
    if (!finalShapeIds.has(editId) && !input.finalLabelEdits.find((edit) => edit.shapeId === editId)?.deleted) {
      issues.push(issue("warning", "FINAL_EDIT_WITHOUT_SHAPE", `Final label edit points to a missing shape: ${editId}`));
    }
  }

  if (resultItems.length !== input.totals.modelImages) {
    issues.push(issue(
      "warning",
      "MODEL_IMAGE_COUNT_MISMATCH",
      "Prediction file count does not match evaluation model image count.",
      `results=${resultItems.length}, evaluation=${input.totals.modelImages}`,
    ));
  }

  validateCategoryMappings(input.categoryMappings, issues);
  if (!Number.isFinite(input.qualityPolicy.autoAcceptIou) || input.qualityPolicy.autoAcceptIou <= 0 || input.qualityPolicy.autoAcceptIou > 1) {
    issues.push(issue("error", "INVALID_QUALITY_POLICY", "Auto accept IoU must be in (0, 1]."));
  }

  const errors = issues.filter((item) => item.severity === "error").length;
  const warnings = issues.filter((item) => item.severity === "warning").length;
  const infos = issues.filter((item) => item.severity === "info").length;
  return {
    status: errors ? "error" : warnings ? "warning" : "ok",
    errors,
    warnings,
    infos,
    issues,
    summary: {
      manifestImages: input.batchItems.length,
      localImages: input.batchItems.filter((item) => item.file).length,
      predictions: resultItems.length,
      manualLabels: input.manualLabels.length,
      finalLabels: input.finalLabels.length,
      activeDecisions: input.activeDecisions.length,
      staleDecisions: staleDecisions.length,
    },
  };
}

function validateLabelFile(file: EvalLabelFile, source: "manual" | "final", issues: ProjectValidationIssue[]) {
  const shapeIds = new Set<string>();
  if (!file.imageId) issues.push(issue("error", `${source.toUpperCase()}_MISSING_IMAGE_ID`, `${source} label file has no image_id.`));
  if (!file.imageWidth || !file.imageHeight) {
    issues.push(issue("warning", `${source.toUpperCase()}_MISSING_SIZE`, `${source} label ${file.imageId} has missing image size.`));
  }
  for (const shape of file.shapes) {
    if (!shape.id) {
      issues.push(issue("error", `${source.toUpperCase()}_SHAPE_MISSING_ID`, `${source} shape in ${file.imageId} has no id.`));
      continue;
    }
    if (shapeIds.has(shape.id)) {
      issues.push(issue("error", `${source.toUpperCase()}_DUPLICATE_SHAPE_ID`, `${source} label ${file.imageId} has duplicate shape id ${shape.id}.`));
    }
    shapeIds.add(shape.id);
    if (!shape.label.trim()) {
      issues.push(issue("warning", `${source.toUpperCase()}_EMPTY_LABEL`, `${source} shape ${shape.id} has an empty label.`));
    }
  }
}

function validateCategoryMappings(mappings: CategoryMappingEntry[], issues: ProjectValidationIssue[]) {
  const sourceLabels = new Set<string>();
  const ids = new Map<number, string>();
  for (const mapping of mappings) {
    if (sourceLabels.has(mapping.sourceLabel)) {
      issues.push(issue("error", "DUPLICATE_CATEGORY_MAPPING", `Duplicate category mapping source: ${mapping.sourceLabel}`));
    }
    sourceLabels.add(mapping.sourceLabel);
    if (mapping.action === "ignore") continue;
    const target = mapping.targetLabel.trim() || mapping.sourceLabel;
    const previous = ids.get(mapping.categoryId);
    if (previous && previous !== target) {
      issues.push(issue(
        "warning",
        "CATEGORY_ID_REUSED",
        `Category id ${mapping.categoryId} maps to multiple labels.`,
        `${previous}, ${target}`,
      ));
    }
    ids.set(mapping.categoryId, target);
  }
}

function issue(
  severity: ProjectValidationSeverity,
  code: string,
  message: string,
  detail?: string,
): ProjectValidationIssue {
  return { severity, code, message, detail };
}

function normalizePath(value: string) {
  return value.replace(/\\/g, "/").replace(/^\.\/+/, "");
}
