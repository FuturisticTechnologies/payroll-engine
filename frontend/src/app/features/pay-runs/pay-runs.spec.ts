import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';

import { ApiService, PayFrequency } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { todayIso } from '../../shared/dates/iso-date';
import { moneyAmountValidator, normaliseMoney } from '../../shared/forms';
import {
  findDuplicateAdjustments,
  paymentDateValidator,
  periodEndValidator,
  periodNumberFor,
  periodNumberValidator,
  suggestPayRun,
  taxYearLabel,
  taxYearOf,
} from './pay-run-rules';
import { PayRunsComponent } from './pay-runs.component';

const frequencies: PayFrequency[] = [
  { code: 'weekly', label: 'Weekly', periods_per_tax_year: 52, hmrc_payment_frequency: 'W1' },
  { code: 'fortnightly', label: 'Fortnightly', periods_per_tax_year: 26, hmrc_payment_frequency: 'W2' },
  { code: 'four_weekly', label: 'Four weekly', periods_per_tax_year: 13, hmrc_payment_frequency: 'W4' },
  { code: 'monthly', label: 'Monthly', periods_per_tax_year: 12, hmrc_payment_frequency: 'M1' },
];

describe('pay run rules', () => {
  it('finds the UK tax year that holds a date', () => {
    expect(taxYearOf('2026-04-05')).toBe(2025);
    expect(taxYearOf('2026-04-06')).toBe(2026);
    expect(taxYearOf('2027-01-01')).toBe(2026);
    expect(taxYearLabel(2026)).toBe('2026–27');
    expect(taxYearLabel(2099)).toBe('2099–00');
  });

  it('suggests the current calendar month for monthly pay', () => {
    expect(suggestPayRun(12, '2026-06-15')).toEqual({
      tax_year: 2026,
      period_number: 3,
      period_start: '2026-06-01',
      period_end: '2026-06-30',
      payment_date: '2026-06-30',
    });
  });

  it('pays on the last working day when the month ends at a weekend', () => {
    const january = suggestPayRun(12, '2026-01-10'); // 31 January 2026 is a Saturday
    expect(january.payment_date).toBe('2026-01-30');
    expect(january.tax_year).toBe(2025);
    expect(january.period_number).toBe(10);
  });

  it('numbers the first and last tax months', () => {
    expect(suggestPayRun(12, '2026-04-20').period_number).toBe(1);
    expect(suggestPayRun(12, '2027-03-10')).toEqual(
      jasmine.objectContaining({ tax_year: 2026, period_number: 12 }),
    );
  });

  it('suggests the week-based period ending this Sunday', () => {
    expect(suggestPayRun(52, '2026-06-17')).toEqual({
      tax_year: 2026,
      period_number: 11,
      period_start: '2026-06-15',
      period_end: '2026-06-21',
      payment_date: '2026-06-19',
    });
    expect(suggestPayRun(26, '2026-06-17')).toEqual(
      jasmine.objectContaining({ period_start: '2026-06-08', period_end: '2026-06-21', period_number: 6 }),
    );
    expect(suggestPayRun(13, '2026-06-17')).toEqual(
      jasmine.objectContaining({ period_start: '2026-05-25', period_number: 3 }),
    );
  });

  it('never numbers a period above the frequency limit', () => {
    expect(periodNumberFor('2027-04-05', 52)).toBe(52);
    expect(periodNumberFor('2027-04-05', 26)).toBe(26);
  });

  it('limits the period number by frequency', () => {
    const validate = periodNumberValidator(() => ({ max: 12, label: 'monthly' }));
    const period = (value: number) => {
      const control = new FormControl(value, [validate]);
      new FormGroup({ pay_frequency: new FormControl('monthly'), period_number: control });
      control.updateValueAndValidity();
      return control.errors;
    };
    expect(period(12)).toBeNull();
    expect(period(13)?.['message']).toContain('higher than 12 for monthly');
    expect(period(0)).not.toBeNull();
    expect(period(1.5)).not.toBeNull();
  });

  it('checks date order and that payment falls in the tax year', () => {
    const group = new FormGroup({
      tax_year: new FormControl(2026),
      period_start: new FormControl('2026-06-10'),
      period_end: new FormControl('2026-06-09', [periodEndValidator]),
      payment_date: new FormControl('2027-04-05', [paymentDateValidator]),
    });
    group.updateValueAndValidity();
    group.controls.period_end.updateValueAndValidity();
    group.controls.payment_date.updateValueAndValidity();
    expect(group.controls.period_end.errors?.['message']).toContain('before the period start');
    expect(group.controls.payment_date.valid).toBeTrue();

    group.controls.payment_date.setValue('2027-04-06');
    expect(group.controls.payment_date.errors?.['message']).toContain('2026–27');
    expect(group.controls.payment_date.errors?.['message']).toContain('6 April 2026 to 5 April 2027');
    group.controls.payment_date.setValue('2026-04-05');
    expect(group.controls.payment_date.valid).toBeFalse();
  });

  it('finds adjustments that repeat an earlier one, ignoring code case', () => {
    const dupes = findDuplicateAdjustments([
      { employee_id: 'a', item_type: 'earning', code: 'bonus' },
      { employee_id: 'a', item_type: 'earning', code: ' BONUS ' },
      { employee_id: 'a', item_type: 'deduction', code: 'BONUS' },
      { employee_id: 'b', item_type: 'earning', code: 'BONUS' },
      { employee_id: '', item_type: 'earning', code: 'BONUS' },
    ]);
    expect([...dupes.entries()]).toEqual([[1, 0]]);
  });
});

describe('money amounts', () => {
  const check = (value: string) => moneyAmountValidator(new FormControl(value));

  it('accepts up to two decimal places', () => {
    expect(check('10')).toBeNull();
    expect(check('10.5')).toBeNull();
    expect(check('1,250.50')).toBeNull();
    expect(check('£99')).toBeNull();
  });

  it('rejects more than two decimals instead of rounding', () => {
    expect(check('10.505')?.['message']).toContain('at most 2 decimal places');
    expect(check('0.001')?.['message']).toContain('at most 2 decimal places');
  });

  it('rejects zero, negatives, text and huge numbers', () => {
    expect(check('0')?.['message']).toContain('greater than zero');
    expect(check('-5')).not.toBeNull();
    expect(check('abc')).not.toBeNull();
    expect(check('1234567890123')?.['message']).toContain('too large');
  });

  it('normalises to exactly two decimals without float error', () => {
    expect(normaliseMoney('1,250.5')).toBe('1250.50');
    expect(normaliseMoney('007')).toBe('7.00');
    expect(normaliseMoney('0.10')).toBe('0.10');
    expect(normaliseMoney('4.35')).toBe('4.35');
  });
});

describe('PayRunsComponent form', () => {
  let createPayRun: jasmine.Spy;

  function create() {
    createPayRun = jasmine.createSpy('createPayRun').and.returnValue(of({}));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { can: () => true } },
        {
          provide: ApiService,
          useValue: {
            framework: () =>
              of({
                pay_frequencies: frequencies,
                adjustment_item_types: [{ code: 'earning', label: 'Earning' }],
                pay_run_statuses: [],
              }),
            listPayRuns: () => of([]),
            listEmployees: () =>
              of([{ id: 'e1', first_name: 'Ada', last_name: 'Lovelace', employee_number: 'EMP-1' }]),
            createPayRun,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(PayRunsComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('prefills the current period instead of fixed dates', () => {
    const { form } = create().componentInstance;
    expect(form.getRawValue()).toEqual(jasmine.objectContaining(suggestPayRun(12, todayIso())));
  });

  it('limits the period by frequency and explains the limit', () => {
    const fixture = create();
    const { form } = fixture.componentInstance;
    form.controls.pay_frequency.setValue('monthly');
    form.controls.period_number.setValue(13);
    form.controls.period_number.markAsTouched();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('1 to 12 for monthly pay runs.');
    expect(text).toContain('Period cannot be higher than 12 for monthly pay runs.');

    form.controls.pay_frequency.setValue('weekly');
    form.controls.period_number.setValue(52);
    expect(form.controls.period_number.valid).toBeTrue();
    form.controls.period_number.setValue(53);
    expect(form.controls.period_number.valid).toBeFalse();
  });

  it('re-suggests the period when the frequency changes, unless the user edited it', () => {
    const fixture = create();
    const { form } = fixture.componentInstance;
    form.controls.pay_frequency.setValue('weekly');
    expect(form.getRawValue()).toEqual(jasmine.objectContaining(suggestPayRun(52, todayIso())));

    form.controls.period_start.markAsDirty();
    form.controls.period_start.setValue('2026-01-01', { emitEvent: false });
    form.controls.pay_frequency.setValue('fortnightly');
    expect(form.controls.period_start.value).toBe('2026-01-01');

    fixture.componentInstance.applySuggestion(true);
    expect(form.getRawValue()).toEqual(jasmine.objectContaining(suggestPayRun(26, todayIso())));
  });

  it('flags a period end before the start and a payment date outside the tax year', () => {
    const fixture = create();
    const { form } = fixture.componentInstance;
    form.patchValue({ tax_year: 2026, period_start: '2026-06-10', period_end: '2026-06-01', payment_date: '2027-04-06' });
    form.markAllAsTouched();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text).toContain('Period end cannot be before the period start.');
    expect(text).toContain('Payment date must fall within tax year 2026–27');
    expect(form.valid).toBeFalse();
  });

  function addAdjustment(fixture: ReturnType<typeof create>, code: string, amount: string) {
    const component = fixture.componentInstance;
    component.addAdjustment();
    component.adjustments.at(-1).patchValue({
      employee_id: 'e1',
      item_type: 'earning',
      code,
      description: 'Bonus',
      amount,
    });
  }

  it('warns, without blocking, about duplicate adjustments', () => {
    const fixture = create();
    addAdjustment(fixture, 'BONUS', '100');
    addAdjustment(fixture, 'bonus', '50');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.duplicates().get(1)).toBe(0);
    expect(el.textContent).toContain('Same employee, type and code as adjustment 1.');
    expect(el.querySelector('#pr-adj-1-code')?.getAttribute('aria-describedby')).toContain('pr-adj-1-duplicate');

    fixture.componentInstance.reviewRun();
    fixture.componentInstance.confirmRun();
    expect(createPayRun).toHaveBeenCalled();
  });

  it('rejects an amount with more than two decimals and sends exact pence otherwise', () => {
    const fixture = create();
    addAdjustment(fixture, 'BONUS', '10.505');
    fixture.componentInstance.adjustments.at(0).controls.amount.markAsTouched();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('at most 2 decimal places');
    fixture.componentInstance.reviewRun();
    expect(fixture.componentInstance.review()).toBeNull();
    expect(createPayRun).not.toHaveBeenCalled();

    fixture.componentInstance.adjustments.at(0).controls.amount.setValue('10.5');
    fixture.componentInstance.reviewRun();
    fixture.componentInstance.confirmRun();
    expect(createPayRun.calls.mostRecent().args[0].adjustments[0].amount).toBe('10.50');
  });

  describe('review and safe retry', () => {
    function ready() {
      const fixture = create();
      addAdjustment(fixture, 'bonus', '100.5');
      fixture.componentInstance.form.patchValue({ employee_id: 'e1' });
      return fixture;
    }

    const keyOf = (call: number) => createPayRun.calls.argsFor(call)[1] as string;

    it('shows a review of the period, scope and adjustments without sending anything', () => {
      const fixture = ready();
      fixture.componentInstance.reviewRun();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const text = el.textContent!;
      expect(createPayRun).not.toHaveBeenCalled();
      expect(text).toContain('Review before calculating');
      expect(text).toContain('Ada Lovelace');
      expect(text).toContain('BONUS');
      expect(text).toContain('£100.50');
      expect(text).toContain('Confirm and calculate');
      expect(el.querySelector('fieldset')?.disabled).toBeTrue();
    });

    it('does not open the review while the form is invalid', () => {
      const fixture = create();
      fixture.componentInstance.form.controls.period_end.setValue('');
      fixture.componentInstance.reviewRun();
      expect(fixture.componentInstance.review()).toBeNull();
    });

    it('returns to editing without sending, and a changed request gets a fresh key', () => {
      const fixture = ready();
      createPayRun.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();

      fixture.componentInstance.editRun();
      expect(fixture.componentInstance.review()).toBeNull();
      fixture.componentInstance.adjustments.at(0).controls.amount.setValue('200');
      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();

      expect(createPayRun).toHaveBeenCalledTimes(2);
      expect(keyOf(0)).not.toBe(keyOf(1));
    });

    it('ignores a second confirm while the first is still in flight', () => {
      const fixture = ready();
      const pending = new Subject<unknown>();
      createPayRun.and.returnValue(pending);
      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();
      fixture.componentInstance.confirmRun();
      fixture.componentInstance.reviewRun();
      fixture.detectChanges();

      expect(createPayRun).toHaveBeenCalledTimes(1);
      const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
      expect(buttons.find((b) => b.textContent?.includes('Calculating'))?.disabled).toBeTrue();
    });

    it('reuses the key when the unchanged request is retried after a failure', () => {
      const fixture = ready();
      createPayRun.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();
      fixture.detectChanges();
      expect(fixture.componentInstance.review()).not.toBeNull();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Retry calculation');

      fixture.componentInstance.confirmRun();
      expect(createPayRun).toHaveBeenCalledTimes(2);
      expect(keyOf(0)).toBe(keyOf(1));
      expect(createPayRun.calls.argsFor(0)[0]).toEqual(createPayRun.calls.argsFor(1)[0]);
    });

    it('closes the review on success and uses a new key for the next run', () => {
      const fixture = ready();
      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();
      expect(fixture.componentInstance.review()).toBeNull();
      expect(fixture.componentInstance.successMessage()).toBe('Pay run calculated.');

      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();
      expect(keyOf(0)).not.toBe(keyOf(1));
    });

    it('explains a "still in progress" conflict as safe to retry', () => {
      const fixture = ready();
      createPayRun.and.returnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 409,
              error: { detail: 'Idempotent request is still in progress; retry shortly' },
            }),
        ),
      );
      fixture.componentInstance.reviewRun();
      fixture.componentInstance.confirmRun();
      expect(fixture.componentInstance.error()).toContain('will not create a second run');
    });
  });
});
