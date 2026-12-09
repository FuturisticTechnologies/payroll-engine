import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { PayRunLine } from '../../core/services/api.service';
import { CatalogLabelPipe, UkCurrencyPipe } from '../../shared/pipes';
import { figureViews, lineIssues, originLabel } from './line-evidence';

/** The evidence behind one employee's pay: how each figure is made up and where each item came from. */
@Component({
  selector: 'pf-line-evidence',
  standalone: true,
  imports: [CatalogLabelPipe, UkCurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (issues().length > 0) {
      <div class="pf-warning" role="alert">
        <strong>This line does not reconcile.</strong>
        <ul>
          @for (issue of issues(); track issue) {
            <li>{{ issue }}</li>
          }
        </ul>
        <span>Do not rely on these figures until this is resolved.</span>
      </div>
    }

    <p class="pf-gross">
      Gross pay <strong>{{ line().gross_pay | ukCurrency: line().currency }}</strong>
    </p>

    <h4>How each figure is made up</h4>
    <ul class="pf-figures">
      @for (view of figures(); track view.figure) {
        <li [class.pf-figure--bad]="view.untraced || view.mismatch || view.missingCodes.length > 0">
          <div class="pf-figure__head">
            <span>{{ view.label }}</span>
            <strong>{{ view.amount | ukCurrency: line().currency }}</strong>
          </div>
          @if (view.untraced) {
            <span class="pf-flag">No evidence: no line items back this figure.</span>
          } @else {
            <span class="pf-made">
              Made up of
              @for (item of view.items; track item.id; let last = $last) {
                <code>{{ item.code }}</code>
                {{ item.item_type === 'deduction' ? '−' : '' }}{{ item.amount | ukCurrency: line().currency
                }}{{ last ? '' : ',' }}
              }
              @if (view.mismatch) {
                <span class="pf-flag">These do not add up to this figure.</span>
              }
            </span>
          }
        </li>
      }
    </ul>

    <h4>Where each item came from</h4>
    <div class="pf-table-wrap">
      <table>
        <caption class="pf-sr-only">Line items for {{ line().employee_name }}</caption>
        <thead>
          <tr>
            <th scope="col">Code</th>
            <th scope="col">Description</th>
            <th scope="col">Type</th>
            <th scope="col" class="pf-num">Amount</th>
            <th scope="col">Taxable</th>
            <th scope="col">Pensionable</th>
            <th scope="col">Origin</th>
          </tr>
        </thead>
        <tbody>
          @for (item of line().items; track item.id) {
            <tr>
              <td><code>{{ item.code }}</code></td>
              <td>{{ item.description }}</td>
              <td>{{ item.item_type | catalogLabel }}</td>
              <td class="pf-num">{{ item.amount | ukCurrency: line().currency }}</td>
              <td>{{ item.taxable ? 'Yes' : 'No' }}</td>
              <td>{{ item.pensionable ? 'Yes' : 'No' }}</td>
              <td>{{ originText(item.origin) }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        padding: 4px 0 8px;
      }

      h4 {
        margin: 16px 0 8px;
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--pf-color-ink-muted);
      }

      .pf-gross {
        margin: 0;
        font-size: 14px;
        strong {
          margin-left: 6px;
          font-size: 18px;
        }
      }

      .pf-warning {
        display: grid;
        gap: 6px;
        margin-bottom: 12px;
        padding: 10px 12px;
        border-left: 4px solid #b91c1c;
        background: #fef2f2;
        color: #7f1d1d;
        font-size: 13px;

        ul {
          margin: 0;
          padding-left: 18px;
        }
      }

      .pf-figures {
        display: grid;
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .pf-figures li {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 8px 12px;
        font-size: 13px;
      }

      .pf-figure--bad {
        border-color: #b91c1c !important;
        background: #fef2f2;
      }

      .pf-figure__head {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }

      .pf-made {
        color: var(--pf-color-ink-muted);
        font-size: 12px;
      }

      .pf-flag {
        color: #b91c1c;
        font-weight: 600;
        font-size: 12px;
      }

      .pf-table-wrap {
        overflow-x: auto;
      }

      table {
        width: 100%;
        min-width: 620px;
        border-collapse: collapse;
        font-size: 12px;
      }

      th,
      td {
        padding: 7px 10px;
        text-align: left;
        border-bottom: 1px solid var(--pf-color-border);
      }

      th {
        color: var(--pf-color-ink-muted);
        font-weight: 600;
      }

      .pf-num {
        text-align: right;
      }
    `,
  ],
})
export class LineEvidenceComponent {
  readonly line = input.required<PayRunLine>();

  protected readonly figures = computed(() => figureViews(this.line()));
  protected readonly issues = computed(() => lineIssues(this.line()));
  protected readonly originText = originLabel;
}
