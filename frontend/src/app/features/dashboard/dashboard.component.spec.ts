import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiService, PayRunSummary } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DashboardComponent } from './dashboard.component';

const run = {
  id: 'r1',
  status: 'calculated',
  employee_count: 3,
  gross_earnings: '3000.00',
  total_deductions: '600.00',
  net_pay: '2400.00',
  currency: 'GBP',
  calculated_at: '2026-06-30T12:00:00Z',
} as PayRunSummary;

function render(permissions: string[], api: Partial<Record<keyof ApiService, unknown>>) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { can: (p: string) => permissions.includes(p), canAny: (ps: string[]) => ps.some((p) => permissions.includes(p)) } },
    ],
  });
  const fixture = TestBed.createComponent(DashboardComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('DashboardComponent', () => {
  const framework = { pay_frequencies: [{ code: 'monthly', label: 'Monthly' }], pay_run_statuses: [] };

  it('shows live totals for the latest run', () => {
    const el = render(['payroll:read'], { listPayRuns: () => of([run]) });
    expect(el.textContent).toContain('£3,000.00');
    expect(el.textContent).toContain('£2,400.00');
    expect(el.textContent).not.toContain('Milestone');
  });

  it('hides widgets the user is not permitted to see and does not call their APIs', () => {
    const listEmployees = jasmine.createSpy('listEmployees');
    const listTenants = jasmine.createSpy('listTenants');
    const el = render(['payroll:read'], { listPayRuns: () => of([]), listEmployees, listTenants });
    expect(el.textContent).toContain('Latest pay run');
    expect(el.textContent).not.toContain('Employees');
    expect(el.textContent).not.toContain('Tenants');
    expect(listEmployees).not.toHaveBeenCalled();
    expect(listTenants).not.toHaveBeenCalled();
  });

  it('keeps other widgets working when one fails, and offers a retry', () => {
    const el = render(['payroll:read', 'employees:read'], {
      listPayRuns: () => throwError(() => new HttpErrorResponse({ status: 500 })),
      listEmployees: () => of([{}, {}]),
      framework: () => of(framework),
    });
    expect(el.textContent).toContain('Could not load the latest pay run');
    expect(el.querySelector('button')?.textContent).toContain('Try again');
    expect(el.textContent).toContain('2');
    expect(el.textContent).toContain('Monthly');
  });

  it('explains when the role has no widgets', () => {
    const el = render([], {});
    expect(el.textContent).toContain('nothing to show');
  });

  it('shows the worker their latest net pay and hides it from other roles', () => {
    const listMyPayslips = jasmine.createSpy('listMyPayslips').and.returnValue(
      of([{ payment_date: '2026-06-30', period_label: '2026/27 M03', net_pay: '2710.25', currency: 'GBP' }]),
    );
    const worker = render(['payslips:read'], { listMyPayslips });
    expect(worker.textContent).toContain('£2,710.25');
    expect(worker.textContent).toContain('30 Jun 2026');
    expect(listMyPayslips).toHaveBeenCalled();

    TestBed.resetTestingModule();
    const hidden = jasmine.createSpy('listMyPayslips');
    const other = render(['payroll:read'], { listPayRuns: () => of([]), listMyPayslips: hidden });
    expect(other.textContent).not.toContain('My payslips');
    expect(hidden).not.toHaveBeenCalled();
  });
});
