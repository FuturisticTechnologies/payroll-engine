# 03 - Data Model

This document is the agreed entity model for the payroll engine. It is written
before further schema work so that migrations follow a documented design rather
than emerging ad hoc. It covers the tables created by migrations
`20260410_0001`, `20260501_0002` and `20260601_0003`, and states the design rules
for tables that do not exist yet.

It answers four acceptance criteria (SNOV-320):

| Criterion | Where it is answered |
|---|---|
| Entities, relationships and key constraints described | Sections 1, 2 and 4-10 |
| Tenant scoping strategy stated for every table holding employer data | Section 8 (matrix) |
| Audit log modelled as append-only | Section 9 |
| Effective dating defined for reference data | Section 10 |

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    tenants ||--o{ employees : "tenant_id"
    employees ||--o{ employment_contracts : "employee_id"
    tenants ||--o{ pay_periods : "tenant_id"
    pay_periods ||--o{ pay_runs : "pay_period_id"
    pay_runs ||--o{ payroll_run_lines : "pay_run_id"
    employees ||--o{ payroll_run_lines : "employee_id"
    employment_contracts ||--o{ payroll_run_lines : "contract_id"
    payroll_run_lines ||--o{ payroll_line_items : "pay_run_line_id"
    pay_runs ||--o{ payroll_ledger_entries : "pay_run_id"
    tenants ||--o{ user_tenant_roles : "tenant_id"
    users ||--o{ user_tenant_roles : "user_id"
    roles ||--o{ user_tenant_roles : "role_id"
    roles ||--o{ role_permissions : "role_id"
    permissions ||--o{ role_permissions : "permission_id"
    users ||--o{ pay_runs : "created_by_user_id"
    tenants ||--o{ idempotency_keys : "tenant_id (nullable)"
    tenants ||--o{ audit_logs : "not yet modelled"
```

`audit_logs` has no foreign keys by design: it records events by string
`entity_type` / `entity_id`, so it survives deletion of the entity it describes.

## 2. `tenants`

Employer organisations. A tenant is the isolation boundary for all employer data.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key |
| `name` | `varchar(200)` | Display name |
| `legal_name` | `varchar(255)` | Registered employer name |
| `slug` | `varchar(80)` | Unique, indexed |
| `company_registration_number` | `varchar(32)` | Nullable |
| `paye_reference` | `varchar(32)` | HMRC PAYE reference, nullable |
| `accounts_office_reference` | `varchar(32)` | HMRC accounts office reference, nullable |
| `default_pay_frequency` | `varchar(20)` | `weekly`, `fortnightly`, `four_weekly`, `monthly`; model default `monthly` |
| `status` | `varchar(20)` | Default `active` |
| `created_at` / `updated_at` | `timestamptz` | Server-managed timestamps |

Seeded default tenant: `snovasys-futuristic` (fixed UUID
`00000000-0000-4000-8000-000000000001`, defined in `core/payroll_framework.py`).

## 3. `users`

Application users: Snovasys operators, payroll officers, employer admins and
future employee self-service accounts.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key |
| `email` | `citext` | Unique, case-insensitive |
| `full_name` | `varchar(255)` | |
| `hashed_password` | `varchar(255)` | bcrypt |
| `role` | `varchar(32)` | Coarse legacy field retained for compatibility |
| `is_active` | `boolean` | |
| `is_superuser` | `boolean` | |
| `created_at` / `updated_at` | `timestamptz` | Server-managed timestamps |

`users` is global identity and is **not** tenant-scoped. A user's rights in a
tenant are granted only through `user_tenant_roles`. RBAC authorization uses that
table rather than the legacy `users.role` value.

## 4. RBAC Tables

Global reference tables (not tenant-scoped): `roles`, `permissions`,
`role_permissions`.

- **`roles`**: unique `code`. System roles: `tenant_owner`, `payroll_admin`,
  `payroll_viewer`, `employee_self_service`.
- **`permissions`**: unique `code`. Examples: `tenants:manage`, `rbac:manage`,
  `employees:read`, `employees:write`, `contracts:manage`, `payroll:run`.
- **`role_permissions`**: many-to-many; unique `(role_id, permission_id)`.
- **`user_tenant_roles`**: tenant-scoped role assignment.

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` | FK to `users`, cascade delete |
| `tenant_id` | `uuid` | FK to `tenants`, cascade delete, **RLS-protected** |
| `role_id` | `uuid` | FK to `roles`, cascade delete |
| `is_active` | `boolean` | Deactivate without deleting |

Unique: `(user_id, tenant_id, role_id)`.

## 5. `employees`

The payroll record for a person paid by an employer.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key |
| `tenant_id` | `uuid` | FK to `tenants`, required, **RLS-protected** |
| `employee_number` | `varchar(40)` | Unique per tenant |
| `first_name` / `last_name` | `varchar(100)` | Identity |
| `email` | `varchar(255)` | Unique per tenant, indexed |
| `national_insurance_number` | `varchar(9)` | Unique per tenant, indexed |
| `tax_code` | `varchar(10)` | Default `1257L` |
| `ni_category` | `varchar(1)` | Default `A` |
| `employment_start_date` | `date` | Required |
| `employment_status` | `varchar(20)` | Default `active` |
| `job_title` | `varchar(150)` | Nullable |
| `created_at` / `updated_at` | `timestamptz` | Server-managed timestamps |

Unique constraints (all per tenant): `(tenant_id, email)`,
`(tenant_id, national_insurance_number)`, `(tenant_id, employee_number)`.

Validation at the schema layer:

- NI number matches `^[A-CEGHJ-PR-TW-Z]{2}\d{6}[A-D]$`, stored upper-cased.
- Tax code matches common UK patterns: `1257L`, `BR`, `D0`, `D1`, `NT`,
  K-codes and numeric suffix codes.
- NI category is one of the HMRC category codes exposed by `/api/v1/framework`.

## 6. `employment_contracts`

Contracts are the bridge from employee records into payroll calculation.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key |
| `tenant_id` | `uuid` | FK to `tenants`, **RLS-protected** |
| `employee_id` | `uuid` | FK to `employees`, cascade delete |
| `contract_type` | `varchar(32)` | `permanent`, `fixed_term`, `apprentice`, `casual` |
| `pay_frequency` | `varchar(20)` | Framework pay frequency code |
| `annual_salary` | `numeric(14,2)` | Nullable for hourly/casual arrangements |
| `weekly_hours` | `numeric(5,2)` | Nullable |
| `effective_from` / `effective_to` | `date` | Contract validity range; `effective_to` NULL = open-ended |
| `currency` | `varchar(3)` | Default `GBP` |
| `is_primary` | `boolean` | Primary contract flag |

Key constraints:

- Unique `(employee_id, effective_from)`.
- Partial unique index on `employee_id` where `is_primary`: one primary contract per employee.
- Exclusion constraint `ex_employment_contracts_no_overlap`: no two contracts for the
  same employee may have overlapping date ranges (`daterange(effective_from, COALESCE(effective_to, 'infinity'), '[]')`). Requires the `btree_gist` extension.

The engine selects the contract active on `pay_periods.period_end`.

## 7. `idempotency_keys`

Stores create responses by `(key, method, path)` so retries are safe. Create
endpoints reserve the row before writing the target resource and update the
stored response before committing, so concurrent same-key retries replay the
original response instead of racing uniqueness checks.

| Column | Type | Notes |
|---|---|---|
| `key` | `varchar(128)` | Client-supplied `Idempotency-Key` |
| `method` / `path` | `varchar` | Route identity; unique together with `key` |
| `request_hash` | `varchar(64)` | SHA-256 over method, path and payload |
| `status_code` | `integer` | Original status |
| `response_body` | `json` | Original response; may contain employer data |
| `tenant_id` | `uuid` | Nullable (`ON DELETE SET NULL`), **RLS-protected** |
| `created_at` / `expires_at` | `timestamptz` | Expiry reserved for retention cleanup |

Reusing a key with a different payload returns `409 Conflict`.

## 8. Tenant Scoping Strategy

**Rule:** every table that holds employer or employee data carries a
non-null `tenant_id` and has a Postgres row-level security (RLS) policy.
Tables that hold no employer data are global and are listed as such below.

**Mechanism:**

1. Every tenant-scoped table has `ENABLE ROW LEVEL SECURITY` and
   `FORCE ROW LEVEL SECURITY`, so the table owner is also subject to the policy.
2. The policy compares the row's `tenant_id` to the session setting
   `current_setting('app.tenant_id', true)`. An unset or empty setting matches
   nothing, so the default is deny.
3. Auth dependencies set `app.tenant_id` for each request before tenant-scoped
   ORM work runs. Superuser access is an explicit separate setting.
4. `tenants` uses an identity policy (`id` = tenant context) instead of a
   `tenant_id` column.

**Matrix (current state):**

| Table | Holds employer data | Tenant column | RLS | Migration |
|---|---|---|---|---|
| `tenants` | Employer identity | `id` (identity policy) | Yes | `0002` |
| `employees` | Yes (PII, NI number) | `tenant_id` NOT NULL | Yes | `0002` |
| `employment_contracts` | Yes (salary) | `tenant_id` NOT NULL | Yes | `0002` |
| `user_tenant_roles` | Access grants | `tenant_id` NOT NULL | Yes | `0002` |
| `idempotency_keys` | Response bodies may contain employer data | `tenant_id` nullable | Yes | `0002` |
| `pay_periods` | Payroll cycle | `tenant_id` NOT NULL | Yes | `0003` |
| `pay_runs` | Payroll totals | `tenant_id` NOT NULL | Yes | `0003` |
| `payroll_run_lines` | Pay per employee | `tenant_id` NOT NULL | Yes | `0003` |
| `payroll_line_items` | Pay evidence per employee | `tenant_id` NOT NULL | Yes | `0003` |
| `payroll_ledger_entries` | Hash-chained pay evidence | `tenant_id` NOT NULL | Yes | `0003` |
| `audit_logs` | May reference employer and employee identifiers | **None** | **No** | `0001` |
| `users` | No (global identity) | None | No | `0001` |
| `roles`, `permissions`, `role_permissions` | No (global reference) | None | No | `0002` |

**Known gaps (to resolve before the audit log is used):**

- `audit_logs` has no `tenant_id` and no RLS policy, but it can hold employer
  data in `entity_id` and `payload`. It is currently not written by any code
  path. It must gain a non-null `tenant_id` and an RLS policy before first use
  (see Section 9).
- `idempotency_keys.tenant_id` is nullable. Under the tenant policy, rows with a
  NULL `tenant_id` are invisible to tenant-scoped sessions. Create routes should
  always set it. This should be confirmed in code and enforced with a NOT NULL
  constraint in a later migration.

## 9. Audit Log (Append-Only)

`audit_logs` records domain events for compliance (UK GDPR, HMRC investigation
support) and forensic analysis. It is modelled as **append-only**: rows are
inserted and never updated or deleted.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Primary key |
| `occurred_at` | `timestamptz` | Server time, indexed |
| `actor_user_id` | `uuid` | Nullable, indexed; no FK so the record survives user deletion |
| `actor_ip` | `varchar(45)` | Nullable |
| `event_type` | `varchar(100)` | Indexed |
| `entity_type` | `varchar(100)` | |
| `entity_id` | `varchar(100)` | Indexed |
| `payload` | `json` | Immutable context |

**Enforcement design (target):** the same pattern as the payroll ledger.
A `BEFORE UPDATE OR DELETE` trigger on `audit_logs` raises an exception, so the
database rejects any change even from application code. Application code gets
insert-only access. Migration `0003` implements this pattern for
`payroll_ledger_entries` (`trg_payroll_ledger_entries_immutable`).

**Current state:** `audit_logs` exists, but the append-only trigger, the
`tenant_id` column and the RLS policy are **not yet implemented**. These are
required before the table is written to. They are a follow-up migration, not
part of this documentation change.

## 10. Effective Dating for Reference Data

Tax tables, NI thresholds and rates, and similar reference data change every tax
year. A historical pay run must be recalculated using the rates that applied at
the time, never today's rates.

**Rule:** every reference table has:

| Column | Type | Notes |
|---|---|---|
| `valid_from` | `date` NOT NULL | First day the row applies (inclusive) |
| `valid_to` | `date` NULL | Last day the row applies (inclusive); NULL = open-ended |

Plus an exclusion constraint over the table's natural key so that rows for the
same key never overlap:

```sql
EXCLUDE USING gist (
    <natural_key_columns> WITH =,
    daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
)
```

This is the same pattern as `employment_contracts`, which uses inclusive
`effective_from` / `effective_to` bounds.

**Rules for use:**

- **Lookup:** a rate is resolved as of a reference date, normally
  `pay_periods.period_end` (consistent with contract selection). A calculation
  must never read a row by "latest" when a date is available.
- **Changes:** a correction or new rate is inserted as a new row with a new
  `valid_from`. Existing rows are not updated in place, so past calculations stay
  reproducible.
- **Recalculation:** re-running a historical pay period resolves every reference
  value as of its date and records the rows used as evidence.

**Current state:** the `reference` schema is created empty in
`infra/postgres/init.sql`, and pay frequencies are held in code
(`core/payroll_framework.py`). No reference table with `valid_from` / `valid_to`
exists yet. The first such table (tax bands, NI thresholds) is planned for the
milestone that introduces PAYE and NI calculation.

## 11. `pay_periods`, `pay_runs` and the Payroll Engine (Milestone 3)

### `pay_periods`

Tenant payroll cycles by tax year, pay frequency and period number. Unique
`(tenant_id, tax_year, pay_frequency, period_number)`. Holds `period_start`,
`period_end`, `payment_date` and `status` (default `open`).

### `pay_runs`

Calculated payroll run aggregate for a pay period. Unique `(tenant_id, pay_period_id)`.

| Column | Type | Notes |
|---|---|---|
| `tenant_id` | `uuid` | Tenant isolation boundary, **RLS-protected** |
| `pay_period_id` | `uuid` | FK to `pay_periods`, cascade delete |
| `status` | `varchar(20)` | `calculated` in M3 |
| `employee_count` | `integer` | Number of calculated employee lines |
| `gross_earnings` | `numeric(14,2)` | Base salary plus manual earnings |
| `total_deductions` | `numeric(14,2)` | Manual deductions |
| `net_pay` | `numeric(14,2)` | Gross less deductions |
| `currency` | `varchar(3)` | Default `GBP` |
| `calculation_version` | `varchar(40)` | Default `m3-basic-v1` |
| `calculated_at` | `timestamptz` | |
| `created_by_user_id` | `uuid` | FK to `users`, `ON DELETE SET NULL` |
| `ledger_entry_hash` | `varchar(64)` | Hash of the latest ledger entry for this run |

### `payroll_run_lines`

Employee-level calculation results. Unique `(pay_run_id, employee_id)`.
Foreign keys to `pay_runs`, `employees` and `employment_contracts`
(`ON DELETE RESTRICT` for contracts, so a contract used in a run cannot be
deleted). Stores base salary, additional earnings, gross, deductions and net
pay. PAYE and NI fields arrive in M4-M5.

### `payroll_line_items`

Evidence rows for base salary, manual earnings and manual deductions, linked to
`payroll_run_lines` and `pay_runs`.

### `payroll_ledger_entries`

Append-only hash-chain evidence for calculated pay runs. Unique
`(tenant_id, sequence_number)` and unique `entry_hash`. Each entry stores a
canonical payload, `payload_hash`, `previous_hash` and `entry_hash`. A
`BEFORE UPDATE OR DELETE` trigger rejects any change. `core/ledger_verify.py`
re-computes the chain.

## 12. Upcoming Entities

- `payslips`
- `tax_code_history`
- `ni_reference_data`: will follow Section 10 (effective dating)
- `statutory_payments`
- `pension_schemes`
- `rti_submissions`
- `hmrc_credentials`

Every new table holding employer data must follow Section 8 (`tenant_id` NOT NULL
plus RLS) at creation time. Every new reference table must follow Section 10.

All monetary columns use `NUMERIC(14,2)`. Rate columns use fixed-precision
decimal types. Float arithmetic is not allowed for payroll money.
