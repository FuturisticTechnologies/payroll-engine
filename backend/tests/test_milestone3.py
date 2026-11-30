"""Milestone 3 payroll engine coverage."""
from __future__ import annotations

from decimal import Decimal
from uuid import uuid4

from fastapi.testclient import TestClient


def _employee_payload() -> dict[str, object]:
    unique_number = uuid4().int % 1_000_000
    token = uuid4().hex[:10]
    return {
        "first_name": "Milestone",
        "last_name": "Three",
        "email": f"m3-{token}@example.com",
        "national_insurance_number": f"AB{unique_number:06d}C",
        "tax_code": "1257L",
        "employment_start_date": "2026-06-01",
        "job_title": "Payroll Engine Tester",
    }


def _pay_run_payload(employee_id: str, tax_year: int) -> dict[str, object]:
    return {
        "tax_year": tax_year,
        "period_number": 6,
        "pay_frequency": "monthly",
        "period_start": f"{tax_year}-06-01",
        "period_end": f"{tax_year}-06-30",
        "payment_date": f"{tax_year}-06-30",
        "employee_ids": [employee_id],
        "adjustments": [
            {
                "employee_id": employee_id,
                "item_type": "earning",
                "code": "bonus",
                "description": "Monthly bonus",
                "amount": "250.00",
            },
            {
                "employee_id": employee_id,
                "item_type": "deduction",
                "code": "advance",
                "description": "Salary advance repayment",
                "amount": "100.00",
                "taxable": False,
                "pensionable": False,
            },
        ],
    }


def _create_employee_with_contract(
    client: TestClient,
    auth_headers: dict[str, str],
) -> dict[str, object]:
    employee = client.post(
        "/api/v1/employees",
        json=_employee_payload(),
        headers=auth_headers,
    )
    assert employee.status_code == 201
    employee_body = employee.json()
    contract = client.post(
        "/api/v1/employment-contracts",
        json={
            "employee_id": employee_body["id"],
            "pay_frequency": "monthly",
            "contract_type": "permanent",
            "annual_salary": "62400.00",
            "weekly_hours": "37.50",
            "effective_from": "2026-01-01",
        },
        headers=auth_headers | {"Idempotency-Key": f"m3-contract-{uuid4()}"},
    )
    assert contract.status_code == 201
    return employee_body


def test_milestone_reports_m3(client: TestClient) -> None:
    response = client.get("/api/v1/meta/milestone")
    assert response.status_code == 200
    body = response.json()
    assert body["milestone"] == "3"
    assert body["status"] == "complete"


def test_pay_runs_require_authentication(client: TestClient) -> None:
    response = client.get("/api/v1/pay-runs")
    assert response.status_code == 401


def test_pay_run_calculates_earnings_deductions_and_ledger(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    tax_year = 2060 + (uuid4().int % 30)
    payload = _pay_run_payload(employee["id"], tax_year)
    key = f"pay-run-{uuid4()}"

    first = client.post(
        "/api/v1/pay-runs",
        json=payload,
        headers=auth_headers | {"Idempotency-Key": key},
    )
    assert first.status_code == 201
    body = first.json()
    assert body["status"] == "calculated"
    assert body["employee_count"] == 1
    assert Decimal(str(body["gross_earnings"])) == Decimal("5450.00")
    assert Decimal(str(body["total_deductions"])) == Decimal("100.00")
    assert Decimal(str(body["net_pay"])) == Decimal("5350.00")
    assert body["ledger_entry_hash"]
    assert len(body["ledger_entries"]) == 1
    assert body["ledger_entries"][0]["entry_hash"] == body["ledger_entry_hash"]

    line = body["lines"][0]
    assert line["employee_id"] == employee["id"]
    assert Decimal(str(line["base_salary"])) == Decimal("5200.00")
    assert Decimal(str(line["additional_earnings"])) == Decimal("250.00")
    assert {item["code"] for item in line["items"]} == {"BASIC", "BONUS", "ADVANCE"}

    replay = client.post(
        "/api/v1/pay-runs",
        json=payload,
        headers=auth_headers | {"Idempotency-Key": key},
    )
    assert replay.status_code == 201
    assert replay.json()["id"] == body["id"]

    fetched = client.get(f"/api/v1/pay-runs/{body['id']}", headers=auth_headers)
    assert fetched.status_code == 200
    assert fetched.json()["ledger_entry_hash"] == body["ledger_entry_hash"]

    ledger = client.get(f"/api/v1/pay-runs/{body['id']}/ledger", headers=auth_headers)
    assert ledger.status_code == 200
    assert ledger.json()[0]["payload_hash"] == body["ledger_entries"][0]["payload_hash"]


def test_pay_run_rejects_duplicate_period_without_idempotency(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    tax_year = 2090 + (uuid4().int % 10)
    payload = _pay_run_payload(employee["id"], tax_year)

    first = client.post("/api/v1/pay-runs", json=payload, headers=auth_headers)
    assert first.status_code == 201

    duplicate = client.post("/api/v1/pay-runs", json=payload, headers=auth_headers)
    assert duplicate.status_code == 409


def test_pay_run_ledger_links_successive_runs_for_tenant(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    # Pay periods are unique per tenant, and the tests above draw their years
    # from 2060-2099, so this one keeps to 2040-2059.
    first_year = 2040 + 2 * (uuid4().int % 10)

    first = client.post(
        "/api/v1/pay-runs",
        json=_pay_run_payload(employee["id"], first_year),
        headers=auth_headers,
    )
    assert first.status_code == 201
    first_body = first.json()

    second = client.post(
        "/api/v1/pay-runs",
        json=_pay_run_payload(employee["id"], first_year + 1),
        headers=auth_headers,
    )
    assert second.status_code == 201
    second_body = second.json()

    assert first_body["ledger_entries"][0]["sequence_number"] + 1 == second_body[
        "ledger_entries"
    ][0]["sequence_number"]
    assert second_body["ledger_entries"][0]["previous_hash"] == first_body[
        "ledger_entry_hash"
    ]


def test_pay_run_rejects_invalid_period_for_frequency(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    payload = _pay_run_payload(employee["id"], 2088) | {
        "period_number": 13,
        "pay_frequency": "monthly",
    }

    response = client.post("/api/v1/pay-runs", json=payload, headers=auth_headers)
    assert response.status_code == 422
    assert "period_number cannot exceed 12" in response.text


# --- SNOV-351: employee-level run lines and line-item evidence --------------

# 2028-2039 is clear of 2026 and the 2040-2099 ranges used above, so these
# tests cannot collide with them on a pay period.
_SN351_TAX_YEARS = iter(range(2028, 2040))

_FIGURES = {"base_salary", "additional_earnings", "gross_pay", "total_deductions", "net_pay"}


def _calculate(
    client: TestClient,
    auth_headers: dict[str, str],
    payload: dict[str, object],
) -> dict:
    response = client.post(
        "/api/v1/pay-runs",
        json=payload,
        headers=auth_headers | {"Idempotency-Key": f"sn351-{uuid4()}"},
    )
    assert response.status_code == 201, response.text
    fetched = client.get(f"/api/v1/pay-runs/{response.json()['id']}", headers=auth_headers)
    assert fetched.status_code == 200
    return fetched.json()


def test_every_figure_on_a_line_traces_to_at_least_one_item(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    payload = _pay_run_payload(employee["id"], next(_SN351_TAX_YEARS))

    line = _calculate(client, auth_headers, payload)["lines"][0]

    traces = {trace["figure"]: trace for trace in line["evidence"]}
    assert set(traces) == _FIGURES
    for figure, trace in traces.items():
        assert trace["item_ids"], f"{figure} has no line item behind it"
    assert line["reconciled"] is True


def test_zero_figures_are_evidenced_by_engine_items_not_left_empty(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    payload = _pay_run_payload(employee["id"], next(_SN351_TAX_YEARS))
    payload["adjustments"] = []

    line = _calculate(client, auth_headers, payload)["lines"][0]

    codes = {item["code"]: item for item in line["items"]}
    assert codes["NIL_EARNINGS"]["origin"] == "engine"
    assert codes["NIL_DEDUCTIONS"]["origin"] == "engine"
    assert Decimal(str(codes["NIL_DEDUCTIONS"]["amount"])) == Decimal("0.00")
    assert line["reconciled"] is True
    assert all(trace["item_ids"] for trace in line["evidence"])


def test_each_item_names_its_origin(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    payload = _pay_run_payload(employee["id"], next(_SN351_TAX_YEARS))

    line = _calculate(client, auth_headers, payload)["lines"][0]

    origins = {item["code"]: item["origin"] for item in line["items"]}
    assert origins == {
        "BASIC": "contract",
        "BONUS": "manual_adjustment",
        "ADVANCE": "manual_adjustment",
    }
    allowed = {"contract", "manual_adjustment", "engine"}
    assert all(item["origin"] in allowed for item in line["items"])


def test_line_items_sum_to_the_line_totals(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    employee = _create_employee_with_contract(client, auth_headers)
    payload = _pay_run_payload(employee["id"], next(_SN351_TAX_YEARS))

    line = _calculate(client, auth_headers, payload)["lines"][0]

    earnings = sum(
        Decimal(str(item["amount"])) for item in line["items"] if item["item_type"] == "earning"
    )
    deductions = sum(
        Decimal(str(item["amount"])) for item in line["items"] if item["item_type"] == "deduction"
    )
    assert earnings == Decimal(str(line["gross_pay"]))
    assert deductions == Decimal(str(line["total_deductions"]))
    assert Decimal(str(line["gross_pay"])) - Decimal(str(line["total_deductions"])) == Decimal(
        str(line["net_pay"])
    )


def test_a_manual_adjustment_using_the_basic_code_is_not_mistaken_for_salary(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    """Classification is by origin, not code. A manual item called BASIC is still manual."""
    employee = _create_employee_with_contract(client, auth_headers)
    payload = _pay_run_payload(employee["id"], next(_SN351_TAX_YEARS))
    payload["adjustments"] = [
        {
            "employee_id": employee["id"],
            "item_type": "earning",
            "code": "BASIC",
            "description": "Trap: manual item with the salary code",
            "amount": "100.00",
        }
    ]

    line = _calculate(client, auth_headers, payload)["lines"][0]

    trace = {t["figure"]: t for t in line["evidence"]}
    assert Decimal(str(trace["base_salary"]["amount"])) == Decimal(str(line["base_salary"]))
    manual_ids = {i["id"] for i in line["items"] if i["origin"] == "manual_adjustment"}
    assert manual_ids
    assert not manual_ids & set(trace["base_salary"]["item_ids"])
    assert manual_ids <= set(trace["additional_earnings"]["item_ids"])


def test_reconciliation_refuses_a_line_whose_items_disagree() -> None:
    from decimal import Decimal
    from uuid import uuid4 as _uuid4

    from app.core.payroll_engine import _assert_reconciles
    from app.models.payroll import PayrollLineItem, PayrollRunLine

    line = PayrollRunLine(
        employee_number="E1",
        gross_pay=Decimal("1000.00"),
        total_deductions=Decimal("0.00"),
        net_pay=Decimal("1000.00"),
    )
    items = [
        PayrollLineItem(
            item_type="earning", code="BASIC", amount=Decimal("900.00"), source="contract",
            description="x", taxable=True, pensionable=True, id=_uuid4(),
        )
    ]
    import pytest as _pytest

    with _pytest.raises(ValueError, match="does not reconcile"):
        _assert_reconciles(line, items)


def test_evidence_marks_a_line_unreconciled_when_a_figure_has_no_item() -> None:
    from decimal import Decimal
    from uuid import uuid4 as _uuid4

    from app.core.payroll_engine import build_line_evidence
    from app.models.payroll import PayrollLineItem, PayrollRunLine

    line = PayrollRunLine(
        base_salary=Decimal("500.00"),
        additional_earnings=Decimal("0.00"),
        gross_pay=Decimal("500.00"),
        total_deductions=Decimal("0.00"),
        net_pay=Decimal("500.00"),
    )
    items = [
        PayrollLineItem(
            item_type="earning", code="BASIC", amount=Decimal("500.00"), source="contract",
            description="Base", taxable=True, pensionable=True, id=_uuid4(),
        )
    ]

    traces, reconciled = build_line_evidence(line, items)

    by_figure = {t.figure: t for t in traces}
    assert by_figure["base_salary"].item_ids
    assert by_figure["additional_earnings"].item_ids == []
    assert by_figure["total_deductions"].item_ids == []
    assert reconciled is False
