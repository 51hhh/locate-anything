import { describe, expect, it } from "vitest";
import type { BatchItem } from "./batch";
import { buildDatasetExportFiles } from "./exporters";
import {
  buildDecision,
  buildFinalLabelFiles,
  buildReviewReport,
  computeEvaluation,
  createReviewSnapshot,
  filterActiveReviewDecisions,
  type EvalLabelFile,
  type EvalShape,
} from "./evaluation";
import type { Detection, InferenceResponse } from "./types";

describe("review workflow smoke", () => {
  it("runs standards vs predictions through review, final labels, report, and exports", () => {
    const manual = labelFile([
      shape("gt_vehicle", "car", [10, 10, 50, 50]),
      shape("gt_missing", "person", [60, 60, 90, 90]),
    ]);
    const batch = batchItem([
      det("automobile", [10, 10, 50, 50]),
      det("noise", [0, 0, 8, 8]),
    ]);
    const mappings = [
      { sourceLabel: "car", targetLabel: "vehicle", categoryId: 0, action: "map" as const },
      { sourceLabel: "automobile", targetLabel: "vehicle", categoryId: 0, action: "map" as const },
      { sourceLabel: "person", targetLabel: "person", categoryId: 1, action: "map" as const },
      { sourceLabel: "noise", targetLabel: "noise", categoryId: 2, action: "ignore" as const },
    ];
    const firstPass = computeEvaluation([manual], [batch], 0.5, [], { categoryMappings: mappings });
    const missing = firstPass.matches.find((match) => match.status === "fn");
    expect(firstPass.totals.tp).toBe(1);
    expect(firstPass.totals.fn).toBe(1);
    expect(firstPass.totals.fp).toBe(0);
    expect(missing?.label).toBe("person");

    const decision = buildDecision(missing!, "keep_manual");
    const reviewed = computeEvaluation([manual], [batch], 0.5, [decision], { categoryMappings: mappings });
    const finalLabels = buildFinalLabelFiles([manual], reviewed.matches);
    const report = buildReviewReport(reviewed, [decision]);
    const exports = buildDatasetExportFiles(finalLabels, mappings);

    expect(report.threshold_summary).toHaveLength(3);
    expect(report.matches.some((match) => match.decision === "keep_manual")).toBe(true);
    expect(finalLabels[0].shapes.map((item) => item.label)).toContain("person");
    expect(exports.categories.map((item) => item.name)).toEqual(["vehicle", "person"]);
    expect(exports.files.some((file) => file.path === "exports/coco/instances.json")).toBe(true);
  });

  it("keeps quality policy in saved review snapshots", () => {
    const evaluation = computeEvaluation([], [], 0.5, []);
    const snapshot = createReviewSnapshot(
      0.6,
      [],
      [],
      evaluation,
      [],
      [],
      { autoAcceptIou: 0.82, minBoxArea: 128 },
    );

    expect(snapshot.iouThreshold).toBe(0.6);
    expect(snapshot.qualityPolicy).toEqual({ autoAcceptIou: 0.82, minBoxArea: 128 });
  });

  it("excludes stale decisions from reviewed totals and reports", () => {
    const staleDecision = {
      id: "stale",
      matchId: "tp:missing_gt:missing_pred",
      imageId: "img",
      type: "keep_manual" as const,
      gtId: "missing_gt",
      predId: "missing_pred",
      createdAt: "2026-06-12T00:00:00.000Z",
    };
    const evaluation = computeEvaluation([labelFile([])], [batchItem([])], 0.5, [staleDecision]);
    const report = buildReviewReport(evaluation, [staleDecision]);

    expect(evaluation.totals.reviewed).toBe(0);
    expect(filterActiveReviewDecisions([staleDecision], evaluation.matches)).toEqual([]);
    expect(report.decisions).toEqual([]);
  });
});

function labelFile(shapes: EvalShape[]): EvalLabelFile {
  return {
    imageId: "img",
    imagePath: "img.jpg",
    imageWidth: 100,
    imageHeight: 100,
    fileName: "img.json",
    shapes,
  };
}

function shape(id: string, label: string, bbox: [number, number, number, number]): EvalShape {
  return {
    id,
    imageId: "img",
    imagePath: "img.jpg",
    label,
    source: "manual",
    shapeType: "rectangle",
    bbox,
    imageWidth: 100,
    imageHeight: 100,
  };
}

function det(label: string, bbox: [number, number, number, number]): Detection {
  return {
    type: "box",
    label,
    bbox_xyxy: bbox,
    bbox_norm_1000: [0, 0, 0, 0],
    score: null,
  };
}

function batchItem(detections: Detection[]): BatchItem {
  const response: InferenceResponse = {
    request_id: "img",
    status: "ok",
    image: {
      width: 100,
      height: 100,
      source_width: 100,
      source_height: 100,
      inference_width: 100,
      inference_height: 100,
    },
    input: {
      task: "Detection",
      category: "",
      mode: "fast",
      point_mode: false,
      max_new_tokens: 512,
    },
    prompt: "",
    detections,
    points: [],
    raw: null,
    parse_warnings: [],
    timing: { total_ms: 1 },
    error: null,
  };
  return {
    id: "img",
    entry: { image_id: "img", path: "img.jpg", width: 100, height: 100 },
    status: "completed",
    attempts: 1,
    result: response,
  };
}
