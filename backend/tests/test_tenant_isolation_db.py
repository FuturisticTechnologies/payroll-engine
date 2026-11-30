"""Cross-tenant isolation asserted in Postgres, not in application code (SNOV-345).

Acceptance criterion: isolation is asserted at the database level. The
application's own tenant checks are tested in ``test_m2_tenant_isolation.py``.
This file tests the row-level security policies directly.

Two facts shape the test:

* Superusers bypass RLS, even with FORCE ROW LEVEL SECURITY. The docker-compose
  database user is a superuser, so the test queries as a dedicated NOLOGIN role
  that is not a superuser. ``SET LOCAL ROLE`` lets the test connection assume it.
* Setup rows are inserted as the owner, which bypasses RLS, so the fixtures can
  seed two tenants.

Skipped unless ``DATABASE_URL_SYNC`` is Postgres. CI provides one.
"""
from __future__ import annotations

from collections.abc import Iterator
from uuid import UUID, uuid4

import pytest
from app.core.config import get_settings
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError

ROLE = "snov345_tenant_reader"
_SYNC_URL = get_settings().database_url_sync

pytestmark = pytest.mark.skipif(
    not _SYNC_URL.startswith("postgresql"),
    reason="row-level security is a Postgres feature",
)


def _insert_employee(connection, tenant_id: UUID, tag: str) -> UUID:  # type: ignore[no-untyped-def]
    employee_id = uuid4()
    connection.execute(
        text(
            """
            INSERT INTO employees (
                id, tenant_id, employee_number, first_name, last_name, email,
                national_insurance_number, tax_code, ni_category,
                employment_start_date, employment_status
            ) VALUES (
                :id, :tenant_id, :number, 'Iso', 'Db', :email,
                :ni, '1257L', 'A', '2026-05-01', 'active'
            )
            """
        ),
        {
            "id": str(employee_id),
            "tenant_id": str(tenant_id),
            "number": f"DB-{tag}",
            "email": f"db-{tag}@example.com",
            "ni": f"AB{uuid4().int % 1_000_000:06d}C",
        },
    )
    return employee_id


@pytest.fixture(scope="module")
def engine() -> Iterator[Engine]:
    eng = create_engine(_SYNC_URL, future=True)
    yield eng
    eng.dispose()


@pytest.fixture(scope="module")
def seeded(engine: Engine) -> Iterator[dict[str, object]]:
    tag = uuid4().hex[:8]
    tenant_a = uuid4()
    tenant_b = uuid4()
    with engine.begin() as connection:
        for tenant_id in (tenant_a, tenant_b):
            connection.execute(
                text(
                    """
                    INSERT INTO tenants (id, name, legal_name, slug, default_pay_frequency, status)
                    VALUES (:id, 'DB Iso', 'DB Iso Ltd', :slug, 'monthly', 'active')
                    """
                ),
                {"id": str(tenant_id), "slug": f"db-iso-{tenant_id.hex[:12]}"},
            )
        employee_a = _insert_employee(connection, tenant_a, f"a-{tag}")
        employee_b = _insert_employee(connection, tenant_b, f"b-{tag}")

    with engine.begin() as connection:
        connection.execute(text(f"DROP ROLE IF EXISTS {ROLE}"))
        connection.execute(text(f"CREATE ROLE {ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
        connection.execute(text(f"GRANT USAGE ON SCHEMA public TO {ROLE}"))
        connection.execute(text(f"GRANT SELECT, INSERT, UPDATE, DELETE ON employees TO {ROLE}"))

    yield {"tenant_a": tenant_a, "tenant_b": tenant_b, "a": employee_a, "b": employee_b}

    with engine.begin() as connection:
        connection.execute(
            text("DELETE FROM employees WHERE id IN (:a, :b)"),
            {"a": str(employee_a), "b": str(employee_b)},
        )
        connection.execute(text("DELETE FROM tenants WHERE id IN (:a, :b)"),
                           {"a": str(tenant_a), "b": str(tenant_b)})
        connection.execute(text(f"REVOKE ALL ON employees FROM {ROLE}"))
        connection.execute(text(f"REVOKE USAGE ON SCHEMA public FROM {ROLE}"))
        connection.execute(text(f"DROP ROLE IF EXISTS {ROLE}"))


def _as_tenant(connection, tenant_id: UUID | None, *, superuser: bool = False):  # type: ignore[no-untyped-def]
    """Assume the restricted role inside a transaction, with the tenant context set."""
    connection.execute(text(f"SET LOCAL ROLE {ROLE}"))
    connection.execute(
        text("SELECT set_config('app.tenant_id', :t, true)"),
        {"t": str(tenant_id) if tenant_id else ""},
    )
    connection.execute(
        text("SELECT set_config('app.is_superuser', :s, true)"),
        {"s": "true" if superuser else "false"},
    )


def test_restricted_role_is_not_a_superuser_and_cannot_bypass_rls(
    engine: Engine, seeded: dict[str, object]
) -> None:
    # `seeded` creates ROLE. Without it the role does not exist yet, and the
    # lookup finds no row. That was the CI failure (NoResultFound).
    with engine.connect() as connection:
        flags = connection.execute(
            text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = :r"),
            {"r": ROLE},
        ).one_or_none()
    assert flags is not None, f"role {ROLE} was not created by the seed fixture"
    assert flags.rolsuper is False
    assert flags.rolbypassrls is False


def test_tenant_a_sees_only_its_own_employees(engine: Engine, seeded: dict[str, object]) -> None:
    with engine.begin() as connection:
        _as_tenant(connection, seeded["tenant_a"])
        visible = {
            row.id
            for row in connection.execute(text("SELECT id FROM employees")).all()
        }
    assert seeded["a"] in visible
    assert seeded["b"] not in visible


def test_direct_lookup_of_another_tenants_row_returns_nothing(
    engine: Engine, seeded: dict[str, object]
) -> None:
    with engine.begin() as connection:
        _as_tenant(connection, seeded["tenant_a"])
        found = connection.execute(
            text("SELECT id FROM employees WHERE id = :id"),
            {"id": str(seeded["b"])},
        ).all()
    assert found == []


def test_update_of_another_tenants_row_affects_nothing(
    engine: Engine, seeded: dict[str, object]
) -> None:
    with engine.begin() as connection:
        _as_tenant(connection, seeded["tenant_a"])
        result = connection.execute(
            text("UPDATE employees SET job_title = 'hijacked' WHERE id = :id"),
            {"id": str(seeded["b"])},
        )
        assert result.rowcount == 0

    with engine.connect() as connection:
        title = connection.execute(
            text("SELECT job_title FROM employees WHERE id = :id"),
            {"id": str(seeded["b"])},
        ).scalar_one()
    assert title != "hijacked"


def test_delete_of_another_tenants_row_affects_nothing(
    engine: Engine, seeded: dict[str, object]
) -> None:
    with engine.begin() as connection:
        _as_tenant(connection, seeded["tenant_a"])
        result = connection.execute(
            text("DELETE FROM employees WHERE id = :id"),
            {"id": str(seeded["b"])},
        )
        assert result.rowcount == 0


def test_insert_into_another_tenant_is_rejected_by_policy(
    engine: Engine, seeded: dict[str, object]
) -> None:
    with (
        pytest.raises(DBAPIError, match="row-level security"),
        engine.begin() as connection,
    ):
        _as_tenant(connection, seeded["tenant_a"])
        _insert_employee(connection, seeded["tenant_b"], f"x-{uuid4().hex[:8]}")


def test_no_tenant_context_sees_no_rows(engine: Engine, seeded: dict[str, object]) -> None:
    """Default deny: a connection that never set a tenant sees nothing."""
    with engine.begin() as connection:
        _as_tenant(connection, None)
        count = connection.execute(text("SELECT COUNT(*) FROM employees")).scalar_one()
    assert count == 0


def test_superuser_flag_is_the_only_cross_tenant_path(
    engine: Engine, seeded: dict[str, object]
) -> None:
    """The documented escape hatch. It must stay explicit and be the only one."""
    with engine.begin() as connection:
        _as_tenant(connection, seeded["tenant_a"], superuser=True)
        visible = {
            row.id
            for row in connection.execute(text("SELECT id FROM employees")).all()
        }
    assert seeded["a"] in visible
    assert seeded["b"] in visible
