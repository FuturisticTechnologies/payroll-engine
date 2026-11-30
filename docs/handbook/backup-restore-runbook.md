# Backup and restore runbook

Owner: DevOps. Source of targets: `docs/07-deployment.md` Section 8.

Targets: **RTO 1 hour**, **RPO 15 minutes** (`docs/01-requirements.md`).

This is a living operational document. It describes how we restore, not the
contracted design. If it disagrees with `docs/07-deployment.md`, the deliverable
is the contract and this runbook must be corrected.

## 1. What is protected

| Asset | Mechanism | Recovery point |
|---|---|---|
| Postgres database | Daily base backup + continuous WAL archiving | ≤ 15 min |
| Object storage (payslips, RTI envelopes) | Versioned bucket | ≤ 15 min |

Retention: 30-day point-in-time recovery window for Postgres.

## 2. Preconditions that protect the RPO

- WAL archiving is running. A gap longer than 15 minutes in archived WAL means
  the RPO is already breached; raise it as an incident.
- `archive_timeout` is set at or below 15 minutes.
- The backup account can read the archive but cannot delete it.

Check these weekly. Record the newest archived WAL segment time in the drill log.

## 3. Restore procedure (Postgres)

Start the clock when the incident is declared. The whole procedure must finish
within 1 hour.

1. **Freeze writes.** Scale the backend to zero replicas so no new pay runs or
   ledger entries are written during restore.
2. **Pick the target point.** Use the latest archived WAL point, or the
   timestamp just before the incident for point-in-time recovery.
3. **Restore the base backup** into a new database instance.
4. **Replay WAL** to the chosen target point.
5. **Confirm the schema.** Run `alembic current` and expect the revision that
   was live before the incident.
6. **Verify the payroll ledger.** Run the hash-chain verifier
   (`backend/app/core/ledger_verify.py`) against the restored database. Any
   problem reported blocks cut-over.
7. **Cut over.** Point the backend at the restored database and scale it back up.
8. **Smoke test.** `GET /api/v1/health` must return healthy. Then run a read
   smoke test on one tenant: list employees and fetch one pay run.
9. **Record the outcome.** Note the elapsed time, the recovered point in time and
   the data lost, if any.

## 4. Quarterly DR drill

Run in a scratch environment, never against staging or production data.

- [ ] Restore the latest base backup and replay WAL to the newest point.
- [ ] Elapsed time from start to passing smoke test ≤ 1 hour.
- [ ] Newest recovered transaction is no more than 15 minutes older than the
      newest archived WAL time.
- [ ] Ledger verifier reports no problems.
- [ ] Object storage version restore tested for one payslip and one RTI envelope.
- [ ] Results and any gaps logged in the drill record, with an owner for each gap.

A drill that misses either target is a failed drill. Fix the gap and rerun before
the next quarter.
