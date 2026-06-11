export type TaskName = "Detection" | "Grounding" | "OCR" | "GUI" | "Pointing";
export type DecodingMode = "fast" | "hybrid" | "slow";

export type TaskDefault = {
  mode: DecodingMode;
  max_new_tokens: number;
  point_mode: boolean;
  output: "rectangle" | "point";
};

export type HealthResponse = {
  status: "ok" | "error";
  model_loaded: boolean;
  model_name: string;
  device: string;
  queue_depth: number;
};

export type CapabilitiesResponse = {
  model: {
    name: string;
    version: string | null;
  };
  tasks: TaskName[];
  decoding_modes: DecodingMode[];
  max_new_tokens: {
    min: number;
    max: number;
    step: number;
  };
  task_defaults: Record<TaskName, TaskDefault>;
  supports_batch: boolean;
  supports_video: boolean;
  output_types: string[];
};

export type ApiErrorPayload = {
  request_id?: string;
  status: "error";
  error: {
    code: string;
    message: string;
    retryable: boolean;
  };
};

export type Detection = {
  type: "box";
  label: string;
  bbox_xyxy: [number, number, number, number];
  bbox_norm_1000: [number, number, number, number];
  score: number | null;
};

export type PointResult = {
  type: "point";
  label: string;
  point_xy?: [number, number];
  point_norm_1000: [number, number];
  score?: number | null;
};

export type InferenceResponse = {
  request_id: string;
  status: "ok";
  image: {
    width: number;
    height: number;
    source_width: number;
    source_height: number;
    inference_width: number;
    inference_height: number;
    source_image_sha256?: string;
    inference_image_sha256?: string;
  };
  input: {
    task: TaskName;
    category: string;
    mode: DecodingMode;
    point_mode: boolean;
    max_new_tokens: number;
  };
  prompt: string;
  detections: Detection[];
  points: PointResult[];
  raw?: string | null;
  parse_warnings: string[];
  timing: {
    total_ms: number;
    model_ms?: number;
  };
  error: null;
};

export type InferImageRequest = {
  image: File;
  requestId: string;
  task: TaskName;
  category: string;
  mode: DecodingMode;
  pointMode: boolean;
  maxNewTokens: number;
  returnRaw: boolean;
};
