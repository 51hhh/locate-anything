import { describe, expect, it } from "vitest";
import type { BatchItem } from "./batch";
import {
  buildDecision,
  buildFinalLabelFiles,
  computeEvaluation,
  type EvalLabelFile,
  type EvalShape,
  type ReviewDecision,
} from "./evaluation";
import { validateReviewProject } from "./projectValidation";
import type { Detection, InferenceResponse } from "./types";

describe("project validation", () => {
  it("reports result image_id mismatches and stale decisions", () => {
    const manual = labelFile("img", [shape("gt", "cat", [0, 0, 50, 50])]);
    const batch = batchItem("img", [det("cat", [0, 0, 50, 50])], "wrong_id");
    const stale: ReviewDecision = {
      id: "stale",
      matchId: "tp:old:old",
      imageId: "img",
      type: "keep_manual",
      gtId: "old",
      createdAt: "2026-06-12T00:00:00.000Z",
    };
    const evaluation = computeEvaluation([manual], [batch], 0.5, [stale]);
    const finalLabels = buildFinalLabelFiles([manual], evaluation.matches);

    const report = validateReviewProject({
      batchItems: [batch],
      manualLabels: [manual],
      finalLabels,
      matches: evaluation.matches,
      totals: evaluation.totals,
      decisions: [stale],
      activeDecisions: [],
      categoryMappings: [],
      finalLabelEdits: [],
      qualityPolicy: { autoAcceptIou: 0.75, minBoxArea: 0 },
    });

    expect(report.status).toBe("error");
    expect(report.issues.map((item) => item.code)).toContain("RESULT_IMAGE_ID_MISMATCH");
    expect(report.issues.map((item) => item.code)).toContain("STALE_DECISION");
    expect(report.summary.staleDecisions).toBe(1);
  });

  it("accepts edited final labels as project state", () => {
    const manualShape = shape("gt", "old", [0, 0, 50, 50]);
    const manual = labelFile("img", [manualShape]);
    const batch = batchItem("img", [det("new", [0, 0, 50, 50])]);
    const firstPass = computeEvaluation([manual], [batch], 0.5, []);
    const conflict = firstPass.matches[0];
    const decision = buildDecision(conflict, "replace_manual");
    const evaluation = computeEvaluation([manual], [batch], 0.5, [decision]);
    const finalLabels = buildFinalLabelFiles([manual], evaluation.matches, [
      { shapeId: "final:model:img:0:new", label: "approved", updatedAt: "2026-06-12T00:00:00.000Z" },
    ]);

    const report = validateReviewProject({
      batchItems: [batch],
      manualLabels: [manual],
      finalLabels,
      matches: evaluation.matches,
      totals: evaluation.totals,
      decisions: [decision],
      activeDecisions: [decision],
      categoryMappings: [],
      finalLabelEdits: [
        { shapeId: "final:model:img:0:new", label: "approved", updatedAt: "2026-06-12T00:00:00.000Z" },
      ],
      qualityPolicy: { autoAcceptIou: 0.75, minBoxArea: 0 },
    });

    expect(finalLabels[0].shapes.map((item) => item.label)).toEqual(["approved"]);
    expect(report.status).toBe("ok");
    expect(report.summary.finalLabels).toBe(1);
  });
});

function labelFile(imageId: string, shapes: EvalShape[]): EvalLabelFile {
  return {
    imageId,
    imagePath: `${imageId}.jpg`,
    imageWidth: 100,
    imageHeight: 100,
    fileName: `${imageId}.json`,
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

function batchItem(imageId: string, detections: Detection[], requestId = imageId): BatchItem {
  const response: InferenceResponse = {
    request_id: requestId,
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
    id: imageId,
    entry: { image_id: imageId, path: `${imageId}.jpg`, width: 100, height: 100 },
    status: "completed",
    attempts: 1,
    result: response,
  };
}
