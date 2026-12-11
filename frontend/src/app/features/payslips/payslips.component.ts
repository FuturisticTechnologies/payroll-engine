import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { toErrorMessage } from '../../core/errors/api-error';
import { ApiService, PayslipSummary } from '../../core/services/api.service';
import { UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../shared/states';

type Remote<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error'; message: string };

@Component({
  selector: 'pf-payslips',
  standalone: true,
  imports: [RouterLink, UkCurrencyPipe, UkDatePipe, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <header class="pf-page__header">
        <h1>My payslips</h1>
        <p class="pf-muted">One payslip for each payment made to you, newest first.</p>
      </header>

      @switch (payslips().state) {
        @case ('loading') {
          <pf-loading-state message="Loading your payslips…" />
        }
        @case ('error') {
          <pf-error-state
            title="Could not load your payslips"
            [message]="errorMessage()"
            (retry)="load()"
          />
        }
        @default {
          @if (rows().length === 0) {
            <pf-empty-state title="No payslips yet">
              Payslips appear here after a payment has been made to you.
            </pf-empty-state>
          } @else {
            <div class="pf-table-wrap">
              <table class="pf-table">
                <caption class="pf-sr-only">Your payslips, newest payment first</caption>
                <thead>
                  <tr>
                    <th scope="col">Pay date</th>
                    <th scope="col">Period</th>
                    <th scope="col" class="pf-num">Gross pay</th>
                    <th scope="col" class="pf-num">Net pay</th>
                    <th scope="col"><span class="pf-sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (slip of rows(); track slip.id) {
                    <tr>
                      <td>{{ slip.payment_date | ukDate }}</td>
                      <td>
                        {{ slip.period_label }}
                        <span class="pf-muted">
                          {{ slip.period_start | ukDate }} – {{ slip.period_end | ukDate }}
                        </span>
                      </td>
                      <td class="pf-num">{{ slip.gross_pay | ukCurrency: slip.currency }}</td>
                      <td class="pf-num">{{ slip.net_pay | ukCurrency: slip.currency }}</td>
                      <td>
                        <a [routerLink]="['/payslips', slip.id]">View payslip</a>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      }
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 960px;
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

      .pf-table-wrap {
        margin-top: 24px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        box-shadow: var(--pf-shadow);
        overflow-x: auto;
      }

      .pf-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 14px;
      }

      th,
      td {
        text-align: left;
        padding: 12px 16px;
        border-bottom: 1px solid var(--pf-color-border);
        vertical-align: top;
      }

      th {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--pf-color-ink-muted);
      }

      tbody tr:last-child td {
        border-bottom: 0;
      }

      .pf-num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class PayslipsComponent implements OnInit {
  private readonly api = inject(ApiService);

  readonly payslips = signal<Remote<PayslipSummary[]>>({ state: 'loading' });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.payslips.set({ state: 'loading' });
    this.api.listMyPayslips().subscribe({
      next: (data) => this.payslips.set({ state: 'ready', data: [...data].sort(newestFirst) }),
      error: (err: unknown) =>
        this.payslips.set({ state: 'error', message: toErrorMessage(err, 'Could not load payslips') }),
    });
  }

  rows(): PayslipSummary[] {
    const value = this.payslips();
    return value.state === 'ready' ? value.data : [];
  }

  errorMessage(): string {
    const value = this.payslips();
    return value.state === 'error' ? value.message : '';
  }
}

function newestFirst(a: PayslipSummary, b: PayslipSummary): number {
  return b.payment_date.localeCompare(a.payment_date) || b.id.localeCompare(a.id);
}
