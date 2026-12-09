import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { CatalogItem, PayRun } from '../../core/services/api.service';
import { HashValueComponent } from '../../shared/hash/hash-value.component';
import { CatalogLabelPipe, UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';

@Component({
  selector: 'pf-pay-run-summary',
  standalone: true,
  imports: [CatalogLabelPipe, UkCurrencyPipe, UkDatePipe, HashValueComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-panel" aria-labelledby="run-summary-heading">
      <h2 id="run-summary-heading">Summary</h2>
      <div class="pf-totals">
        <div>
          <span>Gross</span>
          <strong>{{ run().gross_earnings | ukCurrency: run().currency }}</strong>
        </div>
        <div>
          <span>Deductions</span>
          <strong>{{ run().total_deductions | ukCurrency: run().currency }}</strong>
        </div>
        <div>
          <span>Net pay</span>
          <strong>{{ run().net_pay | ukCurrency: run().currency }}</strong>
        </div>
      </div>

      <dl>
        <dt>Status</dt>
        <dd>{{ run().status | catalogLabel: statuses() }}</dd>
        <dt>Period</dt>
        <dd>
          {{ run().pay_period.pay_frequency | catalogLabel: frequencies() }} period
          {{ run().pay_period.period_number }}, tax year {{ run().pay_period.tax_year }}
        </dd>
        <dt>Dates</dt>
        <dd>{{ run().pay_period.period_start | ukDate }} to {{ run().pay_period.period_end | ukDate }}</dd>
        <dt>Payment date</dt>
        <dd>{{ run().pay_period.payment_date | ukDate }}</dd>
        <dt>Employees</dt>
        <dd>{{ run().employee_count }}</dd>
        <dt>Calculated</dt>
        <dd>{{ run().calculated_at | ukDate: 'datetime' }}</dd>
        <dt>Ledger hash</dt>
        <dd><pf-hash-value [value]="run().ledger_entry_hash" label="ledger hash" /></dd>
      </dl>
    </section>
  `,
  styles: [
    `
      .pf-panel {
        margin-top: 22px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 18px 20px;
        box-shadow: var(--pf-shadow);
      }

      h2 {
        margin: 0 0 14px;
        font-size: 15px;
      }

      .pf-totals {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 10px;
        margin-bottom: 16px;

        div {
          border: 1px solid var(--pf-color-border);
          border-radius: var(--pf-radius);
          padding: 10px;
        }

        span,
        strong {
          display: block;
        }

        span {
          color: var(--pf-color-ink-muted);
          font-size: 11px;
          text-transform: uppercase;
        }
      }

      dl {
        display: grid;
        grid-template-columns: minmax(110px, 160px) 1fr;
        gap: 8px 12px;
        margin: 0;
        font-size: 13px;
      }

      dt {
        color: var(--pf-color-ink-muted);
      }

      dd {
        margin: 0;
        min-width: 0;
      }
    `,
  ],
})
export class PayRunSummaryComponent {
  readonly run = input.required<PayRun>();
  readonly frequencies = input<CatalogItem[]>([]);
  readonly statuses = input<CatalogItem[]>([]);
}
