import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { toErrorMessage } from '../../core/errors/api-error';
import { ApiService, ReconciliationReport } from '../../core/services/api.service';
import { saveBlob } from '../../shared/download/save-blob';
import { FieldErrorComponent, fieldHasError } from '../../shared/forms';
import { UkDatePipe } from '../../shared/pipes';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';
import {
  DEFAULT_THRESHOLD,
  EXPORT_REFUSED_MESSAGE,
  exportErrorMessage,
  metricLabel,
  normaliseThreshold,
  thresholdValidator,
} from './reconciliation';
import { ReconciliationTablesComponent } from './reconciliation-tables.component';

/** Reconciliation of one pay run at `/pay-runs/:id/reconciliation`. */
@Component({
  selector: 'pf-pay-run-reconciliation',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    FieldErrorComponent,
    UkDatePipe,
    LoadingStateComponent,
    ErrorStateComponent,
    ReconciliationTablesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <a class="pf-back" [routerLink]="['/pay-runs', id()]">← Pay run details</a>

      @if (loading() && !report()) {
        <pf-loading-state message="Loading reconciliation…" />
      } @else if (error() && !report()) {
        <pf-error-state title="Could not load the reconciliation" [message]="error()!" (retry)="load()" />
      } @else if (report(); as r) {
        <header>
          <h1>Reconciliation: {{ r.pay_period }}</h1>
          <p class="pf-muted">
            Payment date {{ r.payment_date | ukDate }} · calculation version {{ r.calculation_version }}
          </p>
        </header>

        @if (r.ties_back) {
          <p class="pf-ok" role="status">✓ This run ties back: every stored total equals the sum of its lines.</p>
        } @else {
          <p class="pf-alert" role="alert">
            <strong>⚠ This run does not tie back.</strong> {{ r.disagreements.length }}
            {{ r.disagreements.length === 1 ? 'figure disagrees' : 'figures disagree' }}:
            {{ disagreeing() }}. The CSV export is unavailable until this is resolved.
          </p>
        }

        @if (r.breaches.length > 0) {
          <p class="pf-alert" role="alert">
            <strong>⚠ {{ r.breaches.length }} {{ r.breaches.length === 1 ? 'figure moved' : 'figures moved' }}
              by {{ appliedThreshold() }}% or more</strong>
            against the previous period: {{ breached() }}.
          </p>
        }

        <form class="pf-panel pf-controls" (submit)="$event.preventDefault(); apply()" novalidate>
          <div class="pf-field">
            <label for="rec-threshold">Variance threshold (%)</label>
            <input
              id="rec-threshold"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              [formControl]="threshold"
              [attr.aria-invalid]="invalid(threshold) ? 'true' : null"
              [attr.aria-describedby]="'rec-threshold-hint' + (invalid(threshold) ? ' rec-threshold-error' : '')"
            />
            <small id="rec-threshold-hint" class="pf-muted">
              Flags a figure when it moves by at least this much. The default is {{ defaultThreshold }}%.
            </small>
            <pf-field-error errorId="rec-threshold-error" label="Threshold" [control]="threshold" />
          </div>
          <div class="pf-actions">
            <button type="submit" [disabled]="loading()">{{ loading() ? 'Updating…' : 'Apply threshold' }}</button>
            <button type="button" class="pf-secondary" [disabled]="loading()" (click)="reset()">Reset to default</button>
          </div>
        </form>

        <div class="pf-panel pf-export">
          <div>
            <h2>Export</h2>
            @if (r.ties_back) {
              <p class="pf-muted" id="rec-export-note">
                Downloads this report as a CSV using the threshold of {{ appliedThreshold() }}%.
              </p>
            } @else {
              <p class="pf-bad" id="rec-export-note">{{ refused }}</p>
            }
          </div>
          <button
            type="button"
            [disabled]="downloading() || !r.ties_back"
            [attr.aria-disabled]="downloading() || !r.ties_back"
            aria-describedby="rec-export-note"
            (click)="download()"
          >
            {{ downloading() ? 'Preparing…' : 'Download CSV' }}
          </button>
        </div>

        @if (downloadError()) {
          <p class="pf-alert" role="alert">{{ downloadError() }}</p>
        }
        @if (error()) {
          <p class="pf-alert" role="alert">{{ error() }}</p>
        }
        <p class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</p>

        <pf-reconciliation-tables [report]="r" />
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
        margin: 0 0 4px;
      }

      h2 {
        margin: 0 0 6px;
        font-size: 15px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
        font-size: 13px;
      }

      .pf-ok,
      .pf-alert {
        margin: 16px 0 0;
        padding: 10px 12px;
        font-size: 13px;
      }

      .pf-ok {
        border-left: 4px solid #08745f;
        background: #ecfdf5;
        color: #065f46;
      }

      .pf-alert {
        border-left: 4px solid #b91c1c;
        background: #fef2f2;
        color: #7f1d1d;
      }

      .pf-bad {
        margin: 0;
        color: #b91c1c;
        font-size: 13px;
      }

      .pf-panel {
        margin-top: 22px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 16px 20px;
        box-shadow: var(--pf-shadow);
      }

      .pf-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: 16px;
      }

      .pf-export {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }

      .pf-field {
        display: grid;
        gap: 6px;
        max-width: 260px;
        font-size: 12px;
        color: var(--pf-color-ink-muted);
      }

      input {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 9px 10px;
        font: inherit;
        color: var(--pf-color-ink);
      }

      .pf-actions {
        display: flex;
        gap: 10px;
        align-self: flex-end;
      }

      button {
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 10px 14px;
        font-weight: 600;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      }

      .pf-secondary {
        border: 1px solid var(--pf-color-border);
        background: #fff;
        color: var(--pf-color-ink);
      }
    `,
  ],
})
export class PayRunReconciliationComponent implements OnInit {
  private readonly api = inject(ApiService);

  /** Route parameter `:id` (bound by the router). */
  readonly id = input.required<string>();

  protected readonly invalid = fieldHasError;
  protected readonly defaultThreshold = DEFAULT_THRESHOLD;
  protected readonly refused = EXPORT_REFUSED_MESSAGE;

  readonly report = signal<ReconciliationReport | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly downloadError = signal<string | null>(null);
  readonly announcement = signal('');
  /** The threshold the shown report was calculated with. */
  readonly appliedThreshold = signal(DEFAULT_THRESHOLD);

  readonly threshold = new FormControl(DEFAULT_THRESHOLD, {
    nonNullable: true,
    validators: [Validators.required, thresholdValidator],
  });

  protected readonly disagreeing = computed(() =>
    (this.report()?.disagreements ?? []).map((d) => metricLabel(d.metric)).join(', '),
  );
  protected readonly breached = computed(() => (this.report()?.breaches ?? []).map(metricLabel).join(', '));

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.fetch(this.appliedThreshold());
  }

  /** Recalculates the report with the threshold typed in, once it is valid. */
  apply(): void {
    if (this.threshold.invalid) {
      this.threshold.markAsTouched();
      this.announcement.set('Threshold not applied. ' + (this.threshold.errors?.['message'] ?? 'Enter a valid threshold.'));
      return;
    }
    const value = normaliseThreshold(this.threshold.value);
    this.threshold.setValue(value);
    this.fetch(value);
  }

  reset(): void {
    this.threshold.setValue(DEFAULT_THRESHOLD);
    this.fetch(DEFAULT_THRESHOLD);
  }

  private fetch(thresholdPct: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getReconciliation(this.id(), thresholdPct).subscribe({
      next: (report) => {
        this.report.set(report);
        this.appliedThreshold.set(thresholdPct);
        this.loading.set(false);
        this.announcement.set(
          report.breaches.length > 0
            ? `Report updated with a ${thresholdPct}% threshold. ${report.breaches.length} figures breach it.`
            : `Report updated with a ${thresholdPct}% threshold. No figures breach it.`,
        );
      },
      error: (err: unknown) => {
        this.error.set(toErrorMessage(err, 'Could not load the reconciliation'));
        this.loading.set(false);
      },
    });
  }

  download(): void {
    const report = this.report();
    if (!report || this.downloading()) {
      return;
    }
    if (!report.ties_back) {
      this.downloadError.set(EXPORT_REFUSED_MESSAGE);
      return;
    }
    this.downloading.set(true);
    this.downloadError.set(null);
    this.announcement.set('Preparing the CSV…');
    this.api.downloadReconciliationCsv(this.id(), this.appliedThreshold()).subscribe({
      next: ({ blob, filename }) => {
        saveBlob(blob, filename ?? `pay-run-${this.id()}-reconciliation.csv`);
        this.downloading.set(false);
        this.announcement.set('CSV downloaded.');
      },
      error: (err: unknown) => {
        const message = exportErrorMessage(err);
        this.downloading.set(false);
        this.downloadError.set(message);
        this.announcement.set(`CSV not downloaded. ${message}`);
      },
    });
  }
}
