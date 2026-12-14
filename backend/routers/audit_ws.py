"""
Audit WebSocket stream.

Path (repo): backend/routers/audit_ws.py

Routes
------
  WS   /api/v1/audit/ws              Real-time audit events
  GET  /api/v1/audit/ws/stats        Subscriber metrics (ops)
  POST /api/v1/audit/ws/publish      Manual inject (ops / tests)

Client protocol (matches frontend AuditService.subscribe)
---------------------------------------------------------
  Connect:
    ws(s)://host/api/v1/audit/ws?access_token=<jwt>
         &actions=LOGIN_FAILURE,DOCUMENT_QUARANTINED
         &severities=high,critical
         &actor_id=usr_1
         &resource_type=document

  Auth alternatives:
    - Query: access_token
    - Header: Authorization: Bearer <jwt>

  Client → Server:
    { "type": "subscribe", "filters": { "severities": ["high"], ... } }
    { "type": "ping", "ts": 1710000000 }
    { "type": "unsubscribe" }

  Server → Client:
    { "type": "subscribed", "filters": { ... } }
    { "type": "audit.event", "payload": { ... } }
    { "type": "ping" | "pong" | "heartbeat" }
    { "type": "error", "message": "..." }

Mount (soft-fail style in main.py)::

    ("audit_ws", "backend.routers.audit_ws"),
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from typing import Any

from fastapi import (
    APIRouter,
    HTTPException,
    Query,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from pydantic import BaseModel, Field

from backend.services.audit_hub import AuditStreamFilter, audit_hub

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/audit", tags=["audit-ws"])

_HEARTBEAT_SECONDS = max(
    10, int(os.getenv("AUDIT_WS_HEARTBEAT_SECONDS", "30"))
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _filters_from_query(
    actions: str | None,
    severities: str | None,
    actor_id: str | None,
    resource_type: str | None,
    tenant_id: str | None,
) -> AuditStreamFilter:
    return AuditStreamFilter.from_mapping(
        {
            "actions": actions,
            "severities": severities,
            "actor_id": actor_id,
            "resource_type": resource_type,
            "tenant_id": tenant_id,
        }
    )


def _filters_from_message(data: dict[str, Any]) -> AuditStreamFilter:
    raw = data.get("filters") if isinstance(data.get("filters"), dict) else data
    if not isinstance(raw, dict):
        return AuditStreamFilter()
    return AuditStreamFilter.from_mapping(raw)


def _extract_token(websocket: WebSocket, access_token: str | None) -> str | None:
    if access_token and access_token.strip():
        return access_token.strip()
    auth = websocket.headers.get("authorization") or websocket.headers.get(
        "Authorization"
    )
    if auth and auth.lower().startswith("bearer "):
        return auth.split(" ", 1)[1].strip()
    # Some proxies forward token via sec-websocket-protocol
    proto = websocket.headers.get("sec-websocket-protocol")
    if proto and " " not in proto and len(proto) > 20:
        return proto.strip()
    return None


def _authenticate(token: str) -> dict[str, Any]:
    """
    Validate JWT using the same decoder as HTTP auth routes.

    Returns a user-like dict with at least id / sub.
    """
    from backend.core.security import is_jti_denied
    from backend.routers.auth import _decode_token, get_user_record

    try:
        payload = _decode_token(token)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        ) from exc

    jti = payload.get("jti")
    if is_jti_denied(str(jti) if jti else None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has been revoked",
        )

    user_id = str(payload.get("sub") or "")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token subject",
        )

    user = get_user_record(user_id)
    if user is not None and not user.get("active", True):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or disabled",
        )

    out = dict(user) if user else {"id": user_id, "active": True}
    out.setdefault("id", user_id)
    out["token_jti"] = jti
    out["token_exp"] = payload.get("exp")
    out["role"] = out.get("role") or payload.get("role") or "user"
    return out


async def _close_policy(websocket: WebSocket, reason: str) -> None:
    try:
        await websocket.close(
            code=status.WS_1008_POLICY_VIOLATION,
            reason=reason[:120],
        )
    except Exception:
        pass


# ---------------------------------------------------------------------------
# WebSocket endpoint
# ---------------------------------------------------------------------------


@router.websocket("/ws")
async def audit_websocket(
    websocket: WebSocket,
    access_token: str | None = Query(default=None),
    actions: str | None = Query(default=None),
    severities: str | None = Query(default=None),
    actor_id: str | None = Query(default=None),
    resource_type: str | None = Query(default=None),
    tenant_id: str | None = Query(default=None),
) -> None:
    """
    Real-time audit event stream with JWT auth and server-side filters.
    """
    token = _extract_token(websocket, access_token)
    if not token:
        await _close_policy(websocket, "Missing access token")
        return

    try:
        user = _authenticate(token)
    except HTTPException as exc:
        await _close_policy(websocket, str(exc.detail))
        return
    except Exception as exc:
        logger.warning("audit_ws auth error: %s", exp)
        await _close_policy(websocket, "Authentication failed")
        return

    user_id = str(user.get("id") or user.get("sub") or "unknown")
    filters = _filters_from_query(
        actions, severities, actor_id, resource_type, tenant_id
    )

    # Tenant isolation: non-admin cannot subscribe across tenants
    role = str(user.get("role") or "").lower()
    user_tenant = user.get("tenant_id")
    if role not in {"admin", "system"} and user_tenant:
        filters.tenant_id = str(user_tenant)

    try:
        sub = await audit_hub.connect(
            websocket, user_id=user_id, filters=filters
        )
    except Exception as exc:
        logger.exception("audit_ws accept failed: %s", exc)
        return

    try:
        await websocket.send_json(
            {"type": "subscribed", "filters": filters.to_dict()}
        )
    except Exception:
        await audit_hub.disconnect(sub)
        return

    async def sender() -> None:
        while True:
            message = await sub.queue.get()
            await websocket.send_json(message)

    async def heartbeat() -> None:
        while True:
            await asyncio.sleep(_HEARTBEAT_SECONDS)
            await websocket.send_json(
                {"type": "heartbeat", "ts": int(time.time())}
            )

    sender_task = asyncio.create_task(sender())
    heartbeat_task = asyncio.create_task(heartbeat())

    try:
        while True:
            try:
                data = await websocket.receive_json()
            except WebSocketDisconnect:
                break
            except Exception:
                # Non-JSON frame — try text ping
                try:
                    text = await websocket.receive_text()
                except WebSocketDisconnect:
                    break
                except Exception:
                    break
                if text.strip().lower() in {"ping", '{"type":"ping"}'}:
                    await websocket.send_json(
                        {"type": "pong", "ts": int(time.time())}
                    )
                continue

            if not isinstance(data, dict):
                continue

            msg_type = str(data.get("type") or "").lower()

            if msg_type in {"ping", "heartbeat"}:
                await websocket.send_json(
                    {"type": "pong", "ts": data.get("ts") or int(time.time())}
                )
                continue

            if msg_type == "pong":
                continue

            if msg_type == "subscribe":
                new_filters = _filters_from_message(data)
                if role not in {"admin", "system"} and user_tenant:
                    new_filters.tenant_id = str(user_tenant)
                await audit_hub.update_filters(sub, new_filters)
                await websocket.send_json(
                    {"type": "subscribed", "filters": new_filters.to_dict()}
                )
                continue

            if msg_type == "unsubscribe":
                cleared = AuditStreamFilter()
                if role not in {"admin", "system"} and user_tenant:
                    cleared.tenant_id = str(user_tenant)
                await audit_hub.update_filters(sub, cleared)
                await websocket.send_json(
                    {"type": "subscribed", "filters": cleared.to_dict()}
                )
                continue

            await websocket.send_json(
                {
                    "type": "error",
                    "message": f"Unknown message type: {msg_type or 'none'}",
                }
            )
    finally:
        sender_task.cancel()
        heartbeat_task.cancel()
        for task in (sender_task, heartbeat_task):
            try:
                await task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass
        await audit_hub.disconnect(sub)


# ---------------------------------------------------------------------------
# Ops helpers
# ---------------------------------------------------------------------------


class AuditPublishIn(BaseModel):
    id: str | None = None
    ts: str | None = None
    action: str = Field(..., min_length=1, max_length=200)
    severity: str = Field("info", max_length=32)
    message: str | None = None
    actor: dict[str, Any] | None = None
    resource: dict[str, Any] | None = None
    tenant_id: str | None = None
    metadata: dict[str, Any] | None = None
    success: bool | None = None


@router.get("/ws/stats")
async def audit_ws_stats() -> dict[str, int]:
    """Subscriber / delivery metrics."""
    return audit_hub.stats()


@router.post("/ws/publish")
async def audit_ws_publish(body: AuditPublishIn) -> dict[str, Any]:
    """
    Inject a synthetic audit event (tests / ops).

    Prefer calling audit_hub.publish from record_security_event in production.
    """
    import uuid

    event = body.model_dump(exclude_none=True)
    event.setdefault("id", f"evt_{uuid.uuid4().hex[:16]}")
    event.setdefault(
        "ts", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    )
    delivered = await audit_hub.publish(event)
    return {"ok": True, "delivered": delivered, "event_id": event["id"]}