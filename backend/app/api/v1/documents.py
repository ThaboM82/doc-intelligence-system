"""
Documents API — list, get details, upload, update, delete, chunks.

Routes (prefix /api/v1 via app router):
  GET    /documents
  POST   /documents/upload
  GET    /documents/{document_id}
  PATCH  /documents/{document_id}
  DELETE /documents/{document_id}
  GET    /documents/{document_id}/chunks
  POST   /documents/{document_id}/reindex
"""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile, status

from app.models.documents import (
    DocumentChunksResponse,
    DocumentListResponse,
    DocumentRecord,
    DocumentUpdateBody,
)
from app.services.document_store import document_store

router = APIRouter(prefix="/documents", tags=["documents"])

# 50 MB hard limit for demo API
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
ALLOWED_EXTENSIONS = {
    ".pdf",
    ".txt",
    ".md",
    ".csv",
    ".json",
    ".log",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".html",
    ".htm",
    ".rtf",
}


def _ext(filename: str) -> str:
    if "." not in filename:
        return ""
    return "." + filename.rsplit(".", 1)[-1].lower()


@router.get(
    "",
    response_model=DocumentListResponse,
    summary="List documents",
)
async def list_documents(
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    status_filter: str | None = Query(
        None, alias="status", description="Comma-separated statuses"
    ),
    q: str | None = Query(None, description="Search filename, title, id"),
) -> DocumentListResponse:
    items, total = document_store.list(
        offset=offset, limit=limit, status=status_filter, q=q
    )
    return DocumentListResponse(
        documents=items, total=total, offset=offset, limit=limit
    )


@router.post(
    "/upload",
    summary="Upload a document (multipart)",
    status_code=status.HTTP_201_CREATED,
)
async def upload_document(
    file: UploadFile = File(..., description="Document file"),
    title: str | None = Form(None),
    tags: str | None = Form(
        None, description="JSON array or comma-separated tags"
    ),
    metadata: str | None = Form(
        None, description="JSON object of extra metadata"
    ),
    uploaded_by: str | None = Form(None),
) -> dict[str, Any]:
    """
    Multipart upload compatible with frontend UploadsService.upload().

    Form fields:
      - file (required)
      - title (optional)
      - tags (optional JSON array or comma-separated)
      - metadata (optional JSON object)
      - uploaded_by (optional)

    Returns UploadResult-shaped JSON:
      { document, document_id, filename, status, chunks_upserted, ... }
    """
    filename = file.filename or "upload.bin"
    ext = _ext(filename)
    if ext and ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type not allowed: {ext or 'unknown'}",
        )

    data = await file.read()
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Empty file",
        )
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds {MAX_UPLOAD_BYTES} bytes",
        )

    tag_list: list[str] = []
    if tags:
        tags_stripped = tags.strip()
        if tags_stripped.startswith("["):
            try:
                parsed = json.loads(tags_stripped)
                if isinstance(parsed, list):
                    tag_list = [str(t).strip() for t in parsed if str(t).strip()]
            except json.JSONDecodeError:
                tag_list = [t.strip() for t in tags_stripped.split(",") if t.strip()]
        else:
            tag_list = [t.strip() for t in tags_stripped.split(",") if t.strip()]

    meta: dict[str, Any] = {}
    if metadata:
        try:
            parsed_meta = json.loads(metadata)
            if isinstance(parsed_meta, dict):
                meta = parsed_meta
        except json.JSONDecodeError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid metadata JSON: {exc}",
            ) from exc

    content_type = file.content_type
    doc = document_store.save_upload(
        filename=filename,
        content=data,
        content_type=content_type,
        uploaded_by=uploaded_by,
        title=title,
        tags=tag_list,
        metadata=meta,
    )

    return {
        "document": doc.model_dump(mode="json"),
        "document_id": doc.id,
        "filename": doc.filename,
        "status": doc.status,
        "message": "Upload accepted",
        "chunks_upserted": doc.chunks_upserted or doc.chunk_count or 0,
        "security_scan_passed": doc.security_scan_passed,
        "rejected": False,
        "quarantined": False,
    }


@router.get(
    "/{document_id}",
    response_model=DocumentRecord,
    summary="Get document details",
)
async def get_document(document_id: str) -> DocumentRecord:
    """Return full document record for the details page."""
    doc = document_store.get(document_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found",
        )
    return doc


@router.patch(
    "/{document_id}",
    response_model=DocumentRecord,
    summary="Update document metadata",
)
async def update_document(
    document_id: str, body: DocumentUpdateBody
) -> DocumentRecord:
    doc = document_store.update(document_id, body)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found",
        )
    return doc


@router.delete(
    "/{document_id}",
    summary="Delete document",
)
async def delete_document(document_id: str) -> dict[str, object]:
    ok = document_store.delete(document_id)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found",
        )
    return {"ok": True, "id": document_id}


@router.get(
    "/{document_id}/chunks",
    response_model=DocumentChunksResponse,
    summary="List document chunks",
)
async def get_document_chunks(
    document_id: str,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
) -> DocumentChunksResponse:
    result = document_store.get_chunks(
        document_id, offset=offset, limit=limit
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found",
        )
    chunks, total = result
    return DocumentChunksResponse(
        chunks=chunks, total=total, document_id=document_id
    )


@router.post(
    "/{document_id}/reindex",
    response_model=DocumentRecord,
    summary="Reindex document",
)
async def reindex_document(document_id: str) -> DocumentRecord:
    doc = document_store.get(document_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found",
        )
    updated = document_store.update(
        document_id,
        DocumentUpdateBody(metadata={"reindex_requested": True}),
    )
    if updated:
        data = updated.model_dump()
        data["status"] = "processing"
        data["error_message"] = None
        with document_store._lock:
            rec = DocumentRecord(**data)
            document_store._docs[document_id] = rec
            return rec
    return doc