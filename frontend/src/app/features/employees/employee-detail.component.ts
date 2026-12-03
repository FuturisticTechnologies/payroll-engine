import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { toErrorMessage } from '../../core/errors/api-error';
import { ApiService, CatalogItem, Employee, PayFrequency } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ContractsPanelComponent } from './contracts-panel.component';
import {
  CatalogLabelPipe,
  NiMaskPipe,
  UkDatePipe,
  formatNiNumber,
} from '../../shared/pipes';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';

/** A revealed NI number hides itself again after this long. */
export const REVEAL_TIMEOUT_MS = 30_000;

@Component({
  selector: 'pf-employee-detail',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    ContractsPanelComponent,
    CatalogLabelPipe,
    NiMaskPipe,
    UkDatePipe,
    LoadingStateComponent,
    ErrorStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <a class="pf-back" routerLink="/employees">← All employees</a>

      @if (loading()) {
        <pf-loading-state message="Loading employee…" />
      } @else if (error()) {
        <pf-error-state title="Could not load this employee" [message]="error()!" (retry)="load()" />
      } @else if (employee(); as e) {
        <header class="pf-page__header">
          <h1>{{ e.first_name }} {{ e.last_name }}</h1>
          <p class="pf-muted">
            {{ e.job_title ?? 'No job title' }} · <code>{{ e.employee_number }}</code>
          </p>
        </header>

        <div class="pf-panel">
          <h2>Personal details</h2>
          <dl>
            <dt>Email</dt>
            <dd>{{ e.email }}</dd>

            <dt id="ni-label">National Insurance number</dt>
            <dd class="pf-ni" aria-labelledby="ni-label">
              <code>{{ revealed() ? formattedNi() : (e.national_insurance_number | niMask) }}</code>
              <button
                type="button"
                class="pf-secondary"
                [attr.aria-pressed]="revealed()"
                (click)="toggleReveal()"
              >
                {{ revealed() ? 'Hide' : 'Show' }}
                <span class="pf-sr-only"> National Insurance number</span>
              </button>
            </dd>
          </dl>
          <p class="pf-sr-only" role="status" aria-live="polite">{{ revealAnnouncement() }}</p>
          @if (revealed()) {
            <p class="pf-muted pf-hint">Hides itself again after 30 seconds.</p>
          }
        </div>

        <div class="pf-panel">
          <h2>Employment</h2>
          <dl>
            <dt>Status</dt>
            <dd>{{ e.employment_status | catalogLabel }}</dd>
            <dt>Start date</dt>
            <dd>{{ e.employment_start_date | ukDate }}</dd>
            <dt>Tax code</dt>
            <dd><code>{{ e.tax_code }}</code></dd>
            <dt>NI category</dt>
            <dd>{{ e.ni_category | catalogLabel: niCategories() }}</dd>
            <dt>Record created</dt>
            <dd>{{ e.created_at | ukDate: 'datetime' }}</dd>
            <dt>Last updated</dt>
            <dd>{{ e.updated_at | ukDate: 'datetime' }}</dd>
          </dl>
        </div>

        @if (auth.can('contracts:manage')) {
          <pf-contracts-panel
            [employeeId]="e.id"
            [contractTypes]="contractTypes()"
            [payFrequencies]="payFrequencies()"
          />
        }
      }
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 760px;
      }

      .pf-back {
        display: inline-block;
        margin-bottom: 16px;
        font-size: 13px;
      }

      h1 {
        margin: 0 0 4px;
      }

      h2 {
        margin: 0 0 14px;
        font-size: 15px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-hint {
        margin-top: 10px;
        font-size: 12px;
      }

      .pf-panel {
        margin-top: 22px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 18px 20px;
        box-shadow: var(--pf-shadow);
      }

      dl {
        display: grid;
        grid-template-columns: minmax(140px, 220px) 1fr;
        gap: 10px 16px;
        margin: 0;
        font-size: 14px;
      }

      dt {
        color: var(--pf-color-ink-muted);
      }

      dd {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .pf-ni {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .pf-secondary {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        background: #fff;
        color: var(--pf-color-ink);
        padding: 4px 10px;
        font: inherit;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      @media (max-width: 560px) {
        dl {
          grid-template-columns: 1fr;
          gap: 2px;
        }

        dd {
          margin-bottom: 10px;
        }
      }
    `,
  ],
})
export class EmployeeDetailComponent implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  /** Route parameter `:id` (bound by the router). */
  readonly id = input.required<string>();

  readonly employee = signal<Employee | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly niCategories = signal<CatalogItem[] | undefined>(undefined);
  readonly contractTypes = signal<CatalogItem[]>([]);
  readonly payFrequencies = signal<PayFrequency[]>([]);

  readonly revealed = signal(false);
  readonly revealAnnouncement = signal('');
  readonly formattedNi = computed(() => formatNiNumber(this.employee()?.national_insurance_number ?? ''));
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private lastId: string | null = null;

  constructor() {
    // Opening a different employee (same component, new :id) reloads and re-masks.
    effect(() => {
      const id = this.id();
      untracked(() => {
        if (this.lastId !== null && id !== this.lastId) {
          this.load();
        }
        this.lastId = id;
      });
    });
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  ngOnInit(): void {
    this.load();
    // Labels only; the page still works without the catalogue.
    this.api.framework().subscribe({
      next: (framework) => {
        this.niCategories.set(framework.ni_categories);
        this.contractTypes.set(framework.contract_types);
        this.payFrequencies.set(framework.pay_frequencies);
      },
      error: () => undefined,
    });
  }

  load(): void {
    this.hide(false);
    this.loading.set(true);
    this.error.set(null);
    this.api.getEmployee(this.id()).subscribe({
      next: (employee) => {
        this.employee.set(employee);
        this.loading.set(false);
      },
      error: (err) => {
        this.employee.set(null);
        this.error.set(toErrorMessage(err, 'Could not load this employee'));
        this.loading.set(false);
      },
    });
  }

  toggleReveal(): void {
    if (this.revealed()) {
      this.hide(true);
      return;
    }
    this.revealed.set(true);
    this.revealAnnouncement.set('National Insurance number shown.');
    this.clearTimer();
    this.hideTimer = setTimeout(() => this.hide(true), REVEAL_TIMEOUT_MS);
  }

  private hide(announce: boolean): void {
    this.clearTimer();
    if (this.revealed()) {
      this.revealed.set(false);
      if (announce) {
        this.revealAnnouncement.set('National Insurance number hidden.');
      }
    }
  }

  private clearTimer(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
