# Data-quality checks

Owner: DevOps and QA. Covers SNOV-346, tenant-isolation data-quality checks.

These checks look for orphaned or mis-scoped rows independently of the
application. They are a second line behind the API's tenant checks and row-level
security (RLS). They exist so that a bad write is caught even when the code path
that made it was wrong.

## 1. What is checked

| Check | Fails when |
|---|---|
| `tenant_scoped_rows_have_known_tenant` | A tenant-scoped row has a NULL `tenant_id` or one that is not in `tenants`. Covers employees, contracts, role grants, pay periods, pay runs, run lines, line items and ledger entries. |
| `idempotency_keys_reference_known_tenant` | A non-null idempotency `tenant_id` is not in `tenants`. NULL is allowed by design. |
| `contracts_and_run_lines_stay_within_tenant` | A contract's employee, or a run line's employee or contract, belongs to a different tenant. |
| `payroll_children_match_parent_tenant` | A pay run's period, a ledger entry's run, or a line item's run belongs to a different tenant. |
| `audit_entries_resolve_to_a_principal` | An audit entry has no `actor_user_id`, or it refers to a user that does not exist. |

The last check treats a NULL actor as a violation, because the acceptance
criterion says every entry resolves to a real principal. If a genuine system
event needs a NULL actor, name that event in the check. Do not relax the check.

## 2. Where the checks run

The checks are plain SQL, so they run against any environment. Pass a
synchronous database URL:

```bash
cd backend
python scripts/run_data_quality.py --environment staging \
    --url "postgresql+psycopg2://USER:PASSWORD@HOST:5432/payroll" \
    --json dq-report.json --markdown dq-report.md
```

`--url` defaults to `DATABASE_URL_SYNC`. From the repo root:

```bash
make dq-check   # against the local Compose database
```

## 3. The RLS guard

The checks must see every row. On Postgres, a role that is not a superuser and
lacks `BYPASSRLS` sees only its own tenant's rows. A check run as that role
would miss violations in other tenants and pass falsely.

So the runner refuses to start unless the connection can see every row. It
exits with code 2 and reports `NOT PRIVILEGED`. A run that exits 2 checked
nothing, so treat it as a failed run, not a pass.

SQLite has no RLS, so the guard does nothing there. The unit tests use SQLite.

## 4. Exit codes and reports

| Exit code | Meaning |
|---|---|
| 0 | Every check passed. |
| 1 | At least one check found violations, or could not run (for example a missing table). |
| 2 | The connection is not privileged. Nothing was checked. |

Each run prints a line per check, followed by up to ten sample violations as
`table:id`. Reports are written as JSON and as Markdown.

## 5. Schedule

`.github/workflows/data-quality.yml` runs every day at 02:30 UTC, and can be
started by hand from the Actions tab.

- With the `DATA_QUALITY_DATABASE_URL` secret set, it checks that environment.
  It does not apply migrations there.
- Without the secret, it runs against an ephemeral Postgres seeded by the
  migrations. That run proves the checks execute. It does not prove real data
  is clean.

Each run uploads both reports as an artifact, kept for 90 days, and writes the
Markdown to the run's summary page.

Runs are queued, never run in parallel: a concurrency group per branch with
`cancel-in-progress` off. A cancelled run would leave a partial report that
looks finished.

## 5a. Tests

- `tests/test_data_quality.py` and `tests/test_data_quality_reports.py` run on
  SQLite on every PR, and seed violations to prove each check fails.
- `tests/test_data_quality_postgres.py` runs on the Postgres service in CI. It
  proves a restricted role is refused, and that a violation written to a real
  database is reported.
- `tests/test_data_quality_workflow.py` pins the schedule, the failure
  behaviour, the migration guard and the concurrency group.

## 6. When a check fails

1. Read the sample IDs in the report. Each is `table:id`, or a label such as
   `contract_employee_other_tenant:<id>`.
2. Find the rows and their tenant. Do not fix them with the application, because
   the application wrote them wrongly in the first place.
3. Decide the cause: a code path that skipped the tenant check, a manual data
   fix, or a migration. Fix the cause first.
4. Correct the rows with a reviewed SQL change, and record it in the incident log.
5. Re-run the checks and confirm a pass before closing.

A cross-tenant violation is a notifiable incident under the UK GDPR. Escalate it
the same day, following `04-security-gdpr.md`.

## 7. Adding a check

1. Add a function in `backend/app/core/data_quality.py` that returns a
   `CheckResult`. Use the `_check` helper so a failing query is an error, not a
   pass.
2. Add it to `CHECKS`.
3. Add a test in `backend/tests/test_data_quality.py` that seeds a violation and
   expects the check to fail, and a clean database that expects a pass.
4. Add a row to the table in section 1.
