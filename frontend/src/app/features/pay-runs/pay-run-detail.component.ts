import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { toErrorMessage } from '../../core/errors/api-error';
import { ApiService, CatalogItem, PayRun } from '../../core/services/api.service';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';
import { PayRunLedgerComponent } from './pay-run-ledger.component';
import { PayRunLinesComponent } from './pay-run-lines.component';
import { PayRunSummaryComponent } from './pay-run-summary.component';

/** A single pay run, reachable at `/pay-runs/:id` so it can be linked and bookmarked. */
@Component({
  selector: 'pf-pay-run-detail',
  standalone: true,
  imports: [
    RouterLink,
    LoadingStateComponent,
    ErrorStateComponent,
    PayRunSummaryComponent,
    PayRunLinesComponent,
    PayRunLedgerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <a class="pf-back" routerLink="/pay-runs">← All pay runs</a>

      @if (loading()) {
        <pf-loading-state message="Loading pay run…" />
      } @else if (error()) {
        <pf-error-state title="Could not load this pay run" [message]="error()!" (retry)="load()" />
      } @else if (run(); as r) {
        <header>
          <h1>Pay run: period {{ r.pay_period.period_number }}, {{ r.pay_period.tax_year }}</h1>
          <a [routerLink]="['/pay-runs', r.id, 'reconciliation']">Reconciliation report</a>
        </header>
        <pf-pay-run-summary [run]="r" [frequencies]="frequencies()" [statuses]="statuses()" />
        <pf-pay-run-lines [lines]="r.lines" />
        <pf-pay-run-ledger [entries]="r.ledger_entries" />
      }
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 1100px;
      }

      .pf-back {
        display: inline-block;
        margin-bottom: 16px;
        font-size: 13px;
      }

      h1 {
        margin: 0;
      }
    `,
  ],
})
export class PayRunDetailComponent implements OnInit {
  private readonly api = inject(ApiService);

  /** Route parameter `:id` (bound by the router). */
  readonly id = input.required<string>();

  readonly run = signal<PayRun | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly frequencies = signal<CatalogItem[]>([]);
  readonly statuses = signal<CatalogItem[]>([]);

  ngOnInit(): void {
    this.load();
    // Labels only; the page still reads fine without the catalogue.
    this.api.framework().subscribe({
      next: (framework) => {
        this.frequencies.set(framework.pay_frequencies);
        this.statuses.set(framework.pay_run_statuses);
      },
      error: () => undefined,
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getPayRun(this.id()).subscribe({
      next: (run) => {
        this.run.set(run);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.run.set(null);
        this.error.set(toErrorMessage(err, 'Could not load this pay run'));
        this.loading.set(false);
      },
    });
  }
}
