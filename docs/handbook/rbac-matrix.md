# RBAC matrix

Generated from `backend/app/core/payroll_framework.py` by `backend/scripts/export_rbac_matrix.py`. Do not edit by hand. Regenerate with `make rbac-matrix`.

## Roles

| Role | Name | Read only | Permissions |
|---|---|---|---|
| `tenant_owner` | Tenant owner | no | `contracts:manage`, `employees:read`, `employees:write`, `payroll:read`, `payroll:run`, `rbac:manage`, `tenants:manage` |
| `payroll_admin` | Payroll admin | no | `contracts:manage`, `employees:read`, `employees:write`, `payroll:read`, `payroll:run` |
| `payroll_viewer` | Payroll viewer | yes | `employees:read`, `payroll:read` |
| `employee_self_service` | Employee self service | yes | `employees:read` |

## Permissions

| Permission | Changes state | Description |
|---|---|---|
| `tenants:manage` | yes | Create and maintain employer tenants. |
| `rbac:manage` | yes | Assign users to tenant roles. |
| `employees:read` | no | Read employee records. |
| `employees:write` | yes | Create and update employee records. |
| `contracts:manage` | yes | Maintain employment contracts and pay frequencies. |
| `payroll:read` | no | Read payroll periods, runs and ledger evidence. |
| `payroll:run` | yes | Execute payroll calculations and pay runs. |

## Role granting

Only these roles may grant roles to other users: `tenant_owner`.
