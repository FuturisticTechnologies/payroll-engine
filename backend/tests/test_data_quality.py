"""Tests for the privileged data-quality checks (SNOV-346).

Each test builds a fresh SQLite database and seeds it through the ORM. The
checks are plain SQL, so SQLite exercises the same logic as Postgres. The RLS
guard is a no-op on SQLite, and its Postgres behaviour is covered by the
scheduled workflow, which runs the CLI against a real Postgres.
"""
from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import date
from pathlib import Path
from uuid import uuid4

import pytest
from app.core import data_quality
from app.core.data_quality import CHECKS, PrivilegeError, run_checks
from app.models import (
    AuditLog,
    Base,
    Employee,
    EmploymentContract,
    IdempotencyKey,
    Tenant,
    User,
)
from scripts.run_data_quality import EXIT_FAILED, EXIT_NOT_PRIVILEGED, EXIT_PASSED, main
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session


@pytest.fixture
def engine(tmp_path: Path) -> Iterator[Engine]:
    eng = create_engine(f"sqlite:///{tmp_path / 'dq.db'}", future=True)
    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


def _tenant(session: Session, label: str) -> Tenant:
    tenant = Tenant(
        name=f"DQ {label}",
        legal_name=f"DQ {label} Ltd",
        slug=f"dq-{label}-{uuid4().hex[:8]}",
        default_pay_frequency="monthly",
        status="active",
    )
    session.add(tenant)
    session.flush()
    return tenant


def _employee(session: Session, tenant_id, label: str) -> Employee:  # type: ignore[no-untyped-def]
    token = uuid4().hex[:10]
    employee = Employee(
        tenant_id=tenant_id,
        employee_number=f"DQ-{label}-{token}",
        first_name="Quality",
        last_name=label,
        email=f"dq-{label}-{token}@example.com",
        national_insurance_number=f"AB{uuid4().int % 1_000_000:06d}C",
        tax_code="1257L",
        ni_category="A",
        employment_start_date=date(2026, 5, 1),
        employment_status="active",
    )
    session.add(employee)
    session.flush()
    return employee


def _seed_clean(engine: Engine) -> dict[str, object]:
    with Session(engine) as session:
        tenant_a = _tenant(session, "a")
        tenant_b = _tenant(session, "b")
        employee_a = _employee(session, tenant_a.id, "a")
        session.add(
            EmploymentContract(
                tenant_id=tenant_a.id,
                employee_id=employee_a.id,
                effective_from=date(2026, 5, 1),
                pay_frequency="monthly",
                contract_type="permanent",
            )
        )
        user = User(
            email=f"dq-{uuid4().hex[:8]}@example.com",
            full_name="DQ User",
            hashed_password="!",
            role="viewer",
            is_active=True,
            is_superuser=False,
        )
        session.add(user)
        session.flush()
        session.add(
            AuditLog(
                actor_user_id=user.id,
                event_type="dq.seed",
                entity_type="employee",
                entity_id=str(employee_a.id),
                payload={},
            )
        )
        session.commit()
        return {"tenant_a": tenant_a.id, "tenant_b": tenant_b.id, "user": user.id}


def _results_by_name(engine: Engine) -> dict[str, data_quality.CheckResult]:
    with engine.connect() as connection:
        report = run_checks(connection, environment="test")
    return {result.name: result for result in report.results}


def test_clean_database_passes_every_check(engine: Engine) -> None:
    _seed_clean(engine)
    with engine.connect() as connection:
        report = run_checks(connection, environment="test")
    assert report.passed, [r.name for r in report.failed]


def test_every_check_is_registered_once() -> None:
    names = [check.__name__ for check in CHECKS]
    assert len(names) == len(set(names)) == 5


def test_employee_with_an_unknown_tenant_is_reported(engine: Engine) -> None:
    _seed_clean(engine)
    with Session(engine) as session:
        orphan = _employee(session, uuid4(), "orphan")
        orphan_id = orphan.id.hex  # SQLite stores UUIDs without dashes
        session.commit()

    result = _results_by_name(engine)["tenant_scoped_rows_have_known_tenant"]
    assert not result.passed
    assert result.violations >= 1
    assert any(orphan_id in sample for sample in result.samples)


def test_contract_for_another_tenants_employee_is_reported(engine: Engine) -> None:
    ids = _seed_clean(engine)
    with Session(engine) as session:
        employee_b = _employee(session, ids["tenant_b"], "b")
        session.add(
            EmploymentContract(
                tenant_id=ids["tenant_a"],  # Wrong tenant: the employee is in B.
                employee_id=employee_b.id,
                effective_from=date(2026, 5, 1),
                pay_frequency="monthly",
                contract_type="permanent",
            )
        )
        session.commit()

    result = _results_by_name(engine)["contracts_and_run_lines_stay_within_tenant"]
    assert not result.passed
    assert any(sample.startswith("contract_employee_other_tenant:") for sample in result.samples)


def test_audit_entry_with_an_unknown_actor_is_reported(engine: Engine) -> None:
    _seed_clean(engine)
    with Session(engine) as session:
        session.add(
            AuditLog(
                actor_user_id=uuid4(),
                event_type="dq.unknown_actor",
                entity_type="employee",
                entity_id="x",
                payload={},
            )
        )
        session.commit()

    result = _results_by_name(engine)["audit_entries_resolve_to_a_principal"]
    assert not result.passed
    assert result.violations == 1


def test_audit_entry_with_no_actor_is_reported(engine: Engine) -> None:
    _seed_clean(engine)
    with Session(engine) as session:
        session.add(
            AuditLog(
                actor_user_id=None,
                event_type="dq.no_actor",
                entity_type="employee",
                entity_id="y",
                payload={},
            )
        )
        session.commit()

    result = _results_by_name(engine)["audit_entries_resolve_to_a_principal"]
    assert not result.passed


def test_idempotency_key_without_a_tenant_is_allowed(engine: Engine) -> None:
    _seed_clean(engine)
    with Session(engine) as session:
        session.add(
            IdempotencyKey(
                key=f"dq-{uuid4()}",
                method="POST",
                path="/api/v1/tenants",
                request_hash="0" * 64,
                status_code=201,
                response_body={},
                tenant_id=None,
            )
        )
        session.commit()

    assert _results_by_name(engine)["idempotency_keys_reference_known_tenant"].passed


def test_idempotency_key_with_an_unknown_tenant_is_reported(engine: Engine) -> None:
    _seed_clean(engine)
    with Session(engine) as session:
        session.add(
            IdempotencyKey(
                key=f"dq-{uuid4()}",
                method="POST",
                path="/api/v1/tenants",
                request_hash="1" * 64,
                status_code=201,
                response_body={},
                tenant_id=uuid4(),
            )
        )
        session.commit()

    assert not _results_by_name(engine)["idempotency_keys_reference_known_tenant"].passed


def test_a_missing_table_is_an_error_not_a_pass(engine: Engine) -> None:
    _seed_clean(engine)
    with engine.begin() as connection:
        connection.execute(text("DROP TABLE audit_logs"))

    result = _results_by_name(engine)["audit_entries_resolve_to_a_principal"]
    assert result.error is not None
    assert not result.passed


def test_privilege_guard_is_a_no_op_on_sqlite(engine: Engine) -> None:
    with engine.connect() as connection:
        data_quality.assert_privileged(connection)


def test_run_refuses_when_the_connection_is_not_privileged(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(_connection: object) -> None:
        raise PrivilegeError("not privileged")

    monkeypatch.setattr(data_quality, "assert_privileged", refuse)
    with engine.connect() as connection, pytest.raises(PrivilegeError):
        run_checks(connection, environment="test")


# ---------- CLI and reports ----------


def test_cli_exits_zero_and_writes_reports_for_a_clean_database(
    engine: Engine, tmp_path: Path
) -> None:
    _seed_clean(engine)
    json_path = tmp_path / "report.json"
    markdown_path = tmp_path / "report.md"
    url = str(engine.url)

    code = main(
        [
            "--url", url, "--environment", "test",
            "--json", str(json_path), "--markdown", str(markdown_path),
        ]
    )

    assert code == EXIT_PASSED
    body = json.loads(json_path.read_text(encoding="utf-8"))
    assert body["passed"] is True
    assert body["summary"] == {"total": len(CHECKS), "failed": 0}
    assert "PASS" in markdown_path.read_text(encoding="utf-8").splitlines()[0]


def test_cli_exits_one_when_a_check_fails(engine: Engine, tmp_path: Path) -> None:
    _seed_clean(engine)
    with Session(engine) as session:
        session.add(
            AuditLog(
                actor_user_id=None,
                event_type="dq.cli_fail",
                entity_type="employee",
                entity_id="z",
                payload={},
            )
        )
        session.commit()
    json_path = tmp_path / "failed.json"

    code = main(["--url", str(engine.url), "--environment", "test", "--json", str(json_path)])

    assert code == EXIT_FAILED
    body = json.loads(json_path.read_text(encoding="utf-8"))
    assert body["passed"] is False
    assert body["summary"]["failed"] >= 1


def test_cli_exits_two_when_not_privileged(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(_connection: object) -> None:
        raise PrivilegeError("not privileged")

    monkeypatch.setattr(data_quality, "assert_privileged", refuse)
    code = main(["--url", str(engine.url), "--environment", "test"])
    assert code == EXIT_NOT_PRIVILEGED
