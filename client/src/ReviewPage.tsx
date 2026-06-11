import { useEffect, useMemo, useState } from "react";
import { Button } from "@cloudflare/kumo/components/button";
import { Input } from "@cloudflare/kumo/components/input";
import { Table } from "@cloudflare/kumo/components/table";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import {
  CheckCheck,
  Download,
  FileCheck2,
  FolderOpen,
  Keyboard,
  ListFilter,
  Save,
  Upload,
  XCircle,
} from "lucide-react";
import type { BatchItem } from "./batch";
import type {
  EvalLabelFile,
  EvalMatch,
  EvalTotals,
  ImportSummary,
  ReviewDecisionType,
} from "./evaluation";

type ReviewView = "all" | "needs_review" | "current_errors" | "matched" | "fp" | "fn" | "conflicts" | "reviewed";

export function ReviewPage({
  batchItems,
  manualLabels,
  matches,
  totals,
  iouThreshold,
  setIouThreshold,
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
}: {
  batchItems: BatchItem[];
  manualLabels: EvalLabelFile[];
  matches: EvalMatch[];
  totals: EvalTotals;
  iouThreshold: number;
  setIouThreshold: (value: number) => void;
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
}) {
  const [view, setView] = useState<ReviewView>("needs_review");
  const anchorMatch = useMemo(
    () => matches.find((match) => match.id === selectedMatchId) ?? null,
    [matches, selectedMatchId],
  );
  const currentImageId = anchorMatch?.imageId ?? null;
  const visibleMatches = useMemo(() => filterMatches(matches, view, currentImageId), [currentImageId, matches, view]);
  const selectedMatch = useMemo(
    () => visibleMatches.find((match) => match.id === selectedMatchId) ?? visibleMatches[0] ?? anchorMatch ?? matches[0] ?? null,
    [anchorMatch, matches, selectedMatchId, visibleMatches],
  );
  const highIouTpMatches = useMemo(
    () => matches.filter((match) => match.status === "tp" && match.iou >= 0.75 && !match.decision),
    [matches],
  );
  const currentImageErrorCount = useMemo(
    () => filterMatches(matches, "current_errors", currentImageId).length,
    [currentImageId, matches],
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!selectedMatch || isTypingTarget(event.target)) return;
      const type = shortcutDecision(event.key);
      if (!type || !canApplyDecision(selectedMatch, type)) return;
      event.preventDefault();
      onDecision(selectedMatch, type);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onDecision, selectedMatch]);

  useEffect(() => {
    if (!selectedMatch && selectedMatchId) return;
    if (selectedMatch && selectedMatch.id !== selectedMatchId) {
      setSelectedMatchId(selectedMatch.id);
    }
  }, [selectedMatch, selectedMatchId, setSelectedMatchId]);

  const reviewTabs = [
    { value: "all", label: `All ${matches.length}` },
    { value: "needs_review", label: `Review ${needsReviewCount(matches)}` },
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
          <span className="eyebrow">Evaluation</span>
          <h2>{manualLabels.length ? `${manualLabels.length} standards loaded` : "No standards loaded"}</h2>
        </div>
        <div className="batch-actions">
          <Button size="sm" variant="secondary" icon={<Upload size={14} />} onClick={onImportLabels}>
            Import labels
          </Button>
          <Button size="sm" variant="secondary" icon={<Save size={14} />} onClick={onSaveProject}>
            Save project
          </Button>
          <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!matches.length} onClick={onExportReport}>
            Report
          </Button>
          <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!matches.length} onClick={onExportMatches}>
            Matches
          </Button>
          <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!matches.length} onClick={onExportCategorySummary}>
            Categories
          </Button>
          <Button size="sm" variant="primary" icon={<FileCheck2 size={14} />} disabled={!manualLabels.length} onClick={onExportFinal}>
            Final labels
          </Button>
          <Button size="sm" variant="secondary-destructive" disabled={!manualLabels.length} onClick={onClearManual}>
            Clear
          </Button>
        </div>
      </div>

      <div className="review-metrics">
        <Metric label="manual" value={totals.manualShapes} />
        <Metric label="model" value={totals.modelShapes} />
        <Metric label="TP" value={totals.tp} />
        <Metric label="strict FP" value={totals.fp} />
        <Metric label="strict FN" value={totals.fn} />
        <Metric label="conflict" value={totals.conflicts} />
        <Metric label="precision" value={formatRatio(totals.precision)} />
        <Metric label="recall" value={formatRatio(totals.recall)} />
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
            <Button
              size="sm"
              variant="secondary"
              icon={<CheckCheck size={14} />}
              disabled={!highIouTpMatches.length}
              title="Mark TP with IoU >= 0.75 as reviewed"
              onClick={() => onBatchDecision(highIouTpMatches, "keep_manual")}
            >
              Accept high IoU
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
                {visibleMatches.map((match) => (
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
            {!visibleMatches.length ? <div className="empty-result">No matches</div> : null}
          </div>

          <ReviewPreview
            match={selectedMatch}
            matches={matches}
            batchItems={batchItems}
            onDecision={onDecision}
          />
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Import</h2>
          <span className="shortcut-hint">
            <Keyboard size={13} />
            1 keep / 2 accept / 3 replace / 4 reject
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
  batchItems,
  onDecision,
}: {
  match: EvalMatch | null;
  matches: EvalMatch[];
  batchItems: BatchItem[];
  onDecision: (match: EvalMatch, type: ReviewDecisionType) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const item = useMemo(() => findBatchItem(match, batchItems), [batchItems, match]);
  const imageMatches = useMemo(
    () => matches.filter((itemMatch) => itemMatch.imageId === match?.imageId),
    [matches, match?.imageId],
  );
  const overlaySize = match?.gt
    ? { width: match.gt.imageWidth, height: match.gt.imageHeight }
    : match?.pred
      ? { width: match.pred.imageWidth, height: match.pred.imageHeight }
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
    <aside className="review-preview">
      <div className="panel-heading">
        <h2>Review</h2>
        <span>{match?.imageId || "none"}</span>
      </div>
      {url ? (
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
                  itemMatch.gt ? <ReviewBox key={`${itemMatch.id}-gt`} shape={itemMatch.gt} selected={itemMatch.id === match?.id} type="manual" /> : null,
                  itemMatch.pred ? <ReviewBox key={`${itemMatch.id}-pred`} shape={itemMatch.pred} selected={itemMatch.id === match?.id} type="model" /> : null,
                ])}
              </svg>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="empty-result">
          <FolderOpen size={18} />
        </div>
      )}

      {match ? (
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
        </div>
      ) : null}
    </aside>
  );
}

function ReviewBox({ shape, selected, type }: { shape: { label: string; bbox?: [number, number, number, number] }; selected: boolean; type: "manual" | "model" }) {
  if (!shape.bbox) return null;
  const [x1, y1, x2, y2] = shape.bbox;
  return (
    <g className={`review-box ${type} ${selected ? "selected" : ""}`}>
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

function filterMatches(matches: EvalMatch[], view: ReviewView, currentImageId?: string | null) {
  if (view === "all") return matches;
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
  return matches.filter((match) => !match.decision && (match.status !== "tp" || match.iou < 0.75));
}

function needsReviewCount(matches: EvalMatch[]) {
  return filterMatches(matches, "needs_review").length;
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
