import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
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
  Save,
  Server,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { getCapabilities, getHealth, inferImage, LocateApiError } from "./api";
import { BatchInferenceSettings } from "./BatchInferenceSettings";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useI18n } from "./i18n";
import {
  buildCategoriesYaml,
  buildCategoryRecords,
  buildFailedJsonl,
  buildPredictionsJsonl,
  buildXAnyZip,
  downloadBlob,
  entriesFromFiles,
  findImageFile,
  hydrateBatchItems,
  indexImageFiles,
  parseManifestJsonl,
  sha256File,
  type BatchItem,
  type ManifestEntry,
} from "./batch";
import {
  loadStoredBatchState,
  saveStoredBatchState,
  type HistoryEntry,
} from "./batchStore";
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
  filterActiveReviewDecisions,
  importManualLabelFiles,
  labelFileToXAny,
  serializeJsonl,
  type CategoryMappingEntry,
  type EvalLabelFile,
  type EvalMatch,
  type FinalLabelEdit,
  type FinalLabelEditPatch,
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
import {
  canPickImageDirectory,
  pickImageDirectoryFiles,
  restoreImageDirectoryFiles,
} from "./fileHandles";
import {
  checkProjectSidecar,
  getProjectSidecarSummary,
  listProjectSidecarProjects,
  readProjectSidecarFile,
  readProjectSidecarFileOptional,
  saveProjectSidecarFiles,
  type SidecarHealth,
  type SidecarProjectSummary,
} from "./projectSidecar";
import { validateReviewProject, type ProjectValidationReport } from "./projectValidation";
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
const DEFAULT_FAST_INFERENCE_PIXELS = 900000;
const DEFAULT_FAST_INFERENCE_SIDE = 1280;
const DEFAULT_RETRY_INFERENCE_PIXELS = 2500000;
const DEFAULT_RETRY_INFERENCE_SIDE = 2048;
const MIN_FAST_INFERENCE_PIXELS = 262144;

type PageKey = "infer" | "queue" | "review" | "projects";
type QueueView = "all" | "processing" | "pending" | "completed" | "failed";

type ProjectRecord = {
  image_id: string;
  path: string;
  status?: BatchItem["status"];
  attempts?: number;
  stage?: string;
  entry?: ManifestEntry;
  source_image_sha256?: string;
  inference_image_sha256?: string;
  result?: InferenceResponse | null;
  error?: { message?: string } | string | null;
};

type ManualRerunOptions = {
  maxInferencePixels: number;
  maxInferenceSide: number;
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

const EMPTY_EVALUATION = computeEvaluation([], [], 0.5, []);
const EMPTY_REVIEW_DECISIONS: ReviewDecision[] = [];
const EMPTY_REVIEW_HISTORY: ReviewDecisionHistoryEntry[] = [];
const EMPTY_LABEL_FILES: EvalLabelFile[] = [];
const EMPTY_PROJECT_VALIDATION: ProjectValidationReport = {
  status: "ok",
  errors: 0,
  warnings: 0,
  infos: 0,
  issues: [],
  summary: {
    manifestImages: 0,
    localImages: 0,
    predictions: 0,
    manualLabels: 0,
    finalLabels: 0,
    activeDecisions: 0,
    staleDecisions: 0,
  },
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

const formatInferenceSize = (result?: InferenceResponse | null) => {
  if (!result?.image.inference_width || !result.image.inference_height) return "n/a";
  return `${result.image.inference_width}x${result.image.inference_height}`;
};

const inferenceSummary = (result: InferenceResponse) =>
  `${formatInferenceSize(result)}, total ${formatMs(result.timing.total_ms)}, model ${formatMs(result.timing.model_ms)}`;

const twoStageRetryReason = (result: InferenceResponse) => {
  if (result.detections.length + result.points.length === 0) return "empty result";
  const warning = result.parse_warnings.find((item) =>
    /not detected|no <box>|unsupported|raw output/i.test(item));
  if (!warning) return null;
  return warning.length > 80 ? `${warning.slice(0, 77)}...` : warning;
};

const readNumberSetting = (key: string, fallback: number, min: number, max: number) => {
  const parsed = Number(localStorage.getItem(key));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
};

const shortHash = (value?: string) => {
  if (!value) return "n/a";
  return value.length > 14 ? `${value.slice(0, 10)}...` : value;
};

export function App() {
  const { t } = useI18n();

  // 翻译状态消息的辅助函数
  const translateStatus = useCallback((statusText: string) => {
    const statusMap: Record<string, string> = {
      "Idle": t("status.idle"),
      "Checking service": t("status.checking"),
      "Connected": t("status.connected"),
      "Connection failed": t("status.connectionFailed"),
      "Running inference": t("status.runningInference"),
      "Inference complete": t("status.inferenceComplete"),
      "Inference failed": t("status.inferenceFailed"),
      "No batch loaded": t("status.noBatchLoaded"),
      "Batch running": t("status.batchRunning"),
      "Batch stopped": t("status.batchStopped"),
      "Batch complete": t("status.batchComplete"),
      "Stopping": t("status.stopping"),
      "Queue cleared": t("status.queueCleared"),
      "Exporting": t("status.exporting"),
      "Export complete": t("status.exportComplete"),
      "Export failed": t("status.exportFailed"),
    };
    return statusMap[statusText] || statusText;
  }, [t]);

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
  const [rerunBusyItemId, setRerunBusyItemId] = useState<string | null>(null);
  const [batchTwoStage, setBatchTwoStage] = useState(() => localStorage.getItem("la.batch.twoStage") !== "false");
  const [batchFastPixels, setBatchFastPixels] = useState(() =>
    readNumberSetting("la.batch.fastPixels", DEFAULT_FAST_INFERENCE_PIXELS, MIN_FAST_INFERENCE_PIXELS, DEFAULT_RETRY_INFERENCE_PIXELS));
  const [batchImages, setBatchImages] = useState<File[]>([]);
  const [manifestEntries, setManifestEntries] = useState<ManifestEntry[]>([]);
  const [manifestProvided, setManifestProvided] = useState(false);
  const [batchStoreLoaded, setBatchStoreLoaded] = useState(false);
  const [page, setPage] = useState<PageKey>("infer");
  const [queueView, setQueueView] = useState<QueueView>("all");
  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>([]);
  const [selectedQueueItemId, setSelectedQueueItemId] = useState<string | null>(null);
  const [manualLabels, setManualLabels] = useState<EvalLabelFile[]>([]);
  const [reviewDecisions, setReviewDecisions] = useState<ReviewDecision[]>([]);
  const [reviewHistory, setReviewHistory] = useState<ReviewDecisionHistoryEntry[]>([]);
  const [categoryMappings, setCategoryMappings] = useState<CategoryMappingEntry[]>([]);
  const [finalLabelEdits, setFinalLabelEdits] = useState<FinalLabelEdit[]>([]);
  const [qualityPolicy, setQualityPolicy] = useState<ReviewQualityPolicy>({ autoAcceptIou: 0.75, minBoxArea: 0 });
  const [iouThreshold, setIouThreshold] = useState(0.5);
  const [reviewStoreLoaded, setReviewStoreLoaded] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [selectedReviewMatchId, setSelectedReviewMatchId] = useState<string | null>(null);
  const [sidecarUrl, setSidecarUrl] = useState(() => localStorage.getItem("la.sidecar.url") || "http://127.0.0.1:8765");
  const [sidecarToken, setSidecarToken] = useState(() => localStorage.getItem("la.sidecar.token") || "");
  const [sidecarProject, setSidecarProject] = useState(() => localStorage.getItem("la.sidecar.project") || "review-demo");
  const [sidecarHealth, setSidecarHealth] = useState<SidecarHealth | null>(null);
  const [sidecarSummary, setSidecarSummary] = useState<SidecarProjectSummary | null>(null);
  const [sidecarProjects, setSidecarProjects] = useState<SidecarProjectSummary[]>([]);
  const [sidecarBusy, setSidecarBusy] = useState<"connect" | "save" | "load" | null>(null);
  const [sidecarStatus, setSidecarStatus] = useState("Not connected");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const manifestInputRef = useRef<HTMLInputElement | null>(null);
  const imageSetInputRef = useRef<HTMLInputElement | null>(null);
  const projectImageInputRef = useRef<HTMLInputElement | null>(null);
  const manualLabelInputRef = useRef<HTMLInputElement | null>(null);
  const resultPanelRef = useRef<HTMLElement | null>(null);
  const batchPanelRef = useRef<HTMLElement | null>(null);
  const batchAbortRef = useRef(false);
  const batchItemsRef = useRef<BatchItem[]>([]);
  const pendingPreviewResultRef = useRef<InferenceResponse | null>(null);
  const fileHashCacheRef = useRef(new WeakMap<File, string>());

  const tokenLimit = capabilities?.max_new_tokens ?? { min: 256, max: 4096, step: 128 };
  const taskDefaults = capabilities?.task_defaults ?? DEFAULT_TASK_DEFAULTS;
  const activeDefault = taskDefaults[task] ?? DEFAULT_TASK_DEFAULTS[task];
  const retryInferencePixels = health?.max_inference_pixels ?? DEFAULT_RETRY_INFERENCE_PIXELS;
  const retryInferenceSide = health?.max_inference_side ?? DEFAULT_RETRY_INFERENCE_SIDE;
  const fastInferencePixels = Math.max(
    MIN_FAST_INFERENCE_PIXELS,
    Math.min(batchFastPixels, retryInferencePixels),
  );
  const fastInferenceSide = Math.min(DEFAULT_FAST_INFERENCE_SIDE, retryInferenceSide);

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
    batchItemsRef.current = batchItems;
  }, [batchItems]);

  useEffect(() => {
    localStorage.setItem("la.server", server);
  }, [server]);

  useEffect(() => {
    localStorage.setItem("la.sidecar.url", sidecarUrl);
  }, [sidecarUrl]);

  useEffect(() => {
    localStorage.setItem("la.sidecar.token", sidecarToken);
  }, [sidecarToken]);

  useEffect(() => {
    localStorage.setItem("la.sidecar.project", sidecarProject);
  }, [sidecarProject]);

  useEffect(() => {
    localStorage.setItem("la.batch.twoStage", String(batchTwoStage));
  }, [batchTwoStage]);

  useEffect(() => {
    localStorage.setItem("la.batch.fastPixels", String(batchFastPixels));
  }, [batchFastPixels]);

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
        setFinalLabelEdits(stored.finalLabelEdits);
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
        finalLabelEdits,
      }).catch((err) => {
        setError(errorMessage(err));
        setStatus("Review project save failed");
      });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [categoryMappings, finalLabelEdits, iouThreshold, manualLabels, qualityPolicy, reviewDecisions, reviewHistory, reviewStoreLoaded]);

  useEffect(() => {
    let cancelled = false;
    void loadStoredBatchState()
      .then((stored) => {
        if (cancelled) return;
        batchItemsRef.current = stored.batchItems;
        setBatchItems(stored.batchItems);
        setBatchStatus(stored.batchItems.length ? stored.batchStatus || `${stored.batchItems.length} queue items restored` : "No batch loaded");
        setBatchImages(stored.batchImages);
        setManifestEntries(stored.manifestEntries);
        setManifestProvided(stored.manifestProvided);
        setHistoryItems(stored.historyItems);
        setBatchStoreLoaded(true);
        if (stored.batchItems.some((item) => !item.file)) {
          void restoreBatchImages(false, stored.batchItems);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setBatchStatus("Batch restore failed");
        setBatchStoreLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!batchStoreLoaded) return;
    const handle = window.setTimeout(() => {
      void saveStoredBatchState({
        batchItems,
        batchStatus,
        batchImages,
        manifestEntries,
        manifestProvided,
        historyItems,
      }).catch((err) => {
        setError(errorMessage(err));
        setBatchStatus("Batch save failed");
      });
    }, batchBusy ? 1500 : 500);
    return () => window.clearTimeout(handle);
  }, [batchBusy, batchImages, batchItems, batchStatus, batchStoreLoaded, historyItems, manifestEntries, manifestProvided]);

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
    const nextItems = batchItemsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item));
    batchItemsRef.current = nextItems;
    setBatchItems(nextItems);
  };

  const hashFile = useCallback(async (file: File) => {
    const cached = fileHashCacheRef.current.get(file);
    if (cached) return cached;
    const hash = await sha256File(file);
    fileHashCacheRef.current.set(file, hash);
    return hash;
  }, []);

  const rebuildBatch = (entries: ManifestEntry[], files: File[]) => {
    const hydrated = hydrateBatchItems(entries, files);
    batchItemsRef.current = hydrated;
    setBatchItems(hydrated);
    const skipped = hydrated.filter((item) => item.status === "skipped").length;
    const missing = hydrated.filter((item) => !item.file && item.status !== "skipped").length;
    setBatchStatus(`${hydrated.length} queued, ${missing} missing images, ${skipped} skipped`);
    return hydrated;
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

  const imageFilesFromInput = (source: FileList | File[] | null) => [...(source ?? [])].filter(isImageFile);

  const bindBatchImageFiles = (
    files: File[],
    label: string,
    sourceItems = batchItems,
  ) => {
    const imageFiles = files.filter(isImageFile);
    if (!imageFiles.length) {
      setBatchStatus("No image files selected");
      return sourceItems;
    }

    setBatchImages(imageFiles);
    if (!sourceItems.length) {
      const shouldUseManifest = manifestProvided && manifestEntries.length > 0;
      const entries = shouldUseManifest ? manifestEntries : entriesFromFiles(imageFiles);
      if (!shouldUseManifest) setManifestEntries(entries);
      return rebuildBatch(entries, imageFiles);
    }

    const index = indexImageFiles(imageFiles);
    let bound = 0;
    let missing = 0;
    const nextItems = sourceItems.map((item) => {
      const file = findImageFile(item.entry, index);
      if (!file) {
        if (!item.file) missing += 1;
        return item;
      }
      bound += 1;
      const missingImageError = item.error?.startsWith("image not selected:");
      return {
        ...item,
        file,
        status: item.status === "failed" && missingImageError ? "pending" as const : item.status,
        error: missingImageError ? undefined : item.error,
      };
    });
    batchItemsRef.current = nextItems;
    setBatchItems(nextItems);
    setBatchStatus(`${label}: ${bound} images bound, ${missing} still missing`);
    return nextItems;
  };

  const restoreBatchImages = async (requestPermission: boolean, sourceItems = batchItems) => {
    try {
      const restored = await restoreImageDirectoryFiles(requestPermission);
      if (restored.status !== "ok") {
        if (requestPermission && restored.status === "permission") setBatchStatus("Image folder permission was not granted");
        if (!requestPermission && sourceItems.some((item) => !item.file)) {
          setBatchStatus("Batch restored, bind images to continue");
        }
        return null;
      }
      return bindBatchImageFiles(restored.files, "Restored folder", sourceItems);
    } catch (err) {
      setError(errorMessage(err));
      setBatchStatus("Image folder restore failed");
      return null;
    }
  };

  const chooseImageDirectory = async (sourceItems = batchItems) => {
    if (batchBusy) {
      setBatchStatus("Stop batch before loading new images");
      return null;
    }
    if (!canPickImageDirectory()) {
      imageSetInputRef.current?.click();
      return null;
    }
    try {
      setBatchStatus("Selecting image folder");
      const files = await pickImageDirectoryFiles();
      setError(null);
      return bindBatchImageFiles(files, "Image folder", sourceItems);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setBatchStatus(sourceItems.length ? "Image folder selection canceled" : "No batch loaded");
        return null;
      }
      setError(errorMessage(err));
      setBatchStatus("Image folder load failed");
      return null;
    }
  };

  const handleImageFiles = (fileList: FileList | null) => {
    if (batchBusy) {
      setBatchStatus("Stop batch before loading new images");
      if (imageSetInputRef.current) imageSetInputRef.current.value = "";
      return;
    }
    bindBatchImageFiles(imageFilesFromInput(fileList), "Images");
    setError(null);
    if (imageSetInputRef.current) imageSetInputRef.current.value = "";
  };

  const handleProjectImageFiles = (fileList: FileList | null) => {
    if (batchBusy) {
      setBatchStatus("Stop batch before binding project images");
      if (projectImageInputRef.current) projectImageInputRef.current.value = "";
      return;
    }
    bindBatchImageFiles(imageFilesFromInput(fileList), "Project images");
    setError(null);
    if (projectImageInputRef.current) projectImageInputRef.current.value = "";
  };

  const runBatch = async () => {
    if (batchBusy) return;

    let activeItems = batchItems;
    let runnable = activeItems.filter(isRunnableBatchItem);
    const unfinished = activeItems.some((item) => item.status !== "completed" && item.status !== "skipped");
    if (!runnable.length && unfinished) {
      const rebound = await chooseImageDirectory(activeItems);
      if (rebound) {
        activeItems = rebound;
        runnable = activeItems.filter(isRunnableBatchItem);
      }
    }
    if (!runnable.length) {
      setBatchStatus(unfinished ? "Bind images to continue" : "No pending image");
      return;
    }

    batchAbortRef.current = false;
    setBatchBusy(true);
    setError(null);
    setBatchStatus("Batch running");

    const resultByHash = new Map<string, InferenceResponse>();
    for (const item of activeItems) {
      if (item.sourceHash && item.result) resultByHash.set(item.sourceHash, item.result);
    }

    const processedKeys = new Set<string>();
    while (!batchAbortRef.current) {
      const item = batchItemsRef.current.find((candidate) => {
        const key = batchQueueKey(candidate);
        return isRunnableBatchItem(candidate) && !processedKeys.has(key);
      });
      if (!item) break;
      processedKeys.add(batchQueueKey(item));
      if (batchAbortRef.current) break;
      if (!item.file) continue;

      patchBatchItem(item.id, { status: "running", error: undefined });
      try {
        const sourceHash = await hashFile(item.file);
        const cached = item.rerunRequest ? undefined : resultByHash.get(sourceHash);
        if (cached) {
          const cachedInferenceHash = cached.image.inference_image_sha256 || sourceHash;
          patchBatchItem(item.id, {
            status: "skipped",
            attempts: 0,
            sourceHash,
            inferenceHash: cachedInferenceHash,
            stage: "cached",
            rerunRequest: undefined,
            rerunRequestId: undefined,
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

        const { response, message } = await inferBatchItem(item, sourceHash);
        const inferenceHash = response.image.inference_image_sha256 || sourceHash;
        resultByHash.set(sourceHash, response);
        patchBatchItem(item.id, {
          status: "completed",
          sourceHash,
          inferenceHash,
          stage: item.rerunRequest ? "manual" : message?.startsWith("high-res") ? "high" : batchTwoStage ? "fast" : undefined,
          rerunRequest: undefined,
          rerunRequestId: undefined,
          result: response,
          error: undefined,
        });
        addHistory({
          imageId: item.entry.image_id,
          task,
          status: "completed",
          boxes: response.detections.length,
          points: response.points.length,
          message,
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
          rerunRequest: undefined,
          rerunRequestId: undefined,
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

  const inferBatchItem = async (item: BatchItem, sourceHash: string) => {
    if (item.rerunRequest) {
      const manualPass = await inferWithRetries(item, sourceHash, {
        label: "manual",
        maxInferencePixels: item.rerunRequest.maxInferencePixels,
        maxInferenceSide: item.rerunRequest.maxInferenceSide,
        attemptOffset: item.attempts,
      });
      return {
        response: manualPass.response,
        message: `manual queued rerun: ${inferenceSummary(manualPass.response)}`,
      };
    }

    if (!batchTwoStage) {
      const firstPass = await inferWithRetries(item, sourceHash, {
        label: "default",
      });
      return {
        response: firstPass.response,
        message: inferenceSummary(firstPass.response),
      };
    }

    const fastPass = await inferWithRetries(item, sourceHash, {
      label: "fast",
      maxInferencePixels: fastInferencePixels,
      maxInferenceSide: fastInferenceSide,
    });
    const retryReason = twoStageRetryReason(fastPass.response);
    if (!retryReason) {
      return {
        response: fastPass.response,
        message: `fast pass: ${inferenceSummary(fastPass.response)}`,
      };
    }

    if (batchAbortRef.current) throw new Error("batch stopped");
    patchBatchItem(item.id, { stage: "retry high", error: undefined });
    const retryPass = await inferWithRetries(item, sourceHash, {
      label: "high",
      maxInferencePixels: retryInferencePixels,
      maxInferenceSide: retryInferenceSide,
      attemptOffset: fastPass.attempts,
    });
    return {
      response: retryPass.response,
      message: `high-res retry: ${retryReason}; ${inferenceSummary(retryPass.response)}`,
    };
  };

  const inferWithRetries = async (
    item: BatchItem,
    sourceHash: string,
    pass: {
      label: string;
      maxInferencePixels?: number;
      maxInferenceSide?: number;
      attemptOffset?: number;
    },
  ): Promise<{ response: InferenceResponse; attempts: number }> => {
    if (!item.file) throw new Error("image file missing");

    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (batchAbortRef.current) throw new Error("batch stopped");
      patchBatchItem(item.id, {
        attempts: (pass.attemptOffset ?? 0) + attempt,
        sourceHash,
        stage: pass.label === "default" ? undefined : pass.label,
        error: undefined,
      });
      try {
        const response = await inferImage(server, {
          image: item.file,
          requestId: item.entry.image_id,
          task,
          category,
          mode,
          pointMode,
          maxNewTokens,
          returnRaw: true,
          maxInferencePixels: pass.maxInferencePixels,
          maxInferenceSide: pass.maxInferenceSide,
        });
        return { response, attempts: attempt };
      } catch (err) {
        lastError = err;
        const retryable = err instanceof LocateApiError ? err.retryable : true;
        if (!retryable || attempt === 3) break;
        await sleep(RETRY_DELAYS_MS[attempt - 1]);
      }
    }

    throw lastError instanceof Error ? lastError : new Error("batch inference failed");
  };

  const rerunBatchItem = async (item: BatchItem, options: ManualRerunOptions) => {
    if (rerunBusyItemId) return;
    const rerunRequest = normalizeManualRerunOptions(options);
    if (batchBusy) {
      if (item.status === "running") {
        setBatchStatus("Selected item is already running");
        return;
      }
      patchBatchItem(item.id, {
        status: "pending",
        stage: "manual queued",
        rerunRequest,
        rerunRequestId: uniqueId(),
        error: undefined,
      });
      setBatchStatus(`Queued rerun: ${item.entry.image_id}`);
      return;
    }

    let target = batchItems.find((candidate) => candidate.id === item.id) ?? item;
    if (!target.file) {
      const rebound = await chooseImageDirectory(batchItems);
      target = rebound?.find((candidate) => candidate.id === item.id) ?? target;
    }
    if (!target.file) {
      setBatchStatus("Bind images to rerun selected item");
      return;
    }

    setRerunBusyItemId(target.id);
    setError(null);
    setBatchStatus(`Rerunning ${target.entry.image_id}`);
    patchBatchItem(target.id, {
      status: "running",
      stage: "manual",
      error: undefined,
    });

    try {
      const sourceHash = await hashFile(target.file);
      patchBatchItem(target.id, {
        attempts: target.attempts + 1,
        sourceHash,
      });
      const response = await inferImage(server, {
        image: target.file,
        requestId: target.entry.image_id,
        task,
        category,
        mode,
        pointMode,
        maxNewTokens,
        returnRaw: true,
        maxInferencePixels: rerunRequest.maxInferencePixels,
        maxInferenceSide: rerunRequest.maxInferenceSide,
      });
      const inferenceHash = response.image.inference_image_sha256 || sourceHash;
      patchBatchItem(target.id, {
        status: "completed",
        attempts: target.attempts + 1,
        sourceHash,
        inferenceHash,
        stage: "manual",
        rerunRequest: undefined,
        rerunRequestId: undefined,
        result: response,
        error: undefined,
      });
      addHistory({
        imageId: target.entry.image_id,
        task,
        status: "completed",
        boxes: response.detections.length,
        points: response.points.length,
        message: `manual rerun: ${inferenceSummary(response)}`,
      });
      setBatchStatus(`Rerun complete: ${target.entry.image_id}`);
    } catch (err) {
      const message = errorMessage(err);
      patchBatchItem(target.id, {
        status: "failed",
        stage: "manual",
        rerunRequest: undefined,
        rerunRequestId: undefined,
        error: message,
      });
      addHistory({
        imageId: target.entry.image_id,
        task,
        status: "failed",
        boxes: 0,
        points: 0,
        message,
      });
      setBatchStatus(`Rerun failed: ${target.entry.image_id}`);
      setError(message);
    } finally {
      setRerunBusyItemId(null);
    }
  };

  const stopBatch = () => {
    batchAbortRef.current = true;
    setBatchStatus("Stopping");
  };

  const clearBatchQueue = () => {
    if (batchBusy) return;
    batchItemsRef.current = [];
    setBatchItems([]);
    setBatchImages([]);
    setManifestEntries([]);
    setManifestProvided(false);
    setSelectedQueueItemId(null);
    setQueueView("all");
    setBatchStatus("Queue cleared");
    setError(null);
    void saveStoredBatchState({
      batchItems: [],
      batchStatus: "Queue cleared",
      batchImages: [],
      manifestEntries: [],
      manifestProvided: false,
      historyItems,
    }).catch((err) => {
      setError(errorMessage(err));
      setBatchStatus("Batch save failed");
    });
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

  const sidecarConfig = () => {
    if (!sidecarToken.trim()) {
      throw new Error("Project sidecar token is required.");
    }
    return { baseUrl: sidecarUrl, token: sidecarToken.trim() };
  };

  const refreshSidecarSummary = async () => {
    const config = sidecarConfig();
    const [healthResponse, projectsResponse] = await Promise.all([
      checkProjectSidecar(config),
      listProjectSidecarProjects(config),
    ]);
    setSidecarHealth(healthResponse);
    setSidecarProjects(projectsResponse);
    const summary = sidecarProject.trim()
      ? await getProjectSidecarSummary(config, sidecarProject.trim()).catch(() => null)
      : null;
    setSidecarSummary(summary);
    return { health: healthResponse, projects: projectsResponse, summary };
  };

  const connectSidecar = async () => {
    setSidecarBusy("connect");
    setError(null);
    setSidecarStatus("Checking sidecar");
    try {
      const result = await refreshSidecarSummary();
      setSidecarStatus(`${result.projects.length} projects available`);
    } catch (err) {
      setSidecarHealth(null);
      setSidecarSummary(null);
      setSidecarProjects([]);
      setError(errorMessage(err));
      setSidecarStatus("Sidecar connection failed");
    } finally {
      setSidecarBusy(null);
    }
  };

  const saveReviewProjectToSidecar = async () => {
    const project = sidecarProject.trim();
    if (!project) {
      setError("Project name is required.");
      return;
    }
    setSidecarBusy("save");
    setError(null);
    setSidecarStatus("Saving project");
    try {
      const snapshot = createReviewSnapshot(
        iouThreshold,
        manualLabels,
        activeReviewDecisions,
        evaluation,
        categoryMappings,
        activeReviewHistory,
        qualityPolicy,
        finalLabelEdits,
      );
      const files = buildReviewProjectFiles(snapshot, {
        batchItems,
        categoryMappings,
        finalLabels,
        validation: projectValidation,
      });
      const saved = await saveProjectSidecarFiles(sidecarConfig(), project, files);
      setSidecarSummary(saved.summary);
      const projectsResponse = await listProjectSidecarProjects(sidecarConfig()).catch(() => sidecarProjects);
      setSidecarProjects(projectsResponse);
      setSidecarStatus(`Saved ${saved.written.length} files`);
    } catch (err) {
      setError(errorMessage(err));
      setSidecarStatus("Project save failed");
    } finally {
      setSidecarBusy(null);
    }
  };

  const loadReviewProjectFromSidecar = async (projectName = sidecarProject.trim()) => {
    const project = projectName.trim();
    if (!project) {
      setError("Project name is required.");
      return;
    }
    setSidecarProject(project);
    setSidecarBusy("load");
    setError(null);
    setSidecarStatus("Loading project");
    try {
      const config = sidecarConfig();
      const projectFile = await readProjectSidecarFile(config, project, "project.json");
      const snapshot = reviewSnapshotFromText(projectFile.content);
      if (!snapshot) throw new Error("project.json is not a LocateAnything review project");
      applyReviewSnapshot(snapshot, "Project loaded from sidecar");

      const records = await loadSidecarProjectRecords(config, project);
      if (records.length) {
        const loadedItems = recordsToBatchItems(records);
        batchItemsRef.current = loadedItems;
        setBatchItems(loadedItems);
        setManifestEntries(loadedItems.map((item) => item.entry));
        setBatchStatus(`${loadedItems.length} records loaded from project`);
      }

      const summary = await getProjectSidecarSummary(config, project).catch(() => null);
      setSidecarSummary(summary);
      setSidecarProjects(await listProjectSidecarProjects(config).catch(() => sidecarProjects));
      setSidecarStatus("Project loaded");
    } catch (err) {
      setError(errorMessage(err));
      setSidecarStatus("Project load failed");
    } finally {
      setSidecarBusy(null);
    }
  };

  const applyReviewSnapshot = (snapshot: ReviewProjectSnapshot, nextStatus = "Project loaded") => {
    setManualLabels(snapshot.manualLabels);
    setReviewDecisions(snapshot.decisions);
    setReviewHistory(snapshot.decisionHistory ?? []);
    setCategoryMappings(snapshot.categoryMappings ?? []);
    setFinalLabelEdits(snapshot.finalLabelEdits ?? []);
    setQualityPolicy(snapshot.qualityPolicy);
    setIouThreshold(snapshot.iouThreshold);
    setImportSummary({
      files: 1,
      labels: snapshot.manualLabels.length,
      shapes: snapshot.manualLabels.reduce((sum, file) => sum + file.shapes.length, 0),
      issues: [],
    });
    setError(null);
    setStatus(nextStatus);
    setPage("review");
  };

  const handleManualLabelFiles = async (fileList: FileList | null) => {
    const files = [...(fileList ?? [])];
    if (!files.length) return;
    try {
      const snapshot = await readReviewSnapshot(files);
      if (snapshot) {
        applyReviewSnapshot(snapshot);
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
    setReviewDecisions((items) => items.filter((decision) => decision.gtId !== shapeId));
    setReviewHistory((items) =>
      items.filter((entry) => ![...entry.applied, ...entry.replaced].some((decision) => decision.gtId === shapeId)),
    );
    setSelectedReviewMatchId((current) => current?.includes(shapeId) ? null : current);
    setStatus("Manual label flags updated");
  };

  const patchFinalLabelEdit = (shapeId: string, patch: FinalLabelEditPatch) => {
    setFinalLabelEdits((edits) => {
      const current = edits.find((edit) => edit.shapeId === shapeId);
      const next: FinalLabelEdit = {
        ...current,
        shapeId,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      return [
        next,
        ...edits.filter((edit) => edit.shapeId !== shapeId),
      ];
    });
    setStatus("Final label updated");
  };

  const clearManualLabels = () => {
    setManualLabels([]);
    setReviewDecisions([]);
    setReviewHistory([]);
    setCategoryMappings([]);
    setFinalLabelEdits([]);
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
    const blob = await buildDatasetExportZip(finalLabels, categoryMappings);
    downloadBlob("locate-anything-final-labels.zip", blob, "application/zip");
  };

  const saveReviewProject = async () => {
    const snapshot = createReviewSnapshot(
      iouThreshold,
      manualLabels,
      activeReviewDecisions,
      evaluation,
      categoryMappings,
      activeReviewHistory,
      qualityPolicy,
      finalLabelEdits,
    );
    try {
      if ("showDirectoryPicker" in window) {
        const handle = await (window as WindowWithDirectoryPicker).showDirectoryPicker({ mode: "readwrite" });
        await writeReviewProject(handle, snapshot, {
          batchItems,
          categoryMappings,
          finalLabels,
          validation: projectValidation,
        });
        setStatus("Project saved");
        return;
      }
      const blob = await buildReviewProjectZip(snapshot, {
        batchItems,
        categoryMappings,
        finalLabels,
        validation: projectValidation,
      });
      downloadBlob("locate-anything-review-project.zip", blob, "application/zip");
      setStatus("Project archive downloaded");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(errorMessage(err));
      setStatus("Project save failed");
    }
  };

  const previewBatchItem = useCallback((item: BatchItem) => {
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
  }, []);

  const totalMarks = (result?.detections.length ?? 0) + (result?.points.length ?? 0);
  const batchCounts = useMemo(() => countBatch(batchItems), [batchItems]);
  const batchProgress = useMemo(() => progressFromCounts(batchCounts), [batchCounts]);
  const completedBatchItems = useMemo(() => batchItems.filter((item) => item.result), [batchItems]);
  const modelName = capabilities?.model.name || health?.model_name || "LocateAnything-3B";
  const reviewDerivedActive = page === "review" || page === "projects";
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
    () => reviewDerivedActive
      ? computeEvaluation(manualLabels, batchItems, iouThreshold, reviewDecisions, { categoryMappings, qualityPolicy })
      : EMPTY_EVALUATION,
    [batchItems, categoryMappings, iouThreshold, manualLabels, qualityPolicy, reviewDecisions, reviewDerivedActive],
  );
  const activeReviewDecisions = useMemo(
    () => reviewDerivedActive
      ? filterActiveReviewDecisions(reviewDecisions, evaluation.matches)
      : EMPTY_REVIEW_DECISIONS,
    [evaluation.matches, reviewDecisions, reviewDerivedActive],
  );
  const activeReviewHistory = useMemo(
    () => reviewDerivedActive
      ? filterActiveReviewHistory(reviewHistory, activeReviewDecisions)
      : EMPTY_REVIEW_HISTORY,
    [activeReviewDecisions, reviewDerivedActive, reviewHistory],
  );
  const reviewReport = useMemo(
    () => buildReviewReport(evaluation, activeReviewDecisions),
    [activeReviewDecisions, evaluation],
  );
  const finalLabels = useMemo(
    () => reviewDerivedActive
      ? buildFinalLabelFiles(manualLabels, evaluation.matches, finalLabelEdits)
      : EMPTY_LABEL_FILES,
    [evaluation.matches, finalLabelEdits, manualLabels, reviewDerivedActive],
  );
  const projectValidation = useMemo(
    () => reviewDerivedActive
      ? validateReviewProject({
        batchItems,
        manualLabels,
        finalLabels,
        matches: evaluation.matches,
        totals: evaluation.totals,
        decisions: reviewDecisions,
        activeDecisions: activeReviewDecisions,
        categoryMappings,
        finalLabelEdits,
        qualityPolicy,
      })
      : EMPTY_PROJECT_VALIDATION,
    [
      activeReviewDecisions,
      batchItems,
      categoryMappings,
      evaluation.matches,
      evaluation.totals,
      finalLabelEdits,
      finalLabels,
      manualLabels,
      qualityPolicy,
      reviewDerivedActive,
      reviewDecisions,
    ],
  );

  useEffect(() => {
    if (!reviewDerivedActive) return;
    setCategoryMappings((current) => collectCategoryMappings(manualLabels, batchItems, current));
  }, [batchItems, manualLabels, reviewDerivedActive]);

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
            aria-label={t("pages.inference")}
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
            aria-label={t("pages.queue")}
            aria-current={page === "queue" ? "page" : undefined}
            onClick={() => setPage("queue")}
          >
            <ListChecks size={18} />
          </Button>
          <Button
            className={`nav-item ${page === "projects" ? "active" : ""}`}
            variant="ghost"
            shape="square"
            size="sm"
            aria-label={t("pages.projects")}
            aria-current={page === "projects" ? "page" : undefined}
            onClick={() => setPage("projects")}
          >
            <FolderOpen size={18} />
          </Button>
          <Button
            className={`nav-item ${page === "review" ? "active" : ""}`}
            variant="ghost"
            shape="square"
            size="sm"
            aria-label={t("pages.review")}
            aria-current={page === "review" ? "page" : undefined}
            onClick={() => setPage("review")}
          >
            <ClipboardCheck size={18} />
          </Button>
        </nav>
        <div className="nav-footer">
          <LanguageSwitcher />
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="title-block">
            <span className="eyebrow">{t("app.title")}</span>
            <h1>{t("app.subtitle")}</h1>
          </div>
          <Tabs
            size="sm"
            value={page}
            onValueChange={(value) => setPage(value as PageKey)}
            tabs={[
              { value: "infer", label: t("pages.inference") },
              { value: "queue", label: t("pages.queue") },
              { value: "projects", label: t("pages.projects") },
              { value: "review", label: t("pages.review") },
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
              {t("app.connect")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              shape="square"
              aria-label={t("app.refresh")}
              title={t("app.refreshService")}
              onClick={connect}
            >
              <RefreshCw size={14} />
            </Button>
            <LanguageSwitcher />
          </div>
        </header>

        <section className="status-bar" aria-live="polite">
          <StatusPill ok={health?.status === "ok"} text={translateStatus(status)} />
          <span>
            {t("status.model")}: {capabilities?.model.name || health?.model_name || t("status.unknown")}
            {health ? ` / ${health.model_loaded ? "loaded" : "not loaded"}` : ""}
          </span>
          <span>{t("status.device")}: {health?.device || t("status.unknown")}</span>
          <span>{t("status.queue")}: {health?.queue_depth ?? "n/a"}{health?.max_queue_size ? `/${health.max_queue_size}` : ""}</span>
          {health?.gpu?.name ? (
            <span>gpu: {health.gpu.name} {formatGpuMemory(health.gpu)}</span>
          ) : null}
          {health?.last_error ? (
            <span>last error: {health.last_error.code || "error"}</span>
          ) : null}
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
          ref={projectImageInputRef}
          className="hidden-file"
          type="file"
          accept="image/*"
          multiple
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(event) => handleProjectImageFiles(event.currentTarget.files)}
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
                {t("inference.selectImage")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={<Play size={14} />}
                loading={busy === "infer"}
                disabled={!selectedFile}
                onClick={runInference}
              >
                {t("inference.run")}
              </Button>
              <span className="file-name">{selectedFile?.name || t("inference.noImageSelected")}</span>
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
                <h2>{t("inference.task")}</h2>
              </div>

              <Tabs
                size="sm"
                value={task}
                onValueChange={(value) => applyTaskDefault(value as TaskName)}
                tabs={TASKS.map((item) => ({ value: item, label: t(`inference.tasks.${item.toLowerCase()}`) }))}
              />

              <Input
                label={t("inference.categoryPhrase")}
                size="sm"
                value={category}
                placeholder={task === "OCR" ? "" : t("inference.categoryPlaceholder")}
                onChange={(event) => setCategory(event.currentTarget.value)}
              />

              <Select
                label={t("inference.mode")}
                size="sm"
                value={mode}
                onValueChange={(value) => setMode(value as DecodingMode)}
                items={Object.fromEntries((capabilities?.decoding_modes ?? MODES).map((item) => [item, item]))}
              />

              <Input
                label={t("inference.maxTokens")}
                size="sm"
                type="number"
                min={tokenLimit.min}
                max={tokenLimit.max}
                step={tokenLimit.step}
                value={maxNewTokens}
                onChange={(event) => setMaxNewTokens(Number(event.currentTarget.value))}
              />

              <Checkbox
                label={t("inference.pointOutput")}
                checked={pointMode}
                disabled={task === "Pointing"}
                onCheckedChange={(checked) => setPointMode(Boolean(checked))}
              />

              <div className="default-row">
                <span>{t("inference.default")}</span>
                <code>{activeDefault.mode}</code>
                <code>{activeDefault.max_new_tokens}</code>
                <code>{activeDefault.output}</code>
              </div>
            </section>

            <section className="panel metrics-panel">
              <div className="metric">
                <BoxSelect size={16} />
                <span>{t("inference.boxes")}</span>
                <strong>{result?.detections.length ?? 0}</strong>
              </div>
              <div className="metric">
                <Crosshair size={16} />
                <span>{t("inference.points")}</span>
                <strong>{result?.points.length ?? 0}</strong>
              </div>
              <div className="metric">
                <Activity size={16} />
                <span>{t("inference.time")}</span>
                <strong>{formatMs(result?.timing.total_ms)}</strong>
              </div>
            </section>

            <section ref={resultPanelRef} className="panel result-panel">
              <div className="panel-heading">
                <h2>{t("inference.result")}</h2>
                <span>{totalMarks} {t("inference.marks")}</span>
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
                {!result ? <div className="empty-result">{t("inference.noResult")}</div> : null}
              </div>
            </section>

            <section className="panel raw-panel">
              <div className="panel-heading">
                <h2>{t("inference.raw")}</h2>
                <span>{shortHash(result?.image.inference_image_sha256)}</span>
              </div>
              <pre>{result?.raw || ""}</pre>
            </section>

            <section ref={batchPanelRef} className="panel batch-panel">
              <div className="panel-heading">
                <h2>{t("inference.batch")}</h2>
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
                  {t("buttons.manifest")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<FolderOpen size={14} />}
                  disabled={batchBusy}
                  onClick={() => void chooseImageDirectory()}
                >
                  {t("buttons.images")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary-destructive"
                  icon={<Trash2 size={14} />}
                  disabled={batchBusy || !batchItems.length}
                  onClick={clearBatchQueue}
                >
                  {t("buttons.clearQueue")}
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
                    disabled={!batchItems.some((item) => item.status !== "completed" && item.status !== "skipped")}
                    onClick={() => void runBatch()}
                  >
                    Run batch
                  </Button>
                )}
              </div>

              <BatchInferenceSettings
                twoStage={batchTwoStage}
                setTwoStage={setBatchTwoStage}
                fastPixels={fastInferencePixels}
                setFastPixels={setBatchFastPixels}
                retryPixels={retryInferencePixels}
                fastSide={fastInferenceSide}
                retrySide={retryInferenceSide}
                minFastPixels={MIN_FAST_INFERENCE_PIXELS}
                disabled={batchBusy}
              />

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

              <div className="queue-progress compact" aria-label={`Batch progress ${batchProgress.percent}%`}>
                <div className="queue-progress-head">
                  <span>Progress</span>
                  <strong>{batchProgress.done}/{batchProgress.total}</strong>
                  <span>{batchProgress.percent}%</span>
                </div>
                <div className="queue-progress-track">
                  <div className="queue-progress-fill" style={{ width: `${batchProgress.percent}%` }} />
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
            batchProgress={batchProgress}
            queueView={queueView}
            setQueueView={setQueueView}
            selectedItem={selectedVisibleQueueItem}
            selectedItemId={selectedVisibleQueueItemId}
            onSelectItem={setSelectedQueueItemId}
            onPreviewItem={previewBatchItem}
            historyItems={historyItems}
            batchStatus={batchStatus}
            batchBusy={batchBusy}
            batchTwoStage={batchTwoStage}
            setBatchTwoStage={setBatchTwoStage}
            fastInferencePixels={fastInferencePixels}
            setBatchFastPixels={setBatchFastPixels}
            retryInferencePixels={retryInferencePixels}
            fastInferenceSide={fastInferenceSide}
            retryInferenceSide={retryInferenceSide}
            rerunBusyItemId={rerunBusyItemId}
            completedCount={completedBatchItems.length}
            onLoadManifest={() => manifestInputRef.current?.click()}
            onLoadImages={() => void chooseImageDirectory()}
            onRun={() => void runBatch()}
            onStop={stopBatch}
            onClearQueue={clearBatchQueue}
            onRerunItem={(item, options) => void rerunBatchItem(item, options)}
            onExportPredictions={exportPredictions}
            onExportCategories={exportCategories}
            onExportXAny={() => void exportXAny()}
          />
        ) : page === "review" ? (
          <ReviewPage
            batchItems={batchItems}
            manualLabels={manualLabels}
            finalLabels={finalLabels}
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
            onPatchFinalLabelEdit={patchFinalLabelEdit}
          />
        ) : (
          <ProjectsPage
            sidecarUrl={sidecarUrl}
            setSidecarUrl={setSidecarUrl}
            sidecarToken={sidecarToken}
            setSidecarToken={setSidecarToken}
            sidecarProject={sidecarProject}
            setSidecarProject={setSidecarProject}
            sidecarHealth={sidecarHealth}
            sidecarSummary={sidecarSummary}
            sidecarProjects={sidecarProjects}
            sidecarBusy={sidecarBusy}
            sidecarStatus={sidecarStatus}
            batchCounts={batchCounts}
            activeDecisionCount={activeReviewDecisions.length}
            validation={projectValidation}
            onConnect={() => void connectSidecar()}
            onRefresh={() => void connectSidecar()}
            onSave={() => void saveReviewProjectToSidecar()}
            onLoad={() => void loadReviewProjectFromSidecar()}
            onBindImages={() => void chooseImageDirectory()}
            onSelectProject={(name) => {
              setSidecarProject(name);
              void loadReviewProjectFromSidecar(name);
            }}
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
  batchProgress,
  queueView,
  setQueueView,
  selectedItem,
  selectedItemId,
  onSelectItem,
  onPreviewItem,
  historyItems,
  batchStatus,
  batchBusy,
  batchTwoStage,
  setBatchTwoStage,
  fastInferencePixels,
  setBatchFastPixels,
  retryInferencePixels,
  fastInferenceSide,
  retryInferenceSide,
  rerunBusyItemId,
  completedCount,
  onLoadManifest,
  onLoadImages,
  onRun,
  onStop,
  onClearQueue,
  onRerunItem,
  onExportPredictions,
  onExportCategories,
  onExportXAny,
}: {
  batchItems: BatchItem[];
  allBatchItems: BatchItem[];
  batchCounts: ReturnType<typeof countBatch>;
  batchProgress: ReturnType<typeof progressFromCounts>;
  queueView: QueueView;
  setQueueView: (view: QueueView) => void;
  selectedItem: BatchItem | null;
  selectedItemId: string | null;
  onSelectItem: (id: string) => void;
  onPreviewItem: (item: BatchItem) => void;
  historyItems: HistoryEntry[];
  batchStatus: string;
  batchBusy: boolean;
  batchTwoStage: boolean;
  setBatchTwoStage: (value: boolean) => void;
  fastInferencePixels: number;
  setBatchFastPixels: (value: number) => void;
  retryInferencePixels: number;
  fastInferenceSide: number;
  retryInferenceSide: number;
  rerunBusyItemId: string | null;
  completedCount: number;
  onLoadManifest: () => void;
  onLoadImages: () => void;
  onRun: () => void;
  onStop: () => void;
  onClearQueue: () => void;
  onRerunItem: (item: BatchItem, options: ManualRerunOptions) => void;
  onExportPredictions: () => void;
  onExportCategories: () => void;
  onExportXAny: () => void;
}) {
  const { t } = useI18n();
  const canRun = allBatchItems.some((item) => item.status !== "completed" && item.status !== "skipped");
  const canClear = allBatchItems.length > 0 && !batchBusy;
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());
  const queueTabs = [
    { value: "all", label: `${t("queue.all")} ${allBatchItems.length}` },
    { value: "processing", label: `${t("queue.processing")} ${batchCounts.running}` },
    { value: "pending", label: `${t("queue.unfinished")} ${batchCounts.pending + batchCounts.running}` },
    { value: "completed", label: `${t("queue.completed")} ${batchCounts.completed + batchCounts.skipped}` },
    { value: "failed", label: `${t("queue.errors")} ${batchCounts.failed}` },
  ];
  const registerQueueRow = useCallback((id: string, node: HTMLTableRowElement | null) => {
    if (node) {
      rowRefs.current.set(id, node);
    } else {
      rowRefs.current.delete(id);
    }
  }, []);
  const selectQueueItemAt = useCallback((index: number, focus = false) => {
    const next = batchItems[Math.max(0, Math.min(batchItems.length - 1, index))];
    if (!next) return;
    onSelectItem(next.id);
    window.requestAnimationFrame(() => {
      const row = rowRefs.current.get(next.id);
      row?.scrollIntoView({ block: "nearest" });
      if (focus) row?.focus({ preventScroll: true });
    });
  }, [batchItems, onSelectItem]);
  const handleQueueKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button,input,select,textarea,a")) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = Math.max(0, batchItems.findIndex((item) => item.id === selectedItemId));
    if (event.key === "ArrowDown") selectQueueItemAt(currentIndex + 1, true);
    if (event.key === "ArrowUp") selectQueueItemAt(currentIndex - 1, true);
    if (event.key === "Home") selectQueueItemAt(0, true);
    if (event.key === "End") selectQueueItemAt(batchItems.length - 1, true);
  }, [batchItems, selectedItemId, selectQueueItemAt]);

  useEffect(() => {
    if (!selectedItemId) return;
    rowRefs.current.get(selectedItemId)?.scrollIntoView({ block: "nearest" });
  }, [selectedItemId]);

  return (
    <section className="queue-page">
      <div className="queue-hero">
        <div>
          <span className="eyebrow">{t("app.batchQueue")}</span>
          <h2>{batchStatus}</h2>
        </div>
        <div className="batch-actions">
          <Button size="sm" variant="secondary" icon={<Upload size={14} />} disabled={batchBusy} onClick={onLoadManifest}>
            {t("buttons.manifest")}
          </Button>
          <Button size="sm" variant="secondary" icon={<FolderOpen size={14} />} disabled={batchBusy} onClick={onLoadImages}>
            {t("buttons.images")}
          </Button>
          <Button
            size="sm"
            variant="secondary-destructive"
            icon={<Trash2 size={14} />}
            disabled={!canClear}
            onClick={onClearQueue}
          >
            {t("buttons.clearQueue")}
          </Button>
          {batchBusy ? (
            <Button size="sm" variant="secondary-destructive" icon={<Square size={14} />} onClick={onStop}>
              {t("buttons.stop")}
            </Button>
          ) : (
            <Button size="sm" variant="primary" icon={<Play size={14} />} disabled={!canRun} onClick={onRun}>
              {t("buttons.runBatch")}
            </Button>
          )}
        </div>
      </div>

      <BatchInferenceSettings
        twoStage={batchTwoStage}
        setTwoStage={setBatchTwoStage}
        fastPixels={fastInferencePixels}
        setFastPixels={setBatchFastPixels}
        retryPixels={retryInferencePixels}
        fastSide={fastInferenceSide}
        retrySide={retryInferenceSide}
        minFastPixels={MIN_FAST_INFERENCE_PIXELS}
        disabled={batchBusy}
      />

      <div className="queue-progress" aria-label={`Batch progress ${batchProgress.percent}%`}>
        <div className="queue-progress-head">
          <span>{t("progress.progress")}</span>
          <strong>{batchProgress.done}/{batchProgress.total}</strong>
          <span>{batchProgress.percent}%</span>
        </div>
        <div className="queue-progress-track">
          <div className="queue-progress-fill" style={{ width: `${batchProgress.percent}%` }} />
        </div>
      </div>

      <div className="queue-metrics">
        <div>
          <span>{t("progress.pending")}</span>
          <strong>{batchCounts.pending}</strong>
        </div>
        <div>
          <span>{t("progress.processing")}</span>
          <strong>{batchCounts.running}</strong>
        </div>
        <div>
          <span>{t("progress.completed")}</span>
          <strong>{batchCounts.completed + batchCounts.skipped}</strong>
        </div>
        <div>
          <span>{t("progress.failed")}</span>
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
          <div
            ref={tableWrapRef}
            className="table-wrap queue-table-wrap"
            tabIndex={0}
            aria-label="Batch queue table"
            onKeyDown={handleQueueKeyDown}
          >
            <Table>
              <Table.Header variant="compact" sticky>
                <Table.Row>
                  <Table.Head>Status</Table.Head>
                  <Table.Head>Image ID</Table.Head>
                  <Table.Head>Path</Table.Head>
                  <Table.Head>Attempts</Table.Head>
                  <Table.Head>Pass</Table.Head>
                  <Table.Head>Boxes</Table.Head>
                  <Table.Head>Points</Table.Head>
                  <Table.Head>Total</Table.Head>
                  <Table.Head>Model</Table.Head>
                  <Table.Head>Infer size</Table.Head>
                  <Table.Head>Preview</Table.Head>
                  <Table.Head>Error</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {batchItems.map((item) => (
                  <QueueTableRow
                    key={item.id}
                    item={item}
                    selected={selectedItemId === item.id}
                    onSelectItem={onSelectItem}
                    onPreviewItem={onPreviewItem}
                    registerRow={registerQueueRow}
                  />
                ))}
              </Table.Body>
            </Table>
            {!batchItems.length ? <div className="empty-result">No queue items</div> : null}
          </div>
          <QueuePreview
            item={selectedItem}
            rerunBusy={Boolean(selectedItem && rerunBusyItemId === selectedItem.id)}
            batchRunning={batchBusy}
            defaultPixels={fastInferencePixels}
            defaultSide={fastInferenceSide}
            maxPixels={retryInferencePixels}
            maxSide={retryInferenceSide}
            onRerunItem={onRerunItem}
          />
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

const QueueTableRow = memo(function QueueTableRow({
  item,
  selected,
  onSelectItem,
  onPreviewItem,
  registerRow,
}: {
  item: BatchItem;
  selected: boolean;
  onSelectItem: (id: string) => void;
  onPreviewItem: (item: BatchItem) => void;
  registerRow: (id: string, node: HTMLTableRowElement | null) => void;
}) {
  return (
    <Table.Row
      ref={(node) => registerRow(item.id, node)}
      className={`queue-table-row ${selected ? "selected" : ""}`}
      variant={selected ? "selected" : "default"}
      tabIndex={0}
      aria-selected={selected}
      data-queue-item-id={item.id}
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
      <Table.Cell>{item.stage || ""}</Table.Cell>
      <Table.Cell>{item.result?.detections.length ?? 0}</Table.Cell>
      <Table.Cell>{item.result?.points.length ?? 0}</Table.Cell>
      <Table.Cell className="numeric-cell">{formatMs(item.result?.timing.total_ms)}</Table.Cell>
      <Table.Cell className="numeric-cell">{formatMs(item.result?.timing.model_ms)}</Table.Cell>
      <Table.Cell className="numeric-cell">{formatInferenceSize(item.result)}</Table.Cell>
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
  );
}, (previous, next) => (
  previous.item === next.item
  && previous.selected === next.selected
  && previous.onSelectItem === next.onSelectItem
  && previous.onPreviewItem === next.onPreviewItem
));

function ProjectsPage({
  sidecarUrl,
  setSidecarUrl,
  sidecarToken,
  setSidecarToken,
  sidecarProject,
  setSidecarProject,
  sidecarHealth,
  sidecarSummary,
  sidecarProjects,
  sidecarBusy,
  sidecarStatus,
  batchCounts,
  activeDecisionCount,
  validation,
  onConnect,
  onRefresh,
  onSave,
  onLoad,
  onBindImages,
  onSelectProject,
}: {
  sidecarUrl: string;
  setSidecarUrl: (value: string) => void;
  sidecarToken: string;
  setSidecarToken: (value: string) => void;
  sidecarProject: string;
  setSidecarProject: (value: string) => void;
  sidecarHealth: SidecarHealth | null;
  sidecarSummary: SidecarProjectSummary | null;
  sidecarProjects: SidecarProjectSummary[];
  sidecarBusy: "connect" | "save" | "load" | null;
  sidecarStatus: string;
  batchCounts: ReturnType<typeof countBatch>;
  activeDecisionCount: number;
  validation: ProjectValidationReport;
  onConnect: () => void;
  onRefresh: () => void;
  onSave: () => void;
  onLoad: () => void;
  onBindImages: () => void;
  onSelectProject: (name: string) => void;
}) {
  return (
    <section className="queue-page projects-page">
      <div className="queue-hero">
        <div>
          <span className="eyebrow">Local projects</span>
          <h2>{sidecarStatus}</h2>
        </div>
        <div className="batch-actions">
          <Button size="sm" variant="secondary" icon={<RefreshCw size={14} />} loading={sidecarBusy === "connect"} onClick={onRefresh}>
            Check
          </Button>
          <Button size="sm" variant="primary" icon={<Server size={14} />} loading={sidecarBusy === "connect"} onClick={onConnect}>
            Connect
          </Button>
          <Button size="sm" variant="secondary" icon={<Save size={14} />} loading={sidecarBusy === "save"} onClick={onSave}>
            Save local
          </Button>
          <Button size="sm" variant="secondary" icon={<FolderOpen size={14} />} loading={sidecarBusy === "load"} onClick={onLoad}>
            Load local
          </Button>
          <Button size="sm" variant="secondary" icon={<ImageUp size={14} />} onClick={onBindImages}>
            Bind images
          </Button>
        </div>
      </div>

      <section className="queue-section">
        <div className="project-config-grid">
          <Input
            label="Sidecar URL"
            size="sm"
            value={sidecarUrl}
            onChange={(event) => setSidecarUrl(event.currentTarget.value)}
          />
          <Input
            label="Token"
            size="sm"
            type="password"
            value={sidecarToken}
            onChange={(event) => setSidecarToken(event.currentTarget.value)}
          />
          <Input
            label="Project"
            size="sm"
            value={sidecarProject}
            onChange={(event) => setSidecarProject(event.currentTarget.value)}
          />
        </div>
      </section>

      <div className="queue-metrics">
        <div>
          <span>sidecar</span>
          <strong>{sidecarHealth?.status || "off"}</strong>
        </div>
        <div>
          <span>batch done</span>
          <strong>{batchCounts.completed + batchCounts.skipped}</strong>
        </div>
        <div>
          <span>reviewed</span>
          <strong>{activeDecisionCount}</strong>
        </div>
        <div>
          <span>validation</span>
          <strong>{validation.errors}/{validation.warnings}</strong>
        </div>
      </div>

      <div className="project-grid">
        <section className="queue-section">
          <div className="queue-section-head">
            <h2>Projects</h2>
            <span>{sidecarProjects.length}</span>
          </div>
          <div className="table-wrap project-table">
            <Table>
              <Table.Header variant="compact" sticky>
                <Table.Row>
                  <Table.Head>Name</Table.Head>
                  <Table.Head>Images</Table.Head>
                  <Table.Head>Predictions</Table.Head>
                  <Table.Head>Decisions</Table.Head>
                  <Table.Head>Errors</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {sidecarProjects.map((project) => {
                  const name = project.name || basename(project.project);
                  return (
                    <Table.Row
                      key={project.project}
                      className="queue-table-row"
                      variant={name === sidecarProject ? "selected" : "default"}
                      tabIndex={0}
                      onClick={() => onSelectProject(name)}
                    >
                      <Table.Cell>{name}</Table.Cell>
                      <Table.Cell>{project.manifest_count}</Table.Cell>
                      <Table.Cell>{project.prediction_count}</Table.Cell>
                      <Table.Cell>{project.review?.decisions ?? 0}</Table.Cell>
                      <Table.Cell>{project.failed_count}</Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
            {!sidecarProjects.length ? <div className="empty-result">No projects</div> : null}
          </div>
        </section>

        <section className="queue-section">
          <div className="queue-section-head">
            <h2>Summary</h2>
            <span className={`status-chip ${validationStatusClass(validation.status)}`}>{validation.status}</span>
          </div>
          <div className="project-summary-list">
            <SummaryLine label="project" value={sidecarSummary ? basename(sidecarSummary.project) : "none"} />
            <SummaryLine label="manifest" value={sidecarSummary?.manifest_count ?? 0} />
            <SummaryLine label="predictions" value={sidecarSummary?.prediction_count ?? 0} />
            <SummaryLine label="failed" value={sidecarSummary?.failed_count ?? 0} />
            <SummaryLine label="manual labels" value={sidecarSummary?.review?.manual_label_files ?? 0} />
            <SummaryLine label="decisions" value={sidecarSummary?.review?.decisions ?? 0} />
            <SummaryLine label="precision" value={ratioFromUnknown(sidecarSummary?.evaluation?.precision)} />
            <SummaryLine label="recall" value={ratioFromUnknown(sidecarSummary?.evaluation?.recall)} />
            <SummaryLine label="local images" value={`${validation.summary.localImages}/${validation.summary.manifestImages}`} />
            <SummaryLine label="final labels" value={validation.summary.finalLabels} />
            <SummaryLine label="stale decisions" value={validation.summary.staleDecisions} />
          </div>
        </section>
      </div>

      <section className="queue-section">
        <div className="queue-section-head">
          <h2>Validation</h2>
          <span>{validation.errors} errors / {validation.warnings} warnings</span>
        </div>
        <div className="issue-list validation-issue-list">
          {validation.issues.slice(0, 24).map((issue, index) => (
            <div key={`${issue.code}-${index}`}>
              <span className={`status-chip ${validationStatusClass(issue.severity)}`}>{issue.severity}</span>
              <code>{issue.code}</code>
              <span>{issue.message}</span>
              {issue.detail ? <span>{issue.detail}</span> : null}
            </div>
          ))}
          {!validation.issues.length ? <div className="empty-result">No validation issues</div> : null}
        </div>
      </section>
    </section>
  );
}

function SummaryLine({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function QueuePreview({
  item,
  rerunBusy,
  batchRunning,
  defaultPixels,
  defaultSide,
  maxPixels,
  maxSide,
  onRerunItem,
}: {
  item: BatchItem | null;
  rerunBusy: boolean;
  batchRunning: boolean;
  defaultPixels: number;
  defaultSide: number;
  maxPixels: number;
  maxSide: number;
  onRerunItem: (item: BatchItem, options: ManualRerunOptions) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [rerunPixels, setRerunPixels] = useState(defaultPixels);
  const [rerunSide, setRerunSide] = useState(defaultSide);
  const urlCacheRef = useRef<Array<{ file: File; url: string }>>([]);
  const sizeCacheRef = useRef(new WeakMap<File, { width: number; height: number }>());

  useEffect(() => {
    return () => {
      for (const cached of urlCacheRef.current) URL.revokeObjectURL(cached.url);
      urlCacheRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!item?.file) {
      setUrl(null);
      setSize({ width: 0, height: 0 });
      return;
    }
    const nextUrl = cachedObjectUrl(urlCacheRef.current, item.file);
    setUrl(nextUrl);
    setSize(sizeCacheRef.current.get(item.file) ?? { width: 0, height: 0 });
  }, [item?.file]);

  useEffect(() => {
    setRerunPixels(item?.result?.input.max_inference_pixels ?? defaultPixels);
    setRerunSide(item?.result?.input.max_inference_side ?? defaultSide);
  }, [defaultPixels, defaultSide, item?.id, item?.result?.input.max_inference_pixels, item?.result?.input.max_inference_side]);

  const overlaySize = item?.result?.image.source_width && item.result.image.source_height
    ? { width: item.result.image.source_width, height: item.result.image.source_height }
    : item?.result?.image.width && item.result.image.height
      ? { width: item.result.image.width, height: item.result.image.height }
      : size;
  const updateRerunPixels = (value: number) => {
    if (!Number.isFinite(value)) return;
    setRerunPixels(Math.max(MIN_FAST_INFERENCE_PIXELS, Math.min(maxPixels, Math.round(value))));
  };
  const updateRerunSide = (value: number) => {
    if (!Number.isFinite(value)) return;
    setRerunSide(Math.max(256, Math.min(maxSide, Math.round(value))));
  };

  return (
    <aside className="queue-preview">
      <div className="panel-heading">
        <h2>Preview</h2>
        <span>{item?.entry.image_id || "none"}</span>
      </div>
      <div className="preview-stats">
        <SummaryLine label="pass" value={item?.stage || "n/a"} />
        <SummaryLine label="total" value={formatMs(item?.result?.timing.total_ms)} />
        <SummaryLine label="model" value={formatMs(item?.result?.timing.model_ms)} />
        <SummaryLine label="infer size" value={formatInferenceSize(item?.result)} />
      </div>
      {url ? (
        <div className="queue-preview-stage">
          <div className="queue-preview-image-wrap">
            <img
              src={url}
              alt=""
              decoding="async"
              onLoad={(event) => {
                const next = {
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                };
                const loadedFile = item?.file;
                if (loadedFile) sizeCacheRef.current.set(loadedFile, next);
                setSize((current) => {
                  return current.width === next.width && current.height === next.height ? current : next;
                });
              }}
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
      <div className="preview-rerun">
        <div className="preview-rerun-head">
          <h3>Manual rerun</h3>
          <Button
            size="sm"
            variant="primary"
            icon={<RefreshCw size={14} />}
            loading={rerunBusy}
            disabled={!item || rerunBusy}
            onClick={() => {
              if (!item) return;
              onRerunItem(item, {
                maxInferencePixels: rerunPixels,
                maxInferenceSide: rerunSide,
              });
            }}
          >
            {batchRunning ? "Queue" : "Rerun"}
          </Button>
        </div>
        <div className="preview-rerun-grid">
          <Input
            label="Pixels"
            size="sm"
            type="number"
            min={MIN_FAST_INFERENCE_PIXELS}
            max={maxPixels}
            step={65536}
            value={rerunPixels}
            disabled={!item || rerunBusy}
            onChange={(event) => updateRerunPixels(Number(event.currentTarget.value))}
          />
          <Input
            label="Long side"
            size="sm"
            type="number"
            min={256}
            max={maxSide}
            step={64}
            value={rerunSide}
            disabled={!item || rerunBusy}
            onChange={(event) => updateRerunSide(Number(event.currentTarget.value))}
          />
        </div>
      </div>
    </aside>
  );
}

function cachedObjectUrl(cache: Array<{ file: File; url: string }>, file: File) {
  const existingIndex = cache.findIndex((item) => item.file === file);
  if (existingIndex >= 0) {
    const [existing] = cache.splice(existingIndex, 1);
    cache.push(existing);
    return existing.url;
  }
  const created = { file, url: URL.createObjectURL(file) };
  cache.push(created);
  while (cache.length > 24) {
    const stale = cache.shift();
    if (stale) URL.revokeObjectURL(stale.url);
  }
  return created.url;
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

function progressFromCounts(counts: ReturnType<typeof countBatch>) {
  const total = counts.pending + counts.running + counts.completed + counts.failed + counts.skipped;
  const done = counts.completed + counts.failed + counts.skipped;
  return {
    total,
    done,
    percent: total ? Math.round((done / total) * 100) : 0,
  };
}

function isRunnableBatchItem(item: BatchItem) {
  return Boolean(item.file) && item.status !== "completed" && item.status !== "skipped" && item.status !== "running";
}

function batchQueueKey(item: BatchItem) {
  return `${item.id}:${item.rerunRequestId || "base"}`;
}

function normalizeManualRerunOptions(options: ManualRerunOptions) {
  return {
    maxInferencePixels: Math.max(0, Math.round(options.maxInferencePixels)),
    maxInferenceSide: Math.max(0, Math.round(options.maxInferenceSide)),
  };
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

function filterActiveReviewHistory(history: ReviewDecisionHistoryEntry[], activeDecisions: ReviewDecision[]) {
  const activeMatchIds = new Set(activeDecisions.map((decision) => decision.matchId));
  return history.flatMap((entry) => {
    const applied = entry.applied.filter((decision) => activeMatchIds.has(decision.matchId));
    const replaced = entry.replaced.filter((decision) => activeMatchIds.has(decision.matchId));
    if (!applied.length && !replaced.length) return [];
    return [{ ...entry, applied, replaced, matchIds: entry.matchIds.filter((id) => activeMatchIds.has(id)) }];
  });
}

function basename(path: string) {
  return path.replace(/\\/g, "/").split("/").filter(Boolean).pop() || path;
}

function ratioFromUnknown(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value * 100)}%` : "0%";
}

function formatGpuMemory(gpu: NonNullable<HealthResponse["gpu"]>) {
  if (typeof gpu.memory_reserved_mb !== "number" || typeof gpu.memory_total_mb !== "number") return "";
  return `(${Math.round(gpu.memory_reserved_mb)}/${Math.round(gpu.memory_total_mb)} MB)`;
}

function validationStatusClass(value: string) {
  if (value === "ok" || value === "info") return "completed";
  if (value === "warning") return "fn";
  return "failed";
}

async function loadSidecarProjectRecords(config: { baseUrl: string; token: string }, project: string) {
  const records: ProjectRecord[] = [];
  for (const status of ["completed", "skipped", "failed", "pending", "running"] as BatchItem["status"][]) {
    const file = await readProjectSidecarFileOptional(config, project, `run_state/${status}.jsonl`);
    if (!file) continue;
    records.push(...parseJsonl<ProjectRecord>(file.content));
  }
  return records;
}

function recordsToBatchItems(records: ProjectRecord[]): BatchItem[] {
  return records.map((record, index) => {
    const entry = record.entry ?? {
      image_id: record.image_id,
      path: record.path,
    };
    const status = normalizeBatchStatus(record.status);
    const error = typeof record.error === "string" ? record.error : record.error?.message;
    return {
      id: `${safeFileName(entry.image_id)}_${index}`,
      entry,
      status,
      attempts: Number(record.attempts) || 0,
      stage: record.stage,
      sourceHash: record.source_image_sha256 || entry.source_image_sha256,
      inferenceHash: record.inference_image_sha256 || record.result?.image?.inference_image_sha256,
      result: record.result ?? undefined,
      error,
    };
  });
}

function normalizeBatchStatus(value: unknown): BatchItem["status"] {
  if (value === "running") return "pending";
  if (value === "completed" || value === "failed" || value === "skipped" || value === "pending") return value;
  return "pending";
}

function parseJsonl<T>(text: string): T[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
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
  return reviewSnapshotFromText(text);
}

function reviewSnapshotFromText(text: string): ReviewProjectSnapshot | null {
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
    finalLabelEdits: Array.isArray(parsed.finalLabelEdits) ? parsed.finalLabelEdits : [],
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
  validation?: ProjectValidationReport;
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
    { path: "eval/validation.json", content: `${JSON.stringify(context.validation ?? null, null, 2)}\n` },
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
    stage: item.stage,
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
