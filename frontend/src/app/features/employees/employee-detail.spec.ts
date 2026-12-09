import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiService, Employee } from '../../core/services/api.service';
import { formatNiNumber, maskNiNumber } from '../../shared/pipes';
import { EmployeeDetailComponent, REVEAL_TIMEOUT_MS } from './employee-detail.component';
import { EmployeesComponent } from './employees.component';
import { AuthService } from '../../core/services/auth.service';

const employee = {
  id: 'e1',
  first_name: 'Ada',
  last_name: 'Lovelace',
  email: 'ada@example.com',
  employee_number: 'EMP-0001',
  national_insurance_number: 'AB123456C',
  tax_code: '1257L',
  ni_category: 'A',
  employment_status: 'active',
  employment_start_date: '2026-06-01',
  job_title: 'Engineer',
  created_at: '2026-06-01T09:00:00Z',
  updated_at: '2026-06-02T09:00:00Z',
} as Employee;

describe('NI number masking', () => {
  it('keeps only the suffix letter', () => {
    expect(maskNiNumber('AB123456C')).toBe('•• •• •• •• C');
    expect(maskNiNumber('ab 12 34 56 d')).toBe('•• •• •• •• D');
    expect(maskNiNumber(null)).toBe('—');
    expect(maskNiNumber('AB123456C')).not.toMatch(/[0-9]|AB/);
  });

  it('formats a revealed number in HMRC groups', () => {
    expect(formatNiNumber('AB123456C')).toBe('AB 12 34 56 C');
    expect(formatNiNumber('odd')).toBe('odd');
  });
});

describe('EmployeeDetailComponent', () => {
  let getEmployee: jasmine.Spy;

  function create(id = 'e1') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { can: () => false } },
        {
          provide: ApiService,
          useValue: {
            getEmployee,
            framework: () => of({ ni_categories: [{ code: 'A', label: 'Standard' }] }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EmployeeDetailComponent);
    fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    getEmployee = jasmine.createSpy('getEmployee').and.returnValue(of(employee));
  });

  it('loads the employee named in the route', () => {
    const fixture = create('e1');
    expect(getEmployee).toHaveBeenCalledWith('e1');
    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain('Ada Lovelace');
    expect(text).toContain('Standard');
  });

  it('never puts the full NI number in the page until revealed', () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('AB 12 34 56 C');
    expect(el.textContent).not.toContain('AB123456C');
    expect(el.textContent).toContain('•• •• •• •• C');
  });

  it('reveals on request, announces it, and hides again', () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLButtonElement>('.pf-ni button')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');

    button.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('AB 12 34 56 C');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('shown');

    button.click();
    fixture.detectChanges();
    expect(el.textContent).not.toContain('AB 12 34 56 C');
  });

  it('hides a revealed number automatically', fakeAsync(() => {
    const fixture = create();
    fixture.componentInstance.toggleReveal();
    expect(fixture.componentInstance.revealed()).toBeTrue();
    tick(REVEAL_TIMEOUT_MS);
    expect(fixture.componentInstance.revealed()).toBeFalse();
  }));

  it('shows an error with retry when the employee cannot be loaded', () => {
    getEmployee.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Employee not found' } })),
    );
    const fixture = create('missing');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Employee not found');
    expect(el.textContent).toContain('Try again');
  });

  it('re-masks and reloads when the route id changes', () => {
    const fixture = create('e1');
    fixture.componentInstance.toggleReveal();
    fixture.componentRef.setInput('id', 'e2');
    fixture.detectChanges();

    expect(getEmployee).toHaveBeenCalledWith('e2');
    expect(fixture.componentInstance.revealed()).toBeFalse();
  });
});

describe('Employees list', () => {
  it('masks NI numbers and links each name to its detail page', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { listEmployees: () => of([employee]) } },
        { provide: AuthService, useValue: { can: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(EmployeesComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).not.toContain('AB123456C');
    expect(el.textContent).toContain('•• •• •• •• C');
    expect(el.querySelector('a[href="/employees/e1"]')?.textContent).toContain('Ada Lovelace');
  });
});
