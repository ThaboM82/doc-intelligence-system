"""
In-process audit event hub — fan-out to WebSocket subscribers.

Path (repo): backend/services/audit_hub.py

Usage from domain code / audit repository::

    from backend.services.audit_hub import audit_hub
    await audit_hub.publish({
        "id": "evt_...",
        "ts": "2026-10-29T12:00:00Z",
        "action": "LOGIN_FAILURE",
        "severity": "high",
        ...
    })

For multi-worker deployments, replace the in-memory set with Redis pub/sub.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


def _as_list(value: Any) -> list[str] | None:
    if value is None:
        return None
    if isinstance(value, str):
        parts = [p.strip() for p in value.split(",") if p.strip()]
        return parts or None
    if isinstance(value, (list, tuple, set)):
        out = [str(v).strip() for v in value if str(v).strip()]
        return out or None
    return [str(value)]


@dataclass
class AuditStreamFilter:
    """Server-side filter applied before delivery."""

    actions: list[str] | None = None
    severities: list[str] | None = None
    actor_id: str | None = None
    resource_type: str | None = None
    tenant_id: str | None = None

    @classmethod
    def from_mapping(cls, data: dict[str, Any] | None) -> "AuditStreamFilter":
        if not data:
            return cls()
        actions = _as_list(data.get("actions") or data.get("action"))
        severities = _as_list(data.get("severities") or data.get("severity"))
        if severities:
            severities = [s.lower() for s in severities]
        actor = data.get("actor_id")
        resource_type = data.get("resource_type")
        tenant_id = data.get("tenant_id")
        return cls(
            actions=actions,
            severities=severities,
            actor_id=str(actor) if actor is not None else None,
            resource_type=str(resource_type) if resource_type else None,
            tenant_id=str(tenant_id) if tenant_id else None,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "actions": self.actions,
            "severities": self.severities,
            "actor_id": self.actor_id,
            "resource_type": self.resource_type,
            "tenant_id": self.tenant_id,
        }

    def matches(self, event: dict[str, Any]) -> bool:
        if self.actions:
            action = str(event.get("action") or event.get("event_type") or "").upper()
            allowed = {a.upper() for a in self.actions}
            if action not in allowed:
                return False

        if self.severities:
            sev = str(event.get("severity") or "info").lower()
            if sev not in {s.lower() for s in self.severities}:
                return False

        if self.actor_id is not None:
            actor = event.get("actor") or {}
            actor_id = (
                actor.get("id")
                if isinstance(actor, dict)
                else event.get("user_id") or event.get("actor_id")
            )
            if str(actor_id or "") != str(self.actor_id):
                return False

        if self.resource_type:
            resource = event.get("resource") or {}
            rtype = (
                resource.get("type")
                if isinstance(resource, dict)
                else event.get("resource_type")
            )
            if str(rtype or "") != self.resource_type:
                return False

        if self.tenant_id is not None:
            tid = event.get("tenant_id")
            if str(tid or "") != str(self.tenant_id):
                return False

        return True


@dataclass
class Subscriber:
    websocket: WebSocket
    user_id: str
    filters: AuditStreamFilter = field(default_factory=AuditStreamFilter)
    queue: asyncio.Queue[dict[str, Any]] = field(
        default_factory=lambda: asyncio.Queue(maxsize=256)
    )


class AuditHub:
    """
    Process-local pub/sub for audit events.

    Each WebSocket connection gets a Subscriber with a bounded queue.
    On overflow the oldest message is dropped (prefer live over backlog).
    """

    def __init__(self) -> None:
        self._subs: set[Subscriber] = set()
        self._lock = asyncio.Lock()
        self._published_total = 0
        self._delivered_total = 0

    async def connect(
        self,
        websocket: WebSocket,
        *,
        user_id: str,
        filters: AuditStreamFilter | None = None,
    ) -> Subscriber:
        await websocket.accept()
        sub = Subscriber(
            websocket=websocket,
            user_id=user_id,
            filters=filters or AuditStreamFilter(),
        )
        async with self._lock:
            self._subs.add(sub)
        logger.info(
            "audit_hub connect user=%s filters=%s subscribers=%s",
            user_id,
            sub.filters.to_dict(),
            len(self._subs),
        )
        return sub

    async def disconnect(self, sub: Subscriber) -> None:
        async with self._lock:
            self._subs.discard(sub)
        logger.info(
            "audit_hub disconnect user=%s subscribers=%s",
            sub.user_id,
            len(self._subs),
        )

    async def update_filters(
        self, sub: Subscriber, filters: AuditStreamFilter
    ) -> None:
        sub.filters = filters
        logger.debug(
            "audit_hub filters updated user=%s filters=%s",
            sub.user_id,
            filters.to_dict(),
        )

    async def publish(self, event: dict[str, Any]) -> int:
        """
        Fan-out a normalized audit event dict.

        Returns number of queues the event was placed into.
        """
        if not isinstance(event, dict):
            return 0

        payload = {
            "type": "audit.event",
            "payload": event,
        }
        self._published_total += 1
        delivered = 0

        async with self._lock:
            targets = list(self._subs)

        for sub in targets:
            if not sub.filters.matches(event):
                continue
            try:
                sub.queue.put_nowait(payload)
                delivered += 1
            except asyncio.QueueFull:
                try:
                    _ = sub.queue.get_nowait()
                    sub.queue.put_nowait(payload)
                    delivered += 1
                except Exception:
                    logger.warning(
                        "audit_hub drop event user=%s queue full", sub.user_id
                    )

        self._delivered_total += delivered
        return delivered

    def publish_threadsafe(self, event: dict[str, Any]) -> None:
        """
        Schedule publish from sync code (e.g. record_security_event).

        Safe when an event loop is running; otherwise logs and drops.
        """
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            logger.debug("audit_hub publish_threadsafe: no running loop")
            return
        loop.create_task(self.publish(event))

    def stats(self) -> dict[str, int]:
        return {
            "subscribers": len(self._subs),
            "published_total": self._published_total,
            "delivered_total": self._delivered_total,
        }


# Process-wide singleton (one uvicorn worker).
audit_hub = AuditHub()