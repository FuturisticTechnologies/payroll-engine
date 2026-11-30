"""Concurrent idempotency replay for M2 creates (SNOV-345).

The sequential replay is covered in ``test_milestone2.py``. Here several
identical requests race on the same ``Idempotency-Key``. The guarantees are:

1. Exactly one resource is created, whatever the interleaving.
2. Every 201 returns the same resource id.
3. A request that loses the race gets 409 ("still in progress") or replays the
   stored response. It never creates a second row.
4. The same key with a different payload is never accepted as a replay.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from app.core.config import get_settings
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

TENANTS = "/api/v1/tenants"
WORKERS = 8


def _tenant_payload(slug: str, name: str = "Concurrent Ltd") -> dict[str, object]:
    return {
        "name": name,
        "legal_name": f"{name} Limited",
        "slug": slug,
        "default_pay_frequency": "monthly",
        "status": "active",
    }


def _count_tenants_with_slug(slug: str) -> int:
    engine = create_engine(get_settings().database_url_sync, future=True)
    try:
        with engine.connect() as connection:
            return int(
                connection.execute(
                    text("SELECT COUNT(*) FROM tenants WHERE slug = :slug"),
                    {"slug": slug},
                ).scalar_one()
            )
    finally:
        engine.dispose()


def test_concurrent_identical_creates_produce_one_resource(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    slug = f"race-{uuid4().hex[:10]}"
    payload = _tenant_payload(slug)
    key = f"race-{uuid4()}"

    def post(_: int):  # type: ignore[no-untyped-def]
        return client.post(
            TENANTS,
            json=payload,
            headers=auth_headers | {"Idempotency-Key": key},
        )

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        responses = list(pool.map(post, range(WORKERS)))

    statuses = {r.status_code for r in responses}
    assert statuses <= {201, 409}, f"unexpected statuses: {statuses}"
    assert 201 in statuses, "no request won the race"

    created_ids = {r.json()["id"] for r in responses if r.status_code == 201}
    assert len(created_ids) == 1, f"201 responses returned {len(created_ids)} different ids"

    assert _count_tenants_with_slug(slug) == 1


def test_concurrent_same_key_with_different_payload_never_replays(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    key = f"clash-{uuid4()}"
    payloads = [
        _tenant_payload(f"clash-a-{uuid4().hex[:8]}", name="First Ltd"),
        _tenant_payload(f"clash-b-{uuid4().hex[:8]}", name="Second Ltd"),
    ]

    def post(index: int):  # type: ignore[no-untyped-def]
        return index, client.post(
            TENANTS,
            json=payloads[index % 2],
            headers=auth_headers | {"Idempotency-Key": key},
        )

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        results = list(pool.map(post, range(WORKERS)))

    winners = {index % 2 for index, r in results if r.status_code == 201}
    assert len(winners) <= 1, "two different payloads both created a resource under one key"

    for index, response in results:
        if response.status_code == 201:
            assert response.json()["slug"] == payloads[index % 2]["slug"]
        else:
            assert response.status_code in (409,), f"unexpected {response.status_code}"


def test_replay_after_the_race_returns_the_original_response(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    slug = f"after-{uuid4().hex[:10]}"
    payload = _tenant_payload(slug)
    key = f"after-{uuid4()}"
    headers = auth_headers | {"Idempotency-Key": key}

    first = client.post(TENANTS, json=payload, headers=headers)
    assert first.status_code == 201

    replay = client.post(TENANTS, json=payload, headers=headers)
    assert replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]
    assert _count_tenants_with_slug(slug) == 1
