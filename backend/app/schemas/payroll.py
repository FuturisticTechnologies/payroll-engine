"""Payroll engine request and response schemas for Milestone 3."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    computed_field,
    field_validator,
    model_validator,
)

from app.core.payroll_framework import PAY_FREQUENCIES, PAY_FREQUENCY_CODES
from app.core.reconciliation import (
    METRICS,
    ReconciliationReport,
    RunTotals,
    Variance,
)

PayrollItemType = Literal["earning", "deduction"]


def uk_tax_year_bounds(tax_year: int) -> tuple[date, date]:
    """First and last day of the UK tax year that starts in ``tax_year``."""
    return date(tax_year, 4, 6), date(tax_year + 1, 4, 5)


class PayrollAdjustmentCreate(BaseModel):
    employee_id: UUID
    item_type: PayrollItemType
    code: str = Field(min_length=1, max_length=40)
    description: str = Field(min_length=1, max_length=255)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    taxable: bool = True
    pensionable: bool = True

    @field_validator("code", mode="before")
    @classmethod
    def _normalize_code(cls, value: str) -> str:
        if not isinstance(value, str):
            raise ValueError("Code must be a string")
        return value.strip().upper()


class PayRunCreate(BaseModel):
    tenant_id: UUID | None = None
    tax_year: int = Field(ge=2000, le=2100)
    period_number: int = Field(ge=1, le=53)
    pay_frequency: str = "monthly"
    period_start: date
    period_end: date
    payment_date: date
    employee_ids: list[UUID] | None = None
    adjustments: list[PayrollAdjustmentCreate] = Field(default_factory=list)

    @field_validator("pay_frequency")
    @classmethod
    def _valid_pay_frequency(cls, value: str) -> str:
        if value not in PAY_FREQUENCY_CODES:
            raise ValueError("Unsupported pay frequency")
        return value

    @model_validator(mode="after")
    def _dates_and_selection_are_valid(self) -> PayRunCreate:
        if self.period_end < self.period_start:
            raise ValueError("period_end cannot be before period_start")
        # Pay periods are keyed on (tax_year, frequency, period_number), so a
        # tax_year that disagrees with the dates would let the same real period
        # be run twice. RTI assigns a payment to the tax year of its payment
        # date, so that is the date that has to agree.
        tax_year_start, tax_year_end = uk_tax_year_bounds(self.tax_year)
        if not tax_year_start <= self.payment_date <= tax_year_end:
            raise ValueError(
                f"payment_date must fall within tax year {self.tax_year}-"
                f"{self.tax_year + 1} ({tax_year_start.isoformat()} to "
                f"{tax_year_end.isoformat()})"
            )
        if self.employee_ids == []:
            raise ValueError("employee_ids must be omitted or contain at least one employee")
        periods_per_tax_year = next(
            item["periods_per_tax_year"]
            for item in PAY_FREQUENCIES
            if item["code"] == self.pay_frequency
        )
        if self.period_number > periods_per_tax_year:
            raise ValueError(
                f"period_number cannot exceed {periods_per_tax_year} for "
                f"{self.pay_frequency} pay runs"
            )
        return self


class PayPeriodRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    tax_year: int
    period_number: int
    pay_frequency: str
    period_start: date
    period_end: date
    payment_date: date
    status: str
    created_at: datetime
    updated_at: datetime


# SNOV-351: every line item names where it came from. The stored `source` values
# are kept as they are, because the ledger hash covers them. The API maps them to
# the three origins in the ticket.
ITEM_ORIGINS: dict[str, str] = {
    "contract": "contract",
    "manual": "manual_adjustment",
    "engine": "engine",
}


class PayrollLineItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    item_type: str
    code: str
    description: str
    amount: Decimal
    taxable: bool
    pensionable: bool
    source: str

    @computed_field  # type: ignore[prop-decorator]
    @property
    def origin(self) -> str:
        return ITEM_ORIGINS.get(self.source, "unknown")


class FigureTrace(BaseModel):
    """How one figure on a line is made up from line items.

    ``item_ids`` is never empty for a figure the engine reports. A figure with
    no evidence fails reconciliation, so the trace shows it.
    """

    figure: str
    amount: Decimal
    item_ids: list[UUID] = Field(default_factory=list)
    item_codes: list[str] = Field(default_factory=list)


class PayrollRunLineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    employee_id: UUID
    contract_id: UUID
    employee_number: str
    employee_name: str
    base_salary: Decimal
    additional_earnings: Decimal
    gross_pay: Decimal
    total_deductions: Decimal
    net_pay: Decimal
    currency: str
    items: list[PayrollLineItemRead] = Field(default_factory=list)
    evidence: list[FigureTrace] = Field(default_factory=list)
    reconciled: bool = False


class PayrollLedgerEntryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    pay_run_id: UUID
    sequence_number: int
    entry_type: str
    payload_hash: str
    previous_hash: str | None
    entry_hash: str
    created_at: datetime


class PayRunSummaryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    pay_period_id: UUID
    status: str
    employee_count: int
    gross_earnings: Decimal
    total_deductions: Decimal
    net_pay: Decimal
    currency: str
    calculation_version: str
    calculated_at: datetime
    ledger_entry_hash: str | None
    created_at: datetime
    updated_at: datetime


class PayRunRead(PayRunSummaryRead):
    pay_period: PayPeriodRead
    lines: list[PayrollRunLineRead]
    ledger_entries: list[PayrollLedgerEntryRead]


# --- SNOV-357: pay run reconciliation report ---------------------------------

class RunTotalsRead(BaseModel):
    employee_count: int
    gross_pay: Decimal
    total_deductions: Decimal
    net_pay: Decimal
    employer_cost: Decimal

    @classmethod
    def from_totals(cls, totals: RunTotals) -> RunTotalsRead:
        return cls(
            employee_count=totals.employee_count,
            gross_pay=totals.gross_pay,
            total_deductions=totals.total_deductions,
            net_pay=totals.net_pay,
            employer_cost=totals.employer_cost,
        )


class DisagreementRead(BaseModel):
    metric: str
    stored: Decimal
    derived: Decimal
    difference: Decimal


class VarianceRead(BaseModel):
    metric: str
    current: Decimal
    previous: Decimal | None
    movement: Decimal | None
    movement_pct: Decimal | None
    threshold_pct: Decimal
    breaches_threshold: bool

    @classmethod
    def from_variance(cls, variance: Variance) -> VarianceRead:
        return cls(
            metric=variance.metric,
            current=variance.current,
            previous=variance.previous,
            movement=variance.movement,
            movement_pct=variance.movement_pct,
            threshold_pct=variance.threshold_pct,
            breaches_threshold=variance.breaches_threshold,
        )


class ReconciliationRead(BaseModel):
    pay_run_id: UUID
    pay_period: str
    payment_date: str
    currency: str
    calculation_version: str
    ledger_entry_hash: str | None
    ties_back: bool = Field(
        description="False when a stored total disagrees with the sum of its lines.",
    )
    stored: RunTotalsRead
    derived: RunTotalsRead
    disagreements: list[DisagreementRead]
    variances: list[VarianceRead]
    breaches: list[str] = Field(
        description="Metric names whose movement met or exceeded the threshold.",
    )
    metrics: list[str] = Field(default_factory=lambda: list(METRICS))

    @classmethod
    def from_report(cls, report: ReconciliationReport) -> ReconciliationRead:
        return cls(
            pay_run_id=UUID(report.pay_run_id),
            pay_period=report.pay_period,
            payment_date=report.payment_date,
            currency=report.currency,
            calculation_version=report.calculation_version,
            ledger_entry_hash=report.ledger_entry_hash,
            ties_back=report.ties_back,
            stored=RunTotalsRead.from_totals(report.stored),
            derived=RunTotalsRead.from_totals(report.derived),
            disagreements=[
                DisagreementRead(
                    metric=d.metric,
                    stored=d.stored,
                    derived=d.derived,
                    difference=d.difference,
                )
                for d in report.disagreements
            ],
            variances=[VarianceRead.from_variance(v) for v in report.variances],
            breaches=[v.metric for v in report.breaches],
        )
