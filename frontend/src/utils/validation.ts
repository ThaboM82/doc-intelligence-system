/**
 * Input validation helpers (forms, uploads, queries).
 * Path: frontend/src/components/utils/validation.ts
 */
import { RAG, UPLOAD } from "./constants";
import { extensionOf } from "./formatters";

export interface ValidationResult {
  ok: boolean;
  message?: string;
  field?: string;
}

export function ok(): ValidationResult {
  return { ok: true };
}

export function fail(message: string, field?: string): ValidationResult {
  return { ok: false, message, field };
}

export function required(
  value: unknown,
  field = "field"
): ValidationResult {
  if (value == null) return fail(`${field} is required.`, field);
  if (typeof value === "string" && !value.trim()) {
    return fail(`${field} is required.`, field);
  }
  return ok();
}

export function minLength(
  value: string,
  min: number,
  field = "field"
): ValidationResult {
  if (String(value ?? "").trim().length < min) {
    return fail(`${field} must be at least ${min} characters.`, field);
  }
  return ok();
}

export function maxLength(
  value: string,
  max: number,
  field = "field"
): ValidationResult {
  if (String(value ?? "").length > max) {
    return fail(`${field} must be at most ${max} characters.`, field);
  }
  return ok();
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? "").trim());
}

export function validateEmail(
  value: string,
  field = "email"
): ValidationResult {
  const v = String(value ?? "").trim();
  if (!v) return fail(`${field} is required.`, field);
  if (!isEmail(v)) return fail(`Enter a valid ${field}.`, field);
  return ok();
}

export function validateQuery(
  query: string,
  options?: { max?: number; field?: string }
): ValidationResult {
  const field = options?.field ?? "query";
  const max = options?.max ?? RAG.MAX_QUERY_LENGTH;
  const r = required(query, field);
  if (!r.ok) return r;
  return maxLength(query, max, field);
}

export function validateMessage(
  content: string,
  options?: { max?: number }
): ValidationResult {
  return validateQuery(content, {
    max: options?.max ?? RAG.MAX_MESSAGE_LENGTH,
    field: "message",
  });
}

export function validateFile(
  file: File | Blob,
  options?: {
    maxBytes?: number;
    allowedExtensions?: readonly string[];
    filename?: string;
  }
): ValidationResult {
  const name =
    options?.filename ||
    (typeof File !== "undefined" && file instanceof File
      ? file.name
      : "file");
  const max = options?.maxBytes ?? UPLOAD.MAX_BYTES;
  const allowed = options?.allowedExtensions ?? UPLOAD.ALLOWED_EXTENSIONS;

  if (file.size <= 0) return fail("File is empty.", "file");
  if (file.size > max) {
    return fail(
      `File exceeds ${Math.round(max / (1024 * 1024))}MB limit.`,
      "file"
    );
  }
  const ext = extensionOf(name);
  if (ext && allowed.length && !allowed.includes(ext as never)) {
    return fail(
      `Unsupported type '${ext}'. Allowed: ${allowed.join(", ")}`,
      "file"
    );
  }
  return ok();
}

export function validateFiles(
  files: Array<File | Blob>,
  options?: {
    maxBytes?: number;
    maxFiles?: number;
    allowedExtensions?: readonly string[];
  }
): ValidationResult {
  const maxFiles = options?.maxFiles ?? UPLOAD.MAX_FILES_PER_BATCH;
  if (!files.length) return fail("Select at least one file.", "files");
  if (files.length > maxFiles) {
    return fail(`At most ${maxFiles} files per batch.`, "files");
  }
  for (const file of files) {
    const r = validateFile(file, options);
    if (!r.ok) return r;
  }
  return ok();
}

export function validateUuid(
  value: string,
  field = "id"
): ValidationResult {
  const v = String(value ?? "").trim();
  if (!v) return fail(`${field} is required.`, field);
  if (v.length < 4 || v.includes(" ")) {
    return fail(`${field} is invalid.`, field);
  }
  return ok();
}

export function clampNumber(
  value: number,
  min: number,
  max: number
): number {
  return Math.min(max, Math.max(min, value));
}

export function allOk(...results: ValidationResult[]): ValidationResult {
  for (const r of results) {
    if (!r.ok) return r;
  }
  return ok();
}