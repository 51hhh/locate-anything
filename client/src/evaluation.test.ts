import { describe, expect, it } from "vitest";
import type { BatchItem, ManifestEntry } from "./batch";
import {
  buildFinalLabelFiles,
  computeEvaluation,
  importManualLabelFiles,
  type EvalLabelFile,
  type EvalMatch,
  type EvalShape,
} from "./evaluation";
import type { Detection, InferenceResponse } from "./types";

describe("evaluation imports", () => {
  const duplicateBasenameManifest: ManifestEntry[] = [
    { image_id: "left_image", path: "left/shared.jpg", width: 100, height: 80 },
    { image_id: "right_image", path: "right/shared.jpg", width: 120, height: 90 },
  ];

  it("aligns X-Any/LabelMe labels to manifest image_id when basenames are duplicated", async () => {
    const file = makeFile("right.json", JSON.stringify({
      imagePath: "right/shared.jpg",
      imageWidth: 120,
      imageHeight: 90,
      shapes: [
        { label: "bolt", points: [[10, 10], [30, 30]], shape_type: "rectangle" },
      ],
    }));

    const imported = await importManualLabelFiles([file], duplicateBasenameManifest);

    expect(imported.summary.issues).toEqual([]);
    expect(imported.labels).toHaveLength(1);
    expect(imported.labels[0].imageId).toBe("right_image");
    expect(imported.labels[0].imagePath).toBe("right/shared.jpg");
  });

  it("aligns COCO annotations to manifest image_id instead of derived file basename", async () => {
    const file = makeFile("instances.json", JSON.stringify({
      images: [{ id: 7, file_name: "left/shared.jpg", width: 100, height: 80 }],
      categories: [{ id: 3, name: "bolt" }],
      annotations: [{ id: 11, image_id: 7, category_id: 3, bbox: [1, 2, 30, 40] }],
    }));

    const imported = await importManualLabelFiles([file], duplicateBasenameManifest);

    expect(imported.summary.issues).toEqual([]);
    expect(imported.labels).toHaveLength(1);
    expect(imported.labels[0].imageId).toBe("left_image");
    expect(imported.labels[0].shapes[0].bbox).toEqual([1, 2, 31, 42]);
  });

  it("imports YOLO labels with classes.txt and reports unknown category ids", async () => {
    const manifest: ManifestEntry[] = [
      { image_id: "img_1", path: "images/img_1.jpg", width: 200, height: 100 },
    ];
    const imported = await importManualLabelFiles([
      makeFile("classes.txt", "person\ncar\n", "classes.txt"),
      makeFile("img_1.txt", "0 0.5 0.5 0.5 0.5\n4 0.5 0.5 0.2 0.2\n", "labels/img_1.txt"),
    ], manifest);

    expect(imported.labels).toHaveLength(1);
    expect(imported.labels[0].imageId).toBe("img_1");
    expect(imported.labels[0].shapes[0].label).toBe("person");
    expect(imported.labels[0].shapes[0].bbox).toEqual([50, 25, 150, 75]);
    expect(imported.summary.issues[0].message).toContain("class id 4 not found");
  });

  it("imports VOC XML and aligns filename through the manifest", async () => {
    const manifest: ManifestEntry[] = [
      { image_id: "voc_image", path: "voc/img_1.jpg", width: 200, height: 100 },
    ];
    const xml = `
      <annotation>
        <filename>img_1.jpg</filename>
        <size><width>200</width><height>100</height></size>
        <object><name>car</name><bndbox><xmin>10</xmin><ymin>20</ymin><xmax>80</xmax><ymax>90</ymax></bndbox></object>
      </annotation>
    `;

    const imported = await importManualLabelFiles([makeFile("img_1.xml", xml)], manifest);

    expect(imported.summary.issues).toEqual([]);
    expect(imported.labels[0].imageId).toBe("voc_image");
    expect(imported.labels[0].shapes[0].label).toBe("car");
    expect(imported.labels[0].shapes[0].bbox).toEqual([10, 20, 80, 90]);
  });
});

describe("evaluation matching", () => {
  it("uses greedy one-to-one IoU matching", () => {
    const manual = labelFile("img", [
      shape("gt_a", "person", [0, 0, 100, 100]),
      shape("gt_b", "person", [10, 10, 110, 110]),
    ]);
    const result = computeEvaluation(
      [manual],
      [batchItem("img", [det("person", [0, 0, 100, 100])])],
      0.5,
      [],
    );

    expect(result.totals.tp).toBe(1);
    expect(result.totals.fn).toBe(1);
    expect(result.totals.fp).toBe(0);
    expect(result.matches.filter((match) => match.status === "tp")).toHaveLength(1);
    expect(result.matches.filter((match) => match.status === "fn")).toHaveLength(1);
  });

  it("counts label_conflict as strict FP and strict FN", () => {
    const manual = labelFile("img", [shape("gt_dog", "dog", [0, 0, 50, 50])]);
    const result = computeEvaluation(
      [manual],
      [batchItem("img", [det("cat", [0, 0, 50, 50])])],
      0.5,
      [],
    );

    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].status).toBe("label_conflict");
    expect(result.totals.conflicts).toBe(1);
    expect(result.totals.unmatchedFp).toBe(0);
    expect(result.totals.unmatchedFn).toBe(0);
    expect(result.totals.fp).toBe(1);
    expect(result.totals.fn).toBe(1);
    expect(result.totals.precision).toBe(0);
    expect(result.totals.recall).toBe(0);
  });

  it("applies category mapping before matching and reports threshold summaries", () => {
    const manual = labelFile("img", [shape("gt_dog", "dog", [0, 0, 50, 50])]);
    const result = computeEvaluation(
      [manual],
      [batchItem("img", [det("canine", [0, 0, 50, 50])])],
      0.5,
      [],
      {
        categoryMappings: [
          { sourceLabel: "dog", targetLabel: "animal", categoryId: 0, action: "map" },
          { sourceLabel: "canine", targetLabel: "animal", categoryId: 0, action: "map" },
        ],
      },
    );

    expect(result.totals.tp).toBe(1);
    expect(result.totals.conflicts).toBe(0);
    expect(result.thresholdSummary.map((item) => item.iou_threshold)).toEqual([0.5, 0.75, 0.9]);
  });

  it("ignores difficult/crowd/ignored regions for FP and FN accounting", () => {
    const difficult = { ...shape("gt_difficult", "person", [0, 0, 50, 50]), difficult: true };
    const ignored = { ...shape("gt_ignore", "car", [60, 60, 100, 100]), ignored: true };
    const manual = labelFile("img", [difficult, ignored]);
    const result = computeEvaluation(
      [manual],
      [batchItem("img", [det("person", [0, 0, 50, 50]), det("car", [60, 60, 100, 100])])],
      0.5,
      [],
    );

    expect(result.matches).toHaveLength(0);
    expect(result.totals.fp).toBe(0);
    expect(result.totals.fn).toBe(0);
    expect(result.totals.ignoredPredictions).toBe(2);
    expect(result.totals.difficultManual).toBe(1);
    expect(result.totals.ignoredManual).toBe(1);
  });

  it("applies min model box area quality policy before FP accounting", () => {
    const result = computeEvaluation(
      [labelFile("img", [])],
      [batchItem("img", [
        det("small_noise", [0, 0, 5, 5]),
        det("person", [10, 10, 50, 50]),
      ])],
      0.5,
      [],
      { qualityPolicy: { autoAcceptIou: 0.75, minBoxArea: 100 } },
    );

    expect(result.totals.modelShapes).toBe(1);
    expect(result.totals.ignoredPredictions).toBe(1);
    expect(result.totals.unmatchedFp).toBe(1);
    expect(result.matches.map((match) => match.label)).toEqual(["person"]);
  });
});

describe("final labels", () => {
  it("applies keep, accept, replace, and reject decisions", () => {
    const keep = shape("gt_keep", "keep", [0, 0, 10, 10]);
    const old = shape("gt_old", "old", [20, 20, 30, 30]);
    const accepted = shape("pred_accepted", "accepted", [40, 40, 50, 50], "model");
    const replacement = shape("pred_replacement", "replacement", [20, 20, 30, 30], "model");
    const rejected = shape("pred_rejected", "rejected", [60, 60, 70, 70], "model");
    const manual = labelFile("img", [keep, old]);
    const matches: EvalMatch[] = [
      {
        id: "fn_keep",
        imageId: "img",
        label: "keep",
        status: "fn",
        iou: 0,
        gt: keep,
        decision: decision("fn_keep", "keep_manual"),
      },
      {
        id: "fp_accept",
        imageId: "img",
        label: "accepted",
        status: "fp",
        iou: 0,
        pred: accepted,
        decision: decision("fp_accept", "accept_model"),
      },
      {
        id: "conflict_replace",
        imageId: "img",
        label: "old / replacement",
        status: "label_conflict",
        iou: 1,
        gt: old,
        pred: replacement,
        decision: decision("conflict_replace", "replace_manual"),
      },
      {
        id: "fp_reject",
        imageId: "img",
        label: "rejected",
        status: "fp",
        iou: 0,
        pred: rejected,
        decision: decision("fp_reject", "reject_model"),
      },
    ];

    const finalLabels = buildFinalLabelFiles([manual], matches);
    const labels = finalLabels[0].shapes.map((item) => item.label).sort();

    expect(labels).toEqual(["accepted", "keep", "replacement"]);
  });

  it("applies final label edits after review decisions", () => {
    const accepted = shape("pred_accepted", "raw", [40, 40, 50, 50], "model");
    const manual = labelFile("img", []);
    const matches: EvalMatch[] = [
      {
        id: "fp_accept",
        imageId: "img",
        label: "raw",
        status: "fp",
        iou: 0,
        pred: accepted,
        decision: decision("fp_accept", "accept_model"),
      },
    ];

    const edited = buildFinalLabelFiles([manual], matches, [
      { shapeId: "final:pred_accepted", label: "approved", updatedAt: "2026-06-12T00:00:00.000Z" },
    ]);
    const deleted = buildFinalLabelFiles([manual], matches, [
      { shapeId: "final:pred_accepted", deleted: true, updatedAt: "2026-06-12T00:00:00.000Z" },
    ]);

    expect(edited[0].shapes[0].label).toBe("approved");
    expect(deleted[0].shapes).toHaveLength(0);
  });
});

function makeFile(name: string, text: string, relativePath = name): File {
  const blob = new Blob([text], { type: "text/plain" });
  Object.defineProperty(blob, "name", { value: name });
  Object.defineProperty(blob, "lastModified", { value: Date.now() });
  Object.defineProperty(blob, "webkitRelativePath", { value: relativePath });
  return blob as File;
}

function labelFile(imageId: string, shapes: EvalShape[]): EvalLabelFile {
  return {
    imageId,
    imagePath: `${imageId}.jpg`,
    imageWidth: 120,
    imageHeight: 120,
    fileName: `${imageId}.json`,
    shapes,
  };
}

function shape(
  id: string,
  label: string,
  bbox: [number, number, number, number],
  source: "manual" | "model" = "manual",
): EvalShape {
  return {
    id,
    imageId: "img",
    imagePath: "img.jpg",
    label,
    source,
    shapeType: "rectangle",
    bbox,
    imageWidth: 120,
    imageHeight: 120,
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

function batchItem(imageId: string, detections: Detection[]): BatchItem {
  const response: InferenceResponse = {
    request_id: imageId,
    status: "ok",
    image: {
      width: 120,
      height: 120,
      source_width: 120,
      source_height: 120,
      inference_width: 120,
      inference_height: 120,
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
    entry: { image_id: imageId, path: `${imageId}.jpg`, width: 120, height: 120 },
    status: "completed",
    attempts: 1,
    result: response,
  };
}

function decision(matchId: string, type: "keep_manual" | "accept_model" | "reject_model" | "replace_manual") {
  return {
    id: `${matchId}:${type}`,
    matchId,
    imageId: "img",
    type,
    createdAt: "2026-06-11T00:00:00.000Z",
  };
}
