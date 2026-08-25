import { HttpErrorResponse } from '@angular/common/http';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiService, PayRun } from '../../core/services/api.service';
import { COPIED_MS, HashValueComponent } from '../../shared/hash/hash-value.component';
import { PayRunDetailComponent } from './pay-run-detail.component';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

const run = {
  id: 'r1',
  tenant_id: 't1',
  pay_period_id: 'p1',
  status: 'completed',
  employee_count: 1,
  gross_earnings: '3000.00',
  total_deductions: '600.00',
  net_pay: '2400.00',
  currency: 'GBP',
  calculation_version: '1',
  calculated_at: '2026-06-30T09:00:00Z',
  ledger_entry_hash: HASH_C,
  created_at: '2026-06-30T09:00:00Z',
  updated_at: '2026-06-30T09:00:00Z',
  pay_period: {
    id: 'p1',
    tenant_id: 't1',
    tax_year: 2026,
    period_number: 3,
    pay_frequency: 'monthly',
    period_start: '2026-06-01',
    period_end: '2026-06-30',
    payment_date: '2026-06-30',
    status: 'closed',
    created_at: '',
    updated_at: '',
  },
  lines: [
    {
      id: 'l1',
      employee_id: 'e1',
      contract_id: 'c1',
      employee_number: 'EMP-1',
      employee_name: 'Ada Lovelace',
      base_salary: '2800.00',
      additional_earnings: '200.00',
      gross_pay: '3000.00',
      total_deductions: '600.00',
      net_pay: '2400.00',
      currency: 'GBP',
      reconciled: true,
      items: [
        { id: 'i1', item_type: 'earning', code: 'SALARY', description: 'Salary', amount: '2800.00', taxable: true, pensionable: true, source: 'contract', origin: 'contract' },
        { id: 'i2', item_type: 'earning', code: 'BONUS', description: 'Bonus', amount: '200.00', taxable: true, pensionable: true, source: 'manual', origin: 'manual_adjustment' },
        { id: 'i3', item_type: 'deduction', code: 'PAYE', description: 'Tax', amount: '600.00', taxable: false, pensionable: false, source: 'engine', origin: 'engine' },
      ],
      evidence: [
        { figure: 'base_salary', amount: '2800.00', item_ids: ['i1'], item_codes: ['SALARY'] },
        { figure: 'additional_earnings', amount: '200.00', item_ids: ['i2'], item_codes: ['BONUS'] },
        { figure: 'gross_pay', amount: '3000.00', item_ids: ['i1', 'i2'], item_codes: ['SALARY', 'BONUS'] },
        { figure: 'total_deductions', amount: '600.00', item_ids: ['i3'], item_codes: ['PAYE'] },
        { figure: 'net_pay', amount: '2400.00', item_ids: ['i1', 'i2', 'i3'], item_codes: ['SALARY', 'BONUS', 'PAYE'] },
      ],
    },
  ],
  ledger_entries: [
    {
      id: 'g1',
      pay_run_id: 'r1',
      sequence_number: 1,
      entry_type: 'pay_run_calculated',
      payload_hash: HASH_A,
      previous_hash: null,
      entry_hash: HASH_B,
      created_at: '2026-06-30T09:00:00Z',
    },
  ],
} as unknown as PayRun;

describe('PayRunDetailComponent', () => {
  let getPayRun: jasmine.Spy;

  function create(id = 'r1') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ApiService,
          useValue: {
            getPayRun,
            framework: () =>
              of({
                pay_frequencies: [{ code: 'monthly', label: 'Monthly' }],
                pay_run_statuses: [{ code: 'completed', label: 'Completed' }],
              }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(PayRunDetailComponent);
    fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    getPayRun = jasmine.createSpy('getPayRun').and.returnValue(of(run));
  });

  it('loads the run named in the route and shows summary, results and ledger', () => {
    const fixture = create('r1');
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(getPayRun).toHaveBeenCalledWith('r1');
    expect(text).toContain('£2,400.00');
    expect(text).toContain('Completed');
    expect(text).toContain('Monthly period 3, tax year 2026');
    expect(text).toContain('Ada Lovelace');
    expect(text).toContain('Entry 1');
  });

  it('shows the evidence behind each employee pay line when expanded', () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Manual adjustment');

    el.querySelector<HTMLButtonElement>('pf-pay-run-lines tbody button')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('How each figure is made up');
    expect(el.textContent).toContain('Manual adjustment');
  });

  it('shows every ledger hash in full, never truncated', () => {
    const text = (create().nativeElement as HTMLElement).textContent!;
    for (const hash of [HASH_A, HASH_B, HASH_C]) {
      expect(text).toContain(hash);
    }
    expect(text).not.toContain('...');
  });

  it('gives each copy button a specific accessible name', () => {
    const labels = Array.from((create().nativeElement as HTMLElement).querySelectorAll('button')).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toContain('Copy ledger hash');
    expect(labels).toContain('Copy entry hash of entry 1');
  });

  it('shows an error with retry when the run cannot be loaded', () => {
    getPayRun.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Pay run not found' } })),
    );
    const text = (create('missing').nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Pay run not found');
    expect(text).toContain('Try again');
  });

  it('links back to the pay run list', () => {
    expect((create().nativeElement as HTMLElement).querySelector('a[href="/pay-runs"]')).not.toBeNull();
  });
});

describe('HashValueComponent', () => {
  function create(value: string | null) {
    const fixture = TestBed.createComponent(HashValueComponent);
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('label', 'entry hash');
    fixture.detectChanges();
    return fixture;
  }

  it('copies the full hash and confirms it, then resets', fakeAsync(() => {
    const writeText = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
    spyOnProperty(navigator, 'clipboard', 'get').and.returnValue({ writeText } as unknown as Clipboard);
    const fixture = create(HASH_A);

    fixture.componentInstance.copy();
    tick();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(writeText).toHaveBeenCalledWith(HASH_A);
    expect(el.querySelector('button')?.textContent).toContain('Copied');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('entry hash copied.');

    tick(COPIED_MS);
    fixture.detectChanges();
    expect(el.querySelector('button')?.textContent).toContain('Copy');
    expect(el.querySelector('button')?.textContent).not.toContain('Copied');
  }));

  it('tells the user when copying is not possible', fakeAsync(() => {
    spyOnProperty(navigator, 'clipboard', 'get').and.returnValue({
      writeText: () => Promise.reject(new Error('denied')),
    } as unknown as Clipboard);
    const fixture = create(HASH_A);

    fixture.componentInstance.copy();
    tick();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Could not copy the entry hash');
  }));

  it('shows a dash and no copy button when there is no hash', () => {
    const el = create(null).nativeElement as HTMLElement;
    expect(el.textContent).toContain('—');
    expect(el.querySelector('button')).toBeNull();
  });
});
