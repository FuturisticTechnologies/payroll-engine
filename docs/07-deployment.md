# 07 — Deployment & environments

## 1. Environments

| Env | Purpose | Target stack |
|---|---|---|
| **local** | Developer inner loop | Docker Compose |
| **ci** | PR validation | GitHub Actions runners + ephemeral Postgres |
| **dev** | Integration sandbox | Kubernetes (shared) |
| **staging** | Pre-prod, HMRC **test** API | Kubernetes (isolated namespace) |
| **production** | Live | Kubernetes, multi-AZ |

### 1.1 Promotion flow and approval gates

```text
feature branch -> PR -> main -> dev -> staging -> production
```

| Gate | Moves code from -> to | Requirement | Current state |
|---|---|---|---|
| G1 PR checks | feature -> `main` | `ci-backend`, `ci-frontend` and `ci-security` pass; review before merge | CI workflows exist; branch protection to be confirmed in GitHub settings |
| G2 Auto-deploy | `main` -> dev | Runs on merge; migrations applied at container start | Target; deploy workflow not yet in `.github/workflows/` |
| G3 Staging | dev -> staging | Smoke tests pass against `/api/v1/health`; HMRC **test** credentials only | Target |
| G4 Production | staging -> production | Manual approval in the release workflow; production migration `Job` approved separately (Section 6) | Target |

Rules:

- Nothing is deployed to production from a branch other than `main`.
- Each promotion deploys the same image digest that passed the previous
  environment. Images are not rebuilt per environment.
- Staging uses HMRC test endpoints only. No live HMRC credentials exist outside
  production.

## 2. Local — Docker Compose

One command:

```bash
cp .env.example .env
docker compose up --build
```

Services:

- `postgres` (16-alpine) on 5432 — init script creates schemas and
  extensions.
- `redis` (7-alpine) on 6379.
- `backend` (FastAPI) on 8000 — runs `alembic upgrade head` then uvicorn.
- `frontend` (Angular dev server) on 4200.

Volumes persist Postgres data between restarts. `make clean` removes them.

## 3. CI — GitHub Actions

Two primary workflows:

- [`ci-backend.yml`](../.github/workflows/ci-backend.yml) — ruff, mypy,
  pytest against an ephemeral Postgres service.
- [`ci-frontend.yml`](../.github/workflows/ci-frontend.yml) — npm install,
  lint, unit tests, production build.

Both run on every PR and on pushes to `main`. Container image builds and
pushes are added from Milestone 2 onwards.

## 4. Container images

### Backend

- Base: `python:3.12-slim`
- Non-root `appuser`
- Includes `curl` for Docker healthcheck
- Dependencies installed into the system site-packages from
  `requirements.txt` (no virtualenv required inside the container)

### Frontend

- Multi-stage build:
  1. `dev` — `node:20-alpine`, live dev server.
  2. `build` — `node:20-alpine`, `ng build --configuration production`.
  3. `prod` — `nginx:1.27-alpine`, serves static bundle with security
     headers and aggressive caching for hashed assets.

## 5. Configuration

All runtime behaviour is driven by environment variables. The backend
validates them via `pydantic-settings` and fails fast on boot if anything
is missing or malformed.

See [`../backend/.env.example`](../backend/.env.example) and the root
[`../.env.example`](../.env.example) for the canonical list.

## 6. Migration strategy

- Alembic owns the schema. Never run raw DDL against an environment.
- Migrations run as part of container startup in dev / staging.
- Production migrations run as a Kubernetes `Job` gated by a manual
  approval in the release workflow (from Milestone 2).
- Backwards-compatible migrations only: add columns/tables before the
  code that uses them, drop after a release cycle.

## 7. Observability (target)

| Signal | Tool |
|---|---|
| Logs | Structured JSON to stdout in non-development environments (`structlog` JSONRenderer, `app/core/logging.py`) → collector → Loki/ELK. Each response carries `X-Request-ID` for correlation. |
| Metrics | Prometheus `/metrics` (M12) |
| Traces | OpenTelemetry OTLP → Tempo/Jaeger (M12) |
| Errors | Sentry (M11) |
| Uptime | External synthetic checks on `/api/v1/health` |
| Alerts | Planned for M12: 5xx rate, p95 latency, health-check failure, failed migration Job, and ledger verification failure (`app/core/ledger_verify.py`) |

Development uses human-readable console output instead of JSON.

## 8. Backup and recovery

Targets: **RTO 1 hour**, **RPO 15 minutes**.

- **Postgres**: daily base backup + continuous WAL archiving. WAL must ship at
  least every 15 minutes (for example `archive_timeout` ≤ 15 min) or the RPO is
  breached. 30-day point-in-time recovery window.
- **Restore procedure**: restore the latest base backup, replay WAL to the latest
  archived point, confirm the schema with `alembic current` (expect head), then
  pass `/api/v1/health` and a read smoke test. The whole procedure must finish
  within 1 hour.
- **Object storage** (payslips, RTI envelopes): versioned bucket; its recovery
  point follows the same 15-minute target.
- **DR drill**: quarterly restore into a scratch environment. Record the elapsed
  time against the 1-hour RTO and the newest recovered transaction against the
  15-minute RPO.

## 9. Rollout and rollback

- Blue/green or canary deploys with automated rollback on
  error-budget burn. This is the target strategy and is not built until M12.
- Feature flags for risky logic changes (M10).
- Database migrations are designed to support rolling back application
  code without rolling back the schema.
