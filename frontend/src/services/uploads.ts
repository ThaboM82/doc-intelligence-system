/**
 * Enterprise uploads service.
 * Path: frontend/src/components/services/uploads.ts
 *
 * Aligns with:
 *   POST /api/v1/documents/upload
 *   GET  /api/v1/uploads/{job_id}          (optional job tracker)
 *   GET  /api/v1/uploads                   (optional recent jobs)
 *   POST /api/v1/uploads/{job_id}/cancel   (optional)
 */
import {
  apiClient,
  ApiError,
  getApiErrorMessage,
  type ApiRequestOptions,
} from "./api";
import type { DocumentRecord } from "./documents";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type UploadStatus =
  | "queued"
  | "uploading"
  | "scanning"
  | "processing"
  | "indexed"
  | "completed"
  | "failed"
  | "rejected"
  | "quarantined"
  | "cancelled";

export interface UploadJob {
  id: string;
  document_id?: string;
  filename: string;
  status: UploadStatus | string;
  progress?: number;
  error_message?: string;
  created_at?: string;
  updated_at?: string;
  size_bytes?: number;
  content_type?: string;
}

/** Backend UploadResponse-compatible. */
export interface UploadResult {
  job?: UploadJob;
  document?: DocumentRecord;
  document_id?: string;
  filename?: string;
  status?: UploadStatus | string;
  message?: string;
  chunks_upserted?: number;
  security_scan_passed?: boolean;
  rejected?: boolean;
  reason?: string;
  quarantined?: boolean;
  warnings?: string[];
}

export type UploadRequestOptions = Pick<
  ApiRequestOptions,
  "signal" | "timeoutMs" | "noRetry" | "skipAuth" | "headers"
> & {
  fieldName?: string;
  title?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  onProgress?: (pct: number) => void;
  /** Client-side max size bytes (default 50MB). */
  maxBytes?: number;
  /** Allowed extensions including dot, e.g. [".pdf", ".docx"]. */
  allowedExtensions?: string[];
};

export interface UploadValidationError {
  file: string;
  reason: string;
}

export interface UploadManyResult {
  results: Array<UploadResult | null>;
  errors: Array<{ index: number; error: string; filename?: string }>;
  succeeded: number;
  failed: number;
}

export { getApiErrorMessage, ApiError };

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
const DEFAULT_ALLOWED = [
  ".pdf",
  ".txt",
  ".md",
  ".docx",
  ".doc",
  ".csv",
  ".xlsx",
  ".xls",
  ".pptx",
  ".html",
  ".json",
  ".log",
];

const TERMINAL_STATUSES = new Set([
  "completed",
  "indexed",
  "failed",
  "rejected",
  "quarantined",
  "cancelled",
]);

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

function fileNameOf(file: File | Blob, fallback?: string): string {
  if (fallback) return fallback;
  if (typeof File !== "undefined" && file instanceof File && file.name) {
    return file.name;
  }
  return "upload.bin";
}

export function validateFile(
  file: File | Blob,
  options?: UploadRequestOptions & { filename?: string }
): UploadValidationError | null {
  const name = fileNameOf(file, options?.filename);
  const max = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const allowed = options?.allowedExtensions ?? DEFAULT_ALLOWED;

  if (file.size <= 0) {
    return { file: name, reason: "Empty file." };
  }
  if (file.size > max) {
    return {
      file: name,
      reason: `File exceeds ${Math.round(max / (1024 * 1024))}MB limit.`,
    };
  }
  const ext = extOf(name);
  if (ext && allowed.length && !allowed.includes(ext)) {
    return {
      file: name,
      reason: `Unsupported type '${ext}'. Allowed: ${allowed.join(", ")}`,
    };
  }
  return null;
}

export function validateFiles(
  files: Array<File | Blob>,
  options?: UploadRequestOptions
): UploadValidationError[] {
  const errors: UploadValidationError[] = [];
  for (const file of files) {
    const err = validateFile(file, options);
    if (err) errors.push(err);
  }
  return errors;
}

function buildForm(
  file: File | Blob,
  options?: UploadRequestOptions,
  filename?: string
): FormData {
  const form = new FormData();
  const field = options?.fieldName || "file";
  const name = fileNameOf(file, filename);
  form.append(field, file, name);
  if (options?.title) form.append("title", options.title);
  if (options?.tags?.length) form.append("tags", options.tags.join(","));
  if (options?.metadata) {
    form.append("metadata", JSON.stringify(options.metadata));
  }
  return form;
}

function normalizeJob(raw: Record<string, unknown>): UploadJob {
  return {
    id: String(raw.id ?? raw.job_id ?? ""),
    document_id:
      raw.document_id != null ? String(raw.document_id) : undefined,
    filename: String(raw.filename ?? raw.name ?? ""),
    status: String(raw.status ?? "queued") as UploadStatus,
    progress: typeof raw.progress === "number" ? raw.progress : undefined,
    error_message:
      raw.error_message != null
        ? String(raw.error_message)
        : raw.error != null
          ? String(raw.error)
          : undefined,
    created_at: raw.created_at != null ? String(raw.created_at) : undefined,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : undefined,
    size_bytes:
      typeof raw.size_bytes === "number"
        ? raw.size_bytes
        : typeof raw.size === "number"
          ? raw.size
          : undefined,
    content_type:
      raw.content_type != null ? String(raw.content_type) : undefined,
  };
}

function normalizeResult(raw: unknown, fallbackName?: string): UploadResult {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const status = String(obj.status ?? "completed") as UploadStatus;
  const document_id =
    obj.document_id != null
      ? String(obj.document_id)
      : obj.id != null
        ? String(obj.id)
        : undefined;

  let document: DocumentRecord | undefined;
  if (obj.document && typeof obj.document === "object") {
    const d = obj.document as Record<string, unknown>;
    document = {
      id: String(d.id ?? d.document_id ?? document_id ?? ""),
      document_id: String(d.document_id ?? d.id ?? document_id ?? ""),
      filename: String(d.filename ?? fallbackName ?? ""),
      status: String(d.status ?? status),
      security_scan_passed:
        typeof d.security_scan_passed === "boolean"
          ? d.security_scan_passed
          : undefined,
      chunks_upserted:
        typeof d.chunks_upserted === "number" ? d.chunks_upserted : undefined,
    };
  }

  return {
    document_id,
    filename: obj.filename != null ? String(obj.filename) : fallbackName,
    status,
    message: obj.message != null ? String(obj.message) : undefined,
    chunks_upserted:
      typeof obj.chunks_upserted === "number"
        ? obj.chunks_upserted
        : undefined,
    security_scan_passed:
      typeof obj.security_scan_passed === "boolean"
        ? obj.security_scan_passed
        : undefined,
    rejected: status === "rejected" || obj.rejected === true,
    quarantined: status === "quarantined" || obj.quarantined === true,
    reason:
      obj.reason != null
        ? String(obj.reason)
        : obj.error_message != null
          ? String(obj.error_message)
          : undefined,
    warnings: Array.isArray(obj.warnings)
      ? obj.warnings.map(String)
      : undefined,
    document,
    job:
      obj.job && typeof obj.job === "object"
        ? normalizeJob(obj.job as Record<string, unknown>)
        : undefined,
  };
}

function isMissingRoute(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 404 || err.status === 405 || err.status === 501)
  );
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

const UploadsService = {
  async upload(
    file: File | Blob,
    options?: UploadRequestOptions & { filename?: string }
  ): Promise<UploadResult> {
    const filename = fileNameOf(file, options?.filename);

    const validation = validateFile(file, { ...options, filename });
    if (validation) {
      throw new ApiError(validation.reason, {
        code: "validation",
        details: validation,
      });
    }

    if (options?.signal?.aborted) {
      throw new ApiError("Upload cancelled.", { code: "cancelled" });
    }

    const form = buildForm(file, options, filename);
    const raw = await apiClient.upload<unknown>(
      "/api/v1/documents/upload",
      form,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs ?? 120_000,
        noRetry: options?.noRetry ?? true,
        skipAuth: options?.skipAuth,
        headers: options?.headers,
      }
    );

    const result = normalizeResult(raw, filename);
    if (result.status === "completed" || result.status === "indexed") {
      options?.onProgress?.(100);
    }
    return result;
  },

  async uploadMany(
    files: Array<File | Blob>,
    options?: UploadRequestOptions & {
      concurrency?: number;
      stopOnError?: boolean;
      onFileDone?: (result: UploadResult, index: number) => void;
      onFileError?: (error: unknown, index: number) => void;
      onFileStart?: (index: number, filename: string) => void;
    }
  ): Promise<UploadManyResult> {
    const results: Array<UploadResult | null> = new Array(files.length).fill(
      null
    );
    const errors: Array<{ index: number; error: string; filename?: string }> =
      [];
    const concurrency = Math.max(1, options?.concurrency ?? 1);
    let cursor = 0;
    let stop = false;

    async function worker() {
      while (cursor < files.length && !stop) {
        const index = cursor++;
        const file = files[index];
        const filename = fileNameOf(file);
        options?.onFileStart?.(index, filename);
        try {
          const result = await UploadsService.upload(file, options);
          results[index] = result;
          options?.onFileDone?.(result, index);
        } catch (err) {
          errors.push({
            index,
            error: getApiErrorMessage(err),
            filename,
          });
          options?.onFileError?.(err, index);
          if (options?.stopOnError) {
            stop = true;
            throw err;
          }
        }
      }
    }

    const workers = Array.from(
      { length: Math.min(concurrency, files.length) },
      () => worker()
    );

    if (options?.stopOnError) {
      try {
        await Promise.all(workers);
      } catch {
        /* collected in errors */
      }
    } else {
      await Promise.all(workers);
    }

    return {
      results,
      errors,
      succeeded: results.filter(Boolean).length,
      failed: errors.length,
    };
  },

  validate(
    file: File | Blob,
    options?: UploadRequestOptions & { filename?: string }
  ): UploadValidationError | null {
    return validateFile(file, options);
  },

  validateMany(
    files: Array<File | Blob>,
    options?: UploadRequestOptions
  ): UploadValidationError[] {
    return validateFiles(files, options);
  },

  async getJob(
    jobId: string,
    options?: UploadRequestOptions
  ): Promise<UploadJob> {
    const id = String(jobId || "").trim();
    if (!id) throw new ApiError("Missing job id.", { code: "validation" });
    const raw = await apiClient.get<Record<string, unknown>>(
      `/api/v1/uploads/${encodeURIComponent(id)}`,
      {
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
        noRetry: options?.noRetry,
        skipAuth: options?.skipAuth,
        headers: options?.headers,
      }
    );
    return normalizeJob(raw);
  },

  async listJobs(
    query?: { limit?: number; status?: string },
    options?: UploadRequestOptions
  ): Promise<{ items: UploadJob[]; total?: number }> {
    try {
      const raw = await apiClient.get<unknown>("/api/v1/uploads", {
        params: {
          limit: query?.limit,
          status: query?.status,
        },
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
        noRetry: options?.noRetry,
        skipAuth: options?.skipAuth,
        headers: options?.headers,
      });
      const obj =
        raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const list =
        (Array.isArray(obj.items) && obj.items) ||
        (Array.isArray(obj.jobs) && obj.jobs) ||
        (Array.isArray(raw) ? raw : []);
      const items = (list as Record<string, unknown>[]).map(normalizeJob);
      return {
        items,
        total: typeof obj.total === "number" ? obj.total : items.length,
      };
    } catch (err) {
      if (isMissingRoute(err)) return { items: [], total: 0 };
      throw err;
    }
  },

  async waitForJob(
    jobId: string,
    options?: UploadRequestOptions & {
      intervalMs?: number;
      timeoutMs?: number;
    }
  ): Promise<UploadJob> {
    const interval = options?.intervalMs ?? 1500;
    const deadline = Date.now() + (options?.timeoutMs ?? 180_000);
    let job = await this.getJob(jobId, options);

    while (
      !TERMINAL_STATUSES.has(String(job.status).toLowerCase()) &&
      Date.now() < deadline
    ) {
      if (options?.signal?.aborted) {
        throw new ApiError("Upload wait cancelled.", { code: "cancelled" });
      }
      await new Promise((r) => setTimeout(r, interval));
      job = await this.getJob(jobId, options);
      if (job.progress != null) options?.onProgress?.(job.progress);
    }
    return job;
  },

  async cancelJob(
    jobId: string,
    options?: UploadRequestOptions
  ): Promise<UploadJob> {
    const id = String(jobId || "").trim();
    if (!id) throw new ApiError("Missing job id.", { code: "validation" });
    try {
      const raw = await apiClient.post<Record<string, unknown>>(
        `/api/v1/uploads/${encodeURIComponent(id)}/cancel`,
        {},
        options
      );
      return normalizeJob(raw);
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      return {
        id,
        filename: "",
        status: "cancelled",
      };
    }
  },

  async uploadAndWait(
    file: File | Blob,
    options?: UploadRequestOptions & {
      filename?: string;
      waitTimeoutMs?: number;
      pollIntervalMs?: number;
    }
  ): Promise<UploadResult> {
    const result = await this.upload(file, options);
    const jobId = result.job?.id;
    if (!jobId) return result;

    const job = await this.waitForJob(jobId, {
      ...options,
      timeoutMs: options?.waitTimeoutMs ?? options?.timeoutMs ?? 180_000,
      intervalMs: options?.pollIntervalMs,
    });

    return {
      ...result,
      job,
      status: job.status,
      document_id: job.document_id ?? result.document_id,
      rejected: job.status === "rejected",
      quarantined: job.status === "quarantined",
      reason: job.error_message ?? result.reason,
    };
  },
};

export default UploadsService;