import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { toErrorMessage } from '../../core/errors/api-error';
import {
  ApiService,
  Employee,
  PayRunSummary,
  PayrollFramework,
  PayslipSummary,
  Tenant,
} from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { CatalogLabelPipe, UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';

/** Each widget loads on its own, so one failure never hides the others. */
type Remote<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error'; message: string };

const EMPLOYEE_COUNT_LIMIT = 500;

@Component({
  selector: 'pf-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    UkCurrencyPipe,
    UkDatePipe,
    CatalogLabelPipe,
    LoadingStateComponent,
    ErrorStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <header class="pf-page__header">
        <h1>Payroll control room</h1>
        <p class="pf-muted">Live overview of your payroll.</p>
      </header>

      @if (!hasAnyWidget()) {
        <p class="pf-muted pf-empty">
          There is nothing to show here for your role yet. Use the menu to open the pages you can
          access.
        </p>
      }

      <div class="pf-grid">
        @if (auth.can('payroll:read')) {
          <article class="pf-card pf-card--accent pf-card--wide" aria-labelledby="w-latest-run">
            <h2 id="w-latest-run">Latest pay run</h2>
            @switch (latestRun().state) {
              @case ('loading') {
                <pf-loading-state message="Loading latest pay run…" />
              }
              @case ('error') {
                <pf-error-state
                  title="Could not load the latest pay run"
                  [message]="errorOf(latestRun())"
                  (retry)="loadLatestRun()"
                />
              }
              @default {
                @if (runOf(latestRun()); as run) {
                  <p class="pf-card__headline">
                    {{ run.status | catalogLabel: framework()?.pay_run_statuses }}
                    <span class="pf-muted">
                      · calculated {{ run.calculated_at | ukDate: 'datetime' }}
                    </span>
                  </p>
                  <dl class="pf-totals">
                    <div>
                      <dt>Gross</dt>
                      <dd>{{ run.gross_earnings | ukCurrency: run.currency }}</dd>
                    </div>
                    <div>
                      <dt>Deductions</dt>
                      <dd>{{ run.total_deductions | ukCurrency: run.currency }}</dd>
                    </div>
                    <div>
                      <dt>Net pay</dt>
                      <dd>{{ run.net_pay | ukCurrency: run.currency }}</dd>
                    </div>
                    <div>
                      <dt>Employees paid</dt>
                      <dd>{{ run.employee_count }}</dd>
                    </div>
                  </dl>
                } @else {
                  <p class="pf-muted">No pay runs have been calculated yet.</p>
                }
                <a class="pf-link" routerLink="/pay-runs">View pay runs</a>
              }
            }
          </article>
        }

        @if (auth.can('employees:read')) {
          <article class="pf-card" aria-labelledby="w-employees">
            <h2 id="w-employees">Employees</h2>
            @switch (employees().state) {
              @case ('loading') {
                <pf-loading-state message="Loading employees…" />
              }
              @case ('error') {
                <pf-error-state
                  title="Could not load employees"
                  [message]="errorOf(employees())"
                  (retry)="loadEmployees()"
                />
              }
              @default {
                <p class="pf-card__headline">{{ employeeCount() }}</p>
                <p class="pf-muted">{{ employeeCountNote() }}</p>
                <a class="pf-link" routerLink="/employees">View employees</a>
              }
            }
          </article>

          <article class="pf-card" aria-labelledby="w-setup">
            <h2 id="w-setup">Pay frequencies</h2>
            @switch (framework() === null ? (frameworkError() ? 'error' : 'loading') : 'ready') {
              @case ('loading') {
                <pf-loading-state message="Loading payroll setup…" />
              }
              @case ('error') {
                <pf-error-state
                  title="Could not load the payroll setup"
                  [message]="frameworkError()!"
                  (retry)="loadFramework()"
                />
              }
              @default {
                <ul class="pf-list">
                  @for (frequency of framework()!.pay_frequencies; track frequency.code) {
                    <li>{{ frequency.label }}</li>
                  }
                </ul>
                <a class="pf-link" routerLink="/framework">View payroll framework</a>
              }
            }
          </article>
        }

        @if (auth.can('payslips:read')) {
          <article class="pf-card pf-card--accent" aria-labelledby="w-payslips">
            <h2 id="w-payslips">My payslips</h2>
            @switch (payslips().state) {
              @case ('loading') {
                <pf-loading-state message="Loading your payslips…" />
              }
              @case ('error') {
                <pf-error-state
                  title="Could not load your payslips"
                  [message]="errorOf(payslips())"
                  (retry)="loadPayslips()"
                />
              }
              @default {
                @if (latestPayslip(); as slip) {
                  <p class="pf-card__headline">{{ slip.net_pay | ukCurrency: slip.currency }}</p>
                  <p class="pf-muted">
                    Net pay · {{ slip.payment_date | ukDate }} · {{ slip.period_label }}
                  </p>
                } @else {
                  <p class="pf-muted">No payslips yet. They appear here after you are paid.</p>
                }
                <div class="pf-card__actions">
                  <div class="pf-card__actions">
                  <a class="pf-link" routerLink="/payslips">View my payslips</a>
                  <span class="pf-divider"> | </span>
                  <a class="pf-link" routerLink="/self-service/pay-history">Pay history</a>
                  <span class="pf-divider"> | </span>
                  <a class="pf-link" routerLink="/self-service/personal-details">Personal details</a>
                </div>
                  <a class="pf-link" routerLink="/self-service/pay-history">Pay history</a>
                  <a class="pf-link" routerLink="/self-service/personal-details">Personal details</a>
                </div>
              }
            }
          </article>
        }

        @if (auth.can('tenants:manage')) {
          <article class="pf-card" aria-labelledby="w-tenants">
            <h2 id="w-tenants">Tenants</h2>
            @switch (tenants().state) {
              @case ('loading') {
                <pf-loading-state message="Loading tenants…" />
              }
              @case ('error') {
                <pf-error-state
                  title="Could not load tenants"
                  [message]="errorOf(tenants())"
                  (retry)="loadTenants()"
                />
              }
              @default {
                <p class="pf-card__headline">{{ tenantCount() }}</p>
                <p class="pf-muted">Employer tenants you manage.</p>
                <a class="pf-link" routerLink="/framework">View tenants</a>
              }
            }
          </article>
        }
      </div>
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 1100px;
      }

      .pf-page__header h1 {
        margin: 0 0 4px;
        font-size: 26px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-empty {
        margin-top: 24px;
      }

      .pf-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
        gap: 16px;
        margin-top: 24px;
      }

      .pf-card {
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 18px 20px;
        box-shadow: var(--pf-shadow);

        h2 {
          margin: 0 0 8px;
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--pf-color-ink-muted);
        }
      }

      .pf-card--accent {
        border-top: 3px solid var(--pf-color-accent);
      }

      .pf-card--wide {
        grid-column: 1 / -1;
      }

      .pf-card__headline {
        margin: 0 0 4px;
        font-size: 18px;
        font-weight: 600;
      }

      .pf-card__headline .pf-muted {
        font-size: 13px;
        font-weight: 400;
      }

      .pf-totals {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 10px;
        margin: 12px 0;

        div {
          border: 1px solid var(--pf-color-border);
          border-radius: var(--pf-radius);
          padding: 10px;
        }

        dt {
          color: var(--pf-color-ink-muted);
          font-size: 11px;
          text-transform: uppercase;
        }

        dd {
          margin: 4px 0 0;
          font-weight: 600;
        }
      }

      .pf-list {
        margin: 0 0 8px;
        padding-left: 18px;
      }

      .pf-link {
        display: inline-block;
        margin-top: 8px;
        font-size: 13px;
        font-weight: 600;
      }
    `,
  ],
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);

  readonly latestRun = signal<Remote<PayRunSummary | null>>({ state: 'loading' });
  readonly employees = signal<Remote<Employee[]>>({ state: 'loading' });
  readonly tenants = signal<Remote<Tenant[]>>({ state: 'loading' });
  readonly payslips = signal<Remote<PayslipSummary[]>>({ state: 'loading' });
  readonly framework = signal<PayrollFramework | null>(null);
  readonly frameworkError = signal<string | null>(null);

  ngOnInit(): void {
    if (this.auth.can('payroll:read')) {
      this.loadLatestRun();
    }
    if (this.auth.can('employees:read')) {
      this.loadEmployees();
      this.loadFramework();
    }
    if (this.auth.can('tenants:manage')) {
      this.loadTenants();
    }
    if (this.auth.can('payslips:read')) {
      this.loadPayslips();
    }
  }

  hasAnyWidget(): boolean {
    return this.auth.canAny(['payroll:read', 'employees:read', 'tenants:manage', 'payslips:read']);
  }

  loadLatestRun(): void {
    this.load(this.api.listPayRuns(1), this.latestRun, 'Could not load pay runs', (runs) => runs[0] ?? null);
  }

  loadEmployees(): void {
    this.load(this.api.listEmployees(EMPLOYEE_COUNT_LIMIT), this.employees, 'Could not load employees', (e) => e);
  }

  loadTenants(): void {
    this.load(this.api.listTenants(), this.tenants, 'Could not load tenants', (t) => t);
  }

  loadPayslips(): void {
    this.load(this.api.listMyPayslips(1), this.payslips, 'Could not load payslips', (slips) => slips);
  }

  latestPayslip(): PayslipSummary | null {
    const value = this.payslips();
    return value.state === 'ready' ? (value.data[0] ?? null) : null;
  }

  loadFramework(): void {
    this.frameworkError.set(null);
    this.api.framework().subscribe({
      next: (framework) => this.framework.set(framework),
      error: (err) =>
        this.frameworkError.set(toErrorMessage(err, 'Could not load the payroll framework')),
    });
  }

  runOf(value: Remote<PayRunSummary | null>): PayRunSummary | null {
    return value.state === 'ready' ? value.data : null;
  }

  errorOf(value: Remote<unknown>): string {
    return value.state === 'error' ? value.message : '';
  }

  employeeCount(): string {
    const value = this.employees();
    if (value.state !== 'ready') {
      return '';
    }
    return value.data.length >= EMPLOYEE_COUNT_LIMIT
      ? `${EMPLOYEE_COUNT_LIMIT}+`
      : String(value.data.length);
  }

  employeeCountNote(): string {
    const value = this.employees();
    if (value.state !== 'ready') {
      return '';
    }
    return value.data.length >= EMPLOYEE_COUNT_LIMIT
      ? `Showing the first ${EMPLOYEE_COUNT_LIMIT} employees.`
      : 'Employees on this tenant.';
  }

  tenantCount(): number {
    const value = this.tenants();
    return value.state === 'ready' ? value.data.length : 0;
  }

  private load<TSource, TData>(
    source: Observable<TSource>,
    target: { set(value: Remote<TData>): void },
    fallback: string,
    pick: (value: TSource) => TData,
  ): void {
    target.set({ state: 'loading' });
    source.subscribe({
      next: (value) => target.set({ state: 'ready', data: pick(value) }),
      error: (err) => target.set({ state: 'error', message: toErrorMessage(err, fallback) }),
    });
  }
}
