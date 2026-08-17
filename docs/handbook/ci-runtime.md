# Backend CI runtime

Ticket: SNOV-358. Limit: 15 minutes (`timeout-minutes` in `ci-backend.yml`).

## Baseline

| Change | Local run, 95 tests |
|---|---|
| Per-test login (before) | 5.57 s |
| Session-scoped login (SNOV-358) | 3.48 s |

Pip is cached by `setup-python` (`cache: pip`, keyed on `backend/requirements.txt`).

## Why the suite runs serially

`pytest-xdist` is installed and the fixtures are worker-safe, but starting workers costs more than a 3-second suite. Measured 2026-08.

## When to turn it on

Switch CI to `-n auto --dist loadfile` (or `make test-parallel`) when the serial run passes roughly a minute. Record the new baseline here when you do.