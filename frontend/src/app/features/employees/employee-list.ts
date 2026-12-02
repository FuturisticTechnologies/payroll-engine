import { Employee } from '../../core/services/api.service';

export type SortKey = 'name' | 'email' | 'employee_number' | 'employment_status' | 'employment_start_date';
export type SortDirection = 'asc' | 'desc';

/** Employees fetched per request (the API default; maximum is 500). */
export const LOAD_PAGE_SIZE = 100;
/** Rows shown per page in the table. */
export const VIEW_PAGE_SIZE = 25;

const collator = new Intl.Collator('en-GB', { sensitivity: 'base', numeric: true });

function sortValue(employee: Employee, key: SortKey): string {
  switch (key) {
    case 'name':
      return `${employee.last_name} ${employee.first_name}`;
    default:
      return employee[key] ?? '';
  }
}

/** Case-insensitive match on name, email, employee number and job title. */
export function matchesSearch(employee: Employee, term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [
    employee.first_name,
    employee.last_name,
    `${employee.first_name} ${employee.last_name}`,
    employee.email,
    employee.employee_number,
    employee.job_title ?? '',
  ].some((field) => field.toLowerCase().includes(needle));
}

export function filterEmployees(employees: readonly Employee[], term: string, status: string): Employee[] {
  return employees.filter(
    (employee) => (!status || employee.employment_status === status) && matchesSearch(employee, term),
  );
}

export function sortEmployees(
  employees: readonly Employee[],
  key: SortKey | null,
  direction: SortDirection,
): Employee[] {
  if (key === null) {
    return [...employees];
  }
  const sign = direction === 'asc' ? 1 : -1;
  // Array.prototype.sort is stable, so ties keep the order they were loaded in.
  return [...employees].sort((a, b) => sign * collator.compare(sortValue(a, key), sortValue(b, key)));
}

/** Adds `incoming` to `existing`, skipping ids already present (pages can overlap when records are added). */
export function mergeEmployees(existing: readonly Employee[], incoming: readonly Employee[]): Employee[] {
  const seen = new Set(existing.map((employee) => employee.id));
  return [...existing, ...incoming.filter((employee) => !seen.has(employee.id))];
}
