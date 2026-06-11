import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@cloudflare/kumo/components/button";
import { Checkbox } from "@cloudflare/kumo/components/checkbox";
import { Input } from "@cloudflare/kumo/components/input";
import { Select } from "@cloudflare/kumo/components/select";
import { Table } from "@cloudflare/kumo/components/table";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import {
  Activity,
  AlertCircle,
  BoxSelect,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Download,
  FileImage,
  FolderOpen,
  Gauge,
  ImageUp,
  ListChecks,
  Play,
  RefreshCw,
  Server,
  Square,
  Upload,
} from "lucide-react";
import { getCapabilities, getHealth, inferImage, LocateApiError } from "./api";
import {
  buildCategoriesYaml,
  buildCategoryRecords,
  buildFailedJsonl,
  buildPredictionsJsonl,
  buildXAnyZip,
  downloadBlob,
  entriesFromFiles,
  hydrateBatchItems,
  parseManifestJsonl,
  sha256File,
  type BatchItem,
  type ManifestEntry,
} from "./batch";
import {
  collectCategoryMappings,
  resetCategoryMappings,
  updateCategoryMapping,
} from "./categoryMapping";
import {
  buildDecision,
  buildCategorySummary,
  buildFinalLabelFiles,
  buildMatchRows,
  buildReviewReport,
  computeEvaluation,
  createReviewSnapshot,
  importManualLabelFiles,
  labelFileToXAny,
  serializeJsonl,
  type CategoryMappingEntry,
  type EvalLabelFile,
  type EvalMatch,
  type ImportSummary,
  type ReviewDecision,
  type ReviewDecisionHistoryEntry,
  type ReviewDecisionType,
  type ReviewProjectSnapshot,
  type ReviewQualityPolicy,
} from "./evaluation";
import {
  buildDatasetExportFiles,
  buildDatasetExportZip,
} from "./exporters";
import { ReviewPage } from "./ReviewPage";
import { clearStoredReviewState, loadStoredReviewState, saveStoredReviewState } from "./reviewStore";
import type {
  CapabilitiesResponse,
  DecodingMode,
  HealthResponse,
  InferenceResponse,
  TaskDefault,
  TaskName,
} from "./types";

const DEFAULT_SERVER = "/gpu-api";
const LEGACY_DIRECT_SERVER = "http://192.168.31.223:8080";

const TASKS: TaskName[] = ["Detection", "Grounding", "OCR", "GUI", "Pointing"];
const MODES: DecodingMode[] = ["fast", "hybrid", "slow"];
const RETRY_DELAYS_MS = [2000, 5000, 10000];
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"]);

type PageKey = "infer" | "queue" | "review";
type QueueView = "all" | "processing" | "pending" | "completed" | "failed";

type HistoryEntry = {
  id: string;
  imageId: string;
  task: TaskName;
  status: "completed" | "failed" | "skipped";
  boxes: number;
  points: number;
  createdAt: string;
  message?: string;
};

const DEFAULT_TASK_DEFAULTS: Record<TaskName, TaskDefault> = {
  Detection: { mode: "fast", max_new_tokens: 512, point_mode: false, output: "rectangle" },
  Grounding: { mode: "hybrid", max_new_tokens: 512, point_mode: false, output: "rectangle" },
  OCR: { mode: "hybrid", max_new_tokens: 4096, point_mode: false, output: "rectangle" },
  GUI: { mode: "hybrid", max_new_tokens: 512, point_mode: false, output: "rectangle" },
  Pointing: { mode: "fast", max_new_tokens: 256, point_mode: true, output: "point" },
};

const defaultCategory = (task: TaskName) => {
  if (task === "OCR") return "";
  if (task === "GUI") return "search button";
  if (task === "Pointing") return "the target object";
  return "person, car";
};

const requestIdFromFile = (file: File | null) => {
  if (!file) return `image_${Date.now()}`;
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "_");
  return base || `image_${Date.now()}`;
};

const formatMs = (value?: number | null) => {
  if (typeof value !== "number") return "n/a";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
};

const shortHash = (value?: string) => {
  if (!value) return "n/a";
  return value.length > 14 ? `${value.slice(0, 10)}...` : value;
};

export function App() {
  const [server, setServer] = useState(() => {
    const stored = localStorage.getItem("la.server");
    return !stored || stored === LEGACY_DIRECT_SERVER ? DEFAULT_SERVER : stored;
  });
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilitiesResponse | null>(null);
  const [task, setTask] = useState<TaskName>("Detection");
  const [category, setCategory] = useState(defaultCategory("Detection"));
  const [mode, setMode] = useState<DecodingMode>(DEFAULT_TASK_DEFAULTS.Detection.mode);
  const [pointMode, setPointMode] = useState(false);
  const [maxNewTokens, setMaxNewTokens] = useState(DEFAULT_TASK_DEFAULTS.Detection.max_new_tokens);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [localImageSize, setLocalImageSize] = useState({ width: 0, height: 0 });
  const [result, setResult] = useState<InferenceResponse | null>(null);
  const [status, setStatus] = useState("Idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"connect" | "infer" | null>(null);
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchStatus, setBatchStatus] = useState("No batch loaded");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchImages, setBatchImages] = useState<File[]>([]);
  const [manifestEntries, setManifestEntries] = useState<ManifestEntry[]>([]);
  const [manifestProvided, setManifestProvided] = useState(false);
  const [page, setPage] = useState<PageKey>("infer");
  const [queueView, setQueueView] = useState<QueueView>("all");
  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>([]);
  const [selectedQueueItemId, setSelectedQueueItemId] = useState<string | null>(null);
  const [manualLabels, setManualLabels] = useState<EvalLabelFile[]>([]);
  const [reviewDecisions, setReviewDecisions] = useState<ReviewDecision[]>([]);
  const [reviewHistory, setReviewHistory] = useState<ReviewDecisionHistoryEntry[]>([]);
  const [categoryMappings, setCategoryMappings] = useState<CategoryMappingEntry[]>([]);
  const [qualityPolicy, setQualityPolicy] = useState<ReviewQualityPolicy>({ autoAcceptIou: 0.75, minBoxArea: 0 });
  const [iouThreshold, setIouThreshold] = useState(0.5);
  const [reviewStoreLoaded, setReviewStoreLoaded] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [selectedReviewMatchId, setSelectedReviewMatchId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const manifestInputRef = useRef<HTMLInputElement | null>(null);
  const imageSetInputRef = useRef<HTMLInputElement | null>(null);
  const manualLabelInputRef = useRef<HTMLInputElement | null>(null);
  const resultPanelRef = useRef<HTMLElement | null>(null);
  const batchPanelRef = useRef<HTMLElement | null>(null);
  const batchAbortRef = useRef(false);
  const pendingPreviewResultRef = useRef<InferenceResponse | null>(null);

  const tokenLimit = capabilities?.max_new_tokens ?? { min: 256, max: 4096, step: 128 };
  const taskDefaults = capabilities?.task_defaults ?? DEFAULT_TASK_DEFAULTS;
  const activeDefault = taskDefaults[task] ?? DEFAULT_TASK_DEFAULTS[task];

  const overlaySize = useMemo(() => {
    if (result?.image.source_width && result?.image.source_height) {
      return {
        width: result.image.source_width,
        height: result.image.source_height,
      };
    }
    if (result?.image.width && result?.image.height) {
      return {
        width: result.image.width,
        height: result.image.height,
      };
    }
    return localImageSize;
  }, [localImageSize, result]);

  useEffect(() => {
    localStorage.setItem("la.server", server);
  }, [server]);

  useEffect(() => {
    let cancelled = false;
    void loadStoredReviewState()
      .then((stored) => {
        if (cancelled) return;
        setManualLabels(stored.manualLabels);
        setReviewDecisions(stored.decisions);
        setReviewHistory(stored.decisionHistory);
        setCategoryMappings(stored.categoryMappings);
        setQualityPolicy(stored.qualityPolicy);
        setIouThreshold(stored.iouThreshold);
        setReviewStoreLoaded(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setStatus("Review project load failed");
        setReviewStoreLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!reviewStoreLoaded) return;
    const handle = window.setTimeout(() => {
      void saveStoredReviewState({
        manualLabels,
        decisions: reviewDecisions,
        iouThreshold,
        categoryMappings,
        decisionHistory: reviewHistory,
        qualityPolicy,
      }).catch((err) => {
        setError(errorMessage(err));
        setStatus("Review project save failed");
      });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [categoryMappings, iouThreshold, manualLabels, qualityPolicy, reviewDecisions, reviewHistory, reviewStoreLoaded]);

  useEffect(() => {
    if (!selectedFile) {
      setImageUrl(null);
      setLocalImageSize({ width: 0, height: 0 });
      return;
    }

    const nextUrl = URL.createObjectURL(selectedFile);
    setImageUrl(nextUrl);
    setResult(pendingPreviewResultRef.current);
    pendingPreviewResultRef.current = null;
    return () => URL.revokeObjectURL(nextUrl);
  }, [selectedFile]);

  useEffect(() => {
    if (!batchItems.length) {
      setSelectedQueueItemId(null);
      return;
    }
    if (!selectedQueueItemId || !batchItems.some((item) => item.id === selectedQueueItemId)) {
      setSelectedQueueItemId(batchItems[0].id);
    }
  }, [batchItems, selectedQueueItemId]);

  const connect = async () => {
    setBusy("connect");
    setError(null);
    setStatus("Checking service");
    try {
      const [healthResponse, capabilitiesResponse] = await Promise.all([
        getHealth(server),
        getCapabilities(server),
      ]);
      setHealth(healthResponse);
      setCapabilities(capabilitiesResponse);
      setStatus("Connected");
    } catch (err) {
      setHealth(null);
      setCapabilities(null);
      setError(errorMessage(err));
      setStatus("Connection failed");
    } finally {
      setBusy(null);
    }
  };

  const applyTaskDefault = (nextTask: TaskName) => {
    const defaults = taskDefaults[nextTask] ?? DEFAULT_TASK_DEFAULTS[nextTask];
    setTask(nextTask);
    setMode(defaults.mode);
    setPointMode(defaults.point_mode);
    setMaxNewTokens(defaults.max_new_tokens);
    setCategory(defaultCategory(nextTask));
  };

  const runInference = async () => {
    if (!selectedFile) {
      setError("Select an image first.");
      return;
    }

    setBusy("infer");
    setError(null);
    setStatus("Running inference");
    try {
      const response = await inferImage(server, {
        image: selectedFile,
        requestId: requestIdFromFile(selectedFile),
        task,
        category,
        mode,
        pointMode,
        maxNewTokens,
        returnRaw: true,
      });
      setResult(response);
      setStatus("Inference complete");
      addHistory({
        imageId: response.request_id,
        task,
        status: "completed",
        boxes: response.detections.length,
        points: response.points.length,
      });
    } catch (err) {
      setError(errorMessage(err));
      setStatus("Inference failed");
      addHistory({
        imageId: selectedFile ? requestIdFromFile(selectedFile) : "single-image",
        task,
        status: "failed",
        boxes: 0,
        points: 0,
        message: errorMessage(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const addHistory = (entry: Omit<HistoryEntry, "id" | "createdAt">) => {
    setHistoryItems((items) => [
      {
        id: uniqueId(),
        createdAt: new Date().toLocaleString(),
        ...entry,
      },
      ...items,
    ].slice(0, 200));
  };

  const patchBatchItem = (id: string, patch: Partial<BatchItem>) => {
    setBatchItems((items) =>
      items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const rebuildBatch = (entries: ManifestEntry[], files: File[]) => {
    const hydrated = hydrateBatchItems(entries, files);
    setBatchItems(hydrated);
    setBatchStatus(`${hydrated.length} queued, ${hydrated.filter((item) => !item.file).length} missing images`);
  };

  const handleManifestFile = async (file: File | undefined) => {
    if (!file) return;
    if (batchBusy) {
      setBatchStatus("Stop batch before loading a new manifest");
      if (manifestInputRef.current) manifestInputRef.current.value = "";
      return;
    }
    try {
      const entries = parseManifestJsonl(await file.text());
      setManifestEntries(entries);
      setManifestProvided(true);
      rebuildBatch(entries, batchImages);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
      setBatchStatus("Manifest parse failed");
    } finally {
      if (manifestInputRef.current) manifestInputRef.current.value = "";
    }
  };

  const handleImageFiles = (fileList: FileList | null) => {
    if (batchBusy) {
      setBatchStatus("Stop batch before loading new images");
      if (imageSetInputRef.current) imageSetInputRef.current.value = "";
      return;
    }
    const files = [...(fileList ?? [])].filter(isImageFile);
    setBatchImages(files);
    const shouldUseManifest = manifestProvided && manifestEntries.length > 0;
    const entries = shouldUseManifest ? manifestEntries : entriesFromFiles(files);
    if (!shouldUseManifest) setManifestEntries(entries);
    rebuildBatch(entries, files);
    setError(null);
    if (imageSetInputRef.current) imageSetInputRef.current.value = "";
  };

  const runBatch = async () => {
    if (batchBusy) return;

    const runnable = batchItems.filter((item) => item.file && item.status !== "completed" && item.status !== "skipped");
    if (!runnable.length) {
      setBatchStatus("No pending image");
      return;
    }

    batchAbortRef.current = false;
    setBatchBusy(true);
    setError(null);
    setBatchStatus("Batch running");

    const resultByHash = new Map<string, InferenceResponse>();
    for (const item of batchItems) {
      if (item.sourceHash && item.result) resultByHash.set(item.sourceHash, item.result);
    }

    for (const item of runnable) {
      if (batchAbortRef.current) break;
      if (!item.file) continue;

      patchBatchItem(item.id, { status: "running", error: undefined });
      try {
        const sourceHash = await sha256File(item.file);
        const cached = resultByHash.get(sourceHash);
        if (cached) {
          patchBatchItem(item.id, {
            status: "skipped",
            attempts: 0,
            sourceHash,
            inferenceHash: sourceHash,
            result: { ...cached, request_id: item.entry.image_id },
            error: undefined,
          });
          addHistory({
            imageId: item.entry.image_id,
            task,
            status: "skipped",
            boxes: cached.detections.length,
            points: cached.points.length,
            message: "duplicate source hash",
          });
          continue;
        }

        const response = await inferWithRetries(item, sourceHash);
        const inferenceHash = response.image.inference_image_sha256 || sourceHash;
        resultByHash.set(sourceHash, response);
        patchBatchItem(item.id, {
          status: "completed",
          sourceHash,
          inferenceHash,
          result: response,
          error: undefined,
        });
        addHistory({
          imageId: item.entry.image_id,
          task,
          status: "completed",
          boxes: response.detections.length,
          points: response.points.length,
        });
      } catch (err) {
        if (batchAbortRef.current) {
          patchBatchItem(item.id, {
            status: "pending",
            error: undefined,
          });
          break;
        }

        const message = errorMessage(err);
        patchBatchItem(item.id, {
          status: "failed",
          error: message,
        });
        addHistory({
          imageId: item.entry.image_id,
          task,
          status: "failed",
          boxes: 0,
          points: 0,
          message,
        });
      }
    }

    setBatchBusy(false);
    setBatchStatus(batchAbortRef.current ? "Batch stopped" : "Batch complete");
  };

  const inferWithRetries = async (item: BatchItem, sourceHash: string) => {
    if (!item.file) throw new Error("image file missing");

    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (batchAbortRef.current) throw new Error("batch stopped");
      patchBatchItem(item.id, { attempts: attempt, sourceHash });
      try {
        return await inferImage(server, {
          image: item.file,
          requestId: item.entry.image_id,
          task,
          category,
          mode,
          pointMode,
          maxNewTokens,
          returnRaw: true,
        });
      } catch (err) {
        lastError = err;
        const retryable = err instanceof LocateApiError ? err.retryable : true;
        if (!retryable || attempt === 3) break;
        await sleep(RETRY_DELAYS_MS[attempt - 1]);
      }
    }

    throw lastError instanceof Error ? lastError : new Error("batch inference failed");
  };

  const stopBatch = () => {
    batchAbortRef.current = true;
    setBatchStatus("Stopping");
  };

  const exportPredictions = () => {
    downloadBlob("predictions.jsonl", `${buildPredictionsJsonl(batchItems)}\n`, "application/x-ndjson");
  };

  const exportCategories = () => {
    const records = buildCategoryRecords(category, batchItems);
    downloadBlob("categories.yaml", buildCategoriesYaml(records), "text/yaml");
  };

  const exportXAny = async () => {
    try {
      setBatchStatus("Exporting");
      const blob = await buildXAnyZip(batchItems, category, task, modelName);
      downloadBlob("locate-anything-labels.zip", blob, "application/zip");
      setBatchStatus("Export complete");
    } catch (err) {
      setError(errorMessage(err));
      setBatchStatus("Export failed");
    }
  };

  const handleManualLabelFiles = async (fileList: FileList | null) => {
    const files = [...(fileList ?? [])];
    if (!files.length) return;
    try {
      const snapshot = await readReviewSnapshot(files);
      if (snapshot) {
        setManualLabels(snapshot.manualLabels);
        setReviewDecisions(snapshot.decisions);
        setReviewHistory(snapshot.decisionHistory ?? []);
        setCategoryMappings(snapshot.categoryMappings ?? []);
        setQualityPolicy(snapshot.qualityPolicy);
        setIouThreshold(snapshot.iouThreshold);
        setImportSummary({
          files: 1,
          labels: snapshot.manualLabels.length,
          shapes: snapshot.manualLabels.reduce((sum, file) => sum + file.shapes.length, 0),
          issues: [],
        });
        setError(null);
        setStatus("Project loaded");
        setPage("review");
        return;
      }
      const entries = manifestEntries.length ? manifestEntries : batchItems.map((item) => item.entry);
      const imported = await importManualLabelFiles(files, entries);
      setManualLabels((current) => mergeManualLabels(current, imported.labels));
      setImportSummary(imported.summary);
      setError(null);
      setStatus("Labels imported");
      setPage("review");
    } catch (err) {
      setError(errorMessage(err));
      setStatus("Label import failed");
    } finally {
      if (manualLabelInputRef.current) manualLabelInputRef.current.value = "";
    }
  };

  const setReviewDecision = (match: EvalMatch, type: ReviewDecisionType) => {
    applyReviewDecisions([match], type);
  };

  const setReviewDecisionsForMatches = (matches: EvalMatch[], type: ReviewDecisionType) => {
    if (!matches.length) return;
    applyReviewDecisions(matches, type);
  };

  const applyReviewDecisions = (matches: EvalMatch[], type: ReviewDecisionType) => {
    const nextDecisions = matches.map((match) => buildDecision(match, type));
    const nextMatchIds = new Set(nextDecisions.map((decision) => decision.matchId));
    const replaced = reviewDecisions.filter((item) => nextMatchIds.has(item.matchId));
    setReviewDecisions([
      ...nextDecisions,
      ...reviewDecisions.filter((item) => !nextMatchIds.has(item.matchId)),
    ]);
    setReviewHistory((history) => [
      {
        id: uniqueId(),
        createdAt: new Date().toISOString(),
        action: `${decisionLabel(type)} ${nextDecisions.length}`,
        type,
        matchIds: [...nextMatchIds],
        applied: nextDecisions,
        replaced,
      },
      ...history,
    ].slice(0, 200));
    setStatus(`${nextDecisions.length} review decisions applied`);
  };

  const undoLastReviewDecision = () => {
    const last = reviewHistory[0];
    if (!last) return;
    const appliedIds = new Set(last.applied.map((decision) => decision.matchId));
    setReviewDecisions((items) => [
      ...last.replaced,
      ...items.filter((item) => !appliedIds.has(item.matchId)),
    ]);
    setReviewHistory((items) => items.slice(1));
    setStatus(`Undo ${last.action}`);
  };

  const patchManualShapeFlags = (shapeId: string, patch: { ignored?: boolean; difficult?: boolean; crowd?: boolean }) => {
    setManualLabels((files) =>
      files.map((file) => ({
        ...file,
        shapes: file.shapes.map((shape) => (
          shape.id === shapeId ? { ...shape, ...patch } : shape
        )),
      })),
    );
    setStatus("Manual label flags updated");
  };

  const clearManualLabels = () => {
    setManualLabels([]);
    setReviewDecisions([]);
    setReviewHistory([]);
    setCategoryMappings([]);
    setQualityPolicy({ autoAcceptIou: 0.75, minBoxArea: 0 });
    setImportSummary(null);
    setSelectedReviewMatchId(null);
    void clearStoredReviewState();
    setStatus("Review cleared");
  };

  const exportReviewReport = () => {
    downloadBlob("locate-anything-eval-report.json", JSON.stringify(reviewReport, null, 2), "application/json");
  };

  const exportReviewMatches = () => {
    downloadBlob("matches.jsonl", serializeJsonl(buildMatchRows(evaluation.matches)), "application/x-ndjson");
  };

  const exportCategorySummary = () => {
    downloadBlob("category_summary.json", JSON.stringify(buildCategorySummary(evaluation.matches), null, 2), "application/json");
  };

  const exportFinalLabels = async () => {
    const finalLabels = buildFinalLabelFiles(manualLabels, evaluation.matches);
    const blob = await buildDatasetExportZip(finalLabels, categoryMappings);
    downloadBlob("locate-anything-final-labels.zip", blob, "application/zip");
  };

  const saveReviewProject = async () => {
    const snapshot = createReviewSnapshot(iouThreshold, manualLabels, reviewDecisions, evaluation, categoryMappings, reviewHistory, qualityPolicy);
    try {
      if ("showDirectoryPicker" in window) {
        const handle = await (window as WindowWithDirectoryPicker).showDirectoryPicker({ mode: "readwrite" });
        await writeReviewProject(handle, snapshot, {
          batchItems,
          categoryMappings,
          finalLabels: buildFinalLabelFiles(manualLabels, evaluation.matches),
        });
        setStatus("Project saved");
        return;
      }
      const blob = await buildReviewProjectZip(snapshot, {
        batchItems,
        categoryMappings,
        finalLabels: buildFinalLabelFiles(manualLabels, evaluation.matches),
      });
      downloadBlob("locate-anything-review-project.zip", blob, "application/zip");
      setStatus("Project archive downloaded");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(errorMessage(err));
      setStatus("Project save failed");
    }
  };

  const previewBatchItem = (item: BatchItem) => {
    setSelectedQueueItemId(item.id);
    if (!item.file) {
      setError(`No local image selected for ${item.entry.image_id}`);
      return;
    }
    setError(null);
    pendingPreviewResultRef.current = item.result ?? null;
    setSelectedFile(item.file);
    setResult(item.result ?? null);
    setPage("infer");
    setStatus(`Previewing ${item.entry.image_id}`);
  };

  const totalMarks = (result?.detections.length ?? 0) + (result?.points.length ?? 0);
  const batchCounts = useMemo(() => countBatch(batchItems), [batchItems]);
  const completedBatchItems = batchItems.filter((item) => item.result);
  const modelName = capabilities?.model.name || health?.model_name || "LocateAnything-3B";
  const visibleQueueItems = useMemo(
    () => filterQueueItems(batchItems, queueView),
    [batchItems, queueView],
  );
  const selectedVisibleQueueItem = useMemo(
    () => visibleQueueItems.find((item) => item.id === selectedQueueItemId) ?? visibleQueueItems[0] ?? null,
    [selectedQueueItemId, visibleQueueItems],
  );
  const selectedVisibleQueueItemId = selectedVisibleQueueItem?.id ?? null;
  const evaluation = useMemo(
    () => computeEvaluation(manualLabels, batchItems, iouThreshold, reviewDecisions, { categoryMappings, qualityPolicy }),
    [batchItems, categoryMappings, iouThreshold, manualLabels, qualityPolicy, reviewDecisions],
  );
  const reviewReport = useMemo(
    () => buildReviewReport(evaluation, reviewDecisions),
    [evaluation, reviewDecisions],
  );

  useEffect(() => {
    setCategoryMappings((current) => collectCategoryMappings(manualLabels, batchItems, current));
  }, [batchItems, manualLabels]);

  useEffect(() => {
    if (!visibleQueueItems.length) return;
    if (!selectedQueueItemId || !visibleQueueItems.some((item) => item.id === selectedQueueItemId)) {
      setSelectedQueueItemId(visibleQueueItems[0].id);
    }
  }, [selectedQueueItemId, visibleQueueItems]);

  return (
    <main className="app-shell">
      <aside className="side-nav">
        <div className="brand-mark">LA</div>
        <nav className="nav-stack" aria-label="Main">
          <Button
            className={`nav-item ${page === "infer" ? "active" : ""}`}
            variant="ghost"
            shape="square"
            size="sm"
            aria-label="Inference"
            aria-current={page === "infer" ? "page" : undefined}
            onClick={() => setPage("infer")}
          >
            <FileImage size={18} />
          </Button>
          <Button
            className={`nav-item ${page === "queue" ? "active" : ""}`}
            variant="ghost"
            shape="square"
            size="sm"
            aria-label="Queue"
            aria-current={page === "queue" ? "page" : undefined}
            onClick={() => setPage("queue")}
          >
            <ListChecks size={18} />
          </Button>
          <Button
            className={`nav-item ${page === "review" ? "active" : ""}`}
            variant="ghost"
            shape="square"
            size="sm"
            aria-label="Review"
            aria-current={page === "review" ? "page" : undefined}
            onClick={() => setPage("review")}
          >
            <ClipboardCheck size={18} />
          </Button>
        </nav>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="title-block">
            <span className="eyebrow">LocateAnything</span>
            <h1>Auto-label client</h1>
          </div>
          <Tabs
            size="sm"
            value={page}
            onValueChange={(value) => setPage(value as PageKey)}
            tabs={[
              { value: "infer", label: "Inference" },
              { value: "queue", label: "Queue" },
              { value: "review", label: "Review" },
            ]}
          />
          <div className="server-strip">
            <Input
              aria-label="GPU API server"
              className="server-input"
              size="sm"
              value={server}
              onChange={(event) => setServer(event.currentTarget.value)}
            />
            <Button
              size="sm"
              variant="primary"
              icon={<Server size={14} />}
              loading={busy === "connect"}
              onClick={connect}
            >
              Connect
            </Button>
            <Button
              size="sm"
              variant="secondary"
              shape="square"
              aria-label="Refresh"
              title="Refresh service"
              onClick={connect}
            >
              <RefreshCw size={14} />
            </Button>
          </div>
        </header>

        <section className="status-bar" aria-live="polite">
          <StatusPill ok={health?.status === "ok"} text={status} />
          <span>
            model: {capabilities?.model.name || health?.model_name || "unknown"}
            {health ? ` / ${health.model_loaded ? "loaded" : "not loaded"}` : ""}
          </span>
          <span>device: {health?.device || "unknown"}</span>
          <span>queue: {health?.queue_depth ?? "n/a"}</span>
          {error ? (
            <span className="error-text">
              <AlertCircle size={14} />
              {error}
            </span>
          ) : null}
        </section>

        <input
          ref={manifestInputRef}
          className="hidden-file"
          type="file"
          accept=".jsonl,.ndjson,.txt,application/json"
          onChange={(event) => void handleManifestFile(event.currentTarget.files?.[0])}
        />
        <input
          ref={imageSetInputRef}
          className="hidden-file"
          type="file"
          accept="image/*"
          multiple
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(event) => handleImageFiles(event.currentTarget.files)}
        />
        <input
          ref={manualLabelInputRef}
          className="hidden-file"
          type="file"
          accept=".json,.jsonl,.ndjson,.xml,.txt,.yaml,.yml,.zip,application/json,application/zip,text/xml,text/plain,text/yaml"
          multiple
          onChange={(event) => void handleManualLabelFiles(event.currentTarget.files)}
        />

        {page === "infer" ? (
        <div className="tool-grid">
          <section className="visual-pane">
            <div className="image-toolbar">
              <input
                ref={fileInputRef}
                className="hidden-file"
                type="file"
                accept="image/*"
                onChange={(event) => setSelectedFile(event.currentTarget.files?.[0] ?? null)}
              />
              <Button
                size="sm"
                variant="secondary"
                icon={<ImageUp size={14} />}
                onClick={() => fileInputRef.current?.click()}
              >
                Select image
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={<Play size={14} />}
                loading={busy === "infer"}
                disabled={!selectedFile}
                onClick={runInference}
              >
                Run
              </Button>
              <span className="file-name">{selectedFile?.name || "No image selected"}</span>
            </div>

            <div className="canvas-frame">
              {imageUrl ? (
                <div className="image-stage">
                  <img
                    src={imageUrl}
                    alt=""
                    onLoad={(event) =>
                      setLocalImageSize({
                        width: event.currentTarget.naturalWidth,
                        height: event.currentTarget.naturalHeight,
                      })
                    }
                  />
                  {result && overlaySize.width > 0 && overlaySize.height > 0 ? (
                    <svg
                      className="overlay"
                      viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
                      preserveAspectRatio="none"
                    >
                      {result.detections.map((item, index) => {
                        const [x1, y1, x2, y2] = item.bbox_xyxy;
                        return (
                          <g key={`${item.label}-${index}`}>
                            <rect
                              x={x1}
                              y={y1}
                              width={Math.max(0, x2 - x1)}
                              height={Math.max(0, y2 - y1)}
                            />
                            <text x={x1 + 6} y={Math.max(16, y1 + 18)}>
                              {item.label}
                            </text>
                          </g>
                        );
                      })}
                      {result.points.map((item, index) => {
                        const [x, y] = pointToPixel(item, overlaySize.width, overlaySize.height);
                        return (
                          <g key={`${item.label}-point-${index}`} className="point-mark">
                            <circle cx={x} cy={y} r="8" />
                            <text x={x + 12} y={y - 10}>
                              {item.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  ) : null}
                </div>
              ) : (
                <div className="empty-canvas">
                  <FileImage size={32} />
                </div>
              )}
            </div>
          </section>

          <aside className="control-pane">
            <section className="panel">
              <div className="panel-heading">
                <h2>Task</h2>
              </div>

              <Tabs
                size="sm"
                value={task}
                onValueChange={(value) => applyTaskDefault(value as TaskName)}
                tabs={TASKS.map((item) => ({ value: item, label: item }))}
              />

              <Input
                label="Category / phrase"
                size="sm"
                value={category}
                placeholder={task === "OCR" ? "" : "person, car"}
                onChange={(event) => setCategory(event.currentTarget.value)}
              />

              <Select
                label="Mode"
                size="sm"
                value={mode}
                onValueChange={(value) => setMode(value as DecodingMode)}
                items={Object.fromEntries((capabilities?.decoding_modes ?? MODES).map((item) => [item, item]))}
              />

              <Input
                label="Max tokens"
                size="sm"
                type="number"
                min={tokenLimit.min}
                max={tokenLimit.max}
                step={tokenLimit.step}
                value={maxNewTokens}
                onChange={(event) => setMaxNewTokens(Number(event.currentTarget.value))}
              />

              <Checkbox
                label="Point output"
                checked={pointMode}
                disabled={task === "Pointing"}
                onCheckedChange={(checked) => setPointMode(Boolean(checked))}
              />

              <div className="default-row">
                <span>default</span>
                <code>{activeDefault.mode}</code>
                <code>{activeDefault.max_new_tokens}</code>
                <code>{activeDefault.output}</code>
              </div>
            </section>

            <section className="panel metrics-panel">
              <div className="metric">
                <BoxSelect size={16} />
                <span>boxes</span>
                <strong>{result?.detections.length ?? 0}</strong>
              </div>
              <div className="metric">
                <Crosshair size={16} />
                <span>points</span>
                <strong>{result?.points.length ?? 0}</strong>
              </div>
              <div className="metric">
                <Activity size={16} />
                <span>time</span>
                <strong>{formatMs(result?.timing.total_ms)}</strong>
              </div>
            </section>

            <section ref={resultPanelRef} className="panel result-panel">
              <div className="panel-heading">
                <h2>Result</h2>
                <span>{totalMarks} marks</span>
              </div>

              <div className="result-list">
                {result?.detections.map((item, index) => (
                  <div className="result-row" key={`${item.label}-${index}`}>
                    <span className="type-icon box" />
                    <span>{item.label}</span>
                    <code>{item.bbox_xyxy.map((value) => value.toFixed(1)).join(", ")}</code>
                  </div>
                ))}
                {result?.points.map((item, index) => (
                  <div className="result-row" key={`${item.label}-point-row-${index}`}>
                    <span className="type-icon point" />
                    <span>{item.label}</span>
                    <code>{pointToPixel(item, overlaySize.width, overlaySize.height).map((value) => value.toFixed(1)).join(", ")}</code>
                  </div>
                ))}
                {!result ? <div className="empty-result">No result</div> : null}
              </div>
            </section>

            <section className="panel raw-panel">
              <div className="panel-heading">
                <h2>Raw</h2>
                <span>{shortHash(result?.image.inference_image_sha256)}</span>
              </div>
              <pre>{result?.raw || ""}</pre>
            </section>

            <section ref={batchPanelRef} className="panel batch-panel">
              <div className="panel-heading">
                <h2>Batch</h2>
                <span>{batchStatus}</span>
              </div>

              <div className="batch-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Upload size={14} />}
                  disabled={batchBusy}
                  onClick={() => manifestInputRef.current?.click()}
                >
                  Manifest
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<FolderOpen size={14} />}
                  disabled={batchBusy}
                  onClick={() => imageSetInputRef.current?.click()}
                >
                  Images
                </Button>
                {batchBusy ? (
                  <Button size="sm" variant="secondary-destructive" icon={<Square size={14} />} onClick={stopBatch}>
                    Stop
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Play size={14} />}
                    disabled={!batchItems.some((item) => item.file && item.status !== "completed" && item.status !== "skipped")}
                    onClick={() => void runBatch()}
                  >
                    Run batch
                  </Button>
                )}
              </div>

              <div className="batch-summary">
                <div>
                  <span>pending</span>
                  <strong>{batchCounts.pending}</strong>
                </div>
                <div>
                  <span>running</span>
                  <strong>{batchCounts.running}</strong>
                </div>
                <div>
                  <span>done</span>
                  <strong>{batchCounts.completed + batchCounts.skipped}</strong>
                </div>
                <div>
                  <span>failed</span>
                  <strong>{batchCounts.failed}</strong>
                </div>
              </div>

              <div className="queue-list">
                {batchItems.slice(0, 12).map((item) => (
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`queue-row ${selectedQueueItemId === item.id ? "selected" : ""}`}
                    key={item.id}
                    onClick={() => previewBatchItem(item)}
                  >
                    <span className={`queue-dot ${item.status}`} />
                    <span>{item.entry.image_id}</span>
                    <code>{item.status}</code>
                  </Button>
                ))}
                {!batchItems.length ? <div className="empty-result">No batch loaded</div> : null}
              </div>

              <div className="batch-actions export-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Download size={14} />}
                  disabled={!completedBatchItems.length}
                  onClick={exportPredictions}
                >
                  JSONL
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Download size={14} />}
                  disabled={!completedBatchItems.length}
                  onClick={exportCategories}
                >
                  Categories
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Download size={14} />}
                  loading={batchStatus === "Exporting"}
                  disabled={!completedBatchItems.length}
                  onClick={() => void exportXAny()}
                >
                  X-Any ZIP
                </Button>
              </div>
            </section>
          </aside>
        </div>
        ) : page === "queue" ? (
          <QueuePage
            batchItems={visibleQueueItems}
            allBatchItems={batchItems}
            batchCounts={batchCounts}
            queueView={queueView}
            setQueueView={setQueueView}
            selectedItem={selectedVisibleQueueItem}
            selectedItemId={selectedVisibleQueueItemId}
            onSelectItem={setSelectedQueueItemId}
            onPreviewItem={previewBatchItem}
            historyItems={historyItems}
            batchStatus={batchStatus}
            batchBusy={batchBusy}
            completedCount={completedBatchItems.length}
            onLoadManifest={() => manifestInputRef.current?.click()}
            onLoadImages={() => imageSetInputRef.current?.click()}
            onRun={() => void runBatch()}
            onStop={stopBatch}
            onExportPredictions={exportPredictions}
            onExportCategories={exportCategories}
            onExportXAny={() => void exportXAny()}
          />
        ) : (
          <ReviewPage
            batchItems={batchItems}
            manualLabels={manualLabels}
            matches={evaluation.matches}
            totals={evaluation.totals}
            thresholdSummary={evaluation.thresholdSummary}
            confusionMatrix={reviewReport.confusion_matrix}
            categorySummary={reviewReport.category_summary}
            statusSummary={reviewReport.status_summary}
            iouBuckets={reviewReport.iou_buckets}
            iouThreshold={iouThreshold}
            setIouThreshold={setIouThreshold}
            categoryMappings={categoryMappings}
            reviewHistory={reviewHistory}
            qualityPolicy={qualityPolicy}
            importSummary={importSummary}
            selectedMatchId={selectedReviewMatchId}
            setSelectedMatchId={setSelectedReviewMatchId}
            onImportLabels={() => manualLabelInputRef.current?.click()}
            onSaveProject={() => void saveReviewProject()}
            onExportReport={exportReviewReport}
            onExportMatches={exportReviewMatches}
            onExportCategorySummary={exportCategorySummary}
            onExportFinal={() => void exportFinalLabels()}
            onClearManual={clearManualLabels}
            onDecision={setReviewDecision}
            onBatchDecision={setReviewDecisionsForMatches}
            onUndoDecision={undoLastReviewDecision}
            onCategoryMappingChange={(sourceLabel, patch) =>
              setCategoryMappings((items) => updateCategoryMapping(items, sourceLabel, patch))}
            onResetCategoryMappings={() => setCategoryMappings(resetCategoryMappings(manualLabels, batchItems))}
            onQualityPolicyChange={(patch) => setQualityPolicy((current) => ({ ...current, ...patch }))}
            onPatchManualShapeFlags={patchManualShapeFlags}
          />
        )}
      </section>
    </main>
  );
}

function QueuePage({
  batchItems,
  allBatchItems,
  batchCounts,
  queueView,
  setQueueView,
  selectedItem,
  selectedItemId,
  onSelectItem,
  onPreviewItem,
  historyItems,
  batchStatus,
  batchBusy,
  completedCount,
  onLoadManifest,
  onLoadImages,
  onRun,
  onStop,
  onExportPredictions,
  onExportCategories,
  onExportXAny,
}: {
  batchItems: BatchItem[];
  allBatchItems: BatchItem[];
  batchCounts: ReturnType<typeof countBatch>;
  queueView: QueueView;
  setQueueView: (view: QueueView) => void;
  selectedItem: BatchItem | null;
  selectedItemId: string | null;
  onSelectItem: (id: string) => void;
  onPreviewItem: (item: BatchItem) => void;
  historyItems: HistoryEntry[];
  batchStatus: string;
  batchBusy: boolean;
  completedCount: number;
  onLoadManifest: () => void;
  onLoadImages: () => void;
  onRun: () => void;
  onStop: () => void;
  onExportPredictions: () => void;
  onExportCategories: () => void;
  onExportXAny: () => void;
}) {
  const canRun = allBatchItems.some((item) => item.file && item.status !== "completed" && item.status !== "skipped");
  const queueTabs = [
    { value: "all", label: `All ${allBatchItems.length}` },
    { value: "processing", label: `Processing ${batchCounts.running}` },
    { value: "pending", label: `Unfinished ${batchCounts.pending + batchCounts.running}` },
    { value: "completed", label: `Completed ${batchCounts.completed + batchCounts.skipped}` },
    { value: "failed", label: `Errors ${batchCounts.failed}` },
  ];

  return (
    <section className="queue-page">
      <div className="queue-hero">
        <div>
          <span className="eyebrow">Batch queue</span>
          <h2>{batchStatus}</h2>
        </div>
        <div className="batch-actions">
          <Button size="sm" variant="secondary" icon={<Upload size={14} />} disabled={batchBusy} onClick={onLoadManifest}>
            Manifest
          </Button>
          <Button size="sm" variant="secondary" icon={<FolderOpen size={14} />} disabled={batchBusy} onClick={onLoadImages}>
            Images
          </Button>
          {batchBusy ? (
            <Button size="sm" variant="secondary-destructive" icon={<Square size={14} />} onClick={onStop}>
              Stop
            </Button>
          ) : (
            <Button size="sm" variant="primary" icon={<Play size={14} />} disabled={!canRun} onClick={onRun}>
              Run batch
            </Button>
          )}
        </div>
      </div>

      <div className="queue-metrics">
        <div>
          <span>pending</span>
          <strong>{batchCounts.pending}</strong>
        </div>
        <div>
          <span>processing</span>
          <strong>{batchCounts.running}</strong>
        </div>
        <div>
          <span>completed</span>
          <strong>{batchCounts.completed + batchCounts.skipped}</strong>
        </div>
        <div>
          <span>errors</span>
          <strong>{batchCounts.failed}</strong>
        </div>
      </div>

      <section className="queue-section">
        <div className="queue-section-head">
          <Tabs
            size="sm"
            value={queueView}
            onValueChange={(value) => setQueueView(value as QueueView)}
            tabs={queueTabs}
          />
          <div className="batch-actions">
            <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!completedCount} onClick={onExportPredictions}>
              JSONL
            </Button>
            <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!completedCount} onClick={onExportCategories}>
              Categories
            </Button>
            <Button size="sm" variant="secondary" icon={<Download size={14} />} disabled={!completedCount} onClick={onExportXAny}>
              X-Any ZIP
            </Button>
          </div>
        </div>

        <div className="queue-detail-grid">
          <div className="table-wrap">
            <Table>
              <Table.Header variant="compact" sticky>
                <Table.Row>
                  <Table.Head>Status</Table.Head>
                  <Table.Head>Image ID</Table.Head>
                  <Table.Head>Path</Table.Head>
                  <Table.Head>Attempts</Table.Head>
                  <Table.Head>Boxes</Table.Head>
                  <Table.Head>Points</Table.Head>
                  <Table.Head>Preview</Table.Head>
                  <Table.Head>Error</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {batchItems.map((item) => (
                  <Table.Row
                    key={item.id}
                    className="queue-table-row"
                    variant={selectedItemId === item.id ? "selected" : "default"}
                    tabIndex={0}
                    onClick={() => onSelectItem(item.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectItem(item.id);
                      }
                    }}
                  >
                    <Table.Cell>
                      <span className={`status-chip ${item.status}`}>{item.status}</span>
                    </Table.Cell>
                    <Table.Cell>{item.entry.image_id}</Table.Cell>
                    <Table.Cell className="truncate-cell">{item.entry.path}</Table.Cell>
                    <Table.Cell>{item.attempts}</Table.Cell>
                    <Table.Cell>{item.result?.detections.length ?? 0}</Table.Cell>
                    <Table.Cell>{item.result?.points.length ?? 0}</Table.Cell>
                    <Table.Cell>
                      <Button
                        size="xs"
                        variant="secondary"
                        icon={<FileImage size={12} />}
                        disabled={!item.file}
                        onClick={(event) => {
                          event.stopPropagation();
                          onPreviewItem(item);
                        }}
                      >
                        Open
                      </Button>
                    </Table.Cell>
                    <Table.Cell className="truncate-cell">{item.error || ""}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
            {!batchItems.length ? <div className="empty-result">No queue items</div> : null}
          </div>
          <QueuePreview item={selectedItem} />
        </div>
      </section>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>History</h2>
        </div>
        <div className="table-wrap history-table">
          <Table>
            <Table.Header variant="compact" sticky>
              <Table.Row>
                <Table.Head>Time</Table.Head>
                <Table.Head>Status</Table.Head>
                <Table.Head>Image ID</Table.Head>
                <Table.Head>Task</Table.Head>
                <Table.Head>Boxes</Table.Head>
                <Table.Head>Points</Table.Head>
                <Table.Head>Message</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {historyItems.map((item) => (
                <Table.Row key={item.id}>
                  <Table.Cell>{item.createdAt}</Table.Cell>
                  <Table.Cell>
                    <span className={`status-chip ${item.status}`}>{item.status}</span>
                  </Table.Cell>
                  <Table.Cell>{item.imageId}</Table.Cell>
                  <Table.Cell>{item.task}</Table.Cell>
                  <Table.Cell>{item.boxes}</Table.Cell>
                  <Table.Cell>{item.points}</Table.Cell>
                  <Table.Cell className="truncate-cell">{item.message || ""}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          {!historyItems.length ? <div className="empty-result">No history</div> : null}
        </div>
      </section>
    </section>
  );
}

function QueuePreview({ item }: { item: BatchItem | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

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

  const overlaySize = item?.result?.image.source_width && item.result.image.source_height
    ? { width: item.result.image.source_width, height: item.result.image.source_height }
    : item?.result?.image.width && item.result.image.height
      ? { width: item.result.image.width, height: item.result.image.height }
    : size;

  return (
    <aside className="queue-preview">
      <div className="panel-heading">
        <h2>Preview</h2>
        <span>{item?.entry.image_id || "none"}</span>
      </div>
      {url ? (
        <div className="queue-preview-stage">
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
            {item?.result && overlaySize.width > 0 && overlaySize.height > 0 ? (
              <svg
                className="overlay"
                viewBox={`0 0 ${overlaySize.width} ${overlaySize.height}`}
                preserveAspectRatio="none"
              >
                {item.result.detections.map((det, index) => {
                  const [x1, y1, x2, y2] = det.bbox_xyxy;
                  return (
                    <g key={`${det.label}-${index}`}>
                      <rect x={x1} y={y1} width={Math.max(0, x2 - x1)} height={Math.max(0, y2 - y1)} />
                      <text x={x1 + 6} y={Math.max(16, y1 + 18)}>
                        {det.label}
                      </text>
                    </g>
                  );
                })}
                {item.result.points.map((point, index) => {
                  const [x, y] = pointToPixel(point, overlaySize.width, overlaySize.height);
                  return (
                    <g key={`${point.label}-point-${index}`} className="point-mark">
                      <circle cx={x} cy={y} r="8" />
                      <text x={x + 12} y={y - 10}>
                        {point.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="empty-result">No local image</div>
      )}
    </aside>
  );
}

function StatusPill({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span className={`status-pill ${ok ? "ok" : ""}`}>
      {ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
      {text}
    </span>
  );
}

function errorMessage(error: unknown) {
  if (error instanceof LocateApiError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unknown error";
}

function decisionLabel(type: ReviewDecisionType) {
  if (type === "keep_manual") return "keep manual";
  if (type === "accept_model") return "accept model";
  if (type === "reject_model") return "reject model";
  return "replace manual";
}

function pointToPixel(
  point: { point_xy?: [number, number]; point_norm_1000: [number, number] },
  width: number,
  height: number,
) {
  if (point.point_xy) return point.point_xy;
  return [(point.point_norm_1000[0] / 1000) * width, (point.point_norm_1000[1] / 1000) * height];
}

function countBatch(items: BatchItem[]) {
  return items.reduce(
    (counts, item) => {
      counts[item.status] += 1;
      return counts;
    },
    {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      skipped: 0,
    } satisfies Record<BatchItem["status"], number>,
  );
}

function filterQueueItems(items: BatchItem[], view: QueueView) {
  if (view === "all") return items;
  if (view === "processing") return items.filter((item) => item.status === "running");
  if (view === "completed") return items.filter((item) => item.status === "completed" || item.status === "skipped");
  if (view === "failed") return items.filter((item) => item.status === "failed");
  return items.filter((item) => item.status === "pending" || item.status === "running");
}

function uniqueId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function isImageFile(file: File) {
  if (file.type.startsWith("image/")) return true;
  const lower = file.name.toLowerCase();
  return [...IMAGE_EXTENSIONS].some((ext) => lower.endsWith(ext));
}

function mergeManualLabels(current: EvalLabelFile[], incoming: EvalLabelFile[]) {
  const merged = new Map(current.map((file) => [file.imageId, { ...file, shapes: [...file.shapes] }]));
  for (const file of incoming) {
    merged.set(file.imageId, { ...file, shapes: [...file.shapes] });
  }
  return [...merged.values()].sort((a, b) => a.imageId.localeCompare(b.imageId));
}

async function readReviewSnapshot(files: File[]): Promise<ReviewProjectSnapshot | null> {
  if (files.length !== 1) return null;
  const lower = files[0].name.toLowerCase();
  let text = "";
  if (lower.endsWith(".zip")) {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(files[0]);
    const projectFile = zip.file("project.json");
    if (!projectFile) return null;
    text = await projectFile.async("text");
  } else if (lower.endsWith(".json")) {
    text = await files[0].text();
  } else {
    return null;
  }
  const parsed = JSON.parse(text) as Partial<ReviewProjectSnapshot>;
  if (parsed.version !== "locate-anything-review-v0.1") return null;
  return {
    version: "locate-anything-review-v0.1",
    savedAt: parsed.savedAt || new Date().toISOString(),
    iouThreshold: typeof parsed.iouThreshold === "number" ? parsed.iouThreshold : 0.5,
    qualityPolicy: normalizeReviewQualityPolicy(parsed.qualityPolicy),
    manualLabels: Array.isArray(parsed.manualLabels) ? parsed.manualLabels : [],
    decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
    decisionHistory: Array.isArray(parsed.decisionHistory) ? parsed.decisionHistory : [],
    categoryMappings: Array.isArray(parsed.categoryMappings) ? parsed.categoryMappings : [],
    evaluation: parsed.evaluation ?? computeEvaluation([], [], 0.5, []),
  };
}

function normalizeReviewQualityPolicy(value: unknown): ReviewQualityPolicy {
  const parsed = value && typeof value === "object" ? value as Partial<ReviewQualityPolicy> : {};
  return {
    autoAcceptIou: typeof parsed.autoAcceptIou === "number" && Number.isFinite(parsed.autoAcceptIou)
      ? Math.max(0.05, Math.min(0.99, parsed.autoAcceptIou))
      : 0.75,
    minBoxArea: typeof parsed.minBoxArea === "number" && Number.isFinite(parsed.minBoxArea)
      ? Math.max(0, parsed.minBoxArea)
      : 0,
  };
}

type ReviewProjectExportContext = {
  batchItems: BatchItem[];
  categoryMappings: CategoryMappingEntry[];
  finalLabels: EvalLabelFile[];
};

async function writeReviewProject(
  root: FileSystemDirectoryHandleLike,
  snapshot: ReviewProjectSnapshot,
  context: ReviewProjectExportContext,
) {
  for (const file of buildReviewProjectFiles(snapshot, context)) {
    await writeTextFile(root, file.path, file.content);
  }
}

async function buildReviewProjectZip(snapshot: ReviewProjectSnapshot, context: ReviewProjectExportContext) {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const file of buildReviewProjectFiles(snapshot, context)) {
    zip.file(file.path, file.content);
  }
  return zip.generateAsync({ type: "blob" });
}

function buildReviewProjectFiles(snapshot: ReviewProjectSnapshot, context: ReviewProjectExportContext) {
  const report = buildReviewReport(snapshot.evaluation, snapshot.decisions);
  const records = context.batchItems.map(batchItemToProjectRecord);
  const files = [
    { path: "project.json", content: `${JSON.stringify(snapshot, null, 2)}\n` },
    { path: "manifest.jsonl", content: serializeJsonl(context.batchItems.map((item) => item.entry)) },
    { path: "predictions.jsonl", content: `${buildPredictionsJsonl(context.batchItems)}\n` },
    { path: "failed.jsonl", content: `${buildFailedJsonl(context.batchItems)}\n` },
    { path: "eval/report.json", content: `${JSON.stringify(report, null, 2)}\n` },
    { path: "eval/matches.jsonl", content: serializeJsonl(buildMatchRows(snapshot.evaluation.matches)) },
    { path: "eval/category_summary.json", content: `${JSON.stringify(buildCategorySummary(snapshot.evaluation.matches), null, 2)}\n` },
    { path: "review/decisions.jsonl", content: serializeJsonl(snapshot.decisions) },
    { path: "review/decision_history.json", content: `${JSON.stringify(snapshot.decisionHistory ?? [], null, 2)}\n` },
    { path: "review/category_mapping.json", content: `${JSON.stringify(context.categoryMappings, null, 2)}\n` },
    ...(["pending", "running", "completed", "failed", "skipped"] as BatchItem["status"][]).map((statusValue) => ({
      path: `run_state/${statusValue}.jsonl`,
      content: serializeJsonl(records.filter((record) => record.status === statusValue)),
    })),
  ];

  for (const file of snapshot.manualLabels) {
    files.push({
      path: `manual_labels/xany/${safeFileName(file.imageId)}.json`,
      content: `${JSON.stringify(labelFileToXAny(file), null, 2)}\n`,
    });
  }
  for (const file of context.finalLabels) {
    files.push({
      path: `final_labels/xany/${safeFileName(file.imageId)}.json`,
      content: `${JSON.stringify(labelFileToXAny(file), null, 2)}\n`,
    });
  }
  for (const file of buildDatasetExportFiles(context.finalLabels, context.categoryMappings).files) {
    files.push({ path: file.path, content: file.content });
  }
  return files;
}

function batchItemToProjectRecord(item: BatchItem) {
  return {
    image_id: item.entry.image_id,
    path: item.entry.path,
    status: item.status,
    attempts: item.attempts,
    entry: item.entry,
    source_image_sha256: item.sourceHash || item.entry.source_image_sha256,
    inference_image_sha256: item.inferenceHash || item.result?.image.inference_image_sha256,
    error: item.error ? { message: item.error } : null,
    result: item.result ?? null,
  };
}

async function writeTextFile(root: FileSystemDirectoryHandleLike, path: string, content: string) {
  const parts = path.split("/");
  const fileName = parts.pop();
  if (!fileName) return;
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

function safeFileName(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_") || "image";
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

type WindowWithDirectoryPicker = Window & {
  showDirectoryPicker: (options?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandleLike>;
};

type FileSystemDirectoryHandleLike = {
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<FileSystemDirectoryHandleLike>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FileSystemFileHandleLike>;
};

type FileSystemFileHandleLike = {
  createWritable: () => Promise<FileSystemWritableFileStreamLike>;
};

type FileSystemWritableFileStreamLike = {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
};
