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
        <div>
          <h1>Payroll control room</h1>
          <p class="pf-muted">
            UK-compliant payroll platform with Milestone 3 payroll calculations enabled.
          </p>
        </div>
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

      .pf-error {
        color: var(--pf-color-danger);
        margin: 8px 0 0;
      }

      .pf-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
        gap: 16px;
        margin-top: 24px;
      }

      .pf-card {
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 18px 20px;
        box-shadow: var(--pf-shadow);

        h3 {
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

  readonly milestone = signal<MilestoneInfo | null>(null);
  readonly tenants = signal<Tenant[]>([]);
  readonly framework = signal<PayrollFramework | null>(null);
  readonly payRuns = signal<PayRunSummary[]>([]);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.api.milestone().subscribe({
      next: (m) => this.milestone.set(m),
      error: (err) => this.error.set(toErrorMessage(err, 'Could not load milestone information')),
    });

    this.api.listTenants().subscribe({
      next: (tenants) => this.tenants.set(tenants),
      error: (err) => this.error.set(toErrorMessage(err, 'Could not load tenants')),
    });

    this.api.framework().subscribe({
      next: (framework) => this.framework.set(framework),
      error: (err) => this.error.set(toErrorMessage(err, 'Could not load the payroll framework')),
    });

    this.api.listPayRuns().subscribe({
      next: (runs) => this.payRuns.set(runs),
      error: (err) => this.error.set(toErrorMessage(err, 'Could not load payroll runs')),
    });
  }
}
