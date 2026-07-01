"""RBAC catalog drift guard.

These are the assertions that catch a privilege mistake at commit time. They
run without a database on purpose — the catalog is seeded at boot, so by the
time a database could disagree the wrong grant already exists.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from app.core import rbac_matrix
from app.core.payroll_framework import (
    ROLE_PERMISSION_CODES,
    SYSTEM_PERMISSIONS,
    SYSTEM_ROLES,
)
from app.core.rbac_matrix import (
    ROLE_GRANTING_ROLES,
    WRITE_PERMISSIONS,
    as_table,
    build_matrix,
    catalog_drift,
    permission_codes,
    render_markdown,
    role_codes,
)


def test_catalog_has_no_drift() -> None:
    assert catalog_drift() == []


def test_every_role_resolves_to_a_grant() -> None:
    matrix = build_matrix()
    assert set(matrix) == set(role_codes())


def test_tenant_owner_holds_every_permission() -> None:
    matrix = build_matrix()
    assert matrix["tenant_owner"].permissions == set(permission_codes())


def test_viewer_and_self_service_are_read_only() -> None:
    matrix = build_matrix()
    assert matrix["payroll_viewer"].is_read_only
    assert matrix["employee_self_service"].is_read_only


def test_payroll_admin_can_run_payroll_but_not_manage_tenants() -> None:
    admin = build_matrix()["payroll_admin"]
    assert admin.allows("payroll:run")
    assert not admin.allows("tenants:manage")


def test_only_tenant_owner_can_grant_roles() -> None:
    granting = {
        code for code, grant in build_matrix().items() if grant.allows("rbac:manage")
    }
    assert granting == set(ROLE_GRANTING_ROLES)


def test_self_service_is_the_narrowest_role() -> None:
    matrix = build_matrix()
    self_service = matrix["employee_self_service"].permissions
    for code, grant in matrix.items():
        if code != "employee_self_service":
            assert self_service <= grant.permissions, f"{code} is narrower than self-service"


def test_write_permissions_are_all_declared() -> None:
    assert set(permission_codes()) >= WRITE_PERMISSIONS


def test_no_role_grants_a_permission_twice() -> None:
    for role, codes in ROLE_PERMISSION_CODES.items():
        assert len(codes) == len(set(codes)), role


# --- SNOV-359: drift is a failing test -----------------------------------
#
# Each test breaks the catalog on purpose, one inconsistency at a time, and
# checks that catalog_drift() reports it. A guard that never fires is a guard
# that was never tested.

_EVIDENCE = Path(__file__).resolve().parents[2] / "docs" / "handbook" / "rbac-matrix.md"


def _granted(**overrides: list[str]) -> dict[str, list[str]]:
    base = {role: list(codes) for role, codes in ROLE_PERMISSION_CODES.items()}
    base.update(overrides)
    return base


def test_an_undeclared_role_holding_grants_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    patched = _granted(ghost_role=["employees:read"])
    monkeypatch.setattr(rbac_matrix, "ROLE_PERMISSION_CODES", patched)
    assert "ROLE_PERMISSION_CODES grants to undeclared role 'ghost_role'" in catalog_drift()


def test_a_grant_of_an_undeclared_permission_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    patched = _granted(payroll_viewer=["employees:read", "payroll:read", "payroll:typo"])
    monkeypatch.setattr(rbac_matrix, "ROLE_PERMISSION_CODES", patched)
    assert "role 'payroll_viewer' grants undeclared permission 'payroll:typo'" in catalog_drift()


def test_a_declared_role_with_no_grants_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    patched = _granted()
    del patched["payroll_viewer"]
    monkeypatch.setattr(rbac_matrix, "ROLE_PERMISSION_CODES", patched)
    assert "role 'payroll_viewer' is declared but granted no permissions" in catalog_drift()


def test_a_declared_permission_granted_to_nobody_is_reported(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    patched = {
        role: [code for code in codes if code != "payroll:run"]
        for role, codes in ROLE_PERMISSION_CODES.items()
    }
    monkeypatch.setattr(rbac_matrix, "ROLE_PERMISSION_CODES", patched)
    assert "permission 'payroll:run' is declared but granted to no role" in catalog_drift()


def test_a_permission_listed_twice_for_one_role_is_reported(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    patched = _granted(tenant_owner=[*ROLE_PERMISSION_CODES["tenant_owner"], "employees:read"])
    monkeypatch.setattr(rbac_matrix, "ROLE_PERMISSION_CODES", patched)
    assert "role 'tenant_owner' lists a permission more than once" in catalog_drift()


def test_a_duplicate_role_in_the_catalog_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rbac_matrix, "SYSTEM_ROLES", [*SYSTEM_ROLES, dict(SYSTEM_ROLES[0])])
    assert "SYSTEM_ROLES contains duplicate codes" in catalog_drift()


def test_a_duplicate_permission_in_the_catalog_is_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        rbac_matrix, "SYSTEM_PERMISSIONS", [*SYSTEM_PERMISSIONS, dict(SYSTEM_PERMISSIONS[0])]
    )
    assert "SYSTEM_PERMISSIONS contains duplicate codes" in catalog_drift()


def test_every_problem_is_reported_in_one_run(monkeypatch: pytest.MonkeyPatch) -> None:
    """One run reports the whole picture, not the first problem it meets."""
    patched = _granted(ghost_role=["employees:read"], payroll_viewer=["payroll:typo"])
    monkeypatch.setattr(rbac_matrix, "ROLE_PERMISSION_CODES", patched)
    problems = catalog_drift()
    assert any("ghost_role" in problem for problem in problems)
    assert any("payroll:typo" in problem for problem in problems)
    assert len(problems) >= 2


def test_the_serialised_table_matches_the_catalog() -> None:
    table = {row["role"]: row for row in as_table()}
    assert set(table) == set(role_codes())
    for role, row in table.items():
        assert row["permissions"] == sorted(ROLE_PERMISSION_CODES[role])
    assert table["tenant_owner"]["read_only"] is False
    assert table["employee_self_service"]["read_only"] is True
    json.dumps(as_table())  # must be serialisable for the evidence export


def test_the_committed_evidence_document_is_current() -> None:
    """Fails when the catalog changed and the document was not regenerated."""
    assert _EVIDENCE.exists(), f"{_EVIDENCE} is missing. Run: make rbac-matrix"
    assert _EVIDENCE.read_text(encoding="utf-8") == render_markdown(), (
        "docs/handbook/rbac-matrix.md is out of date. Run: make rbac-matrix"
    )
