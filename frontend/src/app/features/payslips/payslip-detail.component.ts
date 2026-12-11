import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { toErrorMessage } from '../../core/errors/api-error';
import { ApiService, Payslip } from '../../core/services/api.service';
import { saveBlob } from '../../shared/download/save-blob';
import { UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';

@Component({
  selector: 'pf-payslip-detail',
  standalone: true,
  imports: [RouterLink, UkCurrencyPipe, UkDatePipe, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <a class="pf-back" routerLink="/payslips">Back to my payslips</a>

      @if (loading()) {
        <pf-loading-state message="Loading payslip…" />
      } @else if (error()) {
        <pf-error-state title="Could not load this payslip" [message]="error()!" (retry)="load()" />
      } @else if (payslip(); as slip) {
        <header class="pf-page__header">
          <div>
            <h1>Payslip</h1>
            <p class="pf-muted">
              {{ slip.employee_name }} · {{ slip.employee_number }}
            </p>
          </div>
          <button type="button" class="pf-download" [disabled]="downloading()" (click)="download()">
            {{ downloading() ? 'Preparing PDF…' : 'Download PDF' }}
          </button>
        </header>

        <p class="pf-sr-only" aria-live="polite">{{ announcement() }}</p>
        @if (downloadError()) {
          <p class="pf-download-error" role="alert">{{ downloadError() }}</p>
        }

        <dl class="pf-meta">
          <div>
            <dt>Pay date</dt>
            <dd>{{ slip.payment_date | ukDate }}</dd>
          </div>
          <div>
            <dt>Period</dt>
            <dd>
              {{ slip.period_label }}
              <span class="pf-muted">{{ slip.period_start | ukDate }} – {{ slip.period_end | ukDate }}</span>
            </dd>
          </div>
        </dl>

        <article class="pf-slip" aria-labelledby="slip-figures">
          <h2 id="slip-figures" class="pf-sr-only">Pay figures</h2>
          <table>
            <caption class="pf-sr-only">Gross pay, deductions and net pay</caption>
            <tbody>
              <tr>
                <th scope="row">Gross pay</th>
                <td>{{ slip.gross_pay | ukCurrency: slip.currency }}</td>
              </tr>
              <tr>
                <th scope="row">Income tax</th>
                <td>{{ slip.income_tax | ukCurrency: slip.currency }}</td>
              </tr>
              <tr>
                <th scope="row">Employee National Insurance</th>
                <td>{{ slip.employee_ni | ukCurrency: slip.currency }}</td>
              </tr>
              @for (item of slip.other_deductions; track item.code) {
                <tr>
                  <th scope="row">{{ item.description }}</th>
                  <td>{{ item.amount | ukCurrency: slip.currency }}</td>
                </tr>
              }
              <tr class="pf-total">
                <th scope="row">Net pay</th>
                <td>{{ slip.net_pay | ukCurrency: slip.currency }}</td>
              </tr>
            </tbody>
          </table>
        </article>
      }
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 720px;
      }

      .pf-back {
        display: inline-block;
        margin-bottom: 16px;
        font-size: 13px;
        font-weight: 600;
      }

      .pf-page__header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
      }

      .pf-page__header h1 {
        margin: 0 0 4px;
        font-size: 26px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
        display: block;
        font-size: 13px;
      }

      .pf-download {
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 10px 14px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }

      .pf-download:disabled {
        opacity: 0.7;
        cursor: default;
      }

      .pf-download-error {
        margin: 12px 0 0;
        color: var(--pf-color-danger);
      }

      .pf-meta {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 12px;
        margin: 20px 0;
      }

      .pf-meta div,
      .pf-slip {
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        box-shadow: var(--pf-shadow);
      }

      .pf-meta div {
        padding: 12px 14px;
      }

      .pf-meta dt {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--pf-color-ink-muted);
      }

      .pf-meta dd {
        margin: 4px 0 0;
        font-weight: 600;
      }

      .pf-slip table {
        width: 100%;
        border-collapse: collapse;
      }

      .pf-slip th,
      .pf-slip td {
        padding: 12px 16px;
        border-bottom: 1px solid var(--pf-color-border);
      }

      .pf-slip th {
        text-align: left;
        font-weight: 500;
      }

      .pf-slip td {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .pf-slip tr:last-child th,
      .pf-slip tr:last-child td {
        border-bottom: 0;
      }

      .pf-total th,
      .pf-total td {
        font-weight: 700;
        font-size: 16px;
      }
    `,
  ],
})
export class PayslipDetailComponent implements OnInit {
  private readonly api = inject(ApiService);

  readonly id = input.required<string>();

  readonly payslip = signal<Payslip | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly downloadError = signal<string | null>(null);
  readonly announcement = signal('');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getMyPayslip(this.id()).subscribe({
      next: (slip) => {
        this.payslip.set(slip);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(toErrorMessage(err, 'Could not load the payslip'));
        this.loading.set(false);
      },
    });
  }

  download(): void {
    if (this.downloading()) {
      return;
    }
    this.downloading.set(true);
    this.downloadError.set(null);
    this.announcement.set('Preparing the PDF…');
    this.api.downloadMyPayslipPdf(this.id()).subscribe({
      next: ({ blob, filename }) => {
        saveBlob(blob, filename ?? `payslip-${this.id()}.pdf`);
        this.downloading.set(false);
        this.announcement.set('Payslip PDF downloaded.');
      },
      error: (err: unknown) => {
        const message = toErrorMessage(err, 'Could not download the payslip');
        this.downloading.set(false);
        this.downloadError.set(message);
        this.announcement.set(`PDF not downloaded. ${message}`);
      },
    });
  }
}
