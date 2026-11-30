"""Payroll framework catalog contract (SNOV-340).

Covers the three acceptance criteria:

1. Every enumeration the UI uses is served by the catalog.
2. The response is cacheable (ETag, Cache-Control, 304 on a match).
3. Adding a category server-side needs no frontend change. The endpoint and the
   UI both read the catalog, so the test below changes the catalog only.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import get_args

import pytest
from app.core import payroll_framework
from app.schemas.payroll import PayrollItemType
from fastapi.testclient import TestClient

FRONTEND_APP = Path(__file__).resolve().parents[2] / "frontend" / "src" / "app"


def _codes(items: list[dict[str, object]]) -> set[str]:
    return {str(item["code"]) for item in items}


# ---------- 1. Every enumeration the UI uses is served ----------


def test_catalog_serves_every_adjustment_item_type(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    body = client.get("/api/v1/framework", headers=auth_headers).json()
    assert _codes(body["adjustment_item_types"]) == {"earning", "deduction"}


def test_adjustment_item_types_match_the_payroll_literal() -> None:
    """The catalog and the request schema must not drift apart."""
    assert _codes(payroll_framework.ADJUSTMENT_ITEM_TYPES) == set(get_args(PayrollItemType))


def test_catalog_serves_pay_run_and_pay_period_statuses(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    body = client.get("/api/v1/framework", headers=auth_headers).json()
    assert "calculated" in _codes(body["pay_run_statuses"])
    assert "open" in _codes(body["pay_period_statuses"])


def test_catalog_serves_the_pre_existing_enumerations(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    body = client.get("/api/v1/framework", headers=auth_headers).json()
    assert _codes(body["pay_frequencies"]) >= {"weekly", "fortnightly", "four_weekly", "monthly"}
    assert _codes(body["contract_types"]) >= {"permanent", "fixed_term", "apprentice", "casual"}
    assert _codes(body["ni_categories"]) >= {"A", "B", "C", "H", "J", "M", "V", "Z"}


# ---------- 2. The response is cacheable ----------


def test_response_carries_a_strong_etag_and_private_cache_control(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = client.get("/api/v1/framework", headers=auth_headers)
    assert response.status_code == 200
    etag = response.headers["ETag"]
    assert re.fullmatch(r'"[0-9a-f]{64}"', etag)
    cache_control = response.headers["Cache-Control"]
    assert "private" in cache_control
    assert "max-age=" in cache_control


def test_matching_if_none_match_returns_304_with_no_body(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    first = client.get("/api/v1/framework", headers=auth_headers)
    etag = first.headers["ETag"]

    second = client.get(
        "/api/v1/framework",
        headers={**auth_headers, "If-None-Match": etag},
    )
    assert second.status_code == 304
    assert second.content == b""
    assert second.headers["ETag"] == etag


def test_stale_etag_returns_the_full_catalog(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = client.get(
        "/api/v1/framework",
        headers={**auth_headers, "If-None-Match": '"stale"'},
    )
    assert response.status_code == 200
    assert "pay_frequencies" in response.json()


def test_wildcard_if_none_match_is_honoured(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = client.get(
        "/api/v1/framework",
        headers={**auth_headers, "If-None-Match": "*"},
    )
    assert response.status_code == 304


def test_catalog_still_requires_authentication(client: TestClient) -> None:
    response = client.get("/api/v1/framework")
    assert response.status_code == 401


def test_cached_response_is_not_served_without_authentication(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    etag = client.get("/api/v1/framework", headers=auth_headers).headers["ETag"]
    response = client.get("/api/v1/framework", headers={"If-None-Match": etag})
    assert response.status_code == 401


# ---------- 3. Adding a category needs no frontend change ----------


def test_new_server_side_category_appears_without_an_endpoint_change(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Add a value to the catalog only. The endpoint must serve it unchanged.

    The frontend reads the catalog, so this same change needs nothing there.
    """
    before = client.get("/api/v1/framework", headers=auth_headers)
    before_etag = before.headers["ETag"]

    extended = [*payroll_framework.NI_CATEGORIES, {"code": "X", "label": "Test category"}]
    monkeypatch.setattr(payroll_framework, "NI_CATEGORIES", extended)

    after = client.get("/api/v1/framework", headers=auth_headers)
    assert after.status_code == 200
    assert "X" in _codes(after.json()["ni_categories"])
    assert after.headers["ETag"] != before_etag


def test_new_category_invalidates_a_cached_copy(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A client holding the old ETag must receive the new catalog, not a 304."""
    old_etag = client.get("/api/v1/framework", headers=auth_headers).headers["ETag"]

    extended = [*payroll_framework.NI_CATEGORIES, {"code": "X", "label": "Test category"}]
    monkeypatch.setattr(payroll_framework, "NI_CATEGORIES", extended)

    response = client.get(
        "/api/v1/framework",
        headers={**auth_headers, "If-None-Match": old_etag},
    )
    assert response.status_code == 200
    assert "X" in _codes(response.json()["ni_categories"])


# ---------- Guard: the UI must not hardcode catalog codes ----------


@pytest.mark.skipif(not FRONTEND_APP.exists(), reason="frontend sources not present")
def test_frontend_does_not_hardcode_catalog_codes_in_option_lists() -> None:
    """A UI option list with a literal catalog code would not update when the
    catalog changes. Options must come from the framework catalog."""
    catalog_codes: set[str] = set()
    for group in (
        payroll_framework.PAY_FREQUENCIES,
        payroll_framework.ADJUSTMENT_ITEM_TYPES,
        payroll_framework.PAY_RUN_STATUSES,
        payroll_framework.PAY_PERIOD_STATUSES,
    ):
        catalog_codes |= _codes(group)

    option_literal = re.compile(r'<option\s+value="([^"]+)"')
    offenders: list[str] = []
    for source in FRONTEND_APP.rglob("*.ts"):
        if source.name.endswith(".spec.ts"):
            continue
        for match in option_literal.finditer(source.read_text(encoding="utf-8")):
            if match.group(1) in catalog_codes:
                offenders.append(f"{source.relative_to(FRONTEND_APP)}: {match.group(1)}")

    assert not offenders, "hardcoded catalog options: " + ", ".join(offenders)
