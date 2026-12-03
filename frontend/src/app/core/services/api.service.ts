import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { apiUrl } from '../api/api-url';

export interface HealthStatus {
  status: string;
  version: string;
  environment: string;
}

export interface MilestoneInfo {
  milestone: string;
  title: string;
  period: string;
  status: string;
}

export interface Employee {
  id: string;
  tenant_id: string;
  employee_number: string;
  first_name: string;
  last_name: string;
  email: string;
  national_insurance_number: string;
  tax_code: string;
  ni_category: string;
  employment_start_date: string;
  employment_status: string;
  job_title: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployeeCreate {
  employee_number?: string | null;
  first_name: string;
  last_name: string;
  email: string;
  national_insurance_number: string;
  tax_code: string;
  ni_category: string;
  employment_start_date: string;
  job_title?: string | null;
}

export interface EmploymentContract {
  id: string;
  tenant_id: string;
  employee_id: string;
  contract_type: string;
  pay_frequency: string;
  /** Decimal string from the API, e.g. `"45000.00"`. */
  annual_salary: string | null;
  weekly_hours: string | null;
  effective_from: string;
  effective_to: string | null;
  currency: string;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmploymentContractCreate {
  employee_id: string;
  contract_type: string;
  pay_frequency: string;
  annual_salary: string | null;
  weekly_hours: string | null;
  effective_from: string;
  effective_to: string | null;
  currency: string;
  is_primary: boolean;
}

export interface Tenant {
  id: string;
  name: string;
  legal_name: string;
  slug: string;
  company_registration_number: string | null;
  paye_reference: string | null;
  accounts_office_reference: string | null;
  default_pay_frequency: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface TenantCreate {
  name: string;
  legal_name: string;
  slug: string;
  company_registration_number?: string | null;
  paye_reference?: string | null;
  accounts_office_reference?: string | null;
  default_pay_frequency: string;
}

export interface PayFrequency {
  code: string;
  label: string;
  periods_per_tax_year: number;
  hmrc_payment_frequency: string;
}

export interface CatalogItem {
  code: string;
  label: string;
}

export interface RoleCatalogItem {
  code: string;
  name: string;
  description: string;
}

export interface PermissionCatalogItem {
  code: string;
  description: string;
}

export interface PayrollFramework {
  pay_frequencies: PayFrequency[];
  contract_types: CatalogItem[];
  ni_categories: CatalogItem[];
  roles: RoleCatalogItem[];
  permissions: PermissionCatalogItem[];
  // SNOV-340: served by the backend catalog, so the UI never hardcodes them.
  adjustment_item_types: CatalogItem[];
  pay_run_statuses: CatalogItem[];
  pay_period_statuses: CatalogItem[];
}

export interface PayrollAdjustment {
  employee_id: string;
  // A catalog code (see adjustment_item_types), not a closed union, so a new
  // type added server-side needs no change here.
  item_type: string;
  code: string;
  description: string;
  amount: string;
  taxable?: boolean;
  pensionable?: boolean;
}

export interface PayRunCreate {
  tax_year: number;
  period_number: number;
  pay_frequency: string;
  period_start: string;
  period_end: string;
  payment_date: string;
  employee_ids?: string[];
  adjustments?: PayrollAdjustment[];
}

export interface PayPeriod {
  id: string;
  tenant_id: string;
  tax_year: number;
  period_number: number;
  pay_frequency: string;
  period_start: string;
  period_end: string;
  payment_date: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface PayrollLineItem {
  id: string;
  item_type: string;
  code: string;
  description: string;
  amount: string;
  taxable: boolean;
  pensionable: boolean;
  /** The stored source value (`contract`, `manual` or `engine`). */
  source: string;
  /** Where the item came from: `contract`, `manual_adjustment`, `engine` or `unknown`. */
  origin: string;
}

/** How one figure on a pay line is made up from line items. */
export interface FigureTrace {
  /** `base_salary`, `additional_earnings`, `gross_pay`, `total_deductions` or `net_pay`. */
  figure: string;
  amount: string;
  item_ids: string[];
  item_codes: string[];
}

export interface PayRunLine {
  id: string;
  employee_id: string;
  contract_id: string;
  employee_number: string;
  employee_name: string;
  base_salary: string;
  additional_earnings: string;
  gross_pay: string;
  total_deductions: string;
  net_pay: string;
  currency: string;
  items: PayrollLineItem[];
  evidence: FigureTrace[];
  /** False when a figure has no evidence or the totals do not add up. */
  reconciled: boolean;
}

export interface PayrollLedgerEntry {
  id: string;
  pay_run_id: string;
  sequence_number: number;
  entry_type: string;
  payload_hash: string;
  previous_hash: string | null;
  entry_hash: string;
  created_at: string;
}

export interface PayRunSummary {
  id: string;
  tenant_id: string;
  pay_period_id: string;
  status: string;
  employee_count: number;
  gross_earnings: string;
  total_deductions: string;
  net_pay: string;
  currency: string;
  calculation_version: string;
  calculated_at: string;
  ledger_entry_hash: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayRun extends PayRunSummary {
  pay_period: PayPeriod;
  lines: PayRunLine[];
  ledger_entries: PayrollLedgerEntry[];
}

/** Optional `limit` query parameter (the API defaults to 100 and caps at 500). */
function pageParams(limit?: number, offset?: number): Record<string, string> {
  const params: Record<string, string> = {};
  if (limit !== undefined) {
    params['limit'] = String(limit);
  }
  if (offset !== undefined) {
    params['offset'] = String(offset);
  }
  return params;
}

/**
 * Thin wrapper around HttpClient for the backend API.
 *
 * Feature modules keep state locally for now; the service gives the Angular
 * shell a typed contract over the FastAPI BFF surface.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  health(): Observable<HealthStatus> {
    return this.http.get<HealthStatus>(apiUrl('health'));
  }

  milestone(): Observable<MilestoneInfo> {
    return this.http.get<MilestoneInfo>(apiUrl('meta/milestone'));
  }

  listEmployees(limit?: number, offset?: number): Observable<Employee[]> {
    return this.http.get<Employee[]>(apiUrl('employees'), { params: pageParams(limit, offset) });
  }

  listTenants(): Observable<Tenant[]> {
    return this.http.get<Tenant[]>(apiUrl('tenants'));
  }

  framework(): Observable<PayrollFramework> {
    return this.http.get<PayrollFramework>(apiUrl('framework'));
  }

  listPayRuns(limit?: number): Observable<PayRunSummary[]> {
    return this.http.get<PayRunSummary[]>(apiUrl('pay-runs'), { params: pageParams(limit) });
  }

  getPayRun(id: string): Observable<PayRun> {
    return this.http.get<PayRun>(apiUrl(`pay-runs/${id}`));
  }

  getEmployee(id: string): Observable<Employee> {
    return this.http.get<Employee>(apiUrl(`employees/${encodeURIComponent(id)}`));
  }

  listContracts(employeeId: string, limit?: number): Observable<EmploymentContract[]> {
    return this.http.get<EmploymentContract[]>(apiUrl('employment-contracts'), {
      params: { employee_id: employeeId, ...pageParams(limit) },
    });
  }

  createContract(
    payload: EmploymentContractCreate,
    idempotencyKey: string,
  ): Observable<EmploymentContract> {
    return this.http.post<EmploymentContract>(apiUrl('employment-contracts'), payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  createEmployee(payload: EmployeeCreate, idempotencyKey: string): Observable<Employee> {
    return this.http.post<Employee>(apiUrl('employees'), payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  createTenant(payload: TenantCreate, idempotencyKey: string): Observable<Tenant> {
    return this.http.post<Tenant>(apiUrl('tenants'), payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }

  createPayRun(payload: PayRunCreate, idempotencyKey: string): Observable<PayRun> {
    return this.http.post<PayRun>(apiUrl('pay-runs'), payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  }
}
