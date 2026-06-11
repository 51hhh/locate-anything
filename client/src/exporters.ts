import { applyCategoryMappingsToLabels } from "./categoryMapping";
import { labelFileToXAny, type CategoryMappingEntry, type EvalLabelFile, type EvalShape } from "./evaluation";

export type ExportFormat = "xany" | "labelme" | "yolo" | "coco" | "voc" | "csv";

export type ExportFile = {
  path: string;
  content: string;
  mime: string;
};

export type ExportCategory = {
  id: number;
  name: string;
};

export const DEFAULT_EXPORT_FORMATS: ExportFormat[] = ["xany", "labelme", "yolo", "coco", "voc", "csv"];

export function buildDatasetExportFiles(
  labelFiles: EvalLabelFile[],
  mappings: CategoryMappingEntry[],
  formats: ExportFormat[] = DEFAULT_EXPORT_FORMATS,
) {
  const mapped = filterExportLabels(applyCategoryMappingsToLabels(labelFiles, mappings));
  const categories = buildExportCategories(mapped, mappings);
  const files: ExportFile[] = [
    {
      path: "categories.yaml",
      content: buildCategoriesYaml(categories),
      mime: "text/yaml",
    },
  ];

  if (formats.includes("xany")) files.push(...buildXAnyFiles(mapped));
  if (formats.includes("labelme")) files.push(...buildLabelMeFiles(mapped));
  if (formats.includes("yolo")) files.push(...buildYoloFiles(mapped, categories));
  if (formats.includes("coco")) files.push(buildCocoFile(mapped, categories));
  if (formats.includes("voc")) files.push(...buildVocFiles(mapped));
  if (formats.includes("csv")) files.push(buildCsvFile(mapped, categories));

  return { files, categories, labelFiles: mapped };
}

export async function buildDatasetExportZip(
  labelFiles: EvalLabelFile[],
  mappings: CategoryMappingEntry[],
  formats: ExportFormat[] = DEFAULT_EXPORT_FORMATS,
) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const bundle = buildDatasetExportFiles(labelFiles, mappings, formats);
  for (const file of bundle.files) {
    zip.file(file.path, file.content);
  }
  return zip.generateAsync({ type: "blob" });
}

export function buildExportCategories(files: EvalLabelFile[], mappings: CategoryMappingEntry[]): ExportCategory[] {
  const targetIds = new Map<string, number>();
  for (const mapping of mappings) {
    if (mapping.action === "ignore") continue;
    const target = mapping.targetLabel.trim() || mapping.sourceLabel;
    if (!targetIds.has(target)) targetIds.set(target, mapping.categoryId);
  }

  const categories = new Map<string, ExportCategory>();
  for (const file of files) {
    for (const shape of file.shapes) {
      if (!shape.bbox || isSuppressedShape(shape)) continue;
      const id = targetIds.get(shape.label) ?? categories.size;
      if (!categories.has(shape.label)) categories.set(shape.label, { id, name: shape.label });
    }
  }

  return [...categories.values()].sort((a, b) => a.id - b.id || a.name.localeCompare(b.name));
}

export function buildCategoriesYaml(categories: ExportCategory[]) {
  const lines = ["categories:"];
  for (const item of categories) {
    lines.push(`  - id: ${item.id}`);
    lines.push(`    name: ${JSON.stringify(item.name)}`);
  }
  return `${lines.join("\n")}\n`;
}

function buildXAnyFiles(files: EvalLabelFile[]): ExportFile[] {
  return files.map((file) => ({
    path: `xany_labels/${safeFileName(file.imageId)}.json`,
    content: `${JSON.stringify(labelFileToXAny(file), null, 2)}\n`,
    mime: "application/json",
  }));
}

function buildLabelMeFiles(files: EvalLabelFile[]): ExportFile[] {
  return files.map((file) => {
    const xany = labelFileToXAny(file);
    return {
      path: `exports/labelme/${safeFileName(file.imageId)}.json`,
      content: `${JSON.stringify({
        version: "5.0.0",
        flags: xany.flags,
        shapes: xany.shapes.map((shape) => ({
          label: shape.label,
          points: shape.points,
          group_id: shape.group_id,
          description: shape.description,
          shape_type: shape.shape_type,
          flags: shape.flags,
        })),
        imagePath: xany.imagePath,
        imageData: null,
        imageHeight: xany.imageHeight,
        imageWidth: xany.imageWidth,
      }, null, 2)}\n`,
      mime: "application/json",
    };
  });
}

function buildYoloFiles(files: EvalLabelFile[], categories: ExportCategory[]): ExportFile[] {
  const categoryIds = new Map(categories.map((item) => [item.name, item.id]));
  const output: ExportFile[] = [
    {
      path: "exports/yolo/classes.txt",
      content: `${categories.map((item) => item.name).join("\n")}\n`,
      mime: "text/plain",
    },
    {
      path: "exports/yolo/dataset.yaml",
      content: [
        "path: .",
        "train: images",
        "val: images",
        `nc: ${categories.length}`,
        `names: [${categories.map((item) => JSON.stringify(item.name)).join(", ")}]`,
        "",
      ].join("\n"),
      mime: "text/yaml",
    },
  ];

  for (const file of files) {
    const rows: string[] = [];
    for (const shape of file.shapes) {
      if (!shape.bbox || isSuppressedShape(shape)) continue;
      const categoryId = categoryIds.get(shape.label);
      if (categoryId === undefined) continue;
      const [x1, y1, x2, y2] = shape.bbox;
      const width = Math.max(0, x2 - x1);
      const height = Math.max(0, y2 - y1);
      const cx = ((x1 + x2) / 2) / file.imageWidth;
      const cy = ((y1 + y2) / 2) / file.imageHeight;
      rows.push(`${categoryId} ${fixed(cx)} ${fixed(cy)} ${fixed(width / file.imageWidth)} ${fixed(height / file.imageHeight)}`);
    }
    output.push({
      path: `exports/yolo/labels/${safeFileName(file.imageId)}.txt`,
      content: rows.length ? `${rows.join("\n")}\n` : "",
      mime: "text/plain",
    });
  }

  return output;
}

function buildCocoFile(files: EvalLabelFile[], categories: ExportCategory[]): ExportFile {
  const categoryIds = new Map(categories.map((item) => [item.name, item.id]));
  const images: Array<{ id: number; file_name: string; width: number; height: number }> = [];
  const annotations: Array<Record<string, unknown>> = [];
  let annotationId = 1;

  files.forEach((file, imageIndex) => {
    const imageId = imageIndex + 1;
    images.push({
      id: imageId,
      file_name: file.imagePath,
      width: file.imageWidth,
      height: file.imageHeight,
    });
    for (const shape of file.shapes) {
      if (!shape.bbox || isSuppressedShape(shape)) continue;
      const categoryId = categoryIds.get(shape.label);
      if (categoryId === undefined) continue;
      const [x1, y1, x2, y2] = shape.bbox;
      const width = Math.max(0, x2 - x1);
      const height = Math.max(0, y2 - y1);
      annotations.push({
        id: annotationId,
        image_id: imageId,
        category_id: categoryId,
        bbox: [x1, y1, width, height],
        area: width * height,
        iscrowd: shape.crowd ? 1 : 0,
        ignore: shape.ignored || shape.difficult ? 1 : 0,
      });
      annotationId += 1;
    }
  });

  return {
    path: "exports/coco/instances.json",
    content: `${JSON.stringify({
      images,
      annotations,
      categories: categories.map((item) => ({ id: item.id, name: item.name })),
    }, null, 2)}\n`,
    mime: "application/json",
  };
}

function buildVocFiles(files: EvalLabelFile[]): ExportFile[] {
  return files.map((file) => {
    const lines = [
      "<?xml version=\"1.0\" encoding=\"utf-8\"?>",
      "<annotation>",
      `  <filename>${escapeXml(basename(file.imagePath))}</filename>`,
      "  <size>",
      `    <width>${Math.round(file.imageWidth)}</width>`,
      `    <height>${Math.round(file.imageHeight)}</height>`,
      "    <depth>3</depth>",
      "  </size>",
    ];
    for (const shape of file.shapes) {
      if (!shape.bbox || isSuppressedShape(shape)) continue;
      const [x1, y1, x2, y2] = shape.bbox;
      lines.push("  <object>");
      lines.push(`    <name>${escapeXml(shape.label || "object")}</name>`);
      lines.push(`    <difficult>${shape.difficult ? "1" : "0"}</difficult>`);
      lines.push("    <bndbox>");
      lines.push(`      <xmin>${Math.round(x1)}</xmin>`);
      lines.push(`      <ymin>${Math.round(y1)}</ymin>`);
      lines.push(`      <xmax>${Math.round(x2)}</xmax>`);
      lines.push(`      <ymax>${Math.round(y2)}</ymax>`);
      lines.push("    </bndbox>");
      lines.push("  </object>");
    }
    lines.push("</annotation>");
    return {
      path: `exports/voc/${safeFileName(file.imageId)}.xml`,
      content: `${lines.join("\n")}\n`,
      mime: "application/xml",
    };
  });
}

function buildCsvFile(files: EvalLabelFile[], categories: ExportCategory[]): ExportFile {
  const categoryIds = new Map(categories.map((item) => [item.name, item.id]));
  const rows = [
    ["image_id", "path", "label", "category_id", "shape_type", "x1", "y1", "x2", "y2", "x", "y", "width", "height"].join(","),
  ];
  for (const file of files) {
    for (const shape of file.shapes) {
      if (isSuppressedShape(shape)) continue;
      if (shape.bbox) {
        rows.push(csvRow([
          file.imageId,
          file.imagePath,
          shape.label,
          categoryIds.get(shape.label) ?? "",
          "rectangle",
          ...shape.bbox,
          "",
          "",
          file.imageWidth,
          file.imageHeight,
        ]));
      } else if (shape.point) {
        rows.push(csvRow([
          file.imageId,
          file.imagePath,
          shape.label,
          categoryIds.get(shape.label) ?? "",
          "point",
          "",
          "",
          "",
          "",
          shape.point[0],
          shape.point[1],
          file.imageWidth,
          file.imageHeight,
        ]));
      }
    }
  }
  return {
    path: "exports/annotations.csv",
    content: `${rows.join("\n")}\n`,
    mime: "text/csv",
  };
}

function filterExportLabels(files: EvalLabelFile[]) {
  return files
    .map((file) => ({
      ...file,
      shapes: file.shapes.filter((shape) => !isSuppressedShape(shape)),
    }))
    .filter((file) => file.shapes.length > 0);
}

function isSuppressedShape(shape: EvalShape) {
  return Boolean(shape.ignored || shape.difficult || shape.crowd);
}

function fixed(value: number) {
  return Number.isFinite(value) ? value.toFixed(8) : "0.00000000";
}

function safeFileName(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_") || "image";
}

function basename(path: string) {
  return path.replace(/\\/g, "/").split("/").filter(Boolean).pop() || path;
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function csvRow(values: Array<string | number>) {
  return values.map((value) => {
    const text = String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
  }).join(",");
}
