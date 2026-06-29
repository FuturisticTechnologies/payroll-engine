"""Milestone 3 payroll run endpoints."""
from __future__ import annotations

from collections import defaultdict
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.pagination import PageLimit, PageOffset
from app.core.database import set_tenant_context
from app.core.idempotency import (
    complete_idempotency_reservation,
    lookup_idempotency_key,
)
from app.core.payroll_engine import (
    build_line_evidence,
    calculate_and_persist_pay_run,
)
from app.core.rbac import AccessContext, require_permission
from app.core.reconciliation import (
    DEFAULT_VARIANCE_THRESHOLD_PCT,
    RunTotals,
    build_report,
    summarise_lines,
    to_csv_bytes,
)
from app.core.tenancy import resolve_tenant_id
from app.models.payroll import (
    PayPeriod,
    PayrollLedgerEntry,
    PayrollLineItem,
    PayrollRun,
    PayrollRunLine,
)
from app.schemas.payroll import (
    PayPeriodRead,
    PayrollLedgerEntryRead,
    PayrollLineItemRead,
    PayrollRunLineRead,
    PayRunCreate,
    PayRunRead,
    PayRunSummaryRead,
    ReconciliationRead,
)

router = APIRouter()


async def _tenant_for_request(
    access: AccessContext,
    requested_tenant_id: UUID | None,
) -> UUID:
    tenant_id = requested_tenant_id or access.tenant_id
    if tenant_id != access.tenant_id and not access.user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission denied for requested tenant",
        )
    await set_tenant_context(
        access.db,
        tenant_id,
        is_superuser=access.user.is_superuser,
    )
    return await resolve_tenant_id(access.db, tenant_id)


@router.get("", response_model=list[PayRunSummaryRead])
async def list_pay_runs(
    access: AccessContext = Depends(require_permission("payroll:read")),
    tenant_id: UUID | None = None,
    limit: PageLimit = 100,
    offset: PageOffset = 0,
) -> list[PayRunSummaryRead]:
    resolved_tenant_id = await _tenant_for_request(access, tenant_id)
    stmt = (
        select(PayrollRun)
        .where(PayrollRun.tenant_id == resolved_tenant_id)
        .order_by(PayrollRun.calculated_at.desc())
        .limit(limit)
        .offset(offset)
    )
    result = await access.db.execute(stmt)
    return [PayRunSummaryRead.model_validate(run) for run in result.scalars().all()]


@router.post("", response_model=PayRunRead, status_code=status.HTTP_201_CREATED)
async def create_pay_run(
    payload: PayRunCreate,
    request: Request,
    access: AccessContext = Depends(require_permission("payroll:run")),
) -> PayRunRead:
    db = access.db
    tenant_id = await _tenant_for_request(access, payload.tenant_id)
    cached, reservation = await lookup_idempotency_key(
        db,
        request,
        payload,
        tenant_id=tenant_id,
    )
    if cached is not None:
        return PayRunRead.model_validate(cached)

    try:
        pay_run = await calculate_and_persist_pay_run(
            db,
            tenant_id,
            payload,
            created_by_user_id=access.user.id,
        )
        response = await _pay_run_read(db, pay_run)
        if reservation is not None:
            complete_idempotency_reservation(
                reservation,
                response.model_dump(mode="json"),
                status_code=status.HTTP_201_CREATED,
            )
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payroll run already exists for this pay period",
        ) from exc
    return response


@router.get("/{pay_run_id}", response_model=PayRunRead)
async def get_pay_run(
    pay_run_id: UUID,
    access: AccessContext = Depends(require_permission("payroll:read")),
) -> PayRunRead:
    pay_run = await access.db.get(PayrollRun, pay_run_id)
    if pay_run is None or (
        pay_run.tenant_id != access.tenant_id and not access.user.is_superuser
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payroll run not found",
        )
    return await _pay_run_read(access.db, pay_run)


@router.get("/{pay_run_id}/ledger", response_model=list[PayrollLedgerEntryRead])
async def get_pay_run_ledger(
    pay_run_id: UUID,
    access: AccessContext = Depends(require_permission("payroll:read")),
) -> list[PayrollLedgerEntryRead]:
    pay_run = await access.db.get(PayrollRun, pay_run_id)
    if pay_run is None or (
        pay_run.tenant_id != access.tenant_id and not access.user.is_superuser
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payroll run not found",
        )
    result = await access.db.execute(
        select(PayrollLedgerEntry)
        .where(PayrollLedgerEntry.pay_run_id == pay_run.id)
        .order_by(PayrollLedgerEntry.sequence_number)
    )
    return [
        PayrollLedgerEntryRead.model_validate(entry)
        for entry in result.scalars().all()
    ]


async def _pay_run_read(db, pay_run: PayrollRun) -> PayRunRead:  # type: ignore[no-untyped-def]
    period = await db.get(PayPeriod, pay_run.pay_period_id)
    if period is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Payroll run is missing its pay period",
        )

    lines_result = await db.execute(
        select(PayrollRunLine)
        .where(PayrollRunLine.pay_run_id == pay_run.id)
        .order_by(PayrollRunLine.employee_number)
    )
    lines = list(lines_result.scalars().all())
    items_result = await db.execute(
        select(PayrollLineItem)
        .where(PayrollLineItem.pay_run_id == pay_run.id)
        .order_by(PayrollLineItem.item_type, PayrollLineItem.code)
    )
    items_by_line: dict[UUID, list[PayrollLineItem]] = defaultdict(list)
    for item in items_result.scalars().all():
        items_by_line[item.pay_run_line_id].append(item)

    # SNOV-351: evidence is built from the stored items, so a reader sees what
    # the ledger recorded, not a recalculation.
    line_evidence = {
        line.id: build_line_evidence(line, items_by_line[line.id]) for line in lines
    }

    ledger_result = await db.execute(
        select(PayrollLedgerEntry)
        .where(PayrollLedgerEntry.pay_run_id == pay_run.id)
        .order_by(PayrollLedgerEntry.sequence_number)
    )

    return PayRunRead(
        id=pay_run.id,
        tenant_id=pay_run.tenant_id,
        pay_period_id=pay_run.pay_period_id,
        status=pay_run.status,
        employee_count=pay_run.employee_count,
        gross_earnings=pay_run.gross_earnings,
        total_deductions=pay_run.total_deductions,
        net_pay=pay_run.net_pay,
        currency=pay_run.currency,
        calculation_version=pay_run.calculation_version,
        calculated_at=pay_run.calculated_at,
        ledger_entry_hash=pay_run.ledger_entry_hash,
        created_at=pay_run.created_at,
        updated_at=pay_run.updated_at,
        pay_period=PayPeriodRead.model_validate(period),
        lines=[
            PayrollRunLineRead(
                id=line.id,
                employee_id=line.employee_id,
                contract_id=line.contract_id,
                employee_number=line.employee_number,
                employee_name=line.employee_name,
                base_salary=line.base_salary,
                additional_earnings=line.additional_earnings,
                gross_pay=line.gross_pay,
                total_deductions=line.total_deductions,
                net_pay=line.net_pay,
                currency=line.currency,
                items=[
                    PayrollLineItemRead.model_validate(item)
                    for item in items_by_line[line.id]
                ],
                evidence=line_evidence[line.id][0],
                reconciled=line_evidence[line.id][1],
            )
            for line in lines
        ],
        ledger_entries=[
            PayrollLedgerEntryRead.model_validate(entry)
            for entry in ledger_result.scalars().all()
        ],
    )


# --- SNOV-357: pay run reconciliation report for finance ---------------------


def _period_label(period: PayPeriod) -> str:
    """e.g. ``2026/27 M06``, the label finance uses on the spreadsheet."""
    return f"{period.tax_year}/{(period.tax_year + 1) % 100:02d} M{period.period_number:02d}"


def _run_mapping(run: PayrollRun, period: PayPeriod) -> dict[str, object]:
    return {
        "id": str(run.id),
        "pay_period": _period_label(period),
        "payment_date": period.payment_date.isoformat(),
        "currency": run.currency,
        "calculation_version": run.calculation_version,
        "ledger_entry_hash": run.ledger_entry_hash,
        "gross_earnings": run.gross_earnings,
        "total_deductions": run.total_deductions,
        "net_pay": run.net_pay,
        "employee_count": run.employee_count,
    }


def _line_mappings(lines: list[PayrollRunLine]) -> list[dict[str, object]]:
    # employer_ni is not on the line until M5, so it is omitted and the report
    # defaults it to zero, as the core module documents.
    return [
        {
            "gross_pay": line.gross_pay,
            "total_deductions": line.total_deductions,
            "net_pay": line.net_pay,
        }
        for line in lines
    ]


async def _previous_comparable_totals(
    db: AsyncSession,
    pay_run: PayrollRun,
    period: PayPeriod,
) -> RunTotals | None:
    """Totals of the latest earlier run with the same tenant and pay frequency."""
    result = await db.execute(
        select(PayrollRun, PayPeriod)
        .join(PayPeriod, PayPeriod.id == PayrollRun.pay_period_id)
        .where(
            PayrollRun.tenant_id == pay_run.tenant_id,
            PayPeriod.pay_frequency == period.pay_frequency,
            PayPeriod.period_end < period.period_end,
        )
        .order_by(PayPeriod.period_end.desc())
        .limit(1)
    )
    row = result.first()
    if row is None:
        return None
    previous_run = row[0]
    lines = (
        await db.execute(
            select(PayrollRunLine).where(PayrollRunLine.pay_run_id == previous_run.id)
        )
    ).scalars().all()
    return summarise_lines(_line_mappings(list(lines)))


@router.get(
    "/{pay_run_id}/reconciliation",
    response_model=ReconciliationRead,
    responses={
        200: {"content": {"text/csv": {}}, "description": "CSV when format=csv"},
        409: {"description": "format=csv refused: the stored totals do not tie back"},
    },
)
async def get_pay_run_reconciliation(
    pay_run_id: UUID,
    access: AccessContext = Depends(require_permission("payroll:read")),
    export_format: Literal["json", "csv"] = Query(default="json", alias="format"),
    variance_threshold_pct: Decimal = Query(
        default=DEFAULT_VARIANCE_THRESHOLD_PCT, ge=0, le=100
    ),
) -> ReconciliationRead | Response:
    """Reconcile one run: stored totals against its lines, and variance against
    the previous comparable period. JSON by default, ``format=csv`` to download.

    The JSON always returns the report, including when it does not tie back, so a
    reviewer can see the disagreement. The CSV is refused for such a run.
    """
    pay_run = await access.db.get(PayrollRun, pay_run_id)
    if pay_run is None or (
        pay_run.tenant_id != access.tenant_id and not access.user.is_superuser
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payroll run not found",
        )
    period = await access.db.get(PayPeriod, pay_run.pay_period_id)
    if period is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Payroll run is missing its pay period",
        )

    lines = list(
        (
            await access.db.execute(
                select(PayrollRunLine).where(PayrollRunLine.pay_run_id == pay_run.id)
            )
        ).scalars().all()
    )
    previous = await _previous_comparable_totals(access.db, pay_run, period)
    report = build_report(
        _run_mapping(pay_run, period),
        _line_mappings(lines),
        previous=previous,
        threshold_pct=variance_threshold_pct,
    )

    if export_format == "csv":
        try:
            body = to_csv_bytes(report)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=str(exc),
            ) from exc
        return Response(
            content=body,
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": (
                    f'attachment; filename="pay-run-{pay_run.id}-reconciliation.csv"'
                ),
            },
        )
    return ReconciliationRead.from_report(report)

