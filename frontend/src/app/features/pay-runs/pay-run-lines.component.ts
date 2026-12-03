import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { PayRunLine } from '../../core/services/api.service';
import { UkCurrencyPipe } from '../../shared/pipes';

@Component({
  selector: 'pf-pay-run-lines',
  standalone: true,
  imports: [UkCurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-panel" aria-labelledby="run-lines-heading">
      <h2 id="run-lines-heading">Employee results</h2>
      @if (lines().length === 0) {
        <p class="pf-muted">No employees were included in this run.</p>
      } @else {
        <div class="pf-table-wrap">
          <table>
            <caption class="pf-sr-only">Pay for each employee in this run</caption>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Base</th>
                <th scope="col">Extra</th>
                <th scope="col">Deductions</th>
                <th scope="col">Net</th>
                <th scope="col">Line items</th>
              </tr>
            </thead>
            <tbody>
              @for (line of lines(); track line.id) {
                <tr>
                  <td>{{ line.employee_name }} <code>{{ line.employee_number }}</code></td>
                  <td>{{ line.base_salary | ukCurrency: line.currency }}</td>
                  <td>{{ line.additional_earnings | ukCurrency: line.currency }}</td>
                  <td>{{ line.total_deductions | ukCurrency: line.currency }}</td>
                  <td>{{ line.net_pay | ukCurrency: line.currency }}</td>
                  <td>
                    <div class="pf-items">
                      @for (item of line.items; track item.id) {
                        <span class="pf-item" [class.pf-item--deduction]="item.item_type === 'deduction'">
                          {{ item.code }} {{ item.amount | ukCurrency: line.currency }}
                        </span>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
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

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-table-wrap {
        overflow-x: auto;
      }

      table {
        min-width: 760px;
        width: 100%;
        border-collapse: collapse;
      }

      th,
      td {
        padding: 11px 12px;
        text-align: left;
        border-bottom: 1px solid var(--pf-color-border);
        font-size: 13px;
      }

      th {
        background: #f1f5f9;
        font-weight: 600;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--pf-color-ink-muted);
      }

      .pf-items {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        min-width: 220px;
      }

      .pf-item {
        border: 1px solid rgba(8, 116, 95, 0.25);
        border-radius: 999px;
        background: #ecfdf5;
        color: #08745f;
        padding: 3px 8px;
        font-size: 11px;
      }

      .pf-item--deduction {
        border-color: rgba(185, 28, 28, 0.22);
        background: #fef2f2;
        color: #b91c1c;
      }
    `,
  ],
})
export class PayRunLinesComponent {
  readonly lines = input.required<PayRunLine[]>();
}
