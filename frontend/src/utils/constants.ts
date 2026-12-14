/**
 * Shared enterprise constants.
 * Path: frontend/src/components/utils/constants.ts
 */

/** Local / session storage keys */
export const STORAGE_KEYS = {
  ACCESS_TOKEN: "doc_intel_access_token",
  REFRESH_TOKEN: "doc_intel_refresh_token",
  CSRF: "doc_intel_csrf",
  THEME: "doc_intel_theme",
  LOCALE: "doc_intel_locale",
  SIDEBAR_COLLAPSED: "doc_intel_sidebar_collapsed",
  LAST_SESSION_ID: "doc_intel_last_chat_session",
  RECENT_QUERIES: "doc_intel_recent_queries",
  TABLE_PAGE_SIZE: "doc_intel_table_page_size",
} as const;

/** API path prefixes */
export const API_PATHS = {
  DOCUMENTS: "/api/v1/documents",
  UPLOAD: "/api/v1/documents/upload",
  RAG_QUERY: "/api/v1/rag/query",
  RAG_SEARCH: "/api/v1/rag/search",
  RAG_STREAM: "/api/v1/rag/query/stream",
  CHAT_SESSIONS: "/api/v1/chat/sessions",
  SECURITY_EVENTS: "/api/v1/security/events",
  SECURITY_STREAM: "/api/v1/security/events/stream",
  QUARANTINE: "/api/v1/security/quarantine",
  HEALTH: "/api/v1/health",
} as const;

/** Upload constraints (client-side; server may be stricter) */
export const UPLOAD = {
  MAX_BYTES: 50 * 1024 * 1024,
  MAX_FILES_PER_BATCH: 25,
  DEFAULT_CONCURRENCY: 2,
  ALLOWED_EXTENSIONS: [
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
  ] as const,
  ACCEPT_ATTR:
    ".pdf,.txt,.md,.docx,.doc,.csv,.xlsx,.xls,.pptx,.html,.json,.log,application/pdf,text/plain",
} as const;

/** Document / job status labels */
export const DOCUMENT_STATUS = {
  PENDING: "pending",
  SCANNING: "scanning",
  PROCESSING: "processing",
  INDEXED: "indexed",
  FAILED: "failed",
  QUARANTINED: "quarantined",
  DELETED: "deleted",
} as const;

export const SECURITY_SEVERITY = {
  INFO: "info",
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  CRITICAL: "critical",
} as const;

/** UI defaults */
export const UI = {
  DEFAULT_PAGE_SIZE: 25,
  PAGE_SIZE_OPTIONS: [10, 25, 50, 100] as const,
  TOAST_DURATION_MS: 4500,
  DEBOUNCE_MS: 300,
  POLL_INTERVAL_MS: 1500,
  STREAM_IDLE_TIMEOUT_MS: 120_000,
} as const;

/** RAG defaults */
export const RAG = {
  DEFAULT_TOP_K: 5,
  MAX_TOP_K: 20,
  MAX_QUERY_LENGTH: 8000,
  MAX_MESSAGE_LENGTH: 16_000,
} as const;

/** Confidence thresholds (0–1) */
export const CONFIDENCE = {
  HIGH: 0.75,
  MEDIUM: 0.45,
  LOW: 0.25,
} as const;

export type DocumentStatusValue =
  (typeof DOCUMENT_STATUS)[keyof typeof DOCUMENT_STATUS];
export type SecuritySeverityValue =
  (typeof SECURITY_SEVERITY)[keyof typeof SECURITY_SEVERITY];