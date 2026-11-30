"""Milestone 3 payroll engine coverage."""
from __future__ import annotations

from decimal import Decimal
from uuid import uuid4

import pytest
from app.core.config import get_settings
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text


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


def _db_id(engine, run_id: str) -> str:  # type: ignore[no-untyped-def]
    """SQLite stores UUIDs without dashes. Postgres keeps them."""
    return run_id.replace("-", "") if engine.dialect.name == "sqlite" else run_id


# --- SNOV-357: reconciliation report over the API ----------------------------

YEAR = 2100
PAY_RUNS = "/api/v1/pay-runs"


def _employee(client: TestClient, headers: dict[str, str]) -> str:
    token = uuid4().hex[:10]
    employee = client.post(
        "/api/v1/employees",
        json={
            "first_name": "Reconcile",
            "last_name": "Finance",
            "email": f"sn357-{token}@example.com",
            "national_insurance_number": f"AB{uuid4().int % 1_000_000:06d}C",
            "tax_code": "1257L",
            "employment_start_date": "2026-01-01",
            "job_title": "Reconciliation subject",
        },
        headers=headers,
    )
    assert employee.status_code == 201, employee.text
    employee_id = employee.json()["id"]
    contract = client.post(
        "/api/v1/employment-contracts",
        json={
            "employee_id": employee_id,
            "pay_frequency": "monthly",
            "contract_type": "permanent",
            "annual_salary": "62400.00",
            "weekly_hours": "37.50",
            "effective_from": "2026-01-01",
        },
        headers=headers | {"Idempotency-Key": f"sn357-contract-{uuid4()}"},
    )
    assert contract.status_code == 201, contract.text
    return employee_id


def _run_payload(employee_id: str, period_number: int, adjustments: list[dict]) -> dict:
    last_day = {5: "31", 6: "30"}[period_number]
    month = f"{period_number:02d}"
    return {
        "tax_year": YEAR,
        "period_number": period_number,
        "pay_frequency": "monthly",
        "period_start": f"{YEAR}-{month}-01",
        "period_end": f"{YEAR}-{month}-{last_day}",
        "payment_date": f"{YEAR}-{month}-{last_day}",
        "employee_ids": [employee_id],
        "adjustments": adjustments,
    }


def _create_run(client: TestClient, headers: dict[str, str], payload: dict) -> str:
    response = client.post(
        PAY_RUNS,
        json=payload,
        headers=headers | {"Idempotency-Key": f"sn357-run-{uuid4()}"},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.fixture(scope="module")
def reconciled(client: TestClient, _session_auth: dict[str, str]) -> dict[str, str]:
    """A May run (the previous period) and a June run with a 250.00 bonus."""
    headers = dict(_session_auth)
    employee_id = _employee(client, headers)
    may = _create_run(client, headers, _run_payload(employee_id, 5, []))
    june_adjustments = [
        {
            "employee_id": employee_id,
            "item_type": "earning",
            "code": "bonus",
            "description": "June bonus",
            "amount": "250.00",
        }
    ]
    june = _create_run(client, headers, _run_payload(employee_id, 6, june_adjustments))
    return {"headers": headers, "may": may, "june": june}


def _report(client: TestClient, run_id: str, headers: dict[str, str], **query: object) -> dict:
    response = client.get(f"{PAY_RUNS}/{run_id}/reconciliation", params=query, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_report_ties_back_to_the_stored_run_totals(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    body = _report(client, reconciled["june"], reconciled["headers"])
    stored_run = client.get(
        f"{PAY_RUNS}/{reconciled['june']}", headers=reconciled["headers"]
    ).json()

    assert body["ties_back"] is True
    assert body["disagreements"] == []
    assert Decimal(str(body["stored"]["gross_pay"])) == Decimal(str(stored_run["gross_earnings"]))
    assert Decimal(str(body["derived"]["gross_pay"])) == Decimal(str(stored_run["gross_earnings"]))
    assert Decimal(str(body["stored"]["net_pay"])) == Decimal(str(stored_run["net_pay"]))
    assert body["stored"] == body["derived"]


def test_variance_is_against_the_previous_comparable_period(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    body = _report(client, reconciled["june"], reconciled["headers"])
    gross = next(v for v in body["variances"] if v["metric"] == "gross_pay")

    assert Decimal(str(gross["previous"])) == Decimal("5200.00")
    assert Decimal(str(gross["current"])) == Decimal("5450.00")
    assert Decimal(str(gross["movement"])) == Decimal("250.00")
    assert Decimal(str(gross["movement_pct"])) == Decimal("4.81")


def test_the_threshold_is_configurable_and_defaults_to_five_percent(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    default = _report(client, reconciled["june"], reconciled["headers"])
    assert default["breaches"] == []
    assert default["variances"][0]["threshold_pct"] == "5.00"

    tighter = _report(
        client, reconciled["june"], reconciled["headers"], variance_threshold_pct="4"
    )
    assert "gross_pay" in tighter["breaches"]


def test_a_threshold_outside_zero_to_one_hundred_is_rejected(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    response = client.get(
        f"{PAY_RUNS}/{reconciled['june']}/reconciliation",
        params={"variance_threshold_pct": "-1"},
        headers=reconciled["headers"],
    )
    assert response.status_code == 422


def test_csv_export_is_an_attachment_with_a_bom(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    response = client.get(
        f"{PAY_RUNS}/{reconciled['june']}/reconciliation",
        params={"format": "csv"},
        headers=reconciled["headers"],
    )

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "attachment" in response.headers["content-disposition"]
    assert response.content.startswith(b"\xef\xbb\xbf")
    header_line = response.content.decode("utf-8-sig").splitlines()[0]
    assert header_line.startswith('"pay_run_id"')


def test_csv_is_refused_when_stored_totals_do_not_tie_back(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    """Tamper with the stored total, as a bad write would. The report must say so."""
    engine = create_engine(get_settings().database_url_sync, future=True)
    try:
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE pay_runs SET gross_earnings = gross_earnings + 1 WHERE id = :id"),
                {"id": _db_id(engine, reconciled["june"])},
            )
        try:
            json_body = _report(client, reconciled["june"], reconciled["headers"])
            assert json_body["ties_back"] is False
            assert "gross_pay" in {d["metric"] for d in json_body["disagreements"]}

            csv_response = client.get(
                f"{PAY_RUNS}/{reconciled['june']}/reconciliation",
                params={"format": "csv"},
                headers=reconciled["headers"],
            )
            assert csv_response.status_code == 409
            assert "does not tie back" in csv_response.json()["detail"]
        finally:
            with engine.begin() as connection:
                connection.execute(
                    text("UPDATE pay_runs SET gross_earnings = gross_earnings - 1 WHERE id = :id"),
                    {"id": _db_id(engine, reconciled["june"])},
                )
    finally:
        engine.dispose()


def test_reconciliation_requires_authentication(
    client: TestClient, reconciled: dict[str, str]
) -> None:
    response = client.get(f"{PAY_RUNS}/{reconciled['june']}/reconciliation")
    assert response.status_code == 401


def test_an_unknown_run_is_not_found(client: TestClient, reconciled: dict[str, str]) -> None:
    response = client.get(
        f"{PAY_RUNS}/{uuid4()}/reconciliation",
        headers=reconciled["headers"],
    )
    assert response.status_code == 404
