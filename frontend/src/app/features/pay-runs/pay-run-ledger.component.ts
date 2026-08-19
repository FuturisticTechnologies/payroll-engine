import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { PayrollLedgerEntry } from '../../core/services/api.service';
import { HashValueComponent } from '../../shared/hash/hash-value.component';
import { UkDatePipe } from '../../shared/pipes';

@Component({
  selector: 'pf-pay-run-ledger',
  standalone: true,
  imports: [UkDatePipe, HashValueComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-panel" aria-labelledby="run-ledger-heading">
      <h2 id="run-ledger-heading">Ledger evidence</h2>
      <p class="pf-muted">
        Each entry is chained to the one before it. Hashes are shown in full so they can be checked or copied.
      </p>
      @if (entries().length === 0) {
        <p class="pf-muted">This run has no ledger entries.</p>
      } @else {
        <ol class="pf-entries">
          @for (entry of entries(); track entry.id) {
            <li>
              <h3>Entry {{ entry.sequence_number }} · {{ entry.entry_type }}</h3>
              <dl>
                <dt>Payload hash</dt>
                <dd><pf-hash-value [value]="entry.payload_hash" label="payload hash of entry {{ entry.sequence_number }}" /></dd>
                <dt>Previous hash</dt>
                <dd>
                  <pf-hash-value [value]="entry.previous_hash" label="previous hash of entry {{ entry.sequence_number }}" />
                </dd>
                <dt>Entry hash</dt>
                <dd><pf-hash-value [value]="entry.entry_hash" label="entry hash of entry {{ entry.sequence_number }}" /></dd>
                <dt>Created</dt>
                <dd>{{ entry.created_at | ukDate: 'datetime' }}</dd>
              </dl>
            </li>
          }
        </ol>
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
        margin: 0 0 8px;
        font-size: 15px;
      }

      h3 {
        margin: 0 0 8px;
        font-size: 13px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0 0 12px;
        font-size: 13px;
      }

      .pf-entries {
        display: grid;
        gap: 12px;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      li {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 12px 14px;
      }

      dl {
        display: grid;
        grid-template-columns: minmax(100px, 130px) 1fr;
        gap: 6px 12px;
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
export class PayRunLedgerComponent {
  readonly entries = input.required<PayrollLedgerEntry[]>();
}
