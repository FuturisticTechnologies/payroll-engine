"""SNOV-324: the audit log is append-only and the migration chain is sound.

The chain test runs everywhere. The database tests need Postgres, because the
controls are Postgres grants and triggers, which SQLite does not have. They
skip unless ``DATABASE_URL_SYNC`` points at Postgres, which CI does.

The upgrade/downgrade round trip is a separate CI step rather than a test here.
Running ``downgrade base`` inside pytest would drop the schema that the other
tests share.
"""
from __future__ import annotations

import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError

BACKEND_DIR = Path(__file__).resolve().parents[1]
MIGRATIONS_DIR = BACKEND_DIR / "app" / "db" / "migrations"
HEAD_REVISION = "20260602_0004"

_SYNC_URL = os.environ.get("DATABASE_URL_SYNC", "")
requires_postgres = pytest.mark.skipif(
    not _SYNC_URL.startswith("postgresql"),
    reason="audit append-only controls are Postgres grants and triggers",
)


def _script_directory() -> ScriptDirectory:
    return ScriptDirectory(str(MIGRATIONS_DIR))


def test_single_head_is_the_audit_append_only_revision() -> None:
    assert _script_directory().get_heads() == [HEAD_REVISION]


def test_migration_chain_is_linear_from_the_initial_schema() -> None:
    script = _script_directory()
    chain = [rev.revision for rev in script.walk_revisions("base", "heads")]
    chain.reverse()
    assert chain == [
        "20260410_0001",
        "20260501_0002",
        "20260601_0003",
        HEAD_REVISION,
    ]


@pytest.fixture(scope="module")
def pg_engine():
    if not _SYNC_URL.startswith("postgresql"):
        pytest.skip("needs Postgres")

    engine = create_engine(_SYNC_URL)
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    config.set_main_option("sqlalchemy.url", _SYNC_URL)
    # No-op when the database is already at head, which CI guarantees.
    command.upgrade(config, "head")
    yield engine
    engine.dispose()


def _insert_audit_row(connection, entity_id: str) -> None:
    connection.execute(
        text(
            "INSERT INTO audit_logs (event_type, entity_type, entity_id, payload) "
            "VALUES ('test.append', 'test', :entity_id, '{}'::jsonb)"
        ),
        {"entity_id": entity_id},
    )


@requires_postgres
def test_owner_cannot_update_audit_rows(pg_engine) -> None:
    entity_id = f"snov324-update-{uuid4().hex}"
    with pg_engine.begin() as connection:
        _insert_audit_row(connection, entity_id)

    with pytest.raises(DBAPIError, match="append-only"), pg_engine.begin() as connection:
        connection.execute(
            text("UPDATE audit_logs SET event_type = 'x' WHERE entity_id = :e"),
            {"e": entity_id},
        )


@requires_postgres
def test_owner_cannot_delete_audit_rows(pg_engine) -> None:
    entity_id = f"snov324-delete-{uuid4().hex}"
    with pg_engine.begin() as connection:
        _insert_audit_row(connection, entity_id)

    with pytest.raises(DBAPIError, match="append-only"), pg_engine.begin() as connection:
        connection.execute(
            text("DELETE FROM audit_logs WHERE entity_id = :e"),
            {"e": entity_id},
        )


@requires_postgres
def test_owner_cannot_truncate_audit_logs(pg_engine) -> None:
    with pytest.raises(DBAPIError, match="append-only"), pg_engine.begin() as connection:
        connection.execute(text("TRUNCATE audit_logs"))


@requires_postgres
def test_app_role_has_insert_and_select_only(pg_engine) -> None:
    with pg_engine.connect() as connection:
        privileges = connection.execute(
            text(
                "SELECT "
                " has_table_privilege('payroll_app', 'audit_logs', 'SELECT') AS sel, "
                " has_table_privilege('payroll_app', 'audit_logs', 'INSERT') AS ins, "
                " has_table_privilege('payroll_app', 'audit_logs', 'UPDATE') AS upd, "
                " has_table_privilege('payroll_app', 'audit_logs', 'DELETE') AS del_priv, "
                " has_table_privilege('payroll_app', 'audit_logs', 'TRUNCATE') AS trn"
            )
        ).one()

    assert privileges.sel is True
    assert privileges.ins is True
    assert privileges.upd is False
    assert privileges.del_priv is False
    assert privileges.trn is False
