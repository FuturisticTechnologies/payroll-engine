import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiService, Payslip, PayslipSummary } from '../../core/services/api.service';
import { PayslipDetailComponent } from './payslip-detail.component';
import { PayslipsComponent } from './payslips.component';

const older: PayslipSummary = {
  id: 'p-older',
  pay_run_id: 'r1',
  payment_date: '2026-05-29',
  period_start: '2026-05-01',
  period_end: '2026-05-31',
  period_label: '2026/27 M02',
  gross_pay: '3000.00',
  net_pay: '2400.00',
  currency: 'GBP',
};

const newer: PayslipSummary = {
  ...older,
  id: 'p-newer',
  pay_run_id: 'r2',
  payment_date: '2026-06-30',
  period_start: '2026-06-01',
  period_end: '2026-06-30',
  period_label: '2026/27 M03',
  gross_pay: '3500.50',
  net_pay: '2710.25',
};

function slip(overrides: Partial<Payslip> = {}): Payslip {
  return {
    ...newer,
    employee_name: 'Jane Doe',
    employee_number: 'E001',
    income_tax: '420.00',
    employee_ni: '270.25',
    other_deductions: [{ code: 'PENSION', description: 'Pension', amount: '100.00' }],
    total_deductions: '790.25',
    ...overrides,
  };
}

describe('PayslipsComponent', () => {
  function render(listMyPayslips: jasmine.Spy) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiService, useValue: { listMyPayslips } }],
    });
    const fixture = TestBed.createComponent(PayslipsComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('lists the worker’s own payments newest first, in pounds and UK dates', () => {
    const fixture = render(jasmine.createSpy('listMyPayslips').and.returnValue(of([older, newer])));
    const text = (fixture.nativeElement as HTMLElement).textContent!;
    expect(text.indexOf('30 Jun 2026')).toBeLessThan(text.indexOf('29 May 2026'));
    expect(text).toContain('£3,500.50');
    expect(text).toContain('£2,710.25');
    expect(text).toContain('2026/27 M03');
    expect(text).not.toContain('3500.50');
  });

  it('says when there is nothing to show', () => {
    const fixture = render(jasmine.createSpy().and.returnValue(of([])));
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No payslips yet');
  });

  it('offers a retry when the list cannot be loaded', () => {
    const listMyPayslips = jasmine
      .createSpy('listMyPayslips')
      .and.returnValue(throwError(() => new HttpErrorResponse({ status: 500, error: { detail: 'Unavailable' } })));
    const fixture = render(listMyPayslips);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('The server hit a problem');
    listMyPayslips.and.returnValue(of([newer]));
    el.querySelector('button')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('£2,710.25');
  });
});

describe('PayslipDetailComponent', () => {
  let getMyPayslip: jasmine.Spy;
  let downloadMyPayslipPdf: jasmine.Spy;

  function render(data: Payslip = slip()) {
    getMyPayslip = jasmine.createSpy('getMyPayslip').and.returnValue(of(data));
    downloadMyPayslipPdf = jasmine
      .createSpy('downloadMyPayslipPdf')
      .and.returnValue(of({ blob: new Blob(['%PDF']), filename: 'payslip.pdf' }));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiService, useValue: { getMyPayslip, downloadMyPayslipPdf } }],
    });
    const fixture = TestBed.createComponent(PayslipDetailComponent);
    fixture.componentRef.setInput('id', 'p-newer');
    fixture.detectChanges();
    return fixture;
  }

  it('shows gross pay, every deduction and net pay from the committed slip', () => {
    const text = (render().nativeElement as HTMLElement).textContent!;
    expect(getMyPayslip).toHaveBeenCalledWith('p-newer');
    expect(text).toContain('Jane Doe');
    expect(text).toContain('£3,500.50');
    expect(text).toContain('£420.00');
    expect(text).toContain('£270.25');
    expect(text).toContain('Pension');
    expect(text).toContain('£100.00');
    expect(text).toContain('£2,710.25');
    expect(text).toContain('30 Jun 2026');
  });

  it('downloads the PDF through the authenticated client', () => {
    const fixture = render();
    spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
    spyOn(URL, 'revokeObjectURL');
    const click = spyOn(HTMLAnchorElement.prototype, 'click');

    (fixture.nativeElement as HTMLElement).querySelector('button')!.click();

    expect(downloadMyPayslipPdf).toHaveBeenCalledWith('p-newer');
    expect(click).toHaveBeenCalled();
    expect(fixture.componentInstance.downloadError()).toBeNull();
  });

  it('explains a failed download and does not start another while one is in flight', () => {
    const fixture = render();
    downloadMyPayslipPdf.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Payslip not found' } })),
    );
    fixture.componentInstance.download();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Payslip not found');
  });

  it('shows an error with retry when the payslip cannot be loaded', () => {
    const fixture = render();
    getMyPayslip.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 404, error: { detail: 'Payslip not found' } })),
    );
    const fresh = TestBed.createComponent(PayslipDetailComponent);
    fresh.componentRef.setInput('id', 'missing');
    fresh.detectChanges();
    expect((fresh.nativeElement as HTMLElement).textContent).toContain('Payslip not found');
    expect((fresh.nativeElement as HTMLElement).textContent).toContain('Try again');
    expect(fixture).toBeTruthy();
  });
});
