import { useEffect, useMemo, useState } from "react";
import { Button } from "@cloudflare/kumo/components/button";
import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import { Input } from "@cloudflare/kumo/components/input";
import { Select } from "@cloudflare/kumo/components/select";
import { Table } from "@cloudflare/kumo/components/table";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  FolderOpen,
  Keyboard,
  ListFilter,
  Maximize2,
  RotateCcw,
  Save,
  Upload,
  XCircle,
} from "lucide-react";
import { useI18n } from "./i18n";
import type { BatchItem } from "./batch";
import type {
  CategoryMappingEntry,
  EvalCategorySummary,
  EvalConfusionCell,
  EvalIouBucket,
  EvalLabelFile,
  EvalMatch,
  EvalStatus,
  EvalStatusSummary,
  EvalThresholdSummary,
  EvalTotals,
  FinalLabelEditPatch,
  ImportSummary,
  ReviewDecisionHistoryEntry,
  ReviewDecisionType,
  ReviewQualityPolicy,
} from "./evaluation";
import { SyncedImageViewer } from "./SyncedImageViewer";

type ReviewView = "all" | "images" | "needs_review" | "current_errors" | "matched" | "fp" | "fn" | "conflicts" | "reviewed";
export type ReviewSort = "priority" | "image" | "iou_low" | "iou_high" | "label";
const MATCH_PAGE_SIZE = 300;

export function ReviewPage({
  batchItems,
  manualLabels,
  finalLabels,
  matches,
  totals,
  thresholdSummary,
  confusionMatrix,
  categorySummary,
  statusSummary,
  iouBuckets,
  iouThreshold,
  setIouThreshold,
  categoryMappings,
  reviewHistory,
  qualityPolicy,
  importSummary,
  selectedMatchId,
  setSelectedMatchId,
  onImportLabels,
  onSaveProject,
  onExportReport,
  onExportMatches,
  onExportCategorySummary,
  onExportFinal,
  onClearManual,
  onDecision,
  onBatchDecision,
  onUndoDecision,
  onCategoryMappingChange,
  onResetCategoryMappings,
  onQualityPolicyChange,
  onPatchManualShapeFlags,
  onPatchFinalLabelEdit,
}: {
  batchItems: BatchItem[];
  manualLabels: EvalLabelFile[];
  finalLabels: EvalLabelFile[];
  matches: EvalMatch[];
  totals: EvalTotals;
  thresholdSummary: EvalThresholdSummary[];
  confusionMatrix: EvalConfusionCell[];
  categorySummary: EvalCategorySummary[];
  statusSummary: EvalStatusSummary[];
  iouBuckets: EvalIouBucket[];
  iouThreshold: number;
  setIouThreshold: (value: number) => void;
  categoryMappings: CategoryMappingEntry[];
  reviewHistory: ReviewDecisionHistoryEntry[];
  qualityPolicy: ReviewQualityPolicy;
  importSummary: ImportSummary | null;
  selectedMatchId: string | null;
  setSelectedMatchId: (id: string) => void;
  onImportLabels: () => void;
  onSaveProject: () => void;
  onExportReport: () => void;
  onExportMatches: () => void;
  onExportCategorySummary: () => void;
  onExportFinal: () => void;
  onClearManual: () => void;
  onDecision: (match: EvalMatch, type: ReviewDecisionType) => void;
  onBatchDecision: (matches: EvalMatch[], type: ReviewDecisionType) => void;
  onUndoDecision: () => void;
  onCategoryMappingChange: (sourceLabel: string, patch: Partial<CategoryMappingEntry>) => void;
  onResetCategoryMappings: () => void;
  onQualityPolicyChange: (patch: Partial<ReviewQualityPolicy>) => void;
  onPatchManualShapeFlags: (shapeId: string, patch: { ignored?: boolean; difficult?: boolean; crowd?: boolean }) => void;
  onPatchFinalLabelEdit: (shapeId: string, patch: FinalLabelEditPatch) => void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<ReviewView>("needs_review");
  const [sort, setSort] = useState<ReviewSort>("priority");
  const [visibleLimit, setVisibleLimit] = useState(MATCH_PAGE_SIZE);
  const anchorMatch = useMemo(
    () => matches.find((match) => match.id === selectedMatchId) ?? null,
    [matches, selectedMatchId],
  );
  const currentImageId = anchorMatch?.imageId ?? null;
  const visibleMatches = useMemo(
    () => filterMatches(matches, view, currentImageId, qualityPolicy.autoAcceptIou),
    [currentImageId, matches, qualityPolicy.autoAcceptIou, view],
  );
  const sortedVisibleMatches = useMemo(
    () => sortReviewMatches(visibleMatches, sort, qualityPolicy.autoAcceptIou),
    [qualityPolicy.autoAcceptIou, sort, visibleMatches],
  );
  const renderedMatches = useMemo(() => sortedVisibleMatches.slice(0, visibleLimit), [sortedVisibleMatches, visibleLimit]);
  const imageRows = useMemo(() => imageSummaries(matches), [matches]);
  const categoryRows = useMemo(
    () => [...categorySummary]
      .sort((a, b) => (b.fp + b.fn + b.conflicts) - (a.fp + a.fn + a.conflicts) || a.label.localeCompare(b.label))
      .slice(0, 12),
    [categorySummary],
  );
  const maxCategoryTotal = useMemo(
    () => Math.max(1, ...categoryRows.map((row) => row.tp + row.fp + row.fn)),
    [categoryRows],
  );
  const maxIouBucketCount = useMemo(
    () => Math.max(1, ...iouBuckets.map((bucket) => bucket.count)),
    [iouBuckets],
  );
  const selectedMatch = useMemo(
    () => sortedVisibleMatches.find((match) => match.id === selectedMatchId) ?? sortedVisibleMatches[0] ?? anchorMatch ?? matches[0] ?? null,
    [anchorMatch, matches, selectedMatchId, sortedVisibleMatches],
  );
  const highIouTpMatches = useMemo(
    () => matches.filter((match) => match.status === "tp" && match.iou >= qualityPolicy.autoAcceptIou && !match.decision),
    [matches, qualityPolicy.autoAcceptIou],
  );
  const currentImageHighIouTpMatches = useMemo(
    () => highIouTpMatches.filter((match) => match.imageId === currentImageId),
    [currentImageId, highIouTpMatches],
  );
  const currentImageFpMatches = useMemo(
    () => matches.filter((match) => match.imageId === currentImageId && match.status === "fp" && !match.decision),
    [currentImageId, matches],
  );
  const currentImageErrorCount = useMemo(
    () => filterMatches(matches, "current_errors", currentImageId).length,
    [currentImageId, matches],
  );

  const selectImageByOffset = (offset: number) => {
    if (!imageRows.length) return;
    const currentIndex = Math.max(0, imageRows.findIndex((row) => row.imageId === currentImageId));
    const nextIndex = Math.max(0, Math.min(imageRows.length - 1, currentIndex + offset));
    const nextImageId = imageRows[nextIndex]?.imageId;
    const nextMatch = matches.find((match) => match.imageId === nextImageId);
    if (nextMatch) setSelectedMatchId(nextMatch.id);
  };

  useEffect(() => {
    setVisibleLimit(MATCH_PAGE_SIZE);
  }, [currentImageId, sort, view]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!selectedMatch || isTypingTarget(event.target)) return;

      // Arrow key navigation
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        selectImageByOffset(event.key === "ArrowDown" ? 1 : -1);
        return;
      }

      // Left/Right arrow for quick decision
      if (event.key === "ArrowLeft" && selectedMatch.gt) {
        event.preventDefault();
        onDecision(selectedMatch, "keep_manual");
        return;
      }
      if (event.key === "ArrowRight" && selectedMatch.pred) {
        event.preventDefault();
        onDecision(selectedMatch, "accept_model");
        return;
      }

      // Legacy n/p navigation
      const nav = event.key.toLowerCase();
      if (nav === "n" || nav === "p") {
        event.preventDefault();
        selectImageByOffset(nav === "n" ? 1 : -1);
        return;
      }

      // Number key decisions
      const type = shortcutDecision(event.key);
      if (!type || !canApplyDecision(selectedMatch, type)) return;
      event.preventDefault();
      onDecision(selectedMatch, type);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentImageId, imageRows, matches, onDecision, selectedMatch]);

  useEffect(() => {
    if (!selectedMatch && selectedMatchId) return;
    if (selectedMatch && selectedMatch.id !== selectedMatchId) {
      setSelectedMatchId(selectedMatch.id);
    }
  }, [selectedMatch, selectedMatchId, setSelectedMatchId]);

  const reviewTabs = [
    { value: "all", label: `All ${matches.length}` },
    { value: "images", label: `Images ${imageRows.length}` },
    { value: "needs_review", label: `Review ${needsReviewCount(matches, qualityPolicy.autoAcceptIou)}` },
    { value: "current_errors", label: `Image errors ${currentImageErrorCount}` },
    { value: "matched", label: `Matched ${totals.tp}` },
    { value: "fp", label: `FP ${totals.unmatchedFp}` },
    { value: "fn", label: `FN ${totals.unmatchedFn}` },
    { value: "conflicts", label: `Conflict ${totals.conflicts}` },
    { value: "reviewed", label: `Reviewed ${totals.reviewed}` },
  ];

  return (
    <section className="review-page">
      <div className="queue-hero">
        <div>
          <span className="eyebrow">{t("evaluation.evaluation")}</span>
          <h2>{manualLabels.length ? `${manualLabels.length} ${t("evaluation.standardsLoaded")}` : "No standards loaded"}</h2>
        </div>
        <div className="batch-actions">
          <Button size="sm" variant="secondary" icon={<Upload size={14} />} onClick={onImportLabels}>
            {t("buttons.importLabels")}
          </Button>
          <Button size="sm" variant="secondary" icon={<Save size={14} />} onClick={onSaveProject}>
            {t("buttons.saveProject")}
          </Button>
          <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!matches.length} onClick={onExportReport}>
            {t("buttons.report")}
          </Button>
          <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!matches.length} onClick={onExportMatches}>
            {t("buttons.matches")}
          </Button>
          <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!matches.length} onClick={onExportCategorySummary}>
            {t("buttons.categories")}
          </Button>
          <Button size="sm" variant="secondary" icon={<RotateCcw size={14} />} disabled={!reviewHistory.length} onClick={onUndoDecision}>
            {t("buttons.undo")}
          </Button>
          <Button size="sm" variant="primary" icon={<FileCheck2 size={14} />} disabled={!manualLabels.length} onClick={onExportFinal}>
            {t("buttons.finalLabels")}
          </Button>
          <Button size="sm" variant="secondary-destructive" disabled={!manualLabels.length} onClick={onClearManual}>
            {t("buttons.clear")}
          </Button>
        </div>
      </div>

      <div className="review-metrics">
        <Metric label={t("evaluation.manual")} value={totals.manualShapes} />
        <Metric label={t("evaluation.model")} value={totals.modelShapes} />
        <Metric label={t("evaluation.tp")} value={totals.tp} />
        <Metric label={t("evaluation.strictFP")} value={totals.fp} />
        <Metric label={t("evaluation.strictFN")} value={totals.fn} />
        <Metric label={t("evaluation.conflict")} value={totals.conflicts} />
        <Metric label={t("evaluation.precision")} value={formatRatio(totals.precision)} />
        <Metric label={t("evaluation.recall")} value={formatRatio(totals.recall)} />
      </div>

      <div className="review-metrics review-secondary-metrics">
        <Metric label={t("evaluation.ignoredGT")} value={totals.ignoredManual} />
        <Metric label={t("evaluation.ignoredPred")} value={totals.ignoredPredictions} />
        <Metric label={t("evaluation.difficult")} value={totals.difficultManual} />
        <Metric label={t("evaluation.crowd")} value={totals.crowdManual} />
        {thresholdSummary.slice(0, 4).map((item) => (
          <Metric
            key={item.iou_threshold}
            label={`IoU ${item.iou_threshold}`}
            value={`${item.tp}/${item.fp}/${item.fn}`}
          />
        ))}
      </div>

      <section className="queue-section">
        <div className="queue-section-head">
          <Tabs
            size="sm"
            value={view}
            onValueChange={(value) => setView(value as ReviewView)}
            tabs={reviewTabs}
          />
          <div className="threshold-control">
            <Input
              label="IoU"
              size="sm"
              type="number"
              min={0.05}
              max={0.95}
              step={0.05}
              value={iouThreshold}
              onChange={(event) => setIouThreshold(clampThreshold(Number(event.currentTarget.value)))}
            />
          </div>
          <div className="review-toolbar">
            <Select
              aria-label="Review sort"
              size="sm"
              value={sort}
              onValueChange={(value) => setSort(value as ReviewSort)}
              items={{
                priority: "Priority",
                image: "Image",
                iou_low: "IoU low",
                iou_high: "IoU high",
                label: "Label",
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<CheckCheck size={14} />}
              disabled={!highIouTpMatches.length}
              title={`Mark TP with IoU >= ${qualityPolicy.autoAcceptIou.toFixed(2)} as reviewed`}
              onClick={() => onBatchDecision(highIouTpMatches, "keep_manual")}
            >
              Accept high IoU
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<CheckCheck size={14} />}
              disabled={!currentImageHighIouTpMatches.length}
              onClick={() => onBatchDecision(currentImageHighIouTpMatches, "keep_manual")}
            >
              Accept image TP
            </Button>
            <Button
              size="sm"
              variant="secondary-destructive"
              icon={<XCircle size={14} />}
              disabled={!currentImageFpMatches.length}
              onClick={() => onBatchDecision(currentImageFpMatches, "reject_model")}
            >
              Reject image FP
            </Button>
            <Button
              size="sm"
              variant="secondary"
              shape="square"
              aria-label="Previous image"
              title="Previous image (p)"
              disabled={!imageRows.length}
              onClick={() => selectImageByOffset(-1)}
            >
              <ChevronLeft size={14} />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              shape="square"
              aria-label="Next image"
              title="Next image (n)"
              disabled={!imageRows.length}
              onClick={() => selectImageByOffset(1)}
            >
              <ChevronRight size={14} />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<ListFilter size={14} />}
              disabled={!selectedMatch}
              onClick={() => setView("current_errors")}
            >
              Image errors
            </Button>
          </div>
        </div>

        <div className="review-detail-grid">
          {view === "images" ? (
          <div className="table-wrap review-table">
            <Table>
              <Table.Header variant="compact" sticky>
                <Table.Row>
                  <Table.Head>Image ID</Table.Head>
                  <Table.Head>Items</Table.Head>
                  <Table.Head>TP</Table.Head>
                  <Table.Head>FP</Table.Head>
                  <Table.Head>FN</Table.Head>
                  <Table.Head>Conflict</Table.Head>
                  <Table.Head>Review</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {imageRows.map((summary) => (
                  <Table.Row
                    key={summary.imageId}
                    className="queue-table-row"
                    variant={selectedMatch?.imageId === summary.imageId ? "selected" : "default"}
                    tabIndex={0}
                    onClick={() => {
                      const first = matches.find((match) => match.imageId === summary.imageId);
                      if (first) setSelectedMatchId(first.id);
                    }}
                  >
                    <Table.Cell>{summary.imageId}</Table.Cell>
                    <Table.Cell>{summary.total}</Table.Cell>
                    <Table.Cell>{summary.tp}</Table.Cell>
                    <Table.Cell>{summary.fp}</Table.Cell>
                    <Table.Cell>{summary.fn}</Table.Cell>
                    <Table.Cell>{summary.conflicts}</Table.Cell>
                    <Table.Cell>{summary.reviewed}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>
          ) : (
          <div className="table-wrap review-table">
            <Table>
              <Table.Header variant="compact" sticky>
                <Table.Row>
                  <Table.Head>Status</Table.Head>
                  <Table.Head>Image ID</Table.Head>
                  <Table.Head>Label</Table.Head>
                  <Table.Head>IoU</Table.Head>
                  <Table.Head>Manual</Table.Head>
                  <Table.Head>Model</Table.Head>
                  <Table.Head>Decision</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {renderedMatches.map((match) => (
                  <Table.Row
                    key={match.id}
                    className="queue-table-row"
                    variant={selectedMatch?.id === match.id ? "selected" : "default"}
                    tabIndex={0}
                    onClick={() => setSelectedMatchId(match.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedMatchId(match.id);
                      }
                    }}
                  >
                    <Table.Cell>
                      <span className={`status-chip ${match.status}`}>{statusLabel(match.status)}</span>
                    </Table.Cell>
                    <Table.Cell>{match.imageId}</Table.Cell>
                    <Table.Cell className="truncate-cell">{match.label}</Table.Cell>
                    <Table.Cell>{match.iou ? match.iou.toFixed(3) : ""}</Table.Cell>
                    <Table.Cell className="truncate-cell">{match.gt?.label || ""}</Table.Cell>
                    <Table.Cell className="truncate-cell">{match.pred?.label || ""}</Table.Cell>
                    <Table.Cell className="truncate-cell">{decisionLabel(match.decision?.type)}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
            {!sortedVisibleMatches.length ? <div className="empty-result">No matches</div> : null}
            {sortedVisibleMatches.length > renderedMatches.length ? (
              <div className="table-more-row">
                <span>Showing {renderedMatches.length} of {sortedVisibleMatches.length}</span>
                <Button size="sm" variant="secondary" onClick={() => setVisibleLimit((value) => value + MATCH_PAGE_SIZE)}>
                  Show more
                </Button>
              </div>
            ) : null}
          </div>
          )}

          <ReviewPreview
            match={selectedMatch}
            matches={matches}
            finalLabels={finalLabels}
            batchItems={batchItems}
            onDecision={onDecision}
            onPatchManualShapeFlags={onPatchManualShapeFlags}
            onPatchFinalLabelEdit={onPatchFinalLabelEdit}
          />
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Quality policy</h2>
          <span>{highIouTpMatches.length} high-IoU TP pending</span>
        </div>
        <div className="quality-policy-grid">
          <Input
            label="Auto accept IoU"
            size="sm"
            type="number"
            min={0.05}
            max={0.99}
            step={0.01}
            value={qualityPolicy.autoAcceptIou}
            onChange={(event) => onQualityPolicyChange({ autoAcceptIou: clamp(Number(event.currentTarget.value), 0.05, 0.99) })}
          />
          <Input
            label="Min model box area"
            size="sm"
            type="number"
            min={0}
            step={1}
            value={qualityPolicy.minBoxArea}
            onChange={(event) => onQualityPolicyChange({ minBoxArea: Math.max(0, Number(event.currentTarget.value) || 0) })}
          />
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Report breakdown</h2>
          <span>{categorySummary.length} categories / {imageRows.length} images</span>
        </div>
        <div className="review-report-grid">
          <div className="summary-panel">
            <div className="summary-panel-head">
              <h3>Categories</h3>
              <span>errors first</span>
            </div>
            <div className="summary-list">
              {categoryRows.map((row) => (
                <SummaryBar
                  key={row.label}
                  label={row.label}
                  value={row.tp + row.fp + row.fn}
                  max={maxCategoryTotal}
                  detail={`P ${formatRatio(row.precision)} / R ${formatRatio(row.recall)} / ${row.conflicts} conflicts`}
                />
              ))}
              {!categoryRows.length ? <div className="empty-result">No category data</div> : null}
            </div>
          </div>
          <div className="summary-panel">
            <div className="summary-panel-head">
              <h3>IoU buckets</h3>
              <span>{matches.length} matches</span>
            </div>
            <div className="summary-list">
              {iouBuckets.map((bucket) => (
                <SummaryBar
                  key={bucket.bucket}
                  label={bucket.bucket}
                  value={bucket.count}
                  max={maxIouBucketCount}
                  detail={`${bucket.count}`}
                />
              ))}
            </div>
          </div>
          <div className="summary-panel">
            <div className="summary-panel-head">
              <h3>Status</h3>
              <span>strict counts</span>
            </div>
            <div className="status-summary-list">
              {statusSummary.map((row) => (
                <div key={row.status}>
                  <span className={`status-chip ${row.status}`}>{statusLabel(row.status)}</span>
                  <strong>{row.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Categories</h2>
          <div className="batch-actions">
            <Button size="sm" variant="secondary" onClick={onResetCategoryMappings}>
              Reset mapping
            </Button>
          </div>
        </div>
        <div className="table-wrap category-map-table">
          <Table>
            <Table.Header variant="compact" sticky>
              <Table.Row>
                <Table.Head>Source</Table.Head>
                <Table.Head>Target</Table.Head>
                <Table.Head>ID</Table.Head>
                <Table.Head>Ignore</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {categoryMappings.map((mapping) => (
                <Table.Row key={mapping.sourceLabel}>
                  <Table.Cell className="truncate-cell">{mapping.sourceLabel}</Table.Cell>
                  <Table.Cell>
                    <Input
                      aria-label={`Target for ${mapping.sourceLabel}`}
                      size="sm"
                      value={mapping.targetLabel}
                      disabled={mapping.action === "ignore"}
                      onChange={(event) => onCategoryMappingChange(mapping.sourceLabel, { targetLabel: event.currentTarget.value })}
                    />
                  </Table.Cell>
                  <Table.Cell>{mapping.categoryId}</Table.Cell>
                  <Table.Cell>
                    <Checkbox
                      aria-label={`Ignore ${mapping.sourceLabel}`}
                      checked={mapping.action === "ignore"}
                      onCheckedChange={(checked) =>
                        onCategoryMappingChange(mapping.sourceLabel, { action: checked ? "ignore" : "map" })}
                    />
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {!categoryMappings.length ? <div className="empty-result">No categories</div> : null}
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Conflict matrix</h2>
          <span>{confusionMatrix.length} pairs</span>
        </div>
        <div className="table-wrap conflict-table">
          <Table>
            <Table.Header variant="compact" sticky>
              <Table.Row>
                <Table.Head>Manual</Table.Head>
                <Table.Head>Model</Table.Head>
                <Table.Head>Count</Table.Head>
                <Table.Head>Mean IoU</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {confusionMatrix.slice(0, 24).map((cell) => (
                <Table.Row key={`${cell.gt_label}:${cell.pred_label}`}>
                  <Table.Cell className="truncate-cell">{cell.gt_label}</Table.Cell>
                  <Table.Cell className="truncate-cell">{cell.pred_label}</Table.Cell>
                  <Table.Cell>{cell.count}</Table.Cell>
                  <Table.Cell>{cell.mean_iou.toFixed(3)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {!confusionMatrix.length ? <div className="empty-result">No label conflicts</div> : null}
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Import</h2>
          <span className="shortcut-hint">
            <Keyboard size={13} />
            ↑↓ image | ← keep | → accept | 1-4 decision | n/p next/prev
          </span>
          <span>{importSummary ? `${importSummary.shapes} shapes / ${importSummary.issues.length} issues` : ""}</span>
        </div>
        <div className="import-summary">
          <div>
            <span>files</span>
            <strong>{importSummary?.files ?? 0}</strong>
          </div>
          <div>
            <span>labels</span>
            <strong>{importSummary?.labels ?? 0}</strong>
          </div>
          <div>
            <span>shapes</span>
            <strong>{importSummary?.shapes ?? 0}</strong>
          </div>
          <div>
            <span>mean IoU</span>
            <strong>{totals.meanIou ? totals.meanIou.toFixed(3) : "0"}</strong>
          </div>
        </div>
        {importSummary?.issues.length ? (
          <div className="issue-list">
            {importSummary.issues.slice(0, 8).map((issue, index) => (
              <div key={`${issue.file}-${index}`}>
                <code>{issue.file}</code>
                <span>{issue.message}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>
    </section>
  );
}

function ReviewPreview({
  match,
  matches,
  finalLabels,
  batchItems,
  onDecision,
  onPatchManualShapeFlags,
  onPatchFinalLabelEdit,
}: {
  match: EvalMatch | null;
  matches: EvalMatch[];
  finalLabels: EvalLabelFile[];
  batchItems: BatchItem[];
  onDecision: (match: EvalMatch, type: ReviewDecisionType) => void;
  onPatchManualShapeFlags: (shapeId: string, patch: { ignored?: boolean; difficult?: boolean; crowd?: boolean }) => void;
  onPatchFinalLabelEdit: (shapeId: string, patch: FinalLabelEditPatch) => void;
}) {
  const [previewMode, setPreviewMode] = useState<"compare" | "split" | "final">("split");
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const item = useMemo(() => findBatchItem(match, batchItems), [batchItems, match]);
  const imageMatches = useMemo(
    () => matches.filter((itemMatch) => itemMatch.imageId === match?.imageId),
    [matches, match?.imageId],
  );
  const finalFile = useMemo(
    () => finalLabels.find((file) => file.imageId === match?.imageId) ?? null,
    [finalLabels, match?.imageId],
  );
  const overlaySize = match?.gt
    ? { width: match.gt.imageWidth, height: match.gt.imageHeight }
    : match?.pred
      ? { width: match.pred.imageWidth, height: match.pred.imageHeight }
      : finalFile
        ? { width: finalFile.imageWidth, height: finalFile.imageHeight }
      : size;

  useEffect(() => {
    if (!item?.file) {
      setUrl(null);
      setSize({ width: 0, height: 0 });
      return;
    }
    const nextUrl = URL.createObjectURL(item.file);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [item?.file]);

  return (
    <>
      <aside className="review-preview">
        <div className="panel-heading">
          <h2>Review</h2>
          <span>{match?.imageId || "none"}</span>
        </div>
        <Tabs
          size="sm"
          value={previewMode}
          onValueChange={(value) => setPreviewMode(value as "compare" | "split" | "final")}
          tabs={[
            { value: "split", label: "Split view" },
            { value: "compare", label: "Overlay" },
            { value: "final", label: `Final ${finalFile?.shapes.length ?? 0}` },
          ]}
        />
        {previewMode === "split" && url && (
          <div className="fullscreen-button-container">
            <Button
              size="sm"
              variant="secondary"
              icon={<Maximize2 size={14} />}
              onClick={() => setIsFullscreen(true)}
            >
              全屏对比
            </Button>
          </div>
        )}
      {url ? (
        previewMode === "split" ? (
          <div className="review-split-view">
            <div className="review-split-pane manual-pane">
              <div className="review-pane-header">
                <h3>手动标注</h3>
                <span className="count-badge">{imageMatches.filter(m => m.gt).length}</span>
              </div>
              <div className="review-split-image-wrap">
                <img
                  src={url}
                  alt=""
                  onLoad={(event) =>
                    setSize({
                      width: event.currentTarget.naturalWidth,
                      height: event.currentTarget.naturalHeight,
                    })
                  }
                />
                {overlaySize.width > 0 && overlaySize.height > 0 ? (
                  <svg
                    className="overlay review-overlay manual-overlay"
                    viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
                    preserveAspectRatio="none"
                  >
                    {imageMatches.map((itemMatch) =>
                      itemMatch.gt ? (
                        <ReviewBox
                          key={`${itemMatch.id}-gt`}
                          shape={itemMatch.gt}
                          selected={itemMatch.id === match?.id}
                          type="manual"
                          status={itemMatch.status}
                        />
                      ) : null
                    )}
                  </svg>
                ) : null}
              </div>
            </div>

            <div className="review-split-pane model-pane">
              <div className="review-pane-header">
                <h3>模型预测</h3>
                <span className="count-badge">{imageMatches.filter(m => m.pred).length}</span>
              </div>
              <div className="review-split-image-wrap">
                <img
                  src={url}
                  alt=""
                />
                {overlaySize.width > 0 && overlaySize.height > 0 ? (
                  <svg
                    className="overlay review-overlay model-overlay"
                    viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
                    preserveAspectRatio="none"
                  >
                    {imageMatches.map((itemMatch) =>
                      itemMatch.pred ? (
                        <ReviewBox
                          key={`${itemMatch.id}-pred`}
                          shape={itemMatch.pred}
                          selected={itemMatch.id === match?.id}
                          type="model"
                          status={itemMatch.status}
                        />
                      ) : null
                    )}
                  </svg>
                ) : null}
              </div>
            </div>
          </div>
        ) : previewMode === "compare" ? (
          <div className="queue-preview-stage review-preview-stage">
            <div className="queue-preview-image-wrap">
              <img
                src={url}
                alt=""
                onLoad={(event) =>
                  setSize({
                    width: event.currentTarget.naturalWidth,
                    height: event.currentTarget.naturalHeight,
                  })
                }
              />
              {overlaySize.width > 0 && overlaySize.height > 0 ? (
                <svg
                  className="overlay review-overlay"
                  viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
                  preserveAspectRatio="none"
                >
                  {imageMatches.flatMap((itemMatch) => [
                    itemMatch.gt ? <ReviewBox key={`${itemMatch.id}-gt`} shape={itemMatch.gt} selected={itemMatch.id === match?.id} type="manual" status={itemMatch.status} /> : null,
                    itemMatch.pred ? <ReviewBox key={`${itemMatch.id}-pred`} shape={itemMatch.pred} selected={itemMatch.id === match?.id} type="model" status={itemMatch.status} /> : null,
                  ])}
                </svg>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="queue-preview-stage review-preview-stage">
            <div className="queue-preview-image-wrap">
              <img
                src={url}
                alt=""
                onLoad={(event) =>
                  setSize({
                    width: event.currentTarget.naturalWidth,
                    height: event.currentTarget.naturalHeight,
                  })
                }
              />
              {overlaySize.width > 0 && overlaySize.height > 0 ? (
                <svg
                  className="overlay review-overlay"
                  viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
                  preserveAspectRatio="none"
                >
                  {finalFile?.shapes.map((shape) => (
                    <ReviewBox key={shape.id} shape={shape} selected={shape.id === match?.gt?.id || shape.id === `final:${match?.pred?.id}`} type="final" />
                  ))}
                </svg>
              ) : null}
            </div>
          </div>
        )
      ) : (
        <div className="empty-result">
          <FolderOpen size={18} />
        </div>
      )}

      {previewMode === "final" ? (
        <div className="final-label-panel">
          <div className="summary-panel-head">
            <h3>Final labels</h3>
            <span>{finalFile?.shapes.length ?? 0} shapes</span>
          </div>
          <div className="final-label-list">
            {finalFile?.shapes.map((shape) => {
              return (
                <div key={shape.id} className="final-label-row">
                  <Input
                    aria-label={`Final label ${shape.id}`}
                    size="sm"
                    value={shape.label}
                    onChange={(event) => onPatchFinalLabelEdit(shape.id, { label: event.currentTarget.value })}
                  />
                  <Checkbox
                    label="Ignore"
                    checked={Boolean(shape.ignored)}
                    onCheckedChange={(checked) => onPatchFinalLabelEdit(shape.id, { ignored: Boolean(checked) })}
                  />
                  <Checkbox
                    label="Difficult"
                    checked={Boolean(shape.difficult)}
                    onCheckedChange={(checked) => onPatchFinalLabelEdit(shape.id, { difficult: Boolean(checked) })}
                  />
                  <Checkbox
                    label="Crowd"
                    checked={Boolean(shape.crowd)}
                    onCheckedChange={(checked) => onPatchFinalLabelEdit(shape.id, { crowd: Boolean(checked) })}
                  />
                  <Button
                    size="sm"
                    variant="secondary-destructive"
                    icon={<XCircle size={14} />}
                    onClick={() => onPatchFinalLabelEdit(shape.id, { deleted: true })}
                  >
                    Delete
                  </Button>
                </div>
              );
            })}
            {!finalFile?.shapes.length ? <div className="empty-result">No final labels for this image</div> : null}
          </div>
        </div>
      ) : match ? (
        <div className="decision-panel">
          <div>
            <span className={`status-chip ${match.status}`}>{statusLabel(match.status)}</span>
            <strong>{match.iou ? match.iou.toFixed(3) : "no match"}</strong>
          </div>
          <div className="decision-actions">
            {match.gt ? (
              <Button size="sm" variant="secondary" icon={<CheckCheck size={14} />} onClick={() => onDecision(match, "keep_manual")}>
                Keep manual
              </Button>
            ) : null}
            {match.pred ? (
              <Button size="sm" variant="secondary" icon={<CheckCheck size={14} />} onClick={() => onDecision(match, "accept_model")}>
                Accept model
              </Button>
            ) : null}
            {match.gt && match.pred ? (
              <Button size="sm" variant="primary" onClick={() => onDecision(match, "replace_manual")}>
                Replace
              </Button>
            ) : null}
            {match.pred ? (
              <Button size="sm" variant="secondary-destructive" icon={<XCircle size={14} />} onClick={() => onDecision(match, "reject_model")}>
                Reject model
              </Button>
            ) : null}
          </div>
          {match.gt ? (
            <div className="flag-actions">
              <Checkbox
                label="Ignore GT"
                checked={Boolean(match.gt.ignored)}
                onCheckedChange={(checked) => onPatchManualShapeFlags(match.gt!.id, { ignored: Boolean(checked) })}
              />
              <Checkbox
                label="Difficult"
                checked={Boolean(match.gt.difficult)}
                onCheckedChange={(checked) => onPatchManualShapeFlags(match.gt!.id, { difficult: Boolean(checked) })}
              />
              <Checkbox
                label="Crowd"
                checked={Boolean(match.gt.crowd)}
                onCheckedChange={(checked) => onPatchManualShapeFlags(match.gt!.id, { crowd: Boolean(checked) })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </aside>

    {isFullscreen && url && overlaySize.width > 0 && (
      <SyncedImageViewer
        leftImageUrl={url}
        rightImageUrl={url}
        leftTitle="手动标注"
        rightTitle="模型预测"
        leftCount={imageMatches.filter(m => m.gt).length}
        rightCount={imageMatches.filter(m => m.pred).length}
        imageWidth={overlaySize.width}
        imageHeight={overlaySize.height}
        leftOverlay={
          <svg
            className="overlay review-overlay manual-overlay"
            viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
            preserveAspectRatio="none"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
          >
            {imageMatches.map((itemMatch) =>
              itemMatch.gt ? (
                <ReviewBox
                  key={`${itemMatch.id}-gt`}
                  shape={itemMatch.gt}
                  selected={itemMatch.id === match?.id}
                  type="manual"
                  status={itemMatch.status}
                />
              ) : null
            )}
          </svg>
        }
        rightOverlay={
          <svg
            className="overlay review-overlay model-overlay"
            viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
            preserveAspectRatio="none"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
          >
            {imageMatches.map((itemMatch) =>
              itemMatch.pred ? (
                <ReviewBox
                  key={`${itemMatch.id}-pred`}
                  shape={itemMatch.pred}
                  selected={itemMatch.id === match?.id}
                  type="model"
                  status={itemMatch.status}
                />
              ) : null
            )}
          </svg>
        }
        onClose={() => setIsFullscreen(false)}
      />
    )}
  </>
  );
}

function ReviewBox({
  shape,
  selected,
  type,
  status,
}: {
  shape: { label: string; bbox?: [number, number, number, number] };
  selected: boolean;
  type: "manual" | "model" | "final";
  status?: EvalStatus;
}) {
  if (!shape.bbox) return null;
  const [x1, y1, x2, y2] = shape.bbox;
  const className = `review-box ${type} ${selected ? "selected" : ""} ${status ? `status-${status}` : ""}`;
  return (
    <g className={className}>
      <rect x={x1} y={y1} width={Math.max(0, x2 - x1)} height={Math.max(0, y2 - y1)} />
      <text x={x1 + 6} y={Math.max(16, y1 + 18)}>
        {shape.label}
      </text>
    </g>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function SummaryBar({ label, value, max, detail }: { label: string; value: number; max: number; detail: string }) {
  const width = value <= 0 ? 0 : Math.max(3, Math.min(100, (value / max) * 100));
  return (
    <div className="summary-bar-row">
      <div>
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      <div className="summary-bar-track" aria-hidden="true">
        <span style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function filterMatches(matches: EvalMatch[], view: ReviewView, currentImageId?: string | null, autoAcceptIou = 0.75) {
  if (view === "all") return matches;
  if (view === "images") return matches;
  if (view === "matched") return matches.filter((match) => match.status === "tp");
  if (view === "fp") return matches.filter((match) => match.status === "fp");
  if (view === "fn") return matches.filter((match) => match.status === "fn");
  if (view === "conflicts") return matches.filter((match) => match.status === "label_conflict");
  if (view === "reviewed") return matches.filter((match) => match.decision);
  if (view === "current_errors") {
    return matches.filter((match) => {
      const sameImage = currentImageId ? match.imageId === currentImageId : true;
      return sameImage && match.status !== "tp";
    });
  }
  return matches.filter((match) => !match.decision && (match.status !== "tp" || match.iou < autoAcceptIou));
}

export function sortReviewMatches(matches: EvalMatch[], sort: ReviewSort, autoAcceptIou = 0.75) {
  return [...matches].sort((a, b) => {
    if (sort === "priority") {
      const delta = reviewPriority(a, autoAcceptIou) - reviewPriority(b, autoAcceptIou);
      if (delta) return delta;
    } else if (sort === "iou_low") {
      const delta = a.iou - b.iou;
      if (delta) return delta;
    } else if (sort === "iou_high") {
      const delta = b.iou - a.iou;
      if (delta) return delta;
    } else if (sort === "label") {
      const delta = a.label.localeCompare(b.label);
      if (delta) return delta;
    }
    return a.imageId.localeCompare(b.imageId) || reviewPriority(a, autoAcceptIou) - reviewPriority(b, autoAcceptIou) || a.label.localeCompare(b.label);
  });
}

function reviewPriority(match: EvalMatch, autoAcceptIou: number) {
  const reviewedOffset = match.decision ? 10 : 0;
  if (match.status === "label_conflict") return reviewedOffset + 0;
  if (match.status === "fp") return reviewedOffset + 1;
  if (match.status === "fn") return reviewedOffset + 2;
  if (match.status === "tp" && match.iou < autoAcceptIou) return reviewedOffset + 3;
  if (match.status === "tp") return reviewedOffset + 5;
  return reviewedOffset + 9;
}

function needsReviewCount(matches: EvalMatch[], autoAcceptIou: number) {
  return filterMatches(matches, "needs_review", null, autoAcceptIou).length;
}

function imageSummaries(matches: EvalMatch[]) {
  const summaries = new Map<string, {
    imageId: string;
    total: number;
    tp: number;
    fp: number;
    fn: number;
    conflicts: number;
    reviewed: number;
  }>();
  for (const match of matches) {
    const summary = summaries.get(match.imageId) ?? {
      imageId: match.imageId,
      total: 0,
      tp: 0,
      fp: 0,
      fn: 0,
      conflicts: 0,
      reviewed: 0,
    };
    summary.total += 1;
    if (match.status === "tp") summary.tp += 1;
    if (match.status === "fp") summary.fp += 1;
    if (match.status === "fn") summary.fn += 1;
    if (match.status === "label_conflict") summary.conflicts += 1;
    if (match.decision) summary.reviewed += 1;
    summaries.set(match.imageId, summary);
  }
  return [...summaries.values()].sort((a, b) => {
    const errorDelta = (b.fp + b.fn + b.conflicts) - (a.fp + a.fn + a.conflicts);
    return errorDelta || a.imageId.localeCompare(b.imageId);
  });
}

function findBatchItem(match: EvalMatch | null, batchItems: BatchItem[]) {
  if (!match) return null;
  return batchItems.find((item) => item.entry.image_id === match.imageId || item.entry.path === match.gt?.imagePath || item.entry.path === match.pred?.imagePath) ?? null;
}

function statusLabel(status: string) {
  if (status === "tp") return "matched";
  if (status === "fp") return "extra";
  if (status === "fn") return "missing";
  if (status === "label_conflict") return "conflict";
  return status;
}

function decisionLabel(type?: ReviewDecisionType) {
  if (!type) return "";
  if (type === "keep_manual") return "keep manual";
  if (type === "accept_model") return "accept model";
  if (type === "reject_model") return "reject model";
  return "replace manual";
}

function shortcutDecision(key: string): ReviewDecisionType | null {
  if (key === "1") return "keep_manual";
  if (key === "2") return "accept_model";
  if (key === "3") return "replace_manual";
  if (key === "4") return "reject_model";
  return null;
}

function canApplyDecision(match: EvalMatch, type: ReviewDecisionType) {
  if (type === "keep_manual") return Boolean(match.gt);
  if (type === "accept_model") return Boolean(match.pred);
  if (type === "replace_manual") return Boolean(match.gt && match.pred);
  if (type === "reject_model") return Boolean(match.pred);
  return false;
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function formatRatio(value: number) {
  return `${Math.round(value * 100)}%`;
}

function clampThreshold(value: number) {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0.05, Math.min(0.95, value));
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}
