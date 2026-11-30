"""Make audit_logs append-only at the database level (SNOV-324).

Migration 0001 created ``audit_logs`` but granted nothing and blocked nothing.
This revision adds the two controls SNOV-324 requires:

1. **Grants.** A dedicated ``payroll_app`` role (NOLOGIN) receives only SELECT
   and INSERT on ``audit_logs``. UPDATE, DELETE and TRUNCATE are never granted,
   and are revoked from PUBLIC.
2. **Trigger.** A BEFORE UPDATE / DELETE / TRUNCATE trigger rejects every change.
   Table owners bypass grants, and the application currently connects as the
   owner, so the trigger is what stops mutation on the live connection.

Why a new revision rather than editing 0001: 0001 is already applied on any
database that ran it, and editing an applied migration does not change that
database.

Revision ID: 20260602_0004
Revises: 20260601_0003
Create Date: 2026-06-02
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "20260602_0004"
down_revision: str | None = "20260601_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "payroll_app"


def upgrade() -> None:
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'payroll_app') THEN
                CREATE ROLE payroll_app NOLOGIN;
            END IF;
        END
        $$
        """
    )

    op.execute("REVOKE ALL ON audit_logs FROM PUBLIC")
    op.execute(f"REVOKE ALL ON audit_logs FROM {APP_ROLE}")
    op.execute(f"GRANT SELECT, INSERT ON audit_logs TO {APP_ROLE}")

    op.execute(
        """
        CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'audit_logs is append-only';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER trg_audit_logs_append_only
        BEFORE UPDATE OR DELETE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation()
        """
    )
    op.execute(
        """
        CREATE TRIGGER trg_audit_logs_no_truncate
        BEFORE TRUNCATE ON audit_logs
        FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_log_mutation()
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON audit_logs")
    op.execute("DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs")
    op.execute("DROP FUNCTION IF EXISTS prevent_audit_log_mutation()")
    op.execute(f"REVOKE ALL ON audit_logs FROM {APP_ROLE}")
    # The role is deliberately left in place. It is cluster-wide, and
    # upgrade() is idempotent about creating it. Dropping it could break
    # other databases in the same cluster.
