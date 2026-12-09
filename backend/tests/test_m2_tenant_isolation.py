"""M2 cross-tenant negative tests at the API layer (SNOV-345).

Every user here is a real non-superuser with a grant in one tenant only. The
seeded admin is a superuser, and superusers bypass tenant checks by design, so
it proves nothing about isolation.

The database-level half is in ``test_tenant_isolation_db.py``. It checks that
row-level security holds for a role that is not a superuser.
"""
from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

import pytest
from app.core.database import AsyncSessionLocal, set_tenant_context
from app.core.payroll_framework import DEFAULT_TENANT_ID
from app.core.security import create_access_token
from app.models.rbac import Role, UserTenantRole
from app.models.tenant import Tenant
from app.models.user import User
from fastapi.testclient import TestClient
from sqlalchemy import select


async def _make_tenant(tenant_id: UUID) -> None:
    token = uuid4().hex[:8]
    async with AsyncSessionLocal() as session:
        # Tenant rows sit behind an identity RLS policy, so the insert needs the
        # superuser context. Test setup only, never a request path.
        await set_tenant_context(session, tenant_id, is_superuser=True)
        session.add(
            Tenant(
                id=tenant_id,
                name=f"Isolation {token}",
                legal_name=f"Isolation {token} Ltd",
                slug=f"isolation-{token}",
                default_pay_frequency="monthly",
                status="active",
            )
        )
        await session.commit()


async def _make_user(role_code: str, tenant_id: UUID) -> UUID:
    async with AsyncSessionLocal() as session:
        await set_tenant_context(session, tenant_id)
        user = User(
            email=f"iso-{uuid4().hex[:10]}@example.com",
            full_name="Isolation Test",
            hashed_password="!",  # Tokens are minted directly; no login is performed.
            role="viewer",
            is_active=True,
            is_superuser=False,
        )
        session.add(user)
        await session.flush()
        role = (await session.execute(select(Role).where(Role.code == role_code))).scalar_one()
        session.add(
            UserTenantRole(
                user_id=user.id,
                tenant_id=tenant_id,
                role_id=role.id,
                is_active=True,
            )
        )
        await session.commit()
        return user.id


def _headers(user_id: UUID, tenant_id: UUID) -> dict[str, str]:
    token = create_access_token(str(user_id), {"tenant_id": str(tenant_id)})
    return {"Authorization": f"Bearer {token}", "X-Tenant-ID": str(tenant_id)}


def _employee_payload() -> dict[str, object]:
    token = uuid4().hex[:10]
    return {
        "first_name": "Isolation",
        "last_name": "Subject",
        "email": f"iso-emp-{token}@example.com",
        "national_insurance_number": f"AB{uuid4().int % 1_000_000:06d}C",
        "tax_code": "1257L",
        "employment_start_date": "2026-05-01",
        "job_title": "Isolation subject",
    }


@pytest.fixture(scope="module")
def two_tenants(client: TestClient) -> dict[str, Any]:
    tenant_b = uuid4()
    client.portal.call(_make_tenant, tenant_b)
    admin_a = client.portal.call(_make_user, "tenant_owner", DEFAULT_TENANT_ID)
    admin_b = client.portal.call(_make_user, "tenant_owner", tenant_b)
    return {
        "a": {"headers": _headers(admin_a, DEFAULT_TENANT_ID)},
        "b": {"headers": _headers(admin_b, tenant_b)},
        "b_tenant_id": str(tenant_b),
    }


@pytest.fixture(scope="module")
def employee_in_b(client: TestClient, two_tenants: dict) -> dict[str, str]:
    response = client.post(
        "/api/v1/employees",
        json=_employee_payload(),
        headers=two_tenants["b"]["headers"],
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_tenant_a_cannot_read_tenant_b_employee_by_id(
    client: TestClient, two_tenants: dict, employee_in_b: dict
) -> None:
    response = client.get(
        f"/api/v1/employees/{employee_in_b['id']}",
        headers=two_tenants["a"]["headers"],
    )
    assert response.status_code == 404
    assert employee_in_b["first_name"] not in response.text


def test_tenant_a_employee_list_excludes_tenant_b_records(
    client: TestClient, two_tenants: dict, employee_in_b: dict
) -> None:
    response = client.get("/api/v1/employees", headers=two_tenants["a"]["headers"])
    assert response.status_code == 200
    assert employee_in_b["id"] not in {row["id"] for row in response.json()}


def test_tenant_a_cannot_list_tenant_b_by_query_parameter(
    client: TestClient, two_tenants: dict, employee_in_b: dict
) -> None:
    b_tenant_id = employee_in_b["tenant_id"]
    response = client.get(
        f"/api/v1/employees?tenant_id={b_tenant_id}",
        headers=two_tenants["a"]["headers"],
    )
    assert response.status_code == 403


def test_tenant_b_employee_is_visible_to_tenant_b(
    client: TestClient, two_tenants: dict, employee_in_b: dict
) -> None:
    response = client.get(
        f"/api/v1/employees/{employee_in_b['id']}",
        headers=two_tenants["b"]["headers"],
    )
    assert response.status_code == 200
    assert response.json()["id"] == employee_in_b["id"]


def test_tenant_a_cannot_create_in_tenant_b_by_header(
    client: TestClient, two_tenants: dict
) -> None:
    """A tenant A token sent with tenant B's header has no grant in B."""
    a_token = two_tenants["a"]["headers"]["Authorization"]
    response = client.post(
        "/api/v1/employees",
        json=_employee_payload(),
        headers={"Authorization": a_token, "X-Tenant-ID": two_tenants["b_tenant_id"]},
    )
    assert response.status_code == 403


def test_tenant_a_cannot_read_tenant_b_contract_by_id(
    client: TestClient, two_tenants: dict, employee_in_b: dict
) -> None:
    created = client.post(
        "/api/v1/employment-contracts",
        json={
            "employee_id": employee_in_b["id"],
            "pay_frequency": "monthly",
            "contract_type": "permanent",
            "annual_salary": "30000.00",
            "weekly_hours": "37.50",
            "effective_from": "2026-05-01",
        },
        headers=two_tenants["b"]["headers"] | {"Idempotency-Key": f"iso-{uuid4()}"},
    )
    assert created.status_code == 201, created.text
    contract_id = created.json()["id"]

    response = client.get(
        f"/api/v1/employment-contracts/{contract_id}",
        headers=two_tenants["a"]["headers"],
    )
    assert response.status_code == 404
    assert "annual_salary" not in response.text
