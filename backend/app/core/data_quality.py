"""Privileged data-quality checks (SNOV-346).

These checks look for orphaned or mis-scoped rows independently of the
application. They run as a privileged role, outside the request's RLS session
context, on purpose. Running them through the same guard rails that should have
prevented a bad write would defeat the purpose.

Two rules follow from that:

* The checks refuse to run as a role that cannot see every row. On Postgres a
  non-superuser without BYPASSRLS sees only its tenant's rows, so a violation
  in another tenant would be invisible and the run would falsely pass.
* Each check is a plain SQL query, so the same checks run against any
  environment (local, CI, staging) by changing the database URL.

Results are reported as data (``CheckResult``) so the CLI can write JSON and
Markdown reports and set the exit code.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

# Every table whose rows belong to exactly one employer. Each must carry a
# non-null tenant_id that resolves to a real tenant.
TENANT_SCOPED_TABLES: tuple[str, ...] = (
    "employees",
    "employment_contracts",
    "user_tenant_roles",
    "pay_periods",
    "pay_runs",
    "payroll_run_lines",
    "payroll_line_items",
    "payroll_ledger_entries",
)

SAMPLE_LIMIT = 10


class PrivilegeError(RuntimeError):
    """Raised when the connection cannot see every row, so a pass would mean nothing."""


@dataclass(frozen=True)
class CheckResult:
    name: str
    description: str
    violations: int = 0
    samples: tuple[str, ...] = ()
    error: str | None = None

    @property
    def passed(self) -> bool:
        return self.error is None and self.violations == 0


@dataclass
class Report:
    environment: str
    generated_at: str
    results: list[CheckResult] = field(default_factory=list)

    @property
    def failed(self) -> list[CheckResult]:
        return [result for result in self.results if not result.passed]

    @property
    def passed(self) -> bool:
        return not self.failed


def assert_privileged(connection: Connection) -> None:
    """Refuse to run unless the connection bypasses row-level security.

    SQLite has no RLS, so it is always accepted. That matches the unit tests.
    """
    if connection.dialect.name != "postgresql":
        return
    bypasses = connection.execute(
        text(
            "SELECT rolsuper OR rolbypassrls AS bypass "
            "FROM pg_roles WHERE rolname = current_user"
        )
    ).scalar_one()
    if not bypasses:
        raise PrivilegeError(
            "data-quality checks must run as a role that bypasses RLS "
            "(superuser or BYPASSRLS). As a restricted role, RLS would hide "
            "the rows being checked and a violation could pass unnoticed."
        )


def _run_query(connection: Connection, sql: str) -> list[str]:
    return [str(row[0]) for row in connection.execute(text(sql)).all()]


def _check(
    connection: Connection,
    name: str,
    description: str,
    queries: dict[str, str],
) -> CheckResult:
    """Run each labelled query and collect violations as ``label:id`` strings."""
    try:
        found: list[str] = []
        for label, sql in queries.items():
            found.extend(f"{label}:{row_id}" for row_id in _run_query(connection, sql))
    except SQLAlchemyError as exc:
        # A missing table or a broken query is a failure, not a silent pass.
        return CheckResult(
            name=name,
            description=description,
            error=f"{type(exc).__name__} while running the check",
        )
    return CheckResult(
        name=name,
        description=description,
        violations=len(found),
        samples=tuple(found[:SAMPLE_LIMIT]),
    )


def check_tenant_scoped_rows_have_known_tenant(connection: Connection) -> CheckResult:
    queries = {
        table: (
            f"SELECT id FROM {table} "
            f"WHERE tenant_id IS NULL OR tenant_id NOT IN (SELECT id FROM tenants)"
        )
        for table in TENANT_SCOPED_TABLES
    }
    return _check(
        connection,
        "tenant_scoped_rows_have_known_tenant",
        "Every tenant-scoped row has a non-null tenant_id that exists in tenants.",
        queries,
    )


def check_idempotency_keys_reference_known_tenant(connection: Connection) -> CheckResult:
    # NULL is permitted here by design: a key can belong to a request with no
    # tenant context. A non-null unknown tenant is still a violation.
    return _check(
        connection,
        "idempotency_keys_reference_known_tenant",
        "Non-null idempotency tenant_id values exist in tenants. NULL is allowed.",
        {
            "idempotency_keys": (
                "SELECT id FROM idempotency_keys "
                "WHERE tenant_id IS NOT NULL AND tenant_id NOT IN (SELECT id FROM tenants)"
            )
        },
    )


def check_contracts_and_run_lines_stay_within_tenant(connection: Connection) -> CheckResult:
    queries = {
        "contract_employee_other_tenant": (
            "SELECT c.id FROM employment_contracts c "
            "JOIN employees e ON e.id = c.employee_id WHERE c.tenant_id <> e.tenant_id"
        ),
        "run_line_employee_other_tenant": (
            "SELECT l.id FROM payroll_run_lines l "
            "JOIN employees e ON e.id = l.employee_id WHERE l.tenant_id <> e.tenant_id"
        ),
        "run_line_contract_other_tenant": (
            "SELECT l.id FROM payroll_run_lines l "
            "JOIN employment_contracts c ON c.id = l.contract_id WHERE l.tenant_id <> c.tenant_id"
        ),
    }
    return _check(
        connection,
        "contracts_and_run_lines_stay_within_tenant",
        "An employee's contract and pay-run lines belong to the same tenant as the employee.",
        queries,
    )


def check_payroll_children_match_parent_tenant(connection: Connection) -> CheckResult:
    queries = {
        "pay_run_period_other_tenant": (
            "SELECT r.id FROM pay_runs r "
            "JOIN pay_periods p ON p.id = r.pay_period_id WHERE r.tenant_id <> p.tenant_id"
        ),
        "ledger_run_other_tenant": (
            "SELECT g.id FROM payroll_ledger_entries g "
            "JOIN pay_runs r ON r.id = g.pay_run_id WHERE g.tenant_id <> r.tenant_id"
        ),
        "line_item_run_other_tenant": (
            "SELECT i.id FROM payroll_line_items i "
            "JOIN pay_runs r ON r.id = i.pay_run_id WHERE i.tenant_id <> r.tenant_id"
        ),
    }
    return _check(
        connection,
        "payroll_children_match_parent_tenant",
        "Pay runs, ledger entries and line items match the tenant of their parent.",
        queries,
    )


def check_audit_entries_resolve_to_a_principal(connection: Connection) -> CheckResult:
    # AC: every entry resolves to a real principal. A NULL actor therefore fails
    # too. If a genuine system event needs a NULL actor, the check should name
    # it explicitly rather than be relaxed.
    return _check(
        connection,
        "audit_entries_resolve_to_a_principal",
        "Every audit_logs.actor_user_id is set and refers to an existing user.",
        {
            "audit_logs": (
                "SELECT id FROM audit_logs "
                "WHERE actor_user_id IS NULL OR actor_user_id NOT IN (SELECT id FROM users)"
            )
        },
    )


CHECKS: tuple[Callable[[Connection], CheckResult], ...] = (
    check_tenant_scoped_rows_have_known_tenant,
    check_idempotency_keys_reference_known_tenant,
    check_contracts_and_run_lines_stay_within_tenant,
    check_payroll_children_match_parent_tenant,
    check_audit_entries_resolve_to_a_principal,
)


def run_checks(connection: Connection, environment: str) -> Report:
    """Run every check. Raises PrivilegeError before any check if RLS would hide rows."""
    assert_privileged(connection)
    report = Report(
        environment=environment,
        generated_at=datetime.now(UTC).isoformat(timespec="seconds"),
    )
    for check in CHECKS:
        report.results.append(check(connection))
    return report


def report_to_dict(report: Report) -> dict[str, Any]:
    return {
        "environment": report.environment,
        "generated_at": report.generated_at,
        "passed": report.passed,
        "summary": {
            "total": len(report.results),
            "failed": len(report.failed),
        },
        "checks": [
            {
                "name": result.name,
                "description": result.description,
                "passed": result.passed,
                "violations": result.violations,
                "samples": list(result.samples),
                "error": result.error,
            }
            for result in report.results
        ],
    }


def report_to_markdown(report: Report) -> str:
    status = "PASS" if report.passed else "FAIL"
    lines = [
        f"# Data-quality report: {status}",
        "",
        f"- Environment: `{report.environment}`",
        f"- Generated: {report.generated_at}",
        f"- Checks failed: {len(report.failed)} of {len(report.results)}",
        "",
        "| Check | Result | Violations | Notes |",
        "|---|---|---|---|",
    ]
    for result in report.results:
        verdict = "pass" if result.passed else "**fail**"
        if result.error:
            notes = f"error: {result.error}"
        elif result.samples:
            notes = ", ".join(f"`{sample}`" for sample in result.samples)
        else:
            notes = ""
        lines.append(f"| `{result.name}` | {verdict} | {result.violations} | {notes} |")
    return "\n".join(lines) + "\n"
