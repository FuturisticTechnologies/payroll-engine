"""M2 role/permission matrix across every M2 route (SNOV-345).

``test_rbac_matrix.py`` checks the catalog. This file checks that each M2 route
enforces it. For every (route, role) pair it expects:

* a role that lacks the route's permission gets 403, and
* a role that holds it does not get 401 or 403. Body validation may still
  return 422 on the empty payloads used here, which is fine.

Expectations are derived from ``ROLE_PERMISSION_CODES``, so a change to the
catalog changes the expected result here without edits to this file.
"""
from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from app.core.database import AsyncSessionLocal, set_tenant_context
from app.core.payroll_framework import DEFAULT_TENANT_ID, ROLE_PERMISSION_CODES
from app.core.security import create_access_token
from app.models.rbac import Role, UserTenantRole
from app.models.user import User
from fastapi.testclient import TestClient
from sqlalchemy import select

# (method, path, permission the route requires, body)
ROUTES: list[tuple[str, str, str, dict[str, object] | None]] = [
    ("GET", "/api/v1/employees", "employees:read", None),
    ("POST", "/api/v1/employees", "employees:write", {}),
    ("GET", "/api/v1/employment-contracts", "contracts:manage", None),
    ("POST", "/api/v1/employment-contracts", "contracts:manage", {}),
    ("GET", "/api/v1/tenants", "tenants:manage", None),
    ("POST", "/api/v1/tenants", "tenants:manage", {}),
    ("GET", "/api/v1/framework", "employees:read", None),
    ("GET", "/api/v1/pay-runs", "payroll:read", None),
    ("POST", "/api/v1/pay-runs", "payroll:run", {}),
]

ROLES: list[str | None] = [*ROLE_PERMISSION_CODES.keys(), None]


async def _make_user(role_code: str | None) -> UUID:
    async with AsyncSessionLocal() as session:
        await set_tenant_context(session, DEFAULT_TENANT_ID)
        user = User(
            email=f"matrix-{uuid4().hex[:10]}@example.com",
            full_name="Matrix Test",
            hashed_password="!",
            role="viewer",
            is_active=True,
            is_superuser=False,
        )
        session.add(user)
        await session.flush()
        if role_code is not None:
            role = (await session.execute(select(Role).where(Role.code == role_code))).scalar_one()
            session.add(
                UserTenantRole(
                    user_id=user.id,
                    tenant_id=DEFAULT_TENANT_ID,
                    role_id=role.id,
                    is_active=True,
                )
            )
        await session.commit()
        return user.id


@pytest.fixture(scope="module")
def headers_by_role(client: TestClient) -> dict[str, dict[str, str]]:
    headers: dict[str, dict[str, str]] = {}
    for role in ROLES:
        user_id = client.portal.call(_make_user, role)
        token = create_access_token(str(user_id), {"tenant_id": str(DEFAULT_TENANT_ID)})
        headers[role or "no_role"] = {
            "Authorization": f"Bearer {token}",
            "X-Tenant-ID": str(DEFAULT_TENANT_ID),
        }
    return headers


def _cases() -> list[object]:
    cases = []
    for method, path, permission, body in ROUTES:
        for role in ROLES:
            label = role or "no_role"
            cases.append(
                pytest.param(method, path, permission, body, label, id=f"{method}-{path}-{label}")
            )
    return cases


@pytest.mark.parametrize(("method", "path", "permission", "body", "role"), _cases())
def test_route_enforces_the_role_matrix(
    client: TestClient,
    headers_by_role: dict[str, dict[str, str]],
    method: str,
    path: str,
    permission: str,
    body: dict[str, object] | None,
    role: str,
) -> None:
    granted = role != "no_role" and permission in ROLE_PERMISSION_CODES.get(role, [])
    headers = {**headers_by_role[role], "Idempotency-Key": str(uuid4())}
    kwargs: dict[str, object] = {"headers": headers}
    if body is not None:
        kwargs["json"] = body

    response = client.request(method, path, **kwargs)

    if granted:
        assert response.status_code not in (401, 403), (
            f"{role} holds {permission} but got {response.status_code}"
        )
    else:
        assert response.status_code == 403, (
            f"{role} lacks {permission} but got {response.status_code}"
        )


def test_no_token_is_401_on_every_m2_route(client: TestClient) -> None:
    for method, path, _permission, body in ROUTES:
        kwargs: dict[str, object] = {}
        if body is not None:
            kwargs["json"] = body
        response = client.request(method, path, **kwargs)
        assert response.status_code == 401, f"{method} {path} returned {response.status_code}"


def test_every_granted_permission_is_exercised_by_a_route() -> None:
    """If a permission has no route, the matrix above cannot catch a mistake on it."""
    exercised = {permission for _m, _p, permission, _b in ROUTES}
    granted_somewhere = {code for codes in ROLE_PERMISSION_CODES.values() for code in codes}
    unexercised = granted_somewhere - exercised - {"rbac:manage"}
    assert not unexercised, f"permissions with no M2 route under test: {sorted(unexercised)}"
