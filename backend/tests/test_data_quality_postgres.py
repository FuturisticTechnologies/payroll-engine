"""Data-quality checks on a real Postgres (SNOV-346).

``test_data_quality.py`` runs the checks on SQLite, where there is no row-level
security. The two properties that matter on Postgres are tested here:

1. The privilege guard refuses a restricted role. Otherwise RLS hides the rows
   being checked and a violation passes falsely.
2. A violation written to a real database is reported by the check.

Skipped unless ``DATABASE_URL_SYNC`` is Postgres. CI provides one.
"""
from __future__ import annotations

from collections.abc import Iterator
from uuid import uuid4

import pytest
from app.core.config import get_settings
from app.core.data_quality import CHECKS, PrivilegeError, run_checks
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

_URL = get_settings().database_url_sync
ROLE = "snov346_restricted_reader"

pytestmark = pytest.mark.skipif(
    not _URL.startswith("postgresql"),
    reason="the privilege guard and RLS are Postgres features",
)


@pytest.fixture(scope="module")
def engine() -> Iterator[Engine]:
    eng = create_engine(_URL, future=True)
    yield eng
    eng.dispose()


@pytest.fixture(scope="module")
def restricted_role(engine: Engine) -> Iterator[str]:
    """A role that is neither a superuser nor BYPASSRLS, so RLS applies to it."""
    with engine.begin() as connection:
        connection.execute(text(f"DROP ROLE IF EXISTS {ROLE}"))
        connection.execute(text(f"CREATE ROLE {ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
    yield ROLE
    with engine.begin() as connection:
        connection.execute(text(f"DROP ROLE IF EXISTS {ROLE}"))


def test_the_restricted_role_is_refused_before_any_check_runs(
    engine: Engine, restricted_role: str
) -> None:
    with engine.connect() as connection:
        connection.execute(text(f"SET ROLE {restricted_role}"))
        try:
            with pytest.raises(PrivilegeError, match="bypasses RLS"):
                run_checks(connection, environment="test")
        finally:
            connection.rollback()


def test_the_owner_connection_is_accepted(engine: Engine) -> None:
    with engine.connect() as connection:
        report = run_checks(connection, environment="test")
    assert len(report.results) == len(CHECKS)
    names = [result.name for result in report.results]
    assert len(names) == len(set(names)), "every check must report under a unique name"


def test_a_violation_written_to_postgres_is_reported(engine: Engine) -> None:
    """An audit entry with no actor is a violation. Written as the owner, it is visible.

    audit_logs is append-only (migration 20260602_0004), so the row cannot be
    deleted afterwards. That is the control working, not a test bug. This test runs
    only against the throwaway CI database, which is discarded after each run.
    """
    marker = f"snov346-{uuid4().hex}"
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO audit_logs (id, event_type, entity_type, entity_id, payload) "
                "VALUES (gen_random_uuid(), 'snov346.no_actor', 'test', :marker, '{}'::jsonb)"
            ),
            {"marker": marker},
        )
    with engine.connect() as connection:
        report = run_checks(connection, environment="test")
    result = next(r for r in report.results if r.name == "audit_entries_resolve_to_a_principal")
    assert not result.passed
    assert result.violations >= 1
