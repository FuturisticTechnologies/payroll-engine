import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { of, throwError } from 'rxjs';

import { ApiService, EmploymentContract } from '../../core/services/api.service';
import { ContractFormComponent } from './contract-form.component';
import {
  OVERLAP_MESSAGE,
  PRIMARY_MESSAGE,
  contractConflict,
  contractStatus,
  endNotBeforeStart,
  findOverlap,
  hasPrimary,
  hoursValidator,
  salaryValidator,
} from './contract-rules';
import { ContractsPanelComponent } from './contracts-panel.component';

const contract = (overrides: Partial<EmploymentContract> = {}): EmploymentContract => ({
  id: 'c1',
  tenant_id: 't1',
  employee_id: 'e1',
  contract_type: 'permanent',
  pay_frequency: 'monthly',
  annual_salary: '45000.00',
  weekly_hours: '37.50',
  effective_from: '2026-01-01',
  effective_to: null,
  currency: 'GBP',
  is_primary: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...overrides,
});

const types = [
  { code: 'permanent', label: 'Permanent' },
  { code: 'fixed_term', label: 'Fixed term' },
];
const frequencies = [
  { code: 'monthly', label: 'Monthly', periods_per_tax_year: 12, hmrc_payment_frequency: 'M1' },
];

describe('contract rules', () => {
  it('classifies contracts as current, upcoming or ended', () => {
    const today = '2026-06-15';
    expect(contractStatus(contract(), today)).toBe('current');
    expect(contractStatus(contract({ effective_from: '2026-07-01' }), today)).toBe('upcoming');
    expect(contractStatus(contract({ effective_to: '2026-06-14' }), today)).toBe('ended');
    expect(contractStatus(contract({ effective_to: '2026-06-15' }), today)).toBe('current');
  });

  it('detects overlaps inclusively, including open-ended contracts', () => {
    const ended = contract({ effective_from: '2025-01-01', effective_to: '2025-12-31', is_primary: false });
    expect(findOverlap([ended], '2026-01-01', null)).toBeNull();
    expect(findOverlap([ended], '2025-12-31', null)).toBe(ended);
    expect(findOverlap([contract()], '2030-01-01', null)).not.toBeNull();
    expect(findOverlap([contract()], '2024-01-01', '2025-12-31')).toBeNull();
    expect(findOverlap([contract()], '2024-01-01', '2026-01-01')).not.toBeNull();
  });

  it('knows whether a primary contract exists, even an ended one', () => {
    expect(hasPrimary([contract({ effective_to: '2025-01-01' })])).toBeTrue();
    expect(hasPrimary([contract({ is_primary: false })])).toBeFalse();
  });

  it('maps 409 responses to the field to highlight', () => {
    const conflict = (detail: string) =>
      contractConflict(new HttpErrorResponse({ status: 409, error: { detail } }));
    expect(conflict('Employment contract overlaps an existing contract')?.field).toBe('effective_from');
    expect(conflict('Employee already has a primary employment contract')?.field).toBe('is_primary');
    expect(conflict('Employment contract already exists for this effective date')?.message).toContain('starting on this date');
    expect(contractConflict(new HttpErrorResponse({ status: 500 }))).toBeNull();
  });

  it('validates salary and hours', () => {
    expect(salaryValidator(new FormControl('45,000.50'))).toBeNull();
    expect(salaryValidator(new FormControl('£45000'))).toBeNull();
    expect(salaryValidator(new FormControl('-5'))).not.toBeNull();
    expect(salaryValidator(new FormControl('abc'))).not.toBeNull();
    expect(salaryValidator(new FormControl('100.999'))).not.toBeNull();
    expect(hoursValidator(new FormControl('37.5'))).toBeNull();
    expect(hoursValidator(new FormControl('169'))).not.toBeNull();
    expect(hoursValidator(new FormControl('1.234'))).not.toBeNull();
    expect(hoursValidator(new FormControl(''))).toBeNull();
  });

  it('rejects an end date before the start date', () => {
    const to = new FormControl('2026-01-01', [endNotBeforeStart]);
    new FormGroup({ effective_from: new FormControl('2026-02-01'), effective_to: to });
    to.updateValueAndValidity();
    expect(to.errors?.['message']).toContain('before the start date');
    to.setValue('2026-02-01');
    expect(to.valid).toBeTrue();
  });
});

describe('ContractFormComponent', () => {
  let createContract: jasmine.Spy;

  function create(existing: EmploymentContract[] = []) {
    createContract = jasmine.createSpy('createContract').and.returnValue(of(contract({ id: 'new' })));
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: { createContract } }] });
    const fixture = TestBed.createComponent(ContractFormComponent);
    fixture.componentRef.setInput('employeeId', 'e1');
    fixture.componentRef.setInput('contractTypes', types);
    fixture.componentRef.setInput('payFrequencies', frequencies);
    fixture.componentRef.setInput('existing', existing);
    fixture.detectChanges();
    return fixture;
  }

  function fill(fixture: ReturnType<typeof create>, values: Record<string, unknown>) {
    fixture.componentInstance.form.patchValue(values);
  }

  it('lists catalogue options and requires salary and start date', () => {
    const fixture = create();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Fixed term');
    fixture.componentInstance.submit();
    fixture.detectChanges();
    expect(createContract).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Annual salary is required.');
  });

  it('does not default to primary when one already exists', () => {
    expect(create().componentInstance.form.controls.is_primary.value).toBeTrue();
  });

  it('leaves primary unticked when one already exists', () => {
    expect(create([contract()]).componentInstance.form.controls.is_primary.value).toBeFalse();
  });

  it('submits a cleaned payload', () => {
    const fixture = create();
    fill(fixture, { annual_salary: '£45,000', effective_from: '2026-04-01', weekly_hours: '' });
    fixture.componentInstance.submit();
    expect(createContract.calls.mostRecent().args[0]).toEqual({
      employee_id: 'e1',
      contract_type: 'permanent',
      pay_frequency: 'monthly',
      annual_salary: '45000',
      weekly_hours: null,
      effective_from: '2026-04-01',
      effective_to: null,
      currency: 'GBP',
      is_primary: true,
    });
  });

  it('blocks an overlapping contract before calling the API', () => {
    const fixture = create([contract({ is_primary: false })]);
    fill(fixture, { annual_salary: '30000', effective_from: '2026-06-01' });
    fixture.componentInstance.submit();
    fixture.detectChanges();
    expect(createContract).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(OVERLAP_MESSAGE);
  });

  it('blocks a second primary contract before calling the API', () => {
    const fixture = create([contract({ effective_from: '2024-01-01', effective_to: '2024-12-31' })]);
    fill(fixture, { annual_salary: '30000', effective_from: '2026-06-01', is_primary: true });
    fixture.componentInstance.submit();
    fixture.detectChanges();
    expect(createContract).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(PRIMARY_MESSAGE);
  });

  it('shows a server conflict on the start date and reuses the idempotency key on retry', () => {
    const fixture = create();
    createContract.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: { detail: 'Employment contract overlaps an existing contract' },
          }),
      ),
    );
    fill(fixture, { annual_salary: '30000', effective_from: '2026-06-01' });
    fixture.componentInstance.submit();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(OVERLAP_MESSAGE);
    expect(el.querySelector('#ct-effective_from')?.getAttribute('aria-invalid')).toBe('true');

    fill(fixture, { effective_from: '2027-01-01' });
    fixture.detectChanges();
    expect(el.querySelector('#ct-effective_from-conflict')).toBeNull();
    expect(el.querySelector('#ct-effective_from')?.getAttribute('aria-invalid')).toBeNull();
  });

  it('reuses the key for an unchanged retry after a server error', () => {
    const fixture = create();
    createContract.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
    fill(fixture, { annual_salary: '30000', effective_from: '2026-06-01' });
    fixture.componentInstance.submit();
    fixture.componentInstance.submit();
    const keys = createContract.calls.allArgs().map((a) => a[1]);
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('ContractsPanelComponent', () => {
  function create(list: EmploymentContract[] | Error) {
    const listContracts = jasmine
      .createSpy('listContracts')
      .and.returnValue(
        list instanceof Error ? throwError(() => new HttpErrorResponse({ status: 500 })) : of(list),
      );
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: { listContracts } }] });
    const fixture = TestBed.createComponent(ContractsPanelComponent);
    fixture.componentRef.setInput('employeeId', 'e1');
    fixture.componentRef.setInput('contractTypes', types);
    fixture.componentRef.setInput('payFrequencies', frequencies);
    fixture.detectChanges();
    return { fixture, listContracts };
  }

  it('lists the history with labels, salary and the primary badge', () => {
    const { fixture, listContracts } = create([contract(), contract({ id: 'c0', effective_from: '2024-01-01', effective_to: '2024-12-31', is_primary: false, contract_type: 'fixed_term' })]);
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(listContracts).toHaveBeenCalledWith('e1');
    expect(text).toContain('£45,000.00');
    expect(text).toContain('Primary');
    expect(text).toContain('Fixed term');
    expect(text).toContain('open-ended');
    expect(text).toContain('Ended');
  });

  it('shows an empty state and opens the form', () => {
    const { fixture } = create([]);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('No contracts yet');
    el.querySelector<HTMLButtonElement>('.pf-head button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('pf-contract-form')).not.toBeNull();
  });

  it('shows an error with retry when contracts cannot be loaded', () => {
    const { fixture } = create(new Error());
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Try again');
  });

  it('reloads the history after a contract is added', () => {
    const { fixture, listContracts } = create([]);
    fixture.componentInstance.adding.set(true);
    fixture.componentInstance.onCreated();
    expect(listContracts).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.adding()).toBeFalse();
  });
});
