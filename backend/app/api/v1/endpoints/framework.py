"""Payroll framework catalog endpoint (SNOV-340).

This is the only source of payroll enumerations for the UI and for integrations.
Adding a category in `app/core/payroll_framework.py` changes this response and
requires no frontend change.

The response is cacheable. It carries a strong ETag over its content, so a
client that sends `If-None-Match` gets `304 Not Modified` while the catalog is
unchanged. `Cache-Control` is `private` because the response sits behind
authentication, so shared caches must not store it.
"""
from __future__ import annotations

import hashlib
import json

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from app.core import payroll_framework as catalog
from app.core.rbac import AccessContext, require_permission
from app.schemas.framework import PayrollFrameworkRead

router = APIRouter()

CACHE_CONTROL = "private, max-age=300"


def _build_catalog() -> PayrollFrameworkRead:
    return PayrollFrameworkRead(
        pay_frequencies=catalog.PAY_FREQUENCIES,
        contract_types=catalog.CONTRACT_TYPES,
        ni_categories=catalog.NI_CATEGORIES,
        roles=catalog.SYSTEM_ROLES,
        permissions=catalog.SYSTEM_PERMISSIONS,
        adjustment_item_types=catalog.ADJUSTMENT_ITEM_TYPES,
        pay_run_statuses=catalog.PAY_RUN_STATUSES,
        pay_period_statuses=catalog.PAY_PERIOD_STATUSES,
    )


def _etag(payload: dict[str, object]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return f'"{hashlib.sha256(canonical.encode("utf-8")).hexdigest()}"'


def _if_none_match_matches(header: str | None, etag: str) -> bool:
    if not header:
        return False
    candidates = {value.strip() for value in header.split(",")}
    return etag in candidates or "*" in candidates


@router.get(
    "",
    response_model=PayrollFrameworkRead,
    responses={304: {"description": "Catalog unchanged since the ETag supplied"}},
)
async def framework_catalog(
    request: Request,
    access: AccessContext = Depends(require_permission("employees:read")),
) -> Response:
    _ = access
    payload = _build_catalog().model_dump(mode="json")
    etag = _etag(payload)
    headers = {"ETag": etag, "Cache-Control": CACHE_CONTROL}

    if _if_none_match_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers=headers)
    return JSONResponse(content=payload, headers=headers)
