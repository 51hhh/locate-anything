import type { BatchItem, ManifestEntry } from "./batch";
import type { TaskName } from "./types";

export type HistoryEntry = {
  id: string;
  imageId: string;
  task: TaskName;
  status: "completed" | "failed" | "skipped";
  boxes: number;
  points: number;
  createdAt: string;
  message?: string;
};

export type StoredBatchState = {
  batchItems: BatchItem[];
  batchStatus: string;
  batchImages: File[];
  manifestEntries: ManifestEntry[];
  manifestProvided: boolean;
  historyItems: HistoryEntry[];
};

const DB_NAME = "locate-anything-batch";
const DB_VERSION = 1;
const STORE_NAME = "batch";
const STATE_KEY = "default";

let memoryState: StoredBatchState = emptyBatchState();

export async function loadStoredBatchState(): Promise<StoredBatchState> {
  const idbState = await readIndexedDbState();
  if (idbState) {
    memoryState = normalizeState(idbState);
    return memoryState;
  }
  return memoryState;
}

export async function saveStoredBatchState(state: StoredBatchState): Promise<void> {
  memoryState = normalizeState(state);
  const db = await openBatchDb();
  if (!db) return;
  await requestToPromise(
    db.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).put(memoryState, STATE_KEY),
  );
  db.close();
}

export async function clearStoredBatchState(): Promise<void> {
  await saveStoredBatchState(emptyBatchState());
}

export function emptyBatchState(): StoredBatchState {
  return {
    batchItems: [],
    batchStatus: "No batch loaded",
    batchImages: [],
    manifestEntries: [],
    manifestProvided: false,
    historyItems: [],
  };
}

async function readIndexedDbState() {
  const db = await openBatchDb();
  if (!db) return null;
  const value = await requestToPromise<unknown>(
    db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(STATE_KEY),
  );
  db.close();
  return value ? normalizeState(value) : null;
}

function openBatchDb(): Promise<IDBDatabase | null> {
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

function normalizeState(value: unknown): StoredBatchState {
  if (!value || typeof value !== "object") return emptyBatchState();
  const parsed = value as Partial<StoredBatchState>;
  const batchItems = normalizeBatchItems(parsed.batchItems);
  const hadRunningItems = Array.isArray(parsed.batchItems)
    && parsed.batchItems.some((item) => Boolean(item && typeof item === "object" && (item as Partial<BatchItem>).status === "running"));
  return {
    batchItems,
    batchStatus: normalizeBatchStatus(parsed.batchStatus, batchItems, hadRunningItems),
    batchImages: Array.isArray(parsed.batchImages) ? parsed.batchImages.filter((file) => file instanceof File) : [],
    manifestEntries: Array.isArray(parsed.manifestEntries) ? parsed.manifestEntries : [],
    manifestProvided: Boolean(parsed.manifestProvided),
    historyItems: Array.isArray(parsed.historyItems) ? parsed.historyItems.slice(0, 200) : [],
  };
}

function normalizeBatchStatus(value: unknown, batchItems: BatchItem[], hadRunningItems: boolean) {
  if (!batchItems.length) return "No batch loaded";
  if (hadRunningItems || value === "Batch running" || value === "Stopping") {
    return "Batch restored, resume to continue";
  }
  return typeof value === "string" && value
    ? value
    : `${batchItems.length} queue items restored`;
}

function normalizeBatchItems(value: unknown): BatchItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): BatchItem[] => {
    if (!item || typeof item !== "object") return [];
    const parsed = item as Partial<BatchItem>;
    if (!parsed.entry?.image_id || !parsed.entry.path) return [];
    const status = parsed.status === "running"
      ? "pending"
      : parsed.status === "completed" || parsed.status === "failed" || parsed.status === "skipped" || parsed.status === "pending"
        ? parsed.status
        : "pending";
    return [{
      ...parsed,
      id: parsed.id || parsed.entry.image_id,
      entry: parsed.entry,
      status,
      attempts: Number(parsed.attempts) || 0,
      error: parsed.error,
    }];
  });
}
