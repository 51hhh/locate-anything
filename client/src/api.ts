import type {
  ApiErrorPayload,
  CapabilitiesResponse,
  HealthResponse,
  InferImageRequest,
  InferenceResponse,
} from "./types";

export class LocateApiError extends Error {
  code: string;
  retryable: boolean;
  status: number;

  constructor(message: string, code: string, retryable: boolean, status: number) {
    super(message);
    this.name = "LocateApiError";
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

const normalizeServer = (server: string) => server.replace(/\/+$/, "");

async function readJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = await readJson<T | ApiErrorPayload>(response);

  if (!response.ok) {
    const apiPayload = payload as ApiErrorPayload | null;
    const apiError = apiPayload?.error;
    throw new LocateApiError(
      apiError?.message || `HTTP ${response.status}`,
      apiError?.code || `HTTP_${response.status}`,
      Boolean(apiError?.retryable),
      response.status,
    );
  }

  if (!payload) {
    throw new LocateApiError("response body is not valid JSON", "INVALID_JSON", false, response.status);
  }

  return payload as T;
}

export function getHealth(server: string) {
  return requestJson<HealthResponse>(`${normalizeServer(server)}/v1/health`);
}

export function getCapabilities(server: string) {
  return requestJson<CapabilitiesResponse>(`${normalizeServer(server)}/v1/capabilities`);
}

export function inferImage(server: string, input: InferImageRequest) {
  const form = new FormData();
  form.append("image", input.image);
  form.append("request_id", input.requestId);
  form.append("task", input.task);
  form.append("category", input.category);
  form.append("mode", input.mode);
  form.append("point_mode", String(input.pointMode));
  form.append("max_new_tokens", String(input.maxNewTokens));
  form.append("return_raw", String(input.returnRaw));
  if (typeof input.maxInferencePixels === "number") {
    form.append("max_inference_pixels", String(input.maxInferencePixels));
  }
  if (typeof input.maxInferenceSide === "number") {
    form.append("max_inference_side", String(input.maxInferenceSide));
  }

  return requestJson<InferenceResponse>(`${normalizeServer(server)}/v1/infer/image`, {
    method: "POST",
    body: form,
  });
}
