import { HttpErrorResponse } from '@angular/common/http';
import { FormControl } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiService, Employee } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { niNumberValidator, taxCodeValidator } from '../../shared/forms';
import { EmployeeFormComponent } from './employee-form.component';
import { EmployeesComponent } from './employees.component';

const categories = [
  { code: 'A', label: 'Standard' },
  { code: 'B', label: 'Married women' },
];
const created = { id: 'e1', first_name: 'Ada', last_name: 'Lovelace' } as Employee;

describe('UK validators', () => {
  const ni = (v: string) => niNumberValidator(new FormControl(v));
  const tax = (v: string) => taxCodeValidator(new FormControl(v));

  it('accepts National Insurance numbers regardless of spaces and case', () => {
    expect(ni('AB123456C')).toBeNull();
    expect(ni('ab 12 34 56 c')).toBeNull();
  });

  it('rejects malformed or disallowed National Insurance numbers', () => {
    expect(ni('AB12345C')).toEqual({ niNumber: true });
    expect(ni('DQ123456C')).toEqual({ niNumber: true }); // D is never a valid prefix letter
    expect(ni('AB123456E')).toEqual({ niNumber: true }); // suffix must be A-D
  });

  it('accepts common tax codes and rejects nonsense', () => {
    for (const code of ['1257L', '1257l', 'BR', 'D0', 'NT', '0T', 'K475', '1257M']) {
      expect(tax(code)).withContext(code).toBeNull();
    }
    for (const code of ['ABC', '12345L', 'K', '1257Z']) {
      expect(tax(code)).withContext(code).toEqual({ taxCode: true });
    }
  });
});

describe('EmployeeFormComponent', () => {
  let createEmployee: jasmine.Spy;

  function create() {
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: { createEmployee } }],
    });
    const fixture = TestBed.createComponent(EmployeeFormComponent);
    fixture.componentRef.setInput('niCategories', categories);
    fixture.detectChanges();
    return fixture;
  }

  function fill(fixture: ReturnType<typeof create>) {
    fixture.componentInstance.form.patchValue({
      first_name: ' Ada ',
      last_name: 'Lovelace',
      email: 'ada@example.com',
      national_insurance_number: 'ab 12 34 56 c',
      tax_code: '1257l',
      ni_category: 'B',
      employment_start_date: '2026-06-01',
    });
  }

  beforeEach(() => {
    createEmployee = jasmine.createSpy('createEmployee').and.returnValue(of(created));
  });

  it('offers the NI categories from the catalogue', () => {
    const options = (create().nativeElement as HTMLElement).querySelectorAll('#emp-ni_category option');
    expect(Array.from(options).map((o) => o.textContent?.trim())).toEqual([
      'A - Standard',
      'B - Married women',
    ]);
  });

  it('blocks submission and explains each problem', () => {
    const fixture = create();
    fixture.componentInstance.form.patchValue({ national_insurance_number: 'nope', tax_code: 'zzz' });
    fixture.componentInstance.submit();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(createEmployee).not.toHaveBeenCalled();
    expect(text).toContain('First name is required.');
    expect(text).toContain('valid National Insurance number');
    expect(text).toContain('valid tax code');
  });

  it('sends normalised values with an Idempotency-Key and emits the employee', () => {
    const fixture = create();
    let emitted: Employee | undefined;
    fixture.componentInstance.created.subscribe((e) => (emitted = e));
    fill(fixture);
    fixture.componentInstance.submit();

    const [payload, key] = createEmployee.calls.mostRecent().args;
    expect(payload).toEqual({
      first_name: 'Ada',
      last_name: 'Lovelace',
      email: 'ada@example.com',
      national_insurance_number: 'AB123456C',
      tax_code: '1257L',
      ni_category: 'B',
      employment_start_date: '2026-06-01',
      job_title: null,
      employee_number: null,
    });
    expect(key).toContain('ui-employee-');
    expect(emitted).toEqual(created);
  });

  it('explains a duplicate employee (409)', () => {
    createEmployee.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    const fixture = create();
    fill(fixture);
    fixture.componentInstance.submit();
    fixture.detectChanges();

    expect(fixture.componentInstance.error()).toContain('already exists');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
  });

  it('reuses the idempotency key when retrying unchanged data after a server error', () => {
    createEmployee.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    const fixture = create();
    fill(fixture);
    fixture.componentInstance.submit();
    fixture.componentInstance.submit();

    const keys = createEmployee.calls.allArgs().map((args) => args[1]);
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('EmployeesComponent', () => {
  function create(permissions: string[], employees: Employee[] = []) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ApiService,
          useValue: {
            listEmployees: () => of(employees),
            framework: () => of({ ni_categories: categories }),
          },
        },
        { provide: AuthService, useValue: { can: (p: string) => permissions.includes(p) } },
      ],
    });
    const fixture = TestBed.createComponent(EmployeesComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('hides Add employee without employees:write and never mentions the API', () => {
    const text = (create(['employees:read']).nativeElement as HTMLElement).textContent;
    expect(text).not.toContain('Add employee');
    expect(text).not.toContain('POST');
    expect(text).not.toContain('localhost');
  });

  it('opens the form from the button and adds the new employee to the list', () => {
    const fixture = create(['employees:read', 'employees:write']);
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.pf-primary')!.click();
    fixture.detectChanges();
    expect(el.querySelector('pf-employee-form')).not.toBeNull();

    fixture.componentInstance.onCreated(created);
    fixture.detectChanges();
    expect(el.querySelector('pf-employee-form')).toBeNull();
    expect(el.textContent).toContain('Ada Lovelace was added.');
  });
});
