/**
 * Safe browser storage helpers (SSR-tolerant).
 * Path: frontend/src/components/utils/storage.ts
 */
import { STORAGE_KEYS } from "./constants";

export type StorageArea = "local" | "session";

function getStore(area: StorageArea): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return area === "session" ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function storageGet(
  key: string,
  area: StorageArea = "local"
): string | null {
  const store = getStore(area);
  if (!store) return null;
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(
  key: string,
  value: string,
  area: StorageArea = "local"
): boolean {
  const store = getStore(area);
  if (!store) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function storageRemove(
  key: string,
  area: StorageArea = "local"
): void {
  const store = getStore(area);
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function storageJsonGet<T>(
  key: string,
  fallback: T,
  area: StorageArea = "local"
): T {
  const raw = storageGet(key, area);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function storageJsonSet(
  key: string,
  value: unknown,
  area: StorageArea = "local"
): boolean {
  try {
    return storageSet(key, JSON.stringify(value), area);
  } catch {
    return false;
  }
}

export function getAccessToken(): string | null {
  return (
    storageGet(STORAGE_KEYS.ACCESS_TOKEN, "session") ||
    storageGet(STORAGE_KEYS.ACCESS_TOKEN, "local")
  );
}

export function setAccessToken(
  token: string | null,
  area: StorageArea = "session"
): void {
  if (!token) {
    storageRemove(STORAGE_KEYS.ACCESS_TOKEN, "session");
    storageRemove(STORAGE_KEYS.ACCESS_TOKEN, "local");
    return;
  }
  storageSet(STORAGE_KEYS.ACCESS_TOKEN, token, area);
}

export function getTheme(): "light" | "dark" | "system" {
  const v = storageGet(STORAGE_KEYS.THEME, "local");
  if (v === "light" || v === "dark" || v === "system") return v;
  return "system";
}

export function setTheme(theme: "light" | "dark" | "system"): void {
  storageSet(STORAGE_KEYS.THEME, theme, "local");
}

export function getLastChatSessionId(): string | null {
  return storageGet(STORAGE_KEYS.LAST_SESSION_ID, "local");
}

export function setLastChatSessionId(id: string | null): void {
  if (!id) storageRemove(STORAGE_KEYS.LAST_SESSION_ID, "local");
  else storageSet(STORAGE_KEYS.LAST_SESSION_ID, id, "local");
}

export function pushRecentQuery(query: string, limit = 12): string[] {
  const q = String(query || "").trim();
  if (!q) return storageJsonGet<string[]>(STORAGE_KEYS.RECENT_QUERIES, []);
  const prev = storageJsonGet<string[]>(STORAGE_KEYS.RECENT_QUERIES, []);
  const next = [q, ...prev.filter((x) => x !== q)].slice(0, limit);
  storageJsonSet(STORAGE_KEYS.RECENT_QUERIES, next);
  return next;
}

export function getRecentQueries(): string[] {
  return storageJsonGet<string[]>(STORAGE_KEYS.RECENT_QUERIES, []);
}

export function getTablePageSize(fallback = 25): number {
  const n = Number(storageGet(STORAGE_KEYS.TABLE_PAGE_SIZE, "local"));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function setTablePageSize(size: number): void {
  storageSet(STORAGE_KEYS.TABLE_PAGE_SIZE, String(size), "local");
}