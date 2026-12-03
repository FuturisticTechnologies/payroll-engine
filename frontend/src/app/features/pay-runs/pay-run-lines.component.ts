import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import { PayRunLine } from '../../core/services/api.service';
import { UkCurrencyPipe } from '../../shared/pipes';
import { LineEvidenceComponent } from './line-evidence.component';
import { isUnreconciled } from './line-evidence';

@Component({
  selector: 'pf-pay-run-lines',
  standalone: true,
  imports: [UkCurrencyPipe, LineEvidenceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-panel" aria-labelledby="run-lines-heading">
      <h2 id="run-lines-heading">Employee results</h2>

      @if (problemCount() > 0) {
        <p class="pf-banner" role="alert">
          {{ problemCount() }} {{ problemCount() === 1 ? 'line does' : 'lines do' }} not reconcile. Expand the
          marked {{ problemCount() === 1 ? 'employee' : 'employees' }} to see why.
        </p>
      }

      @if (lines().length === 0) {
        <p class="pf-muted">No employees were included in this run.</p>
      } @else {
        <div class="pf-table-wrap">
          <table>
            <caption class="pf-sr-only">Pay for each employee in this run</caption>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col" class="pf-num">Gross</th>
                <th scope="col" class="pf-num">Deductions</th>
                <th scope="col" class="pf-num">Net</th>
                <th scope="col">Reconciliation</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              @for (line of lines(); track line.id) {
                <tr [class.pf-row--bad]="problem(line)">
                  <td>{{ line.employee_name }} <code>{{ line.employee_number }}</code></td>
                  <td class="pf-num">{{ line.gross_pay | ukCurrency: line.currency }}</td>
                  <td class="pf-num">{{ line.total_deductions | ukCurrency: line.currency }}</td>
                  <td class="pf-num">{{ line.net_pay | ukCurrency: line.currency }}</td>
                  <td>
                    @if (problem(line)) {
                      <span class="pf-status pf-status--bad">⚠ Does not reconcile</span>
                    } @else {
                      <span class="pf-status">✓ Reconciled</span>
                    }
                  </td>
                  <td>
                    <button
                      type="button"
                      [attr.aria-expanded]="isOpen(line.id)"
                      [attr.aria-controls]="'line-evidence-' + line.id"
                      (click)="toggle(line.id)"
                    >
                      {{ isOpen(line.id) ? 'Hide' : 'Show' }}
                      <span class="pf-sr-only"> evidence for {{ line.employee_name }}</span>
                    </button>
                  </td>
                </tr>
                @if (isOpen(line.id)) {
                  <tr class="pf-evidence-row">
                    <td colspan="6" [id]="'line-evidence-' + line.id">
                      <pf-line-evidence [line]="line" />
                    </td>
                  </tr>
                }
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

      .pf-banner {
        margin: 0 0 14px;
        padding: 10px 12px;
        border-left: 4px solid #b91c1c;
        background: #fef2f2;
        color: #7f1d1d;
        font-size: 13px;
      }

      .pf-table-wrap {
        overflow-x: auto;
      }

      table {
        min-width: 720px;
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

      .pf-num {
        text-align: right;
      }

      .pf-row--bad {
        background: #fef2f2;
      }

      .pf-status {
        font-size: 12px;
        color: #08745f;
      }

      .pf-status--bad {
        color: #b91c1c;
        font-weight: 700;
      }

      .pf-evidence-row td {
        background: #f8fafc;
        padding: 14px 16px;
      }

      button {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        background: #fff;
        color: var(--pf-color-primary);
        padding: 5px 10px;
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }
    `,
  ],
})
export class PayRunLinesComponent {
  readonly lines = input.required<PayRunLine[]>();

  private readonly open = signal<ReadonlySet<string>>(new Set());

  protected readonly problem = isUnreconciled;
  protected readonly problemCount = computed(() => this.lines().filter(isUnreconciled).length);

  isOpen(id: string): boolean {
    return this.open().has(id);
  }

  toggle(id: string): void {
    const next = new Set(this.open());
    if (!next.delete(id)) {
      next.add(id);
    }
    this.open.set(next);
  }
}
