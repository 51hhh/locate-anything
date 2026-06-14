type StoredDirectoryHandle = {
  kind: "directory";
  name: string;
  queryPermission?: (descriptor?: { mode: "read" }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode: "read" }) => Promise<PermissionState>;
  entries?: () => AsyncIterable<[string, StoredHandle]>;
  values?: () => AsyncIterable<StoredHandle>;
};

type StoredFileHandle = {
  kind: "file";
  name: string;
  getFile: () => Promise<File>;
};

type StoredHandle = StoredDirectoryHandle | StoredFileHandle;

type WindowWithDirectoryPicker = Window & {
  showDirectoryPicker?: (options?: { mode?: "read" | "readwrite" }) => Promise<StoredDirectoryHandle>;
};

export type DirectoryRestoreResult =
  | { status: "ok"; files: File[] }
  | { status: "missing" }
  | { status: "permission" }
  | { status: "unsupported" };

const DB_NAME = "locate-anything-file-handles";
const DB_VERSION = 1;
const STORE_NAME = "handles";
const IMAGE_DIRECTORY_KEY = "image-directory";

export function canPickImageDirectory() {
  return typeof window !== "undefined" && typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === "function";
}

export async function pickImageDirectoryFiles(): Promise<File[]> {
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!picker) throw new Error("Directory picker is not supported by this browser.");
  const handle = await picker({ mode: "read" });
  await saveImageDirectoryHandle(handle);
  return collectDirectoryFiles(handle);
}

export async function restoreImageDirectoryFiles(requestPermission: boolean): Promise<DirectoryRestoreResult> {
  if (!canPickImageDirectory()) return { status: "unsupported" };
  const handle = await loadImageDirectoryHandle();
  if (!handle) return { status: "missing" };
  const permission = await ensureReadPermission(handle, requestPermission);
  if (permission !== "granted") return { status: "permission" };
  return { status: "ok", files: await collectDirectoryFiles(handle) };
}

async function saveImageDirectoryHandle(handle: StoredDirectoryHandle) {
  const db = await openHandleDb();
  if (!db) return;
  const tx = db.transaction(STORE_NAME, "readwrite");
  tx.objectStore(STORE_NAME).put(handle, IMAGE_DIRECTORY_KEY);
  await transactionToPromise(tx);
  db.close();
}

async function loadImageDirectoryHandle(): Promise<StoredDirectoryHandle | null> {
  const db = await openHandleDb();
  if (!db) return null;
  const tx = db.transaction(STORE_NAME, "readonly");
  const value = await requestToPromise<unknown>(tx.objectStore(STORE_NAME).get(IMAGE_DIRECTORY_KEY));
  db.close();
  return isDirectoryHandle(value) ? value : null;
}

async function ensureReadPermission(handle: StoredDirectoryHandle, requestPermission: boolean) {
  if (!handle.queryPermission) return "granted";
  const current = await handle.queryPermission({ mode: "read" });
  if (current === "granted" || !requestPermission || !handle.requestPermission) return current;
  return handle.requestPermission({ mode: "read" });
}

async function collectDirectoryFiles(handle: StoredDirectoryHandle) {
  const files: File[] = [];
  await walkDirectory(handle, "", files);
  return files;
}

async function walkDirectory(handle: StoredDirectoryHandle, prefix: string, files: File[]) {
  for await (const [name, child] of directoryEntries(handle)) {
    const relative = prefix ? `${prefix}/${name}` : name;
    if (child.kind === "directory") {
      await walkDirectory(child, relative, files);
    } else if (child.kind === "file") {
      const file = await child.getFile();
      attachRelativePath(file, relative);
      files.push(file);
    }
  }
}

async function* directoryEntries(handle: StoredDirectoryHandle): AsyncIterable<[string, StoredHandle]> {
  if (handle.entries) {
    yield* handle.entries();
    return;
  }
  if (handle.values) {
    for await (const child of handle.values()) {
      yield [child.name, child];
    }
  }
}

function attachRelativePath(file: File, relativePath: string) {
  try {
    Object.defineProperty(file, "webkitRelativePath", {
      configurable: true,
      value: relativePath,
    });
  } catch {
    try {
      (file as File & { webkitRelativePath?: string }).webkitRelativePath = relativePath;
    } catch {
      // The basename fallback still works when the browser rejects the expando.
    }
  }
}

function isDirectoryHandle(value: unknown): value is StoredDirectoryHandle {
  return Boolean(value && typeof value === "object" && (value as Partial<StoredDirectoryHandle>).kind === "directory");
}

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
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

function transactionToPromise(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}
