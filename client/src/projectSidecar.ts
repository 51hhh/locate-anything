export type SidecarConfig = {
  baseUrl: string;
  token: string;
};

export type SidecarProjectSummary = {
  name?: string;
  project: string;
  exists: boolean;
  counts: Record<string, number>;
  manifest_count: number;
  prediction_count: number;
  failed_count: number;
  files: Record<string, boolean>;
  review?: {
    saved_at?: string;
    iou_threshold?: number;
    quality_policy?: unknown;
    manual_label_files: number;
    decisions: number;
  } | null;
  evaluation?: Record<string, unknown> | null;
};

export type SidecarHealth = {
  status: string;
  service: string;
  root: string;
};

export type SidecarProjectFile = {
  project: string;
  path: string;
  content: string;
};

export type ProjectFilePayload = {
  path: string;
  content: string;
};

export async function checkProjectSidecar(config: SidecarConfig): Promise<SidecarHealth> {
  return sidecarRequest(config, "/health");
}

export async function listProjectSidecarProjects(config: SidecarConfig): Promise<SidecarProjectSummary[]> {
  const response = await sidecarRequest<{ projects: SidecarProjectSummary[] }>(config, "/projects");
  return response.projects;
}

export async function getProjectSidecarSummary(config: SidecarConfig, project: string): Promise<SidecarProjectSummary> {
  return sidecarRequest(config, `/project?project=${encodeURIComponent(project)}`);
}

export async function readProjectSidecarFile(config: SidecarConfig, project: string, file: string): Promise<SidecarProjectFile> {
  return sidecarRequest(config, `/project/file?project=${encodeURIComponent(project)}&file=${encodeURIComponent(file)}`);
}

export async function readProjectSidecarFileOptional(config: SidecarConfig, project: string, file: string): Promise<SidecarProjectFile | null> {
  try {
    return await readProjectSidecarFile(config, project, file);
  } catch (err) {
    if (err instanceof Error && err.message.includes("NOT_FOUND")) return null;
    throw err;
  }
}

export async function saveProjectSidecarFiles(
  config: SidecarConfig,
  project: string,
  files: ProjectFilePayload[],
): Promise<{ project: string; written: string[]; summary: SidecarProjectSummary }> {
  return sidecarRequest(config, "/project/save", {
    method: "POST",
    body: JSON.stringify({ project, files }),
  });
}

function sidecarRequest<T>(config: SidecarConfig, path: string, init: RequestInit = {}): Promise<T> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  headers.set("Authorization", `Bearer ${config.token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  return fetch(`${baseUrl}${path}`, { ...init, headers })
    .then(async (response) => {
      const payload = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } | T | null;
      if (!response.ok) {
        const error = payload && typeof payload === "object" && "error" in payload ? payload.error : null;
        throw new Error(`${error?.code ?? response.status}: ${error?.message ?? response.statusText}`);
      }
      return payload as T;
    });
}

function normalizeBaseUrl(value: string) {
  const clean = value.trim().replace(/\/+$/, "");
  return clean || "http://127.0.0.1:8765";
}
