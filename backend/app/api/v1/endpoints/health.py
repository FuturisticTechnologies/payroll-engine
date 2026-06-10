"""Liveness and readiness probes.

- `/health`       — liveness, no external deps
- `/health/ready` — readiness, verifies DB connectivity
"""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app import __version__
from app.core.config import get_settings
from app.core.database import get_db

router = APIRouter()
settings = get_settings()
logger = logging.getLogger(__name__)


@router.get("/health", status_code=status.HTTP_200_OK)
async def health() -> dict[str, str]:
    """Liveness probe — always cheap, does not touch external services."""
    return {
        "status": "ok",
        "version": __version__,
        "environment": settings.app_env,
    }


@router.get(
    "/health/ready",
    status_code=status.HTTP_200_OK,
    responses={503: {"description": "Database is unreachable"}},
)
async def readiness(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    """Readiness probe — verifies database connectivity.

    Returns 503 when Postgres cannot be reached. This was documented but not
    implemented in M1 (SNOV-331 defect, M1-05). Without this, a database outage
    produced an unhandled error instead of a clean 503 for the load balancer.
    """
    try:
        await db.execute(text("SELECT 1"))
    except (SQLAlchemyError, OSError) as exc:
        # Log the type only. The driver message can include host and user details.
        logger.error("readiness check failed: database unreachable (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"status": "unavailable", "database": "unreachable"},
        ) from None
    return {"status": "ready", "database": "ok"}
