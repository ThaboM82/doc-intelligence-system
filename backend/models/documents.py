"""Document domain models.
Path: backend/models/documents.py
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class DocumentRecord(BaseModel):
    id: str
    document_id: str | None = None
    title: str | None = None
    filename: str
    content_type: str | None = None
    size_bytes: int | None = None
    status: str = "pending"
    tenant_id: str | None = None
    uploaded_by: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    tags: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    page_count: int | None = None
    chunk_count: int | None = None
    chunks: int | None = None
    chunks_upserted: int | None = None
    checksum: str | None = None
    error_message: str | None = None
    text_snippet: str | None = None
    security_scan_passed: bool | None = None
    collection: str | None = None


class DocumentListResponse(BaseModel):
    documents: list[DocumentRecord]
    total: int
    offset: int = 0
    limit: int = 50


class DocumentChunk(BaseModel):
    id: str
    index: int | None = None
    content: str | None = None
    text: str | None = None
    page: int | None = None
    token_count: int | None = None
    embedding_id: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class DocumentChunksResponse(BaseModel):
    chunks: list[DocumentChunk]
    total: int
    document_id: str


class DocumentUpdateBody(BaseModel):
    title: str | None = None
    tags: list[str] | None = None
    metadata: dict[str, Any] | None = None