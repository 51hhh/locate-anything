import { modelLabelFilesFromBatch, type CategoryMappingEntry, type EvalLabelFile, type EvalShape } from "./evaluation";
import type { BatchItem } from "./batch";

export function collectCategoryMappings(
  manualLabels: EvalLabelFile[],
  batchItems: BatchItem[],
  current: CategoryMappingEntry[],
) {
  const currentBySource = new Map(current.map((item) => [item.sourceLabel, item]));
  const labels = new Set<string>();
  for (const file of manualLabels) {
    for (const shape of file.shapes) labels.add(shape.label);
  }
  for (const file of modelLabelFilesFromBatch(batchItems)) {
    for (const shape of file.shapes) labels.add(shape.label);
  }

  const activeTargets = new Map<string, number>();
  for (const item of current) {
    if (item.action !== "ignore" && item.targetLabel.trim()) {
      activeTargets.set(item.targetLabel, item.categoryId);
    }
  }

  let nextId = activeTargets.size
    ? Math.max(...activeTargets.values()) + 1
    : 0;

  return [...labels].sort().map((label) => {
    const existing = currentBySource.get(label);
    if (existing) return existing;
    const categoryId = activeTargets.get(label) ?? nextId;
    if (!activeTargets.has(label)) {
      activeTargets.set(label, categoryId);
      nextId += 1;
    }
    return {
      sourceLabel: label,
      targetLabel: label,
      categoryId,
      action: "map" as const,
    };
  });
}

export function updateCategoryMapping(
  mappings: CategoryMappingEntry[],
  sourceLabel: string,
  patch: Partial<CategoryMappingEntry>,
) {
  const next = mappings.map((item) => (
    item.sourceLabel === sourceLabel
      ? normalizeMapping({ ...item, ...patch })
      : item
  ));
  return normalizeCategoryIds(next);
}

export function resetCategoryMappings(manualLabels: EvalLabelFile[], batchItems: BatchItem[]) {
  return collectCategoryMappings(manualLabels, batchItems, []);
}

export function applyCategoryMappingsToLabels(files: EvalLabelFile[], mappings: CategoryMappingEntry[]) {
  const bySource = new Map(mappings.map((item) => [item.sourceLabel, item]));
  return files.map((file) => ({
    ...file,
    shapes: file.shapes.flatMap((shape) => {
      const mapped = mapShape(shape, bySource);
      return mapped ? [mapped] : [];
    }),
  }));
}

export function activeCategoryRecords(files: EvalLabelFile[], mappings: CategoryMappingEntry[]) {
  const records = new Map<string, { id: number; name: string }>();
  const mappedFiles = applyCategoryMappingsToLabels(files, mappings);
  for (const file of mappedFiles) {
    for (const shape of file.shapes) {
      if (!shape.bbox) continue;
      const mapping = mappings.find((item) => item.sourceLabel === shape.label || item.targetLabel === shape.label);
      const id = mapping?.categoryId ?? records.size;
      if (!records.has(shape.label)) records.set(shape.label, { id, name: shape.label });
    }
  }
  return [...records.values()].sort((a, b) => a.id - b.id || a.name.localeCompare(b.name));
}

export function normalizeCategoryIds(mappings: CategoryMappingEntry[]) {
  const targetIds = new Map<string, number>();
  let nextId = 0;
  return mappings.map((mapping) => {
    const clean = normalizeMapping(mapping);
    if (clean.action === "ignore") return clean;
    const target = clean.targetLabel || clean.sourceLabel;
    let id = targetIds.get(target);
    if (id === undefined) {
      id = nextId;
      targetIds.set(target, id);
      nextId += 1;
    }
    return { ...clean, targetLabel: target, categoryId: id };
  });
}

export function mappingForLabel(mappings: CategoryMappingEntry[], label: string) {
  return mappings.find((item) => item.sourceLabel === label);
}

function mapShape(shape: EvalShape, mappings: Map<string, CategoryMappingEntry>) {
  const mapping = mappings.get(shape.label);
  if (!mapping) return shape;
  if (mapping.action === "ignore") {
    return { ...shape, ignored: true, raw: shape.raw };
  }
  return { ...shape, label: mapping.targetLabel || shape.label };
}

function normalizeMapping(mapping: CategoryMappingEntry): CategoryMappingEntry {
  return {
    sourceLabel: mapping.sourceLabel.trim() || "object",
    targetLabel: mapping.action === "ignore"
      ? mapping.targetLabel.trim()
      : (mapping.targetLabel.trim() || mapping.sourceLabel.trim() || "object"),
    categoryId: Number.isFinite(mapping.categoryId) ? Math.max(0, Math.floor(mapping.categoryId)) : 0,
    action: mapping.action === "ignore" ? "ignore" : "map",
  };
}
