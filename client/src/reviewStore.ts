import type {
  CategoryMappingEntry,
  EvalLabelFile,
  FinalLabelEdit,
  ReviewDecision,
  ReviewDecisionHistoryEntry,
  ReviewQualityPolicy,
} from "./evaluation";

export type StoredReviewState = {
  manualLabels: EvalLabelFile[];
  decisions: ReviewDecision[];
  iouThreshold: number;
  categoryMappings: CategoryMappingEntry[];
  decisionHistory: ReviewDecisionHistoryEntry[];
  qualityPolicy: ReviewQualityPolicy;
  finalLabelEdits: FinalLabelEdit[];
};

const DB_NAME = "locate-anything-review";
const DB_VERSION = 1;
const STORE_NAME = "project";
const STATE_KEY = "default";
const LEGACY_LOCAL_STORAGE_KEY = "la.review.v1";

let memoryState: StoredReviewState = emptyReviewState();

export async function loadStoredReviewState(): Promise<StoredReviewState> {
  const idbState = await readIndexedDbState();
  if (idbState) {
    memoryState = normalizeState(idbState);
    return memoryState;
  }

  const legacyState = readLegacyState();
  if (legacyState) {
    memoryState = normalizeState(legacyState);
    await saveStoredReviewState(memoryState);
    removeLegacyState();
    return memoryState;
  }

  return memoryState;
}

export async function saveStoredReviewState(state: StoredReviewState): Promise<void> {
  memoryState = normalizeState(state);
  const db = await openReviewDb();
  if (!db) return;
  await requestToPromise(
    db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(memoryState, STATE_KEY),
  );
  db.close();
}

export async function clearStoredReviewState(): Promise<void> {
  await saveStoredReviewState(emptyReviewState());
}

export function emptyReviewState(): StoredReviewState {
  return {
    manualLabels: [],
    decisions: [],
    iouThreshold: 0.5,
    categoryMappings: [],
    decisionHistory: [],
    qualityPolicy: {
      autoAcceptIou: 0.75,
      minBoxArea: 0,
    },
    finalLabelEdits: [],
  };
}

async function readIndexedDbState() {
  const db = await openReviewDb();
  if (!db) return null;
  const value = await requestToPromise<unknown>(
    db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(STATE_KEY),
  );
  db.close();
  return value ? normalizeState(value) : null;
}

function openReviewDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function readLegacyState() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
    if (!raw) return null;
    return normalizeState(JSON.parse(raw));
  } catch {
    return null;
  }
}

function removeLegacyState() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
    }
  } catch {
    // Ignore migration cleanup failures; the active store is IndexedDB/memory.
  }
}

function normalizeState(value: unknown): StoredReviewState {
  if (!value || typeof value !== "object") return emptyReviewState();
  const parsed = value as Partial<StoredReviewState>;
  return {
    manualLabels: Array.isArray(parsed.manualLabels) ? parsed.manualLabels : [],
    decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
    iouThreshold: typeof parsed.iouThreshold === "number" && Number.isFinite(parsed.iouThreshold)
      ? parsed.iouThreshold
      : 0.5,
    categoryMappings: Array.isArray(parsed.categoryMappings) ? parsed.categoryMappings : [],
    decisionHistory: Array.isArray(parsed.decisionHistory) ? parsed.decisionHistory : [],
    qualityPolicy: normalizeQualityPolicy(parsed.qualityPolicy),
    finalLabelEdits: Array.isArray(parsed.finalLabelEdits) ? parsed.finalLabelEdits : [],
  };
}

function normalizeQualityPolicy(value: unknown): ReviewQualityPolicy {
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
