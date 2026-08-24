import { TestBed } from '@angular/core/testing';

import { FigureTrace, PayRunLine, PayrollLineItem } from '../../core/services/api.service';
import { figureViews, isUnreconciled, lineIssues, originLabel, toPence } from './line-evidence';
import { PayRunLinesComponent } from './pay-run-lines.component';

const item = (
  id: string,
  code: string,
  type: 'earning' | 'deduction',
  amount: string,
  source = 'contract',
  origin = 'contract',
): PayrollLineItem => ({
  id,
  item_type: type,
  code,
  description: `${code} item`,
  amount,
  taxable: true,
  pensionable: type === 'earning',
  source,
  origin,
});

const trace = (figure: string, amount: string, ids: string[], codes: string[]): FigureTrace => ({
  figure,
  amount,
  item_ids: ids,
  item_codes: codes,
});

/** 3,000 salary + 200 bonus = 3,200 gross; 600 tax; 2,600 net. Every figure traced. */
function goodLine(overrides: Partial<PayRunLine> = {}): PayRunLine {
  return {
    id: 'l1',
    employee_id: 'e1',
    contract_id: 'c1',
    employee_number: 'EMP-1',
    employee_name: 'Ada Lovelace',
    base_salary: '3000.00',
    additional_earnings: '200.00',
    gross_pay: '3200.00',
    total_deductions: '600.00',
    net_pay: '2600.00',
    currency: 'GBP',
    items: [
      item('i1', 'SALARY', 'earning', '3000.00'),
      item('i2', 'BONUS', 'earning', '200.00', 'manual', 'manual_adjustment'),
      item('i3', 'PAYE', 'deduction', '600.00', 'engine', 'engine'),
    ],
    evidence: [
      trace('base_salary', '3000.00', ['i1'], ['SALARY']),
      trace('additional_earnings', '200.00', ['i2'], ['BONUS']),
      trace('gross_pay', '3200.00', ['i1', 'i2'], ['SALARY', 'BONUS']),
      trace('total_deductions', '600.00', ['i3'], ['PAYE']),
      trace('net_pay', '2600.00', ['i1', 'i2', 'i3'], ['SALARY', 'BONUS', 'PAYE']),
    ],
    reconciled: true,
    ...overrides,
  };
}

describe('line evidence helpers', () => {
  it('converts amounts to whole pence', () => {
    expect(toPence('1234.50')).toBe(123450);
    expect(toPence('0.07')).toBe(7);
    expect(toPence('4.35')).toBe(435);
  });

  it('names each origin, and calls out an unknown one', () => {
    expect(originLabel('contract')).toBe('Contract');
    expect(originLabel('manual_adjustment')).toBe('Manual adjustment');
    expect(originLabel('engine')).toBe('Calculated by the engine');
    expect(originLabel('unknown')).toBe('Unknown source');
    expect(originLabel(undefined)).toBe('Unknown source');
  });

  it('resolves each figure to its items, with net pay netting off deductions', () => {
    const views = figureViews(goodLine());
    expect(views.map((v) => v.label)).toEqual([
      'Base salary',
      'Additional earnings',
      'Gross pay',
      'Total deductions',
      'Net pay',
    ]);
    expect(views[2].items.map((i) => i.code)).toEqual(['SALARY', 'BONUS']);
    expect(views.every((v) => !v.untraced && !v.mismatch)).toBeTrue();
  });

  it('reports no issues for a line that reconciles', () => {
    expect(lineIssues(goodLine())).toEqual([]);
    expect(isUnreconciled(goodLine())).toBeFalse();
  });

  it('flags a figure with no evidence', () => {
    const line = goodLine({
      reconciled: false,
      evidence: goodLine().evidence.map((t) => (t.figure === 'gross_pay' ? { ...t, item_ids: [], item_codes: [] } : t)),
    });
    expect(lineIssues(line)).toContain('Gross pay has no line items as evidence.');
    expect(isUnreconciled(line)).toBeTrue();
  });

  it('flags totals that do not add up even if the API said they reconcile', () => {
    const line = goodLine({ net_pay: '2500.00' });
    expect(lineIssues(line)).toContain('Net pay does not equal gross pay minus deductions.');
    expect(isUnreconciled(line)).toBeTrue();
  });

  it('flags a figure that differs from the items it is traced to', () => {
    const line = goodLine({ base_salary: '3100.00' });
    expect(figureViews(line)[0].mismatch).toBeTrue();
    expect(lineIssues(line)).toContain('Base salary does not equal the sum of the items it is made up of.');
  });

  it('still warns when the API flags a line but nothing else explains it', () => {
    expect(lineIssues(goodLine({ reconciled: false }))).toEqual(['The API marked this line as not reconciled.']);
  });
});

describe('PayRunLinesComponent evidence', () => {
  function create(lines: PayRunLine[]) {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(PayRunLinesComponent);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    return fixture;
  }

  const toggle = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('tbody button')!;

  it('keeps evidence collapsed until asked, and shows gross pay, makeup and origins when expanded', () => {
    const fixture = create([goodLine()]);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('✓ Reconciled');
    expect(el.textContent).not.toContain('How each figure is made up');
    expect(toggle(el).getAttribute('aria-expanded')).toBe('false');

    toggle(el).click();
    fixture.detectChanges();
    const text = el.textContent!;
    expect(toggle(el).getAttribute('aria-expanded')).toBe('true');
    expect(toggle(el).getAttribute('aria-controls')).toBe('line-evidence-l1');
    expect(el.querySelector('#line-evidence-l1')).not.toBeNull();
    expect(text).toContain('Gross pay');
    expect(text).toContain('£3,200.00');
    expect(text).toContain('Made up of');
    expect(text).toContain('Manual adjustment');
    expect(text).toContain('Calculated by the engine');
    expect(text).toContain('Contract');
    expect(text).not.toContain('does not reconcile');

    toggle(el).click();
    fixture.detectChanges();
    expect(el.textContent).not.toContain('How each figure is made up');
  });

  it('warns clearly about a line that does not reconcile, in the table and when expanded', () => {
    const bad = goodLine({
      reconciled: false,
      evidence: goodLine().evidence.map((t) => (t.figure === 'additional_earnings' ? { ...t, item_ids: [], item_codes: [] } : t)),
    });
    const fixture = create([goodLine({ id: 'l0', employee_name: 'Grace Hopper' }), bad]);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('1 line does not reconcile');
    expect(el.textContent).toContain('⚠ Does not reconcile');

    el.querySelectorAll<HTMLButtonElement>('tbody button')[1].click();
    fixture.detectChanges();
    expect(el.textContent).toContain('This line does not reconcile.');
    expect(el.textContent).toContain('Additional earnings has no line items as evidence.');
    expect(el.textContent).toContain('No evidence');
  });

  it('gives each expand button a name that includes the employee', () => {
    const fixture = create([goodLine()]);
    expect(toggle(fixture.nativeElement as HTMLElement).textContent).toContain('evidence for Ada Lovelace');
  });
});
