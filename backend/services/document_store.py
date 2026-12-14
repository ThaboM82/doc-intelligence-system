"""In-memory document store (dev / demo).
Path: backend/services/document_store.py

Replace with Postgres / object storage + vector DB in production.
"""
from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime, timezone
from threading import Lock
from typing import Any

from backend.models.documents import (
    DocumentChunk,
    DocumentRecord,
    DocumentUpdateBody,
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


class DocumentStore:
    def __init__(self) -> None:
        self._docs: dict[str, DocumentRecord] = {}
        self._chunks: dict[str, list[DocumentChunk]] = {}
        self._blobs: dict[str, bytes] = {}
        self._lock = Lock()
        self._seed()

    def _seed(self) -> None:
        samples = [
            {
                "filename": "security-policy-2024.pdf",
                "content_type": "application/pdf",
                "size_bytes": 245_760,
                "status": "indexed",
                "tags": ["policy", "security"],
                "page_count": 12,
                "security_scan_passed": True,
                "text_snippet": (
                    "This security policy defines acceptable use, "
                    "data classification, and incident response procedures."
                ),
                "chunks_text": [
                    "Section 1: Purpose and scope of the security policy.",
                    "Section 2: Data classification levels: Public, Internal, Confidential.",
                    "Section 3: Incident response and escalation contacts.",
                ],
            },
            {
                "filename": "q3-financials.xlsx",
                "content_type": (
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                ),
                "size_bytes": 89_120,
                "status": "processing",
                "tags": ["finance", "q3"],
                "page_count": 3,
                "security_scan_passed": True,
                "text_snippet": "Q3 revenue summary and operating expenses.",
                "chunks_text": [
                    "Revenue by region for Q3.",
                    "Operating expense breakdown.",
                ],
            },
            {
                "filename": "untrusted-upload.bin",
                "content_type": "application/octet-stream",
                "size_bytes": 1_024,
                "status": "quarantined",
                "tags": ["quarantine"],
                "security_scan_passed": False,
                "error_message": "Suspicious macro patterns detected.",
                "text_snippet": None,
                "chunks_text": [],
            },
        ]
        for s in samples:
            doc_id = str(uuid.uuid4())
            chunks_text: list[str] = list(s.get("chunks_text") or [])
            checksum = hashlib.sha256(s["filename"].encode()).hexdigest()[:16]
            rec = DocumentRecord(
                id=doc_id,
                document_id=doc_id,
                title=s["filename"].rsplit(".", 1)[0],
                filename=s["filename"],
                content_type=s.get("content_type"),
                size_bytes=s.get("size_bytes"),
                status=s.get("status", "pending"),
                tenant_id="default",
                uploaded_by="demo@example.com",
                created_at=_now(),
                updated_at=_now(),
                tags=list(s.get("tags") or []),
                page_count=s.get("page_count"),
                chunk_count=len(chunks_text),
                chunks=len(chunks_text),
                chunks_upserted=len(chunks_text),
                checksum=checksum,
                error_message=s.get("error_message"),
                text_snippet=s.get("text_snippet"),
                security_scan_passed=s.get("security_scan_passed"),
                collection="documents",
                metadata={"seeded": True},
            )
            self._docs[doc_id] = rec
            self._chunks[doc_id] = [
                DocumentChunk(
                    id=f"{doc_id}-{i}",
                    index=i,
                    content=text,
                    text=text,
                    page=i + 1,
                    token_count=max(1, len(text.split())),
                    embedding_id=f"emb-{doc_id}-{i}",
                    metadata={},
                )
                for i, text in enumerate(chunks_text)
            ]

    def list(
        self,
        *,
        offset: int = 0,
        limit: int = 50,
        status: str | None = None,
        q: str | None = None,
    ) -> tuple[list[DocumentRecord], int]:
        with self._lock:
            items = list(self._docs.values())
        if status:
            statuses = {s.strip().lower() for s in status.split(",") if s.strip()}
            items = [d for d in items if str(d.status).lower() in statuses]
        if q:
            ql = q.lower()
            items = [
                d
                for d in items
                if ql in d.filename.lower()
                or (d.title and ql in d.title.lower())
                or ql in d.id.lower()
            ]
        items.sort(
            key=lambda d: d.created_at or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )
        total = len(items)
        return items[offset : offset + limit], total

    def get(self, document_id: str) -> DocumentRecord | None:
        with self._lock:
            return self._docs.get(document_id)

    def update(
        self, document_id: str, body: DocumentUpdateBody
    ) -> DocumentRecord | None:
        with self._lock:
            doc = self._docs.get(document_id)
            if not doc:
                return None
            data = doc.model_dump()
            if body.title is not None:
                data["title"] = body.title
            if body.tags is not None:
                data["tags"] = body.tags
            if body.metadata is not None:
                data["metadata"] = {**(data.get("metadata") or {}), **body.metadata}
            data["updated_at"] = _now()
            updated = DocumentRecord(**data)
            self._docs[document_id] = updated
            return updated

    def delete(self, document_id: str) -> bool:
        with self._lock:
            if document_id not in self._docs:
                return False
            del self._docs[document_id]
            self._chunks.pop(document_id, None)
            self._blobs.pop(document_id, None)
            return True

    def get_chunks(
        self, document_id: str, *, offset: int = 0, limit: int = 50
    ) -> tuple[list[DocumentChunk], int] | None:
        with self._lock:
            if document_id not in self._docs:
                return None
            chunks = list(self._chunks.get(document_id, []))
        total = len(chunks)
        return chunks[offset : offset + limit], total

    def save_upload(
        self,
        *,
        filename: str,
        content: bytes,
        content_type: str | None = None,
        uploaded_by: str | None = None,
        title: str | None = None,
        tags: list[str] | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> DocumentRecord:
        size = len(content)
        checksum = hashlib.sha256(content).hexdigest()
        text = ""
        ct = (content_type or "").lower()
        name_l = filename.lower()
        if ct.startswith("text/") or name_l.endswith(
            (".txt", ".md", ".csv", ".json", ".log")
        ):
            try:
                text = content.decode("utf-8", errors="replace")
            except Exception:
                text = ""

        chunks_text: list[str] = []
        if text.strip():
            parts = re.split(r"\n\s*\n|(?<=[.!?])\s+", text)
            buf = ""
            for part in parts:
                part = part.strip()
                if not part:
                    continue
                if len(buf) + len(part) < 800:
                    buf = f"{buf} {part}".strip()
                else:
                    if buf:
                        chunks_text.append(buf)
                    buf = part
            if buf:
                chunks_text.append(buf)
            chunks_text = chunks_text[:100]

        doc_id = str(uuid.uuid4())
        snippet = (text[:400].strip() if text else None) or None
        status = "indexed" if chunks_text else "processing"
        rec = DocumentRecord(
            id=doc_id,
            document_id=doc_id,
            title=title or filename.rsplit(".", 1)[0],
            filename=filename,
            content_type=content_type,
            size_bytes=size,
            status=status,
            tenant_id="default",
            uploaded_by=uploaded_by,
            created_at=_now(),
            updated_at=_now(),
            tags=list(tags or []),
            page_count=None,
            chunk_count=len(chunks_text),
            chunks=len(chunks_text),
            chunks_upserted=len(chunks_text),
            checksum=checksum[:32],
            text_snippet=snippet,
            security_scan_passed=True,
            collection="documents",
            metadata={**(metadata or {}), "upload": True, "bytes_stored": size},
        )
        with self._lock:
            self._docs[doc_id] = rec
            self._chunks[doc_id] = [
                DocumentChunk(
                    id=f"{doc_id}-{i}",
                    index=i,
                    content=t,
                    text=t,
                    page=None,
                    token_count=max(1, len(t.split())),
                    embedding_id=f"emb-{doc_id}-{i}",
                    metadata={},
                )
                for i, t in enumerate(chunks_text)
            ]
            if size <= 5 * 1024 * 1024:
                self._blobs[doc_id] = content
        return rec


document_store = DocumentStore()