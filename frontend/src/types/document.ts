/**
 * Document library types — enterprise production-ready.
 * Path: frontend/src/components/types/document.ts
 *
 * Aligns with documents / uploads services and DocumentsPage.
 */

import type {
  EntityId,
  ISODateTime,
  Paginated,
  PaginationParams,
  SortParams,
} from "./api";
import type { MimeType } from "./common";

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export type DocumentStatus =
  | "pending"
  | "uploading"
  | "scanning"
  | "processing"
  | "indexing"
  | "indexed"
  | "ready"
  | "failed"
  | "quarantined"
  | "deleted"
  | "archived"
  | string;

export type DocumentSecurityStatus =
  | "clean"
  | "suspicious"
  | "malicious"
  | "unknown"
  | "skipped"
  | string;

export type DocumentVisibility = "private" | "org" | "shared" | "public";

export type DocumentPipelineStage =
  | "upload"
  | "virus_scan"
  | "extract"
  | "ocr"
  | "chunk"
  | "embed"
  | "index"
  | "done"
  | "failed";

// ---------------------------------------------------------------------------
// Core entity
// ---------------------------------------------------------------------------

export interface DocumentRecord {
  id: string;
  title?: string;
  filename?: string;
  file_name?: string;
  original_filename?: string;
  mime_type?: MimeType;
  content_type?: MimeType;
  size_bytes?: number;
  file_size?: number;
  status?: DocumentStatus;
  security_status?: DocumentSecurityStatus;
  visibility?: DocumentVisibility;
  chunk_count?: number;
  chunks?: number;
  page_count?: number;
  word_count?: number;
  checksum?: string;
  checksum_sha256?: string;
  checksum_md5?: string;
  collection_id?: string;
  collection_ids?: string[];
  tags?: string[];
  source?: string;
  language?: string;
  version?: number;
  parent_id?: string;
  created_at?: ISODateTime;
  updated_at?: ISODateTime;
  indexed_at?: ISODateTime;
  deleted_at?: ISODateTime;
  uploaded_by?: EntityId;
  owner_id?: EntityId;
  error_message?: string;
  error_code?: string;
  pipeline_stage?: DocumentPipelineStage;
  pipeline_progress?: number;
  metadata?: Record<string, unknown>;
}

/** Alias used by some panels. */
export type Document = DocumentRecord;

// ---------------------------------------------------------------------------
// Chunks & detail
// ---------------------------------------------------------------------------

export interface DocumentChunk {
  id: string;
  document_id: string;
  index?: number;
  page?: number;
  text: string;
  token_count?: number;
  embedding_id?: string;
  embedding_model?: string;
  score?: number;
  start_offset?: number;
  end_offset?: number;
  metadata?: Record<string, unknown>;
}

export interface DocumentDetail extends DocumentRecord {
  chunks?: DocumentChunk[];
  preview_url?: string;
  download_url?: string;
  text_preview?: string;
  security_scan?: DocumentSecurityScan;
  versions?: DocumentVersion[];
  acl?: DocumentAclEntry[];
  ocr?: DocumentOcrInfo;
  activity?: DocumentActivity[];
}

export interface DocumentSecurityScan {
  status: DocumentSecurityStatus;
  engine?: string;
  threats?: string[];
  scanned_at?: ISODateTime;
  details?: Record<string, unknown>;
}

export interface DocumentOcrInfo {
  performed?: boolean;
  engine?: string;
  confidence?: number;
  language?: string;
  page_count?: number;
  processed_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export interface DocumentVersion {
  id: string;
  document_id: string;
  version: number;
  filename?: string;
  size_bytes?: number;
  checksum?: string;
  created_at?: ISODateTime;
  created_by?: EntityId;
  note?: string;
  is_current?: boolean;
}

export interface DocumentVersionListResponse
  extends Partial<Paginated<DocumentVersion>> {
  items: DocumentVersion[];
  total?: number;
}

// ---------------------------------------------------------------------------
// ACL / sharing
// ---------------------------------------------------------------------------

export type DocumentPermission =
  | "read"
  | "write"
  | "delete"
  | "share"
  | "admin";

export interface DocumentAclEntry {
  principal_id: EntityId;
  principal_type: "user" | "role" | "group" | "service";
  principal_name?: string;
  permissions: DocumentPermission[];
  granted_at?: ISODateTime;
  granted_by?: EntityId;
}

export interface DocumentShareRequest {
  principal_id: EntityId;
  principal_type: DocumentAclEntry["principal_type"];
  permissions: DocumentPermission[];
}

export interface DocumentShareLink {
  id: string;
  document_id: string;
  token?: string;
  url?: string;
  expires_at?: ISODateTime;
  permissions?: DocumentPermission[];
  created_at?: ISODateTime;
  created_by?: EntityId;
  revoked?: boolean;
}

// ---------------------------------------------------------------------------
// Activity / audit trail (document-scoped)
// ---------------------------------------------------------------------------

export type DocumentActivityAction =
  | "uploaded"
  | "updated"
  | "reindexed"
  | "downloaded"
  | "previewed"
  | "shared"
  | "unshared"
  | "archived"
  | "restored"
  | "deleted"
  | "quarantined"
  | "released"
  | "tagged"
  | "moved"
  | string;

export interface DocumentActivity {
  id: string;
  document_id: string;
  action: DocumentActivityAction;
  actor_id?: EntityId;
  actor_name?: string;
  at?: ISODateTime;
  detail?: string;
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export interface DocumentCollection {
  id: string;
  name: string;
  description?: string;
  document_count?: number;
  parent_id?: string;
  path?: string;
  created_at?: ISODateTime;
  updated_at?: ISODateTime;
  owner_id?: EntityId;
  metadata?: Record<string, unknown>;
}

export interface CollectionCreateRequest {
  name: string;
  description?: string;
  parent_id?: string;
  metadata?: Record<string, unknown>;
}

export interface CollectionUpdateRequest {
  name?: string;
  description?: string;
  parent_id?: string | null;
  metadata?: Record<string, unknown>;
}

export interface CollectionListResponse
  extends Partial<Paginated<DocumentCollection>> {
  items: DocumentCollection[];
  total?: number;
}

// ---------------------------------------------------------------------------
// Lists & queries
// ---------------------------------------------------------------------------

export interface DocumentListQuery extends PaginationParams, SortParams {
  q?: string;
  status?: DocumentStatus | DocumentStatus[];
  security_status?: DocumentSecurityStatus | DocumentSecurityStatus[];
  mime_type?: string | string[];
  tag?: string | string[];
  collection_id?: string;
  uploaded_by?: EntityId;
  owner_id?: EntityId;
  visibility?: DocumentVisibility;
  language?: string;
  from?: ISODateTime;
  to?: ISODateTime;
  min_size?: number;
  max_size?: number;
  has_chunks?: boolean;
  pipeline_stage?: DocumentPipelineStage;
}

export interface DocumentListResponse
  extends Partial<Paginated<DocumentRecord>> {
  items: DocumentRecord[];
  total?: number;
  page?: number;
  page_size?: number;
  has_more?: boolean;
  facets?: DocumentListFacets;
}

export interface DocumentListFacets {
  status?: Array<{ value: DocumentStatus; count: number }>;
  security_status?: Array<{ value: DocumentSecurityStatus; count: number }>;
  mime_type?: Array<{ value: string; count: number }>;
  tags?: Array<{ value: string; count: number }>;
  language?: Array<{ value: string; count: number }>;
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export interface DocumentUpdateRequest {
  title?: string;
  tags?: string[];
  collection_ids?: string[];
  visibility?: DocumentVisibility;
  language?: string;
  metadata?: Record<string, unknown>;
  status?: DocumentStatus;
}

export interface DocumentBulkAction {
  action:
    | "delete"
    | "reindex"
    | "archive"
    | "tag"
    | "untag"
    | "move"
    | "restore"
    | "scan"
    | "set_visibility";
  document_ids: string[];
  tags?: string[];
  collection_id?: string;
  visibility?: DocumentVisibility;
}

export interface DocumentBulkResult {
  succeeded: string[];
  failed: Array<{ id: string; error: string; code?: string }>;
  job_id?: string;
}

// ---------------------------------------------------------------------------
// Upload association
// ---------------------------------------------------------------------------

export interface DocumentUploadResult {
  document_id?: string;
  filename?: string;
  status?: DocumentStatus;
  message?: string;
  chunks_upserted?: number;
  security_scan_passed?: boolean;
  security_status?: DocumentSecurityStatus;
  error?: string;
  error_code?: string;
}

export interface DocumentUploadRequest {
  file: File | Blob;
  filename?: string;
  collection_id?: string;
  tags?: string[];
  visibility?: DocumentVisibility;
  language?: string;
  metadata?: Record<string, unknown>;
  skip_scan?: boolean;
  replace_document_id?: string;
}

export interface DocumentUploadBatchResult {
  items: DocumentUploadResult[];
  succeeded: number;
  failed: number;
}

export interface DocumentReindexRequest {
  document_ids?: string[];
  full?: boolean;
  force?: boolean;
}

export interface DocumentReindexJob {
  job_id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  total?: number;
  completed?: number;
  failed?: number;
  created_at?: ISODateTime;
  finished_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Preview / download / export
// ---------------------------------------------------------------------------

export interface DocumentPreview {
  document_id: string;
  content_type?: string;
  text?: string;
  html?: string;
  page_count?: number;
  url?: string;
  expires_at?: ISODateTime;
}

export type DocumentExportFormat = "txt" | "md" | "json" | "csv" | "pdf";

export interface DocumentExportRequest {
  document_ids: string[];
  format: DocumentExportFormat;
  include_chunks?: boolean;
  include_metadata?: boolean;
}

export interface DocumentExportResult {
  job_id?: string;
  download_url?: string;
  expires_at?: ISODateTime;
  status?: "ready" | "processing" | "failed";
}

// ---------------------------------------------------------------------------
// Stats / overview (library)
// ---------------------------------------------------------------------------

export interface DocumentLibraryStats {
  total: number;
  ready: number;
  processing: number;
  failed: number;
  quarantined: number;
  total_bytes?: number;
  by_status?: Array<{ status: DocumentStatus; count: number }>;
  by_mime?: Array<{ mime_type: string; count: number }>;
  generated_at?: ISODateTime;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function documentDisplayName(
  doc: DocumentRecord | null | undefined
): string {
  if (!doc) return "Untitled";
  return (
    doc.title ||
    doc.filename ||
    doc.file_name ||
    doc.original_filename ||
    doc.id
  );
}

export function isDocumentReady(
  doc: DocumentRecord | null | undefined
): boolean {
  if (!doc?.status) return false;
  return doc.status === "ready" || doc.status === "indexed";
}

export function isDocumentFailed(
  doc: DocumentRecord | null | undefined
): boolean {
  if (!doc?.status) return false;
  return doc.status === "failed" || doc.status === "quarantined";
}

export function isDocumentProcessing(
  doc: DocumentRecord | null | undefined
): boolean {
  if (!doc?.status) return false;
  return (
    doc.status === "pending" ||
    doc.status === "uploading" ||
    doc.status === "scanning" ||
    doc.status === "processing" ||
    doc.status === "indexing"
  );
}

export function documentSizeBytes(
  doc: DocumentRecord | null | undefined
): number {
  return doc?.size_bytes ?? doc?.file_size ?? 0;
}

export function documentChunkCount(
  doc: DocumentRecord | null | undefined
): number {
  return doc?.chunk_count ?? doc?.chunks ?? 0;
}

export function documentMime(
  doc: DocumentRecord | null | undefined
): string | undefined {
  return doc?.mime_type || doc?.content_type;
}

export function canPreviewInline(
  doc: DocumentRecord | null | undefined
): boolean {
  const mime = documentMime(doc) || "";
  return (
    mime.startsWith("text/") ||
    mime === "application/pdf" ||
    mime === "application/json" ||
    mime.startsWith("image/")
  );
}

export function normalizeDocumentRecord(
  raw: Partial<DocumentRecord> & { id: string }
): DocumentRecord {
  return {
    ...raw,
    id: raw.id,
    filename: raw.filename ?? raw.file_name ?? raw.original_filename,
    file_name: raw.file_name ?? raw.filename ?? raw.original_filename,
    size_bytes: raw.size_bytes ?? raw.file_size,
    file_size: raw.file_size ?? raw.size_bytes,
    chunk_count: raw.chunk_count ?? raw.chunks,
    chunks: raw.chunks ?? raw.chunk_count,
    mime_type: raw.mime_type ?? raw.content_type,
    content_type: raw.content_type ?? raw.mime_type,
  };
}