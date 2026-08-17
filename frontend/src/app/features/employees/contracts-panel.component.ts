import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';

import { toErrorMessage } from '../../core/errors/api-error';
import {
  ApiService,
  CatalogItem,
  EmploymentContract,
  PayFrequency,
} from '../../core/services/api.service';
import { CatalogLabelPipe, UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../shared/states';
import { ContractFormComponent } from './contract-form.component';
import { ContractStatus, contractStatus, todayIso } from './contract-rules';

const STATUS_LABEL: Record<ContractStatus, string> = {
  current: 'Current',
  upcoming: 'Starts later',
  ended: 'Ended',
};

@Component({
  selector: 'pf-contracts-panel',
  standalone: true,
  imports: [
    CatalogLabelPipe,
    UkCurrencyPipe,
    UkDatePipe,
    LoadingStateComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    ContractFormComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-panel" aria-labelledby="contracts-heading">
      <div class="pf-head">
        <h2 id="contracts-heading">Employment contracts</h2>
        @if (!adding() && contracts() !== null) {
          <button type="button" [disabled]="!optionsReady()" (click)="adding.set(true)">Add contract</button>
        }
      </div>
      <p class="pf-muted">Pay runs calculate pay from an employee's primary contract.</p>

      @if (!optionsReady() && contracts() !== null) {
        <p class="pf-muted">Contract options could not be loaded, so contracts cannot be added right now.</p>
      }

      <p class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</p>

      @if (adding()) {
        <pf-contract-form
          [employeeId]="employeeId()"
          [contractTypes]="contractTypes()"
          [payFrequencies]="payFrequencies()"
          [existing]="contracts() ?? []"
          (created)="onCreated()"
          (cancelled)="adding.set(false)"
        />
      }

      @if (loading()) {
        <pf-loading-state message="Loading contracts…" />
      } @else if (error()) {
        <pf-error-state title="Could not load contracts" [message]="error()!" (retry)="load()" />
      } @else if (rows(); as list) {
        @if (list.length === 0) {
          <pf-empty-state title="No contracts yet">
            This employee has no employment contract, so they cannot be included in a pay run. Add one to get started.
          </pf-empty-state>
        } @else {
          <div class="pf-table-wrap">
            <table>
              <caption class="pf-sr-only">Employment contract history, most recent first</caption>
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col">Type</th>
                  <th scope="col">Pay frequency</th>
                  <th scope="col" class="pf-num">Annual salary</th>
                  <th scope="col" class="pf-num">Weekly hours</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                @for (row of list; track row.contract.id) {
                  <tr>
                    <td>
                      {{ row.contract.effective_from | ukDate }} –
                      {{ row.contract.effective_to ? (row.contract.effective_to | ukDate) : 'open-ended' }}
                    </td>
                    <td>
                      {{ row.contract.contract_type | catalogLabel: contractTypes() }}
                      @if (row.contract.is_primary) {
                        <span class="pf-badge">Primary</span>
                      }
                    </td>
                    <td>{{ row.contract.pay_frequency | catalogLabel: payFrequencies() }}</td>
                    <td class="pf-num">{{ row.contract.annual_salary | ukCurrency: row.contract.currency }}</td>
                    <td class="pf-num">{{ row.contract.weekly_hours ?? '—' }}</td>
                    <td>
                      <span class="pf-status" [class]="'pf-status pf-status--' + row.status">{{ row.label }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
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

      .pf-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      h2 {
        margin: 0;
        font-size: 15px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 6px 0 0;
        font-size: 13px;
      }

      .pf-head button {
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 8px 12px;
        font-weight: 600;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
          cursor: default;
        }
      }

      .pf-table-wrap {
        margin-top: 14px;
        overflow-x: auto;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
      }

      th,
      td {
        text-align: left;
        padding: 9px 10px;
        border-bottom: 1px solid var(--pf-color-border);
        white-space: nowrap;
      }

      th {
        color: var(--pf-color-ink-muted);
        font-weight: 600;
      }

      .pf-num {
        text-align: right;
      }

      .pf-badge {
        margin-left: 6px;
        padding: 1px 7px;
        border-radius: 999px;
        background: var(--pf-color-border);
        font-size: 11px;
        font-weight: 600;
      }

      .pf-status--current {
        font-weight: 600;
        color: var(--pf-color-primary);
      }

      .pf-status--ended {
        color: var(--pf-color-ink-muted);
      }
    `,
  ],
})
export class ContractsPanelComponent implements OnInit {
  private readonly api = inject(ApiService);

  readonly employeeId = input.required<string>();
  /** Catalogue options; an empty list means they could not be loaded. */
  readonly contractTypes = input<CatalogItem[]>([]);
  readonly payFrequencies = input<PayFrequency[]>([]);

  readonly contracts = signal<EmploymentContract[] | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly adding = signal(false);
  readonly announcement = signal('');

  readonly optionsReady = computed(
    () => this.contractTypes().length > 0 && this.payFrequencies().length > 0,
  );

  readonly rows = computed(() => {
    const list = this.contracts();
    if (list === null) {
      return null;
    }
    const today = todayIso();
    return list.map((contract) => {
      const status = contractStatus(contract, today);
      return { contract, status, label: STATUS_LABEL[status] };
    });
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listContracts(this.employeeId()).subscribe({
      next: (contracts) => {
        this.contracts.set(contracts);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.contracts.set(null);
        this.error.set(toErrorMessage(err, 'Could not load contracts'));
        this.loading.set(false);
      },
    });
  }

  onCreated(): void {
    this.adding.set(false);
    this.announcement.set('Contract added.');
    this.load();
  }
}
