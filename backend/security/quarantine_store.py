"""
Enterprise-Grade Persistent Quarantine Storage Engine.

Includes thread-safe file handling, automatic TTL expiration cleanup, audit telemetry
hooks, batch operations, compliance export/import, tenant isolation, release path,
and async wrappers for FastAPI.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from pathlib import Path
from threading import RLock
from typing import Any, Callable

logger = logging.getLogger(__name__)

DATA_DIR = Path("backend/data")
QUARANTINE_FILE = DATA_DIR / "quarantine_store.json"


def _default_audit_callback(
    action: str,
    document_id: str,
    details: dict[str, Any],
) -> None:
    """
    Best-effort bridge into backend.security.audit.

    Maps store-local action names to audit EVENT_* constants when present.
    Tolerates different public helpers (log_event / record_event / emit / log).
    Never raises into store call sites.
    """
    try:
        from backend.security import audit as audit_mod
    except Exception as exc:  # pragma: no cover
        logger.debug("Audit module unavailable: %s", exc)
        return

    action_map = {
        "QUARANTINE_ADDED": getattr(
            audit_mod, "EVENT_DOCUMENT_QUARANTINED", "DOCUMENT_QUARANTINED"
        ),
        "QUARANTINE_RELEASED": getattr(
            audit_mod, "EVENT_DOCUMENT_RELEASED", "DOCUMENT_RELEASED"
        ),
        "QUARANTINE_DELETED": getattr(
            audit_mod, "EVENT_DOCUMENT_DELETED", "DOCUMENT_DELETED"
        ),
        "QUARANTINE_BATCH_DELETED": getattr(
            audit_mod, "EVENT_DOCUMENT_DELETED", "DOCUMENT_DELETED"
        ),
        "QUARANTINE_EXPIRED_PURGE": getattr(
            audit_mod, "EVENT_DOCUMENT_DELETED", "DOCUMENT_DELETED"
        ),
        "QUARANTINE_STORE_CLEARED": getattr(
            audit_mod, "EVENT_ADMIN_ACTION", "ADMIN_ACTION"
        ),
    }
    mapped = action_map.get(action, action)
    meta = dict(details or {})
    meta.setdefault("quarantine_action", action)

    # Prefer a structured logger if the module exposes one.
    for name in ("log_event", "record_event", "emit", "log", "write_event"):
        fn = getattr(audit_mod, name, None)
        if not callable(fn):
            continue
        try:
            fn(
                action=mapped,
                document_id=document_id,
                severity="info",
                metadata=meta,
            )
            return
        except TypeError:
            # Signature mismatch — try a minimal positional form.
            try:
                fn(mapped, document_id, meta)
                return
            except Exception as exc:
                logger.debug("Audit helper %s failed: %s", name, exc)
        except Exception as exc:
            logger.debug("Audit helper %s failed: %s", name, exc)

    logger.debug(
        "No compatible audit helper found; action=%s document_id=%s",
        mapped,
        document_id,
    )


class QuarantineStore:
    def __init__(
        self,
        storage_path: Path | str = QUARANTINE_FILE,
        retention_days: int = 30,
        audit_callback: Callable[[str, str, dict[str, Any]], None] | None = None,
    ) -> None:
        self.storage_path = Path(storage_path)
        self.retention_days = retention_days
        self.audit_callback = audit_callback
        self._lock = RLock()
        self._ensure_storage()
        self.purge_expired()

    # ------------------------------------------------------------------
    # Storage primitives
    # ------------------------------------------------------------------

    def _ensure_storage(self) -> None:
        """Ensure storage directory and file exist (thread-safe)."""
        with self._lock:
            try:
                self.storage_path.parent.mkdir(parents=True, exist_ok=True)
                if not self.storage_path.exists():
                    self.storage_path.write_text("{}", encoding="utf-8")
            except Exception as exc:
                logger.exception("Failed to initialize quarantine storage: %s", exc)

    def load(self) -> dict[str, Any]:
        """Load all quarantined records (thread-safe)."""
        with self._lock:
            try:
                self._ensure_storage()
                content = self.storage_path.read_text(encoding="utf-8").strip()
                if not content:
                    return {}
                data = json.loads(content)
                return data if isinstance(data, dict) else {}
            except Exception as exc:
                logger.exception("Failed to load quarantine store: %s", exc)
                return {}

    def save(self, data: dict[str, Any]) -> None:
        """Persist quarantined records (thread-safe, sorted JSON)."""
        with self._lock:
            try:
                self._ensure_storage()
                self.storage_path.write_text(
                    json.dumps(
                        data,
                        indent=2,
                        ensure_ascii=False,
                        sort_keys=True,
                    ),
                    encoding="utf-8",
                )
            except Exception as exc:
                logger.exception("Failed to save quarantine store: %s", exc)

    def _trigger_audit(
        self,
        action: str,
        document_id: str,
        details: dict[str, Any],
    ) -> None:
        """Invoke audit callback if configured; never raise to callers."""
        if not self.audit_callback:
            return
        try:
            self.audit_callback(action, document_id, details)
        except Exception as exc:
            logger.debug("Audit callback failed: %s", exc)

    @staticmethod
    def _risk_tier(risk: float) -> str:
        if risk >= 0.80:
            return "Critical"
        if risk >= 0.60:
            return "High"
        if risk >= 0.40:
            return "Medium"
        return "Low"

    # ------------------------------------------------------------------
    # Mutations
    # ------------------------------------------------------------------

    def add(self, document_id: str, item: dict[str, Any]) -> None:
        """Add or update a quarantined document; sets timestamps and risk tier."""
        with self._lock:
            data = self.load()
            record = dict(item or {})
            record.setdefault("id", document_id)
            record.setdefault("document_id", document_id)
            if "quarantined_at" not in record:
                record["quarantined_at"] = time.time()

            risk = float(record.get("risk_score") or 0.0)
            record["risk_score"] = risk
            if "risk_tier" not in record:
                record["risk_tier"] = self._risk_tier(risk)

            data[document_id] = record
            self.save(data)
            self._trigger_audit("QUARANTINE_ADDED", document_id, record)

    def get(self, document_id: str) -> dict[str, Any] | None:
        """Return one quarantined document, or None."""
        data = self.load()
        item = data.get(document_id)
        return dict(item) if isinstance(item, dict) else None

    def delete(self, document_id: str) -> bool:
        """Delete a quarantined record. True if it existed."""
        with self._lock:
            data = self.load()
            if document_id not in data:
                return False
            item = data.pop(document_id)
            self.save(data)
            self._trigger_audit(
                "QUARANTINE_DELETED",
                document_id,
                item if isinstance(item, dict) else {},
            )
            return True

    def release(self, document_id: str) -> dict[str, Any] | None:
        """
        Remove from quarantine and return the record for downstream indexing.

        Emits QUARANTINE_RELEASED (mapped to DOCUMENT_RELEASED by default audit).
        Returns None if the id was not quarantined.
        """
        with self._lock:
            data = self.load()
            item = data.pop(document_id, None)
            if item is None:
                return None
            record = dict(item) if isinstance(item, dict) else {"id": document_id}
            record["released_at"] = time.time()
            record.setdefault("id", document_id)
            record.setdefault("document_id", document_id)
            self.save(data)
            self._trigger_audit("QUARANTINE_RELEASED", document_id, record)
            return record

    def batch_delete(self, document_ids: list[str]) -> int:
        """Delete many ids in one lock/save cycle. Returns count removed."""
        with self._lock:
            data = self.load()
            removed = 0
            for doc_id in document_ids:
                if doc_id not in data:
                    continue
                item = data.pop(doc_id)
                removed += 1
                self._trigger_audit(
                    "QUARANTINE_BATCH_DELETED",
                    doc_id,
                    item if isinstance(item, dict) else {},
                )
            if removed:
                self.save(data)
            return removed

    def batch_release(self, document_ids: list[str]) -> list[dict[str, Any]]:
        """Release many ids; returns list of released records (order preserved)."""
        released: list[dict[str, Any]] = []
        with self._lock:
            data = self.load()
            changed = False
            for doc_id in document_ids:
                item = data.pop(doc_id, None)
                if item is None:
                    continue
                record = dict(item) if isinstance(item, dict) else {"id": doc_id}
                record["released_at"] = time.time()
                record.setdefault("id", doc_id)
                record.setdefault("document_id", doc_id)
                released.append(record)
                changed = True
                self._trigger_audit("QUARANTINE_RELEASED", doc_id, record)
            if changed:
                self.save(data)
        return released

    def purge_expired(self) -> int:
        """Purge items older than retention_days. Returns count purged."""
        if self.retention_days <= 0:
            return 0

        with self._lock:
            data = self.load()
            cutoff = time.time() - (self.retention_days * 86400)
            expired_ids = [
                doc_id
                for doc_id, item in data.items()
                if float((item or {}).get("quarantined_at") or 0.0) < cutoff
            ]
            if not expired_ids:
                return 0

            for doc_id in expired_ids:
                item = data.pop(doc_id, {})
                self._trigger_audit(
                    "QUARANTINE_EXPIRED_PURGE",
                    doc_id,
                    item if isinstance(item, dict) else {},
                )

            self.save(data)
            logger.info("Purged %d expired quarantined documents", len(expired_ids))
            return len(expired_ids)

    def clear(self) -> None:
        """Remove every quarantine record."""
        with self._lock:
            self.save({})
            self._trigger_audit("QUARANTINE_STORE_CLEARED", "ALL", {})

    # ------------------------------------------------------------------
    # Queries
    # ------------------------------------------------------------------

    def list_all(self) -> dict[str, Any]:
        """Return full id → record map."""
        return self.load()

    def list_paginated(
        self,
        tenant_id: str | None = None,
        skip: int = 0,
        limit: int = 50,
        min_risk_score: float | None = None,
        risk_tier: str | None = None,
    ) -> list[dict[str, Any]]:
        """Return filtered, newest-first, paginated records (with id field)."""
        data = self.load()
        items: list[dict[str, Any]] = []
        for doc_id, raw in data.items():
            if not isinstance(raw, dict):
                continue
            row = dict(raw)
            row.setdefault("id", doc_id)
            row.setdefault("document_id", doc_id)
            items.append(row)

        if tenant_id:
            items = [i for i in items if i.get("tenant_id") == tenant_id]
        if min_risk_score is not None:
            items = [
                i for i in items if float(i.get("risk_score") or 0.0) >= min_risk_score
            ]
        if risk_tier:
            rt = risk_tier.lower()
            items = [i for i in items if str(i.get("risk_tier") or "").lower() == rt]

        items.sort(key=lambda x: float(x.get("quarantined_at") or 0.0), reverse=True)
        skip = max(0, int(skip))
        limit = max(1, int(limit))
        return items[skip : skip + limit]

    def get_stats(self, tenant_id: str | None = None) -> dict[str, Any]:
        """Summary metrics for dashboards."""
        data = self.load()
        items = [v for v in data.values() if isinstance(v, dict)]
        if tenant_id:
            items = [i for i in items if i.get("tenant_id") == tenant_id]

        total = len(items)
        empty = {
            "total_quarantined": 0,
            "average_risk_score": 0.0,
            "tenants_affected": 0,
            "risk_tier_breakdown": {
                "Low": 0,
                "Medium": 0,
                "High": 0,
                "Critical": 0,
            },
        }
        if total == 0:
            return empty

        avg_risk = sum(float(i.get("risk_score") or 0.0) for i in items) / total
        unique_tenants = len(
            {i.get("tenant_id") for i in items if i.get("tenant_id")}
        )
        breakdown = {"Low": 0, "Medium": 0, "High": 0, "Critical": 0}
        for i in items:
            tier = i.get("risk_tier") or "Low"
            if tier in breakdown:
                breakdown[tier] += 1

        return {
            "total_quarantined": total,
            "average_risk_score": round(avg_risk, 4),
            "tenants_affected": unique_tenants,
            "risk_tier_breakdown": breakdown,
        }

    # ------------------------------------------------------------------
    # Compliance snapshot
    # ------------------------------------------------------------------

    def export_snapshot(self) -> str:
        """JSON snapshot for backup / compliance export."""
        return json.dumps(self.load(), indent=2, ensure_ascii=False)

    def import_snapshot(self, json_data: str, overwrite: bool = False) -> int:
        """Import a JSON snapshot. Returns number of incoming keys applied."""
        try:
            incoming = json.loads(json_data)
            if not isinstance(incoming, dict):
                raise ValueError(
                    "Snapshot must be a JSON object mapping document IDs to records."
                )
            with self._lock:
                current: dict[str, Any] = {} if overwrite else self.load()
                current.update(incoming)
                self.save(current)
                return len(incoming)
        except Exception as exc:
            logger.exception("Failed to import quarantine snapshot: %s", exc)
            raise

    # ------------------------------------------------------------------
    # Async wrappers (FastAPI route handlers)
    # ------------------------------------------------------------------

    async def aload(self) -> dict[str, Any]:
        return await asyncio.to_thread(self.load)

    async def asave(self, data: dict[str, Any]) -> None:
        await asyncio.to_thread(self.save, data)

    async def aadd(self, document_id: str, item: dict[str, Any]) -> None:
        await asyncio.to_thread(self.add, document_id, item)

    async def aget(self, document_id: str) -> dict[str, Any] | None:
        return await asyncio.to_thread(self.get, document_id)

    async def adelete(self, document_id: str) -> bool:
        return await asyncio.to_thread(self.delete, document_id)

    async def arelease(self, document_id: str) -> dict[str, Any] | None:
        return await asyncio.to_thread(self.release, document_id)

    async def abatch_delete(self, document_ids: list[str]) -> int:
        return await asyncio.to_thread(self.batch_delete, document_ids)

    async def abatch_release(self, document_ids: list[str]) -> list[dict[str, Any]]:
        return await asyncio.to_thread(self.batch_release, document_ids)

    async def alist_paginated(
        self,
        tenant_id: str | None = None,
        skip: int = 0,
        limit: int = 50,
        min_risk_score: float | None = None,
        risk_tier: str | None = None,
    ) -> list[dict[str, Any]]:
        return await asyncio.to_thread(
            self.list_paginated,
            tenant_id,
            skip,
            limit,
            min_risk_score,
            risk_tier,
        )

    async def aget_stats(self, tenant_id: str | None = None) -> dict[str, Any]:
        return await asyncio.to_thread(self.get_stats, tenant_id)


# Process-wide store with audit always attached.
quarantine_store = QuarantineStore(audit_callback=_default_audit_callback)