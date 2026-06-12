"""Configuration validation regression pack (SNOV-334, M1-16).

A misconfigured deployment during M1 failed late with a confusing error that
turned out to be a short APP_SECRET_KEY. Settings validation is eager by design,
so these tests pin the contract that makes it fail early.

Each validator here has a test that fails when the validator is removed.
`scripts/mutation_check_settings.py` checks that by mutating `app/core/config.py`
and confirming the pack goes red for every mutation.

These tests need no database. Every case builds `Settings` with `_env_file=None`,
so a developer's local `.env` cannot change the result.
"""
from __future__ import annotations

from typing import Any

import pytest
from app.core.config import Settings, get_settings
from pydantic import ValidationError

PLACEHOLDER_SECRET = "change-me-in-production-this-must-be-at-least-32-chars"
REAL_SECRET = "a-real-deployment-secret-of-sufficient-length-0123"


def _settings(**overrides: Any) -> Settings:
    """Build Settings from the arguments only, ignoring any local .env file."""
    return Settings(_env_file=None, **overrides)


def test_jwt_defaults_are_pinned() -> None:
    settings = _settings(APP_ENV="development")
    assert settings.jwt_algorithm == "HS256"
    assert settings.jwt_access_token_expire_minutes == 30
    assert settings.jwt_refresh_token_expire_days == 7


def test_cors_origins_are_split_and_stripped() -> None:
    settings = _settings(APP_CORS_ORIGINS="http://a.test , http://b.test ,")
    assert settings.cors_origins_list == ["http://a.test", "http://b.test"]


def test_empty_cors_origins_yields_empty_list() -> None:
    assert _settings(APP_CORS_ORIGINS="   ").cors_origins_list == []


def test_short_secret_key_is_rejected() -> None:
    with pytest.raises(ValidationError):
        _settings(APP_SECRET_KEY="too-short")


def test_secret_key_at_minimum_length_is_accepted() -> None:
    assert _settings(APP_SECRET_KEY="x" * 32).app_secret_key == "x" * 32


def test_secret_key_one_below_minimum_is_rejected() -> None:
    with pytest.raises(ValidationError):
        _settings(APP_SECRET_KEY="x" * 31)


def test_placeholder_secret_is_rejected_in_production() -> None:
    with pytest.raises(ValidationError):
        _settings(APP_ENV="production", APP_SECRET_KEY=PLACEHOLDER_SECRET)


@pytest.mark.parametrize("environment", ["development", "staging", "test"])
def test_placeholder_secret_is_tolerated_outside_production(environment: str) -> None:
    settings = _settings(APP_ENV=environment, APP_SECRET_KEY=PLACEHOLDER_SECRET)
    assert settings.app_env == environment


def test_real_secret_is_accepted_in_production() -> None:
    settings = _settings(APP_ENV="production", APP_SECRET_KEY=REAL_SECRET)
    assert settings.app_secret_key == REAL_SECRET


@pytest.mark.parametrize("environment", ["development", "staging", "production", "test"])
def test_each_supported_environment_is_accepted(environment: str) -> None:
    assert _settings(APP_ENV=environment).app_env == environment


@pytest.mark.parametrize("environment", ["qa", "Production", ""])
def test_unknown_environment_is_rejected(environment: str) -> None:
    with pytest.raises(ValidationError):
        _settings(APP_ENV=environment)


def test_short_admin_password_is_rejected() -> None:
    with pytest.raises(ValidationError):
        _settings(LOCAL_ADMIN_PASSWORD="short")


def test_admin_password_at_minimum_length_is_accepted() -> None:
    assert _settings(LOCAL_ADMIN_PASSWORD="x" * 8).local_admin_password == "x" * 8


def test_admin_password_one_below_minimum_is_rejected() -> None:
    with pytest.raises(ValidationError):
        _settings(LOCAL_ADMIN_PASSWORD="x" * 7)


def test_get_settings_is_cached() -> None:
    assert get_settings() is get_settings()
