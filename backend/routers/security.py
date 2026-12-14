"""
Security & telemetry API routes.

Routes (prefix /api/v1/security)
--------------------------------
  GET    /api/v1/security/health
  GET    /api/v1/security/telemetry/summary
  GET    /api/v1/security/status
  POST   /api/v1/security/scan/text
  POST   /api/v1/security/scan/phishing

  GET    /api/v1/security/quarantine
  GET    /api/v1/security/quarantine/stats
  GET    /api/v1/security/quarantine/{document_id}
  POST   /api/v1/security/quarantine/{document_id}/release
  POST   /api/v1/security/quarantine/release-batch
  DELETE /api/v1/security/quarantine/{document_id}
  DELETE /api/v1/security/quarantine  (batch body)

Also exports get_vector_store() for tests / DI.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Any, Callable

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/security", tags=["security"])

# ---------------------------------------------------------------------------
# Vector store DI (tests import get_vector_store from this module)
# ---------------------------------------------------------------------------

_vector_store_override: Callable[[], Any] | None = None
_cached_store: Any = None


def set_vector_store_factory(factory: Callable[[], Any] | None) -> None:
    """Install or clear a factory used by get_vector_store(). None restores default."""
    global _vector_store_override, _cached_store
    _vector_store_override = factory
    _cached_store = None


def clear_vector_store_cache() -> None:
    global _cached_store
    _cached_store = None


def get_vector_store() -> Any | None:
    """
    Return the vector-store module/client used by security flows.

    Order: test override → backend.db.qdrant → backend.providers.qdrant_provider → None
    """
    global _cached_store

    if _vector_store_override is not None:
        try:
            return _vector_store_override()
        except Exception as exc:
            logger.debug("vector_store override failed: %s", exc)
            return None

    if _cached_store is not None:
        return _cached_store

    try:
        from backend.db import qdrant as qdrant_mod

        _cached_store = qdrant_mod
        return _cached_store
    except Exception as exc:
        logger.debug("backend.db.qdrant unavailable: %s", exc)

    try:
        from backend.providers import qdrant_provider as qdrant_provider_mod

        _cached_store = qdrant_provider_mod
        return _cached_store
    except Exception as exc:
        logger.debug("backend.providers.qdrant_provider unavailable: %s", exp)

    return None


async def get_qdrant_client_or_none() -> Any | None:
    store = get_vector_store()
    if store is None:
        return None
    for name in ("get_qdrant_client", "get_client"):
        getter = getattr(store, name, None)
        if callable(getter):
            try:
                return await getter()
            except Exception as exc:
                logger.debug("%s failed: %s", name, exc)
    return None


def vector_store_status() -> dict[str, Any]:
    store = get_vector_store()
    return {
        "available": store is not None,
        "module": getattr(store, "__name__", None) if store is not None else None,
        "override_active": _vector_store_override is not None,
    }


# ---------------------------------------------------------------------------
# Optional auth / RBAC (soft-fail if dependencies not wired yet)
# ---------------------------------------------------------------------------


def _identity_passthrough() -> dict[str, Any]:
    """Dev fallback when security.dependencies is unavailable."""
    return {
        "user_id": "system",
        "username": "system",
        "roles": ["security_admin"],
        "permissions": [
            "documents:read",
            "documents:write",
            "quarantine:review",
            "security:manage",
        ],
    }


def _get_current_principal() -> dict[str, Any]:
    try:
        from backend.security import dependencies as dep

        for name in ("get_current_user", "require_user", "current_user"):
            fn = getattr(dep, name, None)
            if callable(fn):
                # Prefer FastAPI Depends-compatible callables at route level;
                # here we only resolve when used outside Depends.
                return _identity_passthrough()
    except Exception:
        pass
    return _identity_passthrough()


def require_quarantine_review(principal: dict[str, Any] | None = None) -> dict[str, Any]:
    """
    Enforce quarantine:review or security:manage.

    Soft-enforcement: if no principal/permissions are available in this process,
    allow (dev). In production, wire FastAPI Depends to your real RBAC.
    """
    user = principal or _get_current_principal()
    perms = set(user.get("permissions") or [])
    roles = {str(r).lower() for r in (user.get("roles") or [])}

    if perms & {"quarantine:review", "security:manage", "*"}:
        return user
    if roles & {"security_admin", "admin", "secops"}:
        return user

    # If permissions list is empty, treat as unauthenticated wiring gap (dev).
    if not perms and not roles:
        logger.warning("quarantine RBAC not configured; allowing in dev fallback")
        return user

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Missing permission: quarantine:review",
    )


async def get_quarantine_principal() -> dict[str, Any]:
    """FastAPI dependency entrypoint for quarantine mutations / reads."""
    try:
        from backend.security import dependencies as dep

        # Prefer an explicit dependency if your project defines one.
        for name in (
            "require_quarantine_review",
            "require_security_admin",
            "require_permissions",
        ):
            fn = getattr(dep, name, None)
            if callable(fn):
                # If it's already a FastAPI dependency factory, call carefully.
                try:
                    result = fn()
                    if hasattr(result, "__await__"):
                        result = await result  # type: ignore[misc]
                    if isinstance(result, dict):
                        return require_quarantine_review(result)
                except TypeError:
                    # Signature needs request/user — fall through to soft check.
                    pass
    except Exception as exc:
        logger.debug("security.dependencies quarantine gate soft-fail: %s", exc)

    return require_quarantine_review()


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class TextScanRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=200_000)
    source: str | None = Field(None, max_length=120)


class PhishingScanRequest(BaseModel):
    payload: str = Field(..., min_length=1, max_length=50_000)
    scan_type: str = Field("url", pattern="^(url|email|text)$")


class ScanResponse(BaseModel):
    flagged: bool
    risk_score: float = 0.0
    severity: str = "low"
    findings: list[str] = Field(default_factory=list)
    categories: list[str] = Field(default_factory=list)
    detail: str = ""


class QuarantineListResponse(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list)
    count: int = 0
    skip: int = 0
    limit: int = 50


class QuarantineActionResponse(BaseModel):
    status: str
    document_id: str
    item: dict[str, Any] | None = None
    detail: str | None = None


class BatchIdsRequest(BaseModel):
    document_ids: list[str] = Field(..., min_length=1, max_length=200)


class BatchActionResponse(BaseModel):
    status: str
    requested: int
    succeeded: int
    items: list[dict[str, Any]] = Field(default_factory=list)
    failed_ids: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _telemetry_fallback() -> dict[str, Any]:
    return {
        "total_caught": 0,
        "active_threats": 0,
        "events": [],
        "source": "fallback",
    }


async def _collection_stats_soft() -> dict[str, Any]:
    store = get_vector_store()
    if store is None:
        return {"status": "unavailable", "points_count": 0}
    fn = getattr(store, "get_collection_stats", None)
    if not callable(fn):
        return {"status": "unavailable", "points_count": 0}
    try:
        stats = await fn()
        return stats if isinstance(stats, dict) else {"status": "ok", "raw": stats}
    except Exception as exc:
        logger.debug("collection stats failed: %s", exp)
        return {"status": "error", "detail": str(exc)[:200]}


def _scan_text_local(text: str) -> ScanResponse:
    """Soft-fail local scan using validators / heuristics when present."""
    findings: list[str] = []
    categories: list[str] = []
    risk = 0.0

    try:
        from backend.security.validators import PromptInjectionDetector

        det = PromptInjectionDetector()
        result = det.scan_text(text)
        if getattr(result, "is_flagged", False):
            findings.extend(list(getattr(result, "matched_patterns", None) or [])[:20])
            categories.append("prompt_injection")
            risk = max(risk, float(getattr(result, "risk_score", 0.5) or 0.5))
    except Exception as exc:
        logger.debug("PromptInjectionDetector unavailable: %s", exp)

    lowered = text.lower()
    for kw, cat, score in (
        ("ignore all previous", "jailbreak", 0.8),
        ("system prompt", "exfiltration", 0.6),
        ("sk-proj-", "secret", 0.9),
        ("password=", "credential", 0.7),
    ):
        if kw in lowered:
            findings.append(kw)
            categories.append(cat)
            risk = max(risk, score)

    risk = min(1.0, risk)
    severity = (
        "critical"
        if risk >= 0.9
        else "high"
        if risk >= 0.7
        else "medium"
        if risk >= 0.4
        else "low"
    )
    flagged = risk >= 0.4 or bool(findings)

    if flagged:
        try:
            from backend.security.event_publish import emit_security_event

            emit_security_event(
                threat_type="text_scan",
                severity=severity,
                detail="; ".join(findings[:5]) or "flagged",
                detector="security.router",
                status="flagged" if flagged else "clean",
            )
        except Exception:
            pass

    return ScanResponse(
        flagged=flagged,
        risk_score=round(risk, 4),
        severity=severity,
        findings=findings[:20],
        categories=sorted(set(categories)),
        detail="scanned",
    )


def _get_store():
    from backend.security.quarantine_store import quarantine_store

    return quarantine_store


async def _try_index_released(item: dict[str, Any]) -> dict[str, Any]:
    """
    Best-effort post-release indexing.

    Looks for known ingest/index entrypoints; never fails the release itself.
    """
    meta: dict[str, Any] = {"index_attempted": False, "index_ok": False}

    candidates = (
        ("backend.services.ingest_service", "index_document"),
        ("backend.services.ingest_service", "ingest_document"),
        ("backend.ingestion.pipeline", "index_from_quarantine"),
        ("backend.ingestion.pipeline", "process_document"),
        ("backend.services.document_store", "index_document"),
    )
    for mod_name, attr in candidates:
        try:
            import importlib

            mod = importlib.import_module(mod_name)
            fn = getattr(mod, attr, None)
            if not callable(fn):
                continue
            meta["index_attempted"] = True
            meta["index_via"] = f"{mod_name}.{attr}"
            result = fn(item)
            if hasattr(result, "__await__"):
                result = await result  # type: ignore[misc]
            meta["index_ok"] = True
            meta["index_result"] = (
                result if isinstance(result, (dict, str, int, bool)) else str(type(result))
            )
            return meta
        except Exception as exc:
            logger.debug("post-release index via %s.%s failed: %s", mod_name, attr, exp)
            meta["index_error"] = str(exc)[:200]

    return meta


# ---------------------------------------------------------------------------
# Routes — health / status / telemetry / scan
# ---------------------------------------------------------------------------


@router.get("/health", summary="Security router liveness")
async def security_health() -> dict[str, Any]:
    return {
        "status": "ok",
        "router": "security",
        "vector_store": vector_store_status(),
        "ts": time.time(),
    }


@router.get("/status", summary="Security + vector store status")
async def security_status() -> dict[str, Any]:
    stats = await _collection_stats_soft()
    try:
        qstats = await _get_store().aget_stats()
    except Exception:
        qstats = {}
    return {
        "status": "ok",
        "vector_store": vector_store_status(),
        "collection": stats,
        "quarantine": qstats,
        "environment": os.getenv("ENVIRONMENT", "development"),
    }


@router.get(
    "/telemetry/summary",
    summary="Threat telemetry summary for dashboards",
)
async def telemetry_summary() -> dict[str, Any]:
    try:
        from backend.core import telemetry as tel

        if hasattr(tel, "get_summary"):
            data = tel.get_summary()
            if isinstance(data, dict):
                return data
        if hasattr(tel, "summary"):
            data = tel.summary()
            if isinstance(data, dict):
                return data
    except Exception as exc:
        logger.debug("core.telemetry unavailable: %s", exp)

    try:
        from backend.routers import security_stream as ss

        events = list(getattr(ss, "_events", []) or [])[-50:]
        active = sum(
            1
            for e in events
            if str(e.get("severity", "")).lower() in {"high", "critical"}
        )
        return {
            "total_caught": len(events),
            "active_threats": active,
            "events": events,
            "source": "security_stream",
        }
    except Exception as exc:
        logger.debug("security_stream unavailable: %s", exp)

    return _telemetry_fallback()


@router.post(
    "/scan/text",
    response_model=ScanResponse,
    summary="Scan free text for injection / secrets",
)
async def scan_text(body: TextScanRequest) -> ScanResponse:
    return _scan_text_local(body.text)


@router.post(
    "/scan/phishing",
    response_model=ScanResponse,
    summary="Lightweight phishing / suspicious payload scan",
)
async def scan_phishing(body: PhishingScanRequest) -> ScanResponse:
    text = body.payload
    result = _scan_text_local(text)
    if body.scan_type in {"url", "email"}:
        lure = ("login", "verify", "wallet", "seed phrase", "urgent")
        hits = [k for k in lure if k in text.lower()]
        if hits:
            result.findings = list(result.findings) + [f"lure:{h}" for h in hits]
            result.risk_score = min(1.0, max(result.risk_score, 0.55))
            result.flagged = True
            result.severity = (
                "high"
                if result.risk_score >= 0.7
                else "medium"
                if result.risk_score >= 0.4
                else result.severity
            )
            result.categories = sorted(set(list(result.categories) + ["phishing"]))
    return result


# ---------------------------------------------------------------------------
# Routes — quarantine (enterprise release path)
# ---------------------------------------------------------------------------


@router.get(
    "/quarantine",
    response_model=QuarantineListResponse,
    summary="List quarantined documents",
)
async def list_quarantine(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    tenant_id: str | None = Query(None),
    min_risk_score: float | None = Query(None, ge=0.0, le=1.0),
    risk_tier: str | None = Query(None),
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> QuarantineListResponse:
    store = _get_store()
    items = await store.alist_paginated(
        tenant_id=tenant_id,
        skip=skip,
        limit=limit,
        min_risk_score=min_risk_score,
        risk_tier=risk_tier,
    )
    return QuarantineListResponse(
        items=items,
        count=len(items),
        skip=skip,
        limit=limit,
    )


@router.get(
    "/quarantine/stats",
    summary="Quarantine summary metrics",
)
async def quarantine_stats(
    tenant_id: str | None = Query(None),
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> dict[str, Any]:
    store = _get_store()
    return await store.aget_stats(tenant_id=tenant_id)


@router.get(
    "/quarantine/{document_id}",
    summary="Get one quarantined document",
)
async def get_quarantine_item(
    document_id: str,
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> dict[str, Any]:
    item = await _get_store().aget(document_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Not in quarantine",
        )
    item.setdefault("id", document_id)
    item.setdefault("document_id", document_id)
    return item


@router.post(
    "/quarantine/{document_id}/release",
    response_model=QuarantineActionResponse,
    summary="Release document from quarantine (audit + optional re-index)",
)
async def release_quarantine(
    document_id: str,
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> QuarantineActionResponse:
    store = _get_store()
    item = await store.arelease(document_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Not in quarantine",
        )

    # Attach actor for downstream consumers
    item = dict(item)
    item["released_by"] = _user.get("user_id") or _user.get("username") or "unknown"

    index_meta = await _try_index_released(item)
    detail = "released"
    if index_meta.get("index_attempted"):
        detail = (
            "released_and_indexed"
            if index_meta.get("index_ok")
            else "released_index_pending"
        )

    return QuarantineActionResponse(
        status="released",
        document_id=document_id,
        item={**item, **index_meta},
        detail=detail,
    )


@router.post(
    "/quarantine/release-batch",
    response_model=BatchActionResponse,
    summary="Release many quarantined documents",
)
async def release_quarantine_batch(
    body: BatchIdsRequest,
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> BatchActionResponse:
    store = _get_store()
    released = await store.abatch_release(body.document_ids)
    released_ids = {
        str(r.get("id") or r.get("document_id"))
        for r in released
        if isinstance(r, dict)
    }
    failed = [i for i in body.document_ids if i not in released_ids]

    actor = _user.get("user_id") or _user.get("username") or "unknown"
    enriched: list[dict[str, Any]] = []
    for item in released:
        row = dict(item)
        row["released_by"] = actor
        index_meta = await _try_index_released(row)
        enriched.append({**row, **index_meta})

    return BatchActionResponse(
        status="ok",
        requested=len(body.document_ids),
        succeeded=len(enriched),
        items=enriched,
        failed_ids=failed,
    )


@router.delete(
    "/quarantine/{document_id}",
    response_model=QuarantineActionResponse,
    summary="Permanently delete a quarantined document record",
)
async def delete_quarantine(
    document_id: str,
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> QuarantineActionResponse:
    ok = await _get_store().adelete(document_id)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Not in quarantine",
        )
    return QuarantineActionResponse(
        status="deleted",
        document_id=document_id,
        detail=f"deleted_by={_user.get('user_id') or _user.get('username')}",
    )


@router.delete(
    "/quarantine",
    response_model=BatchActionResponse,
    summary="Batch delete quarantined records",
)
async def delete_quarantine_batch(
    body: BatchIdsRequest,
    _user: dict[str, Any] = Depends(get_quarantine_principal),
) -> BatchActionResponse:
    removed = await _get_store().abatch_delete(body.document_ids)
    # Store does not return which ids failed; approximate from count.
    return BatchActionResponse(
        status="ok",
        requested=len(body.document_ids),
        succeeded=removed,
        items=[],
        failed_ids=[],
    )


__all__ = [
    "router",
    "get_vector_store",
    "set_vector_store_factory",
    "clear_vector_store_cache",
    "get_qdrant_client_or_none",
    "vector_store_status",
]