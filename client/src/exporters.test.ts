import { describe, expect, it } from "vitest";
import { buildDatasetExportFiles } from "./exporters";
import type { CategoryMappingEntry, EvalLabelFile, EvalShape } from "./evaluation";

describe("dataset exporters", () => {
  it("exports mapped final labels to XAny, LabelMe, YOLO, COCO, VOC, and CSV", () => {
    const mappings: CategoryMappingEntry[] = [
      { sourceLabel: "car", targetLabel: "vehicle", categoryId: 0, action: "map" },
      { sourceLabel: "noise", targetLabel: "noise", categoryId: 1, action: "ignore" },
    ];
    const bundle = buildDatasetExportFiles([labelFile([
      shape("car", [20, 10, 60, 50]),
      { ...shape("noise", [0, 0, 10, 10]), ignored: true },
    ])], mappings);

    expect(bundle.categories).toEqual([{ id: 0, name: "vehicle" }]);
    expect(bundle.files.map((file) => file.path)).toEqual(expect.arrayContaining([
      "categories.yaml",
      "xany_labels/img.json",
      "exports/labelme/img.json",
      "exports/yolo/classes.txt",
      "exports/yolo/labels/img.txt",
      "exports/coco/instances.json",
      "exports/voc/img.xml",
      "exports/annotations.csv",
    ]));
    expect(file(bundle, "exports/yolo/classes.txt")).toBe("vehicle\n");
    expect(file(bundle, "exports/yolo/labels/img.txt")).toBe("0 0.40000000 0.30000000 0.40000000 0.40000000\n");
    expect(JSON.parse(file(bundle, "exports/coco/instances.json")).annotations[0].bbox).toEqual([20, 10, 40, 40]);
    expect(file(bundle, "exports/voc/img.xml")).toContain("<name>vehicle</name>");
    expect(file(bundle, "exports/annotations.csv")).toContain("img,img.jpg,vehicle,0,rectangle,20,10,60,50");
  });
});

function file(bundle: ReturnType<typeof buildDatasetExportFiles>, path: string) {
  const found = bundle.files.find((item) => item.path === path);
  if (!found) throw new Error(`missing export file: ${path}`);
  return found.content;
}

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

function shape(label: string, bbox: [number, number, number, number]): EvalShape {
  return {
    id: `shape:${label}`,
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
