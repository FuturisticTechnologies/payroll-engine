import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { ReconciliationReport } from '../../core/services/api.service';
import { UkCurrencyPipe } from '../../shared/pipes';
import { formatPercent, metricLabel, movementSign } from './reconciliation';

const ROWS = ['gross_pay', 'total_deductions', 'net_pay', 'employer_cost'] as const;

/** The three tables of a reconciliation report: stored vs derived totals, disagreements, and variances. */
@Component({
  selector: 'pf-reconciliation-tables',
  standalone: true,
  imports: [UkCurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-panel" aria-labelledby="rec-totals-heading">
      <h2 id="rec-totals-heading">Stored and derived totals</h2>
      <p class="pf-muted">
        Stored totals are the figures saved on the run. Derived totals are recomputed from the employee lines.
      </p>
      <div class="pf-table-wrap">
        <table>
          <caption class="pf-sr-only">Stored totals compared with totals derived from the lines</caption>
          <thead>
            <tr>
              <th scope="col">Figure</th>
              <th scope="col" class="pf-num">Stored</th>
              <th scope="col" class="pf-num">Derived</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Employees</th>
              <td class="pf-num">{{ report().stored.employee_count }}</td>
              <td class="pf-num">{{ report().derived.employee_count }}</td>
              <td>
                @if (report().stored.employee_count === report().derived.employee_count) {
                  ✓ Agree
                } @else {
                  <span class="pf-bad">⚠ Differ</span>
                }
              </td>
            </tr>
            @for (row of rows; track row) {
              <tr [class.pf-row--bad]="disagrees(row)">
                <th scope="row">{{ label(row) }}</th>
                <td class="pf-num">{{ report().stored[row] | ukCurrency: report().currency }}</td>
                <td class="pf-num">{{ report().derived[row] | ukCurrency: report().currency }}</td>
                <td>
                  @if (disagrees(row)) {
                    <span class="pf-bad">⚠ Disagree</span>
                  } @else {
                    ✓ Agree
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="pf-muted">Employer cost is not a deduction from pay; it is shown separately.</p>
    </section>

    @if (report().disagreements.length > 0) {
      <section class="pf-panel" aria-labelledby="rec-dis-heading">
        <h2 id="rec-dis-heading">Disagreements</h2>
        <div class="pf-table-wrap">
          <table>
            <caption class="pf-sr-only">Figures where the stored total differs from the sum of the lines</caption>
            <thead>
              <tr>
                <th scope="col">Figure</th>
                <th scope="col" class="pf-num">Stored</th>
                <th scope="col" class="pf-num">Derived</th>
                <th scope="col" class="pf-num">Difference</th>
              </tr>
            </thead>
            <tbody>
              @for (d of report().disagreements; track d.metric) {
                <tr class="pf-row--bad">
                  <th scope="row">{{ label(d.metric) }}</th>
                  <td class="pf-num">{{ d.stored | ukCurrency: report().currency }}</td>
                  <td class="pf-num">{{ d.derived | ukCurrency: report().currency }}</td>
                  <td class="pf-num pf-bad">{{ sign(d.difference) }}{{ d.difference | ukCurrency: report().currency }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }

    <section class="pf-panel" aria-labelledby="rec-var-heading">
      <h2 id="rec-var-heading">Movement against the previous period</h2>
      @if (!hasPrevious()) {
        <p class="pf-muted">There is no earlier period of the same frequency to compare with, so there is no movement to show.</p>
      }
      <div class="pf-table-wrap">
        <table>
          <caption class="pf-sr-only">Movement of each figure against the previous period, with threshold breaches marked</caption>
          <thead>
            <tr>
              <th scope="col">Figure</th>
              <th scope="col" class="pf-num">This period</th>
              <th scope="col" class="pf-num">Previous</th>
              <th scope="col" class="pf-num">Movement</th>
              <th scope="col" class="pf-num">Movement %</th>
              <th scope="col">Threshold</th>
            </tr>
          </thead>
          <tbody>
            @for (v of report().variances; track v.metric) {
              <tr [class.pf-row--bad]="v.breaches_threshold">
                <th scope="row">{{ label(v.metric) }}</th>
                <td class="pf-num">{{ v.current | ukCurrency: report().currency }}</td>
                <td class="pf-num">{{ v.previous | ukCurrency: report().currency }}</td>
                <td class="pf-num">{{ sign(v.movement) }}{{ v.movement | ukCurrency: report().currency }}</td>
                <td class="pf-num">{{ sign(v.movement_pct) }}{{ percent(v.movement_pct) }}</td>
                <td>
                  @if (v.breaches_threshold) {
                    <span class="pf-bad">⚠ Breach (limit {{ percent(v.threshold_pct) }})</span>
                  } @else {
                    ✓ Within {{ percent(v.threshold_pct) }}
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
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
        margin: 0 0 8px;
        font-size: 15px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0 0 12px;
        font-size: 13px;
      }

      .pf-table-wrap {
        overflow-x: auto;
      }

      table {
        width: 100%;
        min-width: 620px;
        border-collapse: collapse;
      }

      th,
      td {
        padding: 10px 12px;
        text-align: left;
        border-bottom: 1px solid var(--pf-color-border);
        font-size: 13px;
      }

      thead th {
        background: #f1f5f9;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--pf-color-ink-muted);
      }

      tbody th {
        font-weight: 600;
      }

      .pf-num {
        text-align: right;
      }

      .pf-row--bad {
        background: #fef2f2;
      }

      .pf-bad {
        color: #b91c1c;
        font-weight: 700;
      }
    `,
  ],
})
export class ReconciliationTablesComponent {
  readonly report = input.required<ReconciliationReport>();

  protected readonly rows = ROWS;
  protected readonly label = metricLabel;
  protected readonly percent = formatPercent;
  protected readonly sign = movementSign;

  protected readonly hasPrevious = computed(() => this.report().variances.some((v) => v.previous !== null));

  protected disagrees(metric: string): boolean {
    return this.report().disagreements.some((d) => d.metric === metric);
  }
}
