# Compose smoke checklist

Owner: QA. Covers SNOV-331 (M1 smoke and regression pack).

Run this by hand after `docker compose up --build`, before a milestone
sign-off or a release. The automated pack runs on every PR; this checklist
covers what CI cannot see: the running stack, the browser, and a real
database outage.

## 1. Automated pack (run first)

```bash
make smoke        # health, readiness, meta and Pydantic contract tests
make backend-test # full backend suite
```

Expected: all pass. CI runs the same pack on every pull request.

## 2. Stack starts

- [ ] `docker compose up --build` completes. `postgres`, `redis`, `backend`
      and `frontend` are all healthy (`make ps`).
- [ ] Backend logs show `alembic upgrade head` completed before uvicorn started.

## 3. Probes

| # | Request | Expected |
|---|---|---|
| P1 | `curl -s localhost:8000/api/v1/health` | 200, `"status": "ok"` |
| P2 | `curl -s -o /dev/null -w "%{http_code}" localhost:8000/api/v1/health/ready` | 200 |
| P3 | `curl -s -D - localhost:8000/api/v1/health \| grep -i x-request-id` | Header present |
| P4 | `curl -s localhost:8000/api/v1/meta/version` | 200, service `payroll-futuristic-api` |

## 4. Database outage (M1-05 regression, manual)

The automated test mocks the database. This step checks the real failure path.

- [ ] `docker compose stop postgres`
- [ ] `curl -s -o /dev/null -w "%{http_code}" localhost:8000/api/v1/health/ready` returns **503**. It must not return 200.
- [ ] `curl -s -o /dev/null -w "%{http_code}" localhost:8000/api/v1/health` still returns **200**. Liveness does not depend on the database.
- [ ] Backend logs show `readiness check failed: database unreachable` and do not print the connection string or password.
- [ ] `docker compose start postgres`, wait for healthy, and readiness returns 200 again.

## 5. Browser

- [ ] `http://localhost:4200` loads the Angular dashboard with no console errors.
- [ ] `http://localhost:8000/docs` renders the OpenAPI UI. The health tag has its description.

## Defect log

| ID | Summary | Status | Notes |
|---|---|---|---|
| M1-05 | Readiness does not return 503 when Postgres is unreachable | Fixed on SNOV-331 branch | The M1 comment said this was fixed, but the code on the branch had no 503 path. Fixed in `app/api/v1/endpoints/health.py` with regression tests in `tests/test_health.py`. Section 4 above checks it against a real outage. |

Any new failure found in this checklist or in the automated pack is logged here
and raised as a Jira defect before sign-off.
