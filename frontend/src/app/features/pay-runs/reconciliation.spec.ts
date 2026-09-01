import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { filenameFromDisposition, readBlobError } from '../../core/api/blob-error';
import { ApiService, ReconciliationReport } from '../../core/services/api.service';
import { PayRunReconciliationComponent } from './pay-run-reconciliation.component';
import {
  DEFAULT_THRESHOLD,
  EXPORT_REFUSED_MESSAGE,
  exportErrorMessage,
  formatPercent,
  metricLabel,
  normaliseThreshold,
  thresholdValidator,
} from './reconciliation';

const totals = (gross: string, ded: string, net: string, cost: string, count = 2) => ({
  employee_count: count,
  gross_pay: gross,
  total_deductions: ded,
  net_pay: net,
  employer_cost: cost,
});

function report(overrides: Partial<ReconciliationReport> = {}): ReconciliationReport {
  return {
    pay_run_id: 'r1',
    pay_period: '2026/27 M06',
    payment_date: '2026-09-30',
    currency: 'GBP',
    calculation_version: '1',
    ledger_entry_hash: 'a'.repeat(64),
    ties_back: true,
    stored: totals('6000.00', '1200.00', '4800.00', '800.00'),
    derived: totals('6000.00', '1200.00', '4800.00', '800.00'),
    disagreements: [],
    variances: [
      { metric: 'gross_pay', current: '6000.00', previous: '5000.00', movement: '1000.00', movement_pct: '20.00', threshold_pct: '5.00', breaches_threshold: true },
      { metric: 'total_deductions', current: '1200.00', previous: '1190.00', movement: '10.00', movement_pct: '0.84', threshold_pct: '5.00', breaches_threshold: false },
      { metric: 'net_pay', current: '4800.00', previous: '3810.00', movement: '990.00', movement_pct: '25.98', threshold_pct: '5.00', breaches_threshold: true },
      { metric: 'employer_cost', current: '800.00', previous: '800.00', movement: '0.00', movement_pct: '0.00', threshold_pct: '5.00', breaches_threshold: false },
    ],
    breaches: ['gross_pay', 'net_pay'],
    metrics: ['gross_pay', 'total_deductions', 'net_pay', 'employer_cost'],
    ...overrides,
  };
}

describe('reconciliation helpers', () => {
  it('labels metrics and formats percentages', () => {
    expect(metricLabel('total_deductions')).toBe('Total deductions');
    expect(metricLabel('employer_cost')).toBe('Employer cost');
    expect(metricLabel('something_new')).toBe('Something new');
    expect(formatPercent('12.5')).toBe('12.50%');
    expect(formatPercent(null)).toBe('—');
  });

  it('validates the threshold as 0 to 100 with at most two decimals', () => {
    const check = (value: string) => thresholdValidator(new FormControl(value));
    expect(check('5')).toBeNull();
    expect(check('0')).toBeNull();
    expect(check('100')).toBeNull();
    expect(check('2.55')).toBeNull();
    expect(check('')?.['message']).toContain('between 0 and 100');
    expect(check('101')?.['message']).toContain('more than 100');
    expect(check('-1')).not.toBeNull();
    expect(check('abc')).not.toBeNull();
    expect(check('1.234')?.['message']).toContain('2 decimal places');
    expect(normaliseThreshold(' 7.5 ')).toBe('7.50');
  });

  it('explains a refused export and quotes what the API said', () => {
    const refused = new HttpErrorResponse({ status: 409, error: { detail: 'gross_pay does not tie back' } });
    const message = exportErrorMessage(refused);
    expect(message).toContain(EXPORT_REFUSED_MESSAGE);
    expect(message).toContain('gross_pay does not tie back');
    expect(exportErrorMessage(new HttpErrorResponse({ status: 0 }))).not.toContain('refused');
  });
});

describe('download error helpers', () => {
  it('reads the JSON error out of a Blob body', async () => {
    const blobError = new HttpErrorResponse({
      status: 409,
      error: new Blob([JSON.stringify({ detail: 'does not tie back' })], { type: 'application/json' }),
    });
    const parsed = (await readBlobError(blobError)) as HttpErrorResponse;
    expect(parsed.status).toBe(409);
    expect(parsed.error).toEqual({ detail: 'does not tie back' });
  });

  it('leaves other errors untouched', async () => {
    const plain = new HttpErrorResponse({ status: 500, error: { detail: 'x' } });
    expect(await readBlobError(plain)).toBe(plain);
  });

  it('reads the file name from the Content-Disposition header', () => {
    expect(filenameFromDisposition('attachment; filename="pay-run-1-reconciliation.csv"')).toBe(
      'pay-run-1-reconciliation.csv',
    );
    expect(filenameFromDisposition(null)).toBeNull();
    expect(filenameFromDisposition('attachment; filename="../../evil.csv"')).not.toContain('/');
  });
});

describe('PayRunReconciliationComponent', () => {
  let getReconciliation: jasmine.Spy;
  let downloadReconciliationCsv: jasmine.Spy;

  function create(data: ReconciliationReport = report()) {
    getReconciliation = jasmine.createSpy('getReconciliation').and.returnValue(of(data));
    downloadReconciliationCsv = jasmine
      .createSpy('downloadReconciliationCsv')
      .and.returnValue(of({ blob: new Blob(['a,b']), filename: 'rec.csv' }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiService, useValue: { getReconciliation, downloadReconciliationCsv } }],
    });
    const fixture = TestBed.createComponent(PayRunReconciliationComponent);
    fixture.componentRef.setInput('id', 'r1');
    fixture.detectChanges();
    return fixture;
  }

  const text = (f: { nativeElement: unknown }) => (f.nativeElement as HTMLElement).textContent!;

  it('loads the report with the default threshold and shows stored vs derived totals', () => {
    const fixture = create();
    expect(getReconciliation).toHaveBeenCalledWith('r1', DEFAULT_THRESHOLD);
    expect(text(fixture)).toContain('2026/27 M06');
    expect(text(fixture)).toContain('Stored and derived totals');
    expect(text(fixture)).toContain('✓ This run ties back');
    expect(text(fixture)).toContain('£6,000.00');
  });

  it('highlights breaches and says which figures moved', () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    expect(text(fixture)).toContain('2 figures moved by 5.00% or more');
    expect(text(fixture)).toContain('Gross pay, Net pay');
    expect(el.querySelectorAll('tr.pf-row--bad').length).toBe(2);
    expect(text(fixture)).toContain('⚠ Breach (limit 5.00%)');
    expect(text(fixture)).toContain('✓ Within 5.00%');
  });

  it('says so when there is no earlier period to compare with', () => {
    const none = report({
      breaches: [],
      variances: report().variances.map((v) => ({
        ...v,
        previous: null,
        movement: null,
        movement_pct: null,
        breaches_threshold: false,
      })),
    });
    expect(text(create(none))).toContain('no earlier period of the same frequency');
  });

  it('recalculates with an adjusted threshold, and refuses an invalid one', () => {
    const fixture = create();
    fixture.componentInstance.threshold.setValue('abc');
    fixture.componentInstance.apply();
    expect(getReconciliation).toHaveBeenCalledTimes(1);

    fixture.componentInstance.threshold.setValue('10');
    fixture.componentInstance.apply();
    expect(getReconciliation).toHaveBeenCalledWith('r1', '10.00');
    expect(fixture.componentInstance.appliedThreshold()).toBe('10.00');

    fixture.componentInstance.reset();
    expect(getReconciliation).toHaveBeenCalledWith('r1', DEFAULT_THRESHOLD);
  });

  it('downloads the CSV with the applied threshold through the authenticated client', () => {
    const fixture = create();
    spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
    spyOn(URL, 'revokeObjectURL');
    const click = spyOn(HTMLAnchorElement.prototype, 'click');

    fixture.componentInstance.threshold.setValue('8');
    fixture.componentInstance.apply();
    fixture.componentInstance.download();

    expect(downloadReconciliationCsv).toHaveBeenCalledWith('r1', '8.00');
    expect(click).toHaveBeenCalled();
    expect(fixture.componentInstance.downloadError()).toBeNull();
  });

  it('explains why export is unavailable when the run does not tie back, and does not call the API', () => {
    const bad = report({
      ties_back: false,
      stored: totals('6100.00', '1200.00', '4800.00', '800.00'),
      disagreements: [{ metric: 'gross_pay', stored: '6100.00', derived: '6000.00', difference: '100.00' }],
    });
    const fixture = create(bad);
    const el = fixture.nativeElement as HTMLElement;
    const button = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Download CSV'))!;

    expect(text(fixture)).toContain('This run does not tie back');
    expect(text(fixture)).toContain('1 figure disagrees: Gross pay');
    expect(text(fixture)).toContain('Disagreements');
    expect(text(fixture)).toContain('CSV export is refused');
    expect(button.disabled).toBeTrue();
    expect(button.getAttribute('aria-describedby')).toBe('rec-export-note');

    fixture.componentInstance.download();
    expect(downloadReconciliationCsv).not.toHaveBeenCalled();
  });

  it('shows the explanation if the API itself refuses the export', () => {
    const fixture = create();
    downloadReconciliationCsv.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 409, error: { detail: 'Totals do not tie back' } })),
    );
    fixture.componentInstance.download();
    fixture.detectChanges();
    expect(text(fixture)).toContain('CSV export is refused');
    expect(text(fixture)).toContain('Totals do not tie back');
  });

  it('shows an error with retry when the report cannot be loaded', () => {
    const fixture = create();
    getReconciliation.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Payroll run not found' } })));
    const fresh = TestBed.createComponent(PayRunReconciliationComponent);
    fresh.componentRef.setInput('id', 'missing');
    fresh.detectChanges();
    expect(text(fresh)).toContain('Payroll run not found');
    expect(text(fresh)).toContain('Try again');
    expect(fixture).toBeTruthy();
  });
});
