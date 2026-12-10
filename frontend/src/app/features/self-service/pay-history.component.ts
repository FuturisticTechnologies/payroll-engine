import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService, PayslipSummary } from '../../core/services/api.service';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';
import { toErrorMessage } from '../../core/errors/api-error';
import { UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';
import { RouterLink } from '@angular/router';

type Remote<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error'; message: string };

@Component({
  selector: 'pf-pay-history',
  standalone: true,
  imports: [CommonModule, LoadingStateComponent, ErrorStateComponent, UkCurrencyPipe, UkDatePipe, RouterLink],
  template: `
    <section class="pf-page">
      <h1>Pay History</h1>
      @switch (history().state) {
        @case ('loading') {
          <pf-loading-state message="Loading your pay history..." />
        }
        @case ('error') {
          <pf-error-state
            title="Could not load your pay history"
            [message]="history().message"
            (retry)="load()"
          />
        }
        @case ('ready') {
          <table>
            <thead>
              <tr>
                <th>Payment Date</th>
                <th>Period</th>
                <th>Gross Pay</th>
                <th>Net Pay</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              @for (slip of history().data; track slip.id) {
                <tr>
                  <td>{{ slip.payment_date | ukDate }}</td>
                  <td>{{ slip.period_label }}</td>
                  <td>{{ slip.gross_pay | ukCurrency: slip.currency }}</td>
                  <td>{{ slip.net_pay | ukCurrency: slip.currency }}</td>
                  <td><a [routerLink]="['/payslips', slip.id]">View</a></td>
                </tr>
              }
            </tbody>
          </table>
        }
      }
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
    th, td { padding: 10px; border: 1px solid var(--pf-color-border); text-align: left; }
    th { background-color: var(--pf-color-surface-muted); }
  `]
})
export class PayHistoryComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly history = signal<Remote<PayslipSummary[]>>({ state: 'loading' });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.history.set({ state: 'loading' });
    this.api.getPayHistory().subscribe({
      next: (data) => this.history.set({ state: 'ready', data }),
      error: (err) => this.history.set({ state: 'error', message: toErrorMessage(err, 'Could not load pay history') }),
    });
  }
}
