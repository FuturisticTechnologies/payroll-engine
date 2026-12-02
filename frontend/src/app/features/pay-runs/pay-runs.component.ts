import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import {
  ApiService,
  CatalogItem,
  Employee,
  PayFrequency,
  PayRun,
  PayRunCreate,
  PayRunSummary,
} from '../../core/services/api.service';
import { toErrorMessage } from '../../core/errors/api-error';
import { AuthService } from '../../core/services/auth.service';
import { todayIso } from '../../shared/dates/iso-date';
import {
  FieldErrorComponent,
  fieldHasError,
  focusFirstInvalid,
  moneyAmountValidator,
  normaliseMoney,
} from '../../shared/forms';
import { CatalogLabelPipe, UkCurrencyPipe, UkDatePipe } from '../../shared/pipes';
import {
  findDuplicateAdjustments,
  payRunErrorMessage,
  maxPeriodFor,
  paymentDateValidator,
  periodEndValidator,
  periodNumberValidator,
  suggestPayRun,
  taxYearBounds,
  taxYearLabel,
} from './pay-run-rules';
import { formatLongDate } from '../../shared/dates/iso-date';

type AdjustmentForm = FormGroup<{
  employee_id: FormControl<string>;
  item_type: FormControl<string>;
  code: FormControl<string>;
  description: FormControl<string>;
  amount: FormControl<string>;
  taxable: FormControl<boolean>;
  pensionable: FormControl<boolean>;
}>;

interface PayRunReview {
  payload: PayRunCreate;
  scope: string;
  adjustments: (NonNullable<PayRunCreate['adjustments']>[number] & { employee: string })[];
}

@Component({
  selector: 'pf-pay-runs',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    UkCurrencyPipe,
    UkDatePipe,
    CatalogLabelPipe,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <header class="pf-page__header">
        <div>
          <h1>Payroll runs</h1>
          <p class="pf-muted">Milestone 3 earnings, deductions and ledger-backed pay runs.</p>
        </div>
      </header>

      <div class="pf-grid">
        @if (auth.can('payroll:run')) {
        <form class="pf-panel pf-form" [formGroup]="form" (ngSubmit)="reviewRun()">
          <h2>Create pay run</h2>
          <p class="pf-muted">Fields marked <span class="pf-required" aria-hidden="true">*</span> are required.</p>
          <p class="pf-muted">
            Prefilled for the current {{ frequencyLabel() }} period.
            <button type="button" class="pf-secondary-button" [disabled]="review() !== null" (click)="applySuggestion(true)">Reset to suggested period</button>
          </p>
          <fieldset class="pf-fieldset" [disabled]="review() !== null">
          <div class="pf-form__grid">
            <div class="pf-field">
              <label for="pr-tax_year">Tax year <span class="pf-required" aria-hidden="true">*</span></label>
              <input
                id="pr-tax_year"
                type="number" formControlName="tax_year"
                aria-required="true"
                [attr.aria-invalid]="invalid(form.controls.tax_year) ? 'true' : null"
                [attr.aria-describedby]="'pr-tax_year-hint' + (invalid(form.controls.tax_year) ? ' pr-tax_year-error' : '')"
              />
              <small id="pr-tax_year-hint" class="pf-hint">{{ taxYearHint() }}</small>
              <pf-field-error errorId="pr-tax_year-error" label="Tax year" [control]="form.controls.tax_year" />
            </div>
            <div class="pf-field">
              <label for="pr-period_number">Period <span class="pf-required" aria-hidden="true">*</span></label>
              <input
                id="pr-period_number"
                type="number" formControlName="period_number"
                aria-required="true"
                [attr.aria-invalid]="invalid(form.controls.period_number) ? 'true' : null"
                [attr.aria-describedby]="'pr-period-hint' + (invalid(form.controls.period_number) ? ' pr-period_number-error' : '')"
              />
              <small id="pr-period-hint" class="pf-hint">{{ periodHint() }}</small>
              <pf-field-error errorId="pr-period_number-error" label="Period" [control]="form.controls.period_number" />
            </div>
            <div class="pf-field">
              <label for="pr-pay_frequency">Frequency <span class="pf-required" aria-hidden="true">*</span></label>
              <select
                id="pr-pay_frequency"
                formControlName="pay_frequency"
                aria-required="true"
                [attr.aria-invalid]="invalid(form.controls.pay_frequency) ? 'true' : null"
                [attr.aria-describedby]="invalid(form.controls.pay_frequency) ? 'pr-pay_frequency-error' : null"
              >
                @for (frequency of payFrequencies(); track frequency.code) {
                  <option [value]="frequency.code">{{ frequency.label }}</option>
                }
              </select>
              <pf-field-error errorId="pr-pay_frequency-error" label="Frequency" [control]="form.controls.pay_frequency" />
            </div>
            <div class="pf-field">
              <label for="pr-period_start">Period start <span class="pf-required" aria-hidden="true">*</span></label>
              <input
                id="pr-period_start"
                type="date" formControlName="period_start"
                aria-required="true"
                [attr.aria-invalid]="invalid(form.controls.period_start) ? 'true' : null"
                [attr.aria-describedby]="invalid(form.controls.period_start) ? 'pr-period_start-error' : null"
              />
              <pf-field-error errorId="pr-period_start-error" label="Period start" [control]="form.controls.period_start" />
            </div>
            <div class="pf-field">
              <label for="pr-period_end">Period end <span class="pf-required" aria-hidden="true">*</span></label>
              <input
                id="pr-period_end"
                type="date" formControlName="period_end"
                aria-required="true"
                [attr.aria-invalid]="invalid(form.controls.period_end) ? 'true' : null"
                [attr.aria-describedby]="invalid(form.controls.period_end) ? 'pr-period_end-error' : null"
              />
              <pf-field-error errorId="pr-period_end-error" label="Period end" [control]="form.controls.period_end" />
            </div>
            <div class="pf-field">
              <label for="pr-payment_date">Payment date <span class="pf-required" aria-hidden="true">*</span></label>
              <input
                id="pr-payment_date"
                type="date" formControlName="payment_date"
                aria-required="true"
                [attr.aria-invalid]="invalid(form.controls.payment_date) ? 'true' : null"
                [attr.aria-describedby]="'pr-payment-hint' + (invalid(form.controls.payment_date) ? ' pr-payment_date-error' : '')"
              />
              <small id="pr-payment-hint" class="pf-hint">Must fall in the tax year.</small>
              <pf-field-error errorId="pr-payment_date-error" label="Payment date" [control]="form.controls.payment_date" />
            </div>
            <label class="pf-form__wide">
              Employee scope
              <select formControlName="employee_id">
                <option value="">All eligible employees</option>
                @for (employee of employees(); track employee.id) {
                  <option [value]="employee.id">
                    {{ employee.first_name }} {{ employee.last_name }} - {{ employee.employee_number }}
                  </option>
                }
              </select>
            </label>
          </div>

          <div class="pf-adjustments" formArrayName="adjustments">
            <div class="pf-section-title">
              <h3>Manual adjustments</h3>
              <button type="button" class="pf-secondary-button" (click)="addAdjustment()">
                Add adjustment
              </button>
            </div>

            @if (adjustments.controls.length === 0) {
              <p class="pf-muted">No manual adjustments added.</p>
            }

            @for (adjustment of adjustments.controls; track $index) {
              <div class="pf-adjustment-row" [formGroupName]="$index">
                <div class="pf-field">
                  <label [for]="'pr-adj-' + $index + '-employee_id'">Employee <span class="pf-required" aria-hidden="true">*</span></label>
                  <select
                    [id]="'pr-adj-' + $index + '-employee_id'"
                    formControlName="employee_id"
                    aria-required="true"
                    [attr.aria-invalid]="invalid(adjustment.controls.employee_id) ? 'true' : null"
                    [attr.aria-describedby]="invalid(adjustment.controls.employee_id) ? 'pr-adj-' + $index + '-employee_id' + '-error' : null"
                  >
                    <option value="">Select employee</option>
                    @for (employee of employees(); track employee.id) {
                      <option [value]="employee.id">
                        {{ employee.first_name }} {{ employee.last_name }}
                      </option>
                    }
                  </select>
                  <pf-field-error [errorId]="'pr-adj-' + $index + '-employee_id' + '-error'" label="Employee" [control]="adjustment.controls.employee_id" />
                </div>
                <label>
                  Type
                  <select formControlName="item_type">
                    @for (itemType of adjustmentItemTypes(); track itemType.code) {
                      <option [value]="itemType.code">{{ itemType.label }}</option>
                    }
                  </select>
                </label>
                <div class="pf-field">
                  <label [for]="'pr-adj-' + $index + '-code'">Code <span class="pf-required" aria-hidden="true">*</span></label>
                  <input
                    [id]="'pr-adj-' + $index + '-code'"
                    type="text" formControlName="code" placeholder="BONUS"
                    aria-required="true"
                    [attr.aria-invalid]="invalid(adjustment.controls.code) ? 'true' : null"
                    [attr.aria-describedby]="codeDescribedBy($index, invalid(adjustment.controls.code))"
                  />
                  <pf-field-error [errorId]="'pr-adj-' + $index + '-code' + '-error'" label="Code" [control]="adjustment.controls.code" />
                  @if (duplicates().has($index)) {
                    <p class="pf-warning" [id]="'pr-adj-' + $index + '-duplicate'">
                      Same employee, type and code as adjustment {{ duplicates().get($index)! + 1 }}. Check this is not entered twice.
                    </p>
                  }
                </div>
                <div class="pf-field">
                  <label [for]="'pr-adj-' + $index + '-description'">Description <span class="pf-required" aria-hidden="true">*</span></label>
                  <input
                    [id]="'pr-adj-' + $index + '-description'"
                    type="text" formControlName="description" placeholder="Monthly bonus"
                    aria-required="true"
                    [attr.aria-invalid]="invalid(adjustment.controls.description) ? 'true' : null"
                    [attr.aria-describedby]="invalid(adjustment.controls.description) ? 'pr-adj-' + $index + '-description' + '-error' : null"
                  />
                  <pf-field-error [errorId]="'pr-adj-' + $index + '-description' + '-error'" label="Description" [control]="adjustment.controls.description" />
                </div>
                <div class="pf-field">
                  <label [for]="'pr-adj-' + $index + '-amount'">Amount <span class="pf-required" aria-hidden="true">*</span></label>
                  <input
                    [id]="'pr-adj-' + $index + '-amount'"
                    type="text" inputmode="decimal" autocomplete="off" formControlName="amount"
                    aria-required="true"
                    [attr.aria-invalid]="invalid(adjustment.controls.amount) ? 'true' : null"
                    [attr.aria-describedby]="'pr-adj-' + $index + '-amount-hint' + (invalid(adjustment.controls.amount) ? ' pr-adj-' + $index + '-amount-error' : '')"
                  />
                  <small [id]="'pr-adj-' + $index + '-amount-hint'" class="pf-hint">Pounds and pence, e.g. 250.50.</small>
                  <pf-field-error [errorId]="'pr-adj-' + $index + '-amount' + '-error'" label="Amount" [control]="adjustment.controls.amount" />
                </div>
                <div class="pf-adjustment-row__flags">
                  <label class="pf-check">
                    <input type="checkbox" formControlName="taxable" />
                    Taxable
                  </label>
                  <label class="pf-check">
                    <input type="checkbox" formControlName="pensionable" />
                    Pensionable
                  </label>
                </div>
                <button
                  type="button"
                  class="pf-secondary-button pf-secondary-button--danger"
                  (click)="removeAdjustment($index)"
                >
                  Remove
                </button>
              </div>
            }
          </div>

          </fieldset>

          @if (duplicates().size > 0) {
            <p class="pf-warning" role="status">
              {{ duplicates().size }} {{ duplicates().size === 1 ? 'adjustment repeats' : 'adjustments repeat' }}
              an earlier one. You can still calculate the run if that is intended.
            </p>
          }

          @if (error()) {
            <p class="pf-error" role="alert" id="pr-error" tabindex="-1">{{ error() }}</p>
          }

          @if (successMessage()) {
            <p class="pf-success">{{ successMessage() }}</p>
          }

          <div class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</div>

          @if (review(); as r) {
            <section class="pf-review" aria-labelledby="pr-review-heading">
              <h3 id="pr-review-heading" tabindex="-1">Review before calculating</h3>
              <dl class="pf-review__list">
                <dt>Period</dt>
                <dd>
                  {{ r.payload.pay_frequency | catalogLabel: payFrequencies() }} period {{ r.payload.period_number }},
                  tax year {{ taxYearText(r.payload.tax_year) }}
                </dd>
                <dt>Dates</dt>
                <dd>{{ r.payload.period_start | ukDate }} to {{ r.payload.period_end | ukDate }}</dd>
                <dt>Payment date</dt>
                <dd>{{ r.payload.payment_date | ukDate }}</dd>
                <dt>Employees</dt>
                <dd>{{ r.scope }}</dd>
                <dt>Adjustments</dt>
                <dd>{{ r.adjustments.length === 0 ? 'None' : r.adjustments.length }}</dd>
              </dl>

              @if (r.adjustments.length > 0) {
                <div class="pf-table-wrap">
                  <table class="pf-table">
                    <caption class="pf-sr-only">Manual adjustments to be applied</caption>
                    <thead>
                      <tr>
                        <th scope="col">Employee</th>
                        <th scope="col">Type</th>
                        <th scope="col">Code</th>
                        <th scope="col">Description</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Taxable</th>
                        <th scope="col">Pensionable</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of r.adjustments; track $index) {
                        <tr>
                          <td>{{ a.employee }}</td>
                          <td>{{ a.item_type | catalogLabel: adjustmentItemTypes() }}</td>
                          <td><code>{{ a.code }}</code></td>
                          <td>{{ a.description }}</td>
                          <td>{{ a.amount | ukCurrency }}</td>
                          <td>{{ a.taxable ? 'Yes' : 'No' }}</td>
                          <td>{{ a.pensionable ? 'Yes' : 'No' }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }

              @if (retryable()) {
                <p class="pf-muted">
                  Retrying sends the same request, so a run that already went through is not calculated twice.
                </p>
              }

              <div class="pf-actions">
                <button type="button" [disabled]="saving()" [attr.aria-busy]="saving()" (click)="confirmRun()">
                  {{ saving() ? 'Calculating…' : retryable() ? 'Retry calculation' : 'Confirm and calculate' }}
                </button>
                <button type="button" class="pf-secondary-button" [disabled]="saving()" (click)="editRun()">
                  Edit details
                </button>
              </div>
            </section>
          } @else {
            <button type="submit">Review pay run</button>
          }
        </form>
        }

        @if (selectedRun(); as run) {
          <article class="pf-panel pf-run">
            <h2>Run details</h2>
            <div class="pf-totals">
              <div>
                <span>Gross</span>
                <strong>{{ run.gross_earnings | ukCurrency: run.currency }}</strong>
              </div>
              <div>
                <span>Deductions</span>
                <strong>{{ run.total_deductions | ukCurrency: run.currency }}</strong>
              </div>
              <div>
                <span>Net pay</span>
                <strong>{{ run.net_pay | ukCurrency: run.currency }}</strong>
              </div>
            </div>

            <dl>
              <dt>Employees</dt>
              <dd>{{ run.employee_count }}</dd>
              <dt>Period</dt>
              <dd>{{ run.pay_period.pay_frequency | catalogLabel: payFrequencies() }} #{{ run.pay_period.period_number }}</dd>
              <dt>Ledger hash</dt>
              <dd><code>{{ run.ledger_entry_hash }}</code></dd>
            </dl>
          </article>
        }
      </div>

      <article class="pf-panel">
        <h2>Run history</h2>
        @if (loading()) {
          <p class="pf-muted">Loading...</p>
        } @else if (payRuns().length === 0) {
          <p class="pf-muted">No payroll runs have been calculated yet.</p>
        } @else {
          <div class="pf-table-wrap">
            <table class="pf-table">
              <thead>
                <tr>
                  <th>Calculated</th>
                  <th>Status</th>
                  <th>Employees</th>
                  <th>Gross</th>
                  <th>Deductions</th>
                  <th>Net</th>
                  <th>Ledger</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                @for (run of payRuns(); track run.id) {
                  <tr>
                    <td>{{ run.calculated_at | ukDate: 'datetime' }}</td>
                    <td>{{ run.status | catalogLabel: payRunStatuses() }}</td>
                    <td>{{ run.employee_count }}</td>
                    <td>{{ run.gross_earnings | ukCurrency: run.currency }}</td>
                    <td>{{ run.total_deductions | ukCurrency: run.currency }}</td>
                    <td>{{ run.net_pay | ukCurrency: run.currency }}</td>
                    <td><code>{{ shortHash(run.ledger_entry_hash) }}</code></td>
                    <td>
                      <button
                        type="button"
                        class="pf-table-button"
                        [disabled]="loadingRunId() === run.id"
                        (click)="selectRun(run.id)"
                      >
                        {{ loadingRunId() === run.id ? 'Loading...' : 'Inspect' }}
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </article>

      @if (selectedRun()?.lines?.length) {
        <article class="pf-panel">
          <h2>Employee results</h2>
          <div class="pf-table-wrap">
            <table class="pf-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Base</th>
                  <th>Extra</th>
                  <th>Deductions</th>
                  <th>Net</th>
                  <th>Line items</th>
                </tr>
              </thead>
              <tbody>
                @for (line of selectedRun()!.lines; track line.id) {
                  <tr>
                    <td>{{ line.employee_name }} <code>{{ line.employee_number }}</code></td>
                    <td>{{ line.base_salary | ukCurrency: line.currency }}</td>
                    <td>{{ line.additional_earnings | ukCurrency: line.currency }}</td>
                    <td>{{ line.total_deductions | ukCurrency: line.currency }}</td>
                    <td>{{ line.net_pay | ukCurrency: line.currency }}</td>
                    <td>
                      <div class="pf-line-items">
                        @for (item of line.items; track item.id) {
                          <span class="pf-line-item" [class.pf-line-item--deduction]="item.item_type === 'deduction'">
                            {{ item.code }} {{ item.amount | ukCurrency: line.currency }}
                          </span>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </article>
      }

      @if (selectedRun()?.ledger_entries?.length) {
        <article class="pf-panel">
          <h2>Ledger evidence</h2>
          <div class="pf-table-wrap">
            <table class="pf-table">
              <thead>
                <tr>
                  <th>Sequence</th>
                  <th>Entry type</th>
                  <th>Payload hash</th>
                  <th>Previous hash</th>
                  <th>Entry hash</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                @for (entry of selectedRun()!.ledger_entries; track entry.id) {
                  <tr>
                    <td>{{ entry.sequence_number }}</td>
                    <td>{{ entry.entry_type }}</td>
                    <td><code>{{ shortHash(entry.payload_hash) }}</code></td>
                    <td><code>{{ shortHash(entry.previous_hash) }}</code></td>
                    <td><code>{{ shortHash(entry.entry_hash) }}</code></td>
                    <td>{{ entry.created_at | ukDate: 'datetime' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </article>
      }
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 1180px;
      }

      .pf-page__header {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        align-items: flex-start;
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

      .pf-error {
        color: var(--pf-color-danger);
        margin: 0;
      }

      .pf-warning {
        margin: 0;
        padding: 6px 10px;
        border-left: 3px solid #b45309;
        background: #fffbeb;
        color: #92400e;
        font-size: 12px;
      }

      .pf-fieldset {
        display: grid;
        gap: 14px;
        border: 0;
        padding: 0;
      }

      .pf-review {
        display: grid;
        gap: 12px;
        border: 1px solid var(--pf-color-primary);
        border-radius: var(--pf-radius);
        padding: 14px 16px;
      }

      .pf-actions {
        display: flex;
        gap: 10px;
      }

      .pf-hint {
        color: var(--pf-color-ink-muted);
        font-size: 11px;
      }

      .pf-success {
        color: #08745f;
        margin: 0;
      }

      .pf-field {
        display: grid;
        gap: 6px;
        font-size: 12px;
        color: var(--pf-color-ink-muted);
      }

      .pf-grid {
        display: grid;
        grid-template-columns: minmax(320px, 1fr) minmax(280px, 0.9fr);
        gap: 16px;
        margin-top: 22px;
      }

      .pf-panel {
        margin-top: 22px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 18px 20px;
        box-shadow: var(--pf-shadow);
      }

      .pf-grid .pf-panel {
        margin-top: 0;
      }

      .pf-form {
        display: grid;
        gap: 14px;
      }

      .pf-form__grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
      }

      .pf-form__wide {
        grid-column: span 2;
      }

      .pf-section-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;

        h3 {
          margin: 0;
          font-size: 13px;
        }
      }

      .pf-adjustments {
        display: grid;
        gap: 10px;
        border-top: 1px solid var(--pf-color-border);
        padding-top: 14px;
      }

      .pf-adjustment-row {
        display: grid;
        grid-template-columns: 1.2fr 110px 120px minmax(160px, 1fr) 120px 170px auto;
        gap: 10px;
        align-items: end;
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 12px;
        background: #f8fafc;
      }

      .pf-adjustment-row__flags {
        display: flex;
        gap: 10px;
        align-items: center;
        padding-bottom: 9px;
      }

      .pf-check {
        display: inline-flex;
        grid-template-columns: none;
        gap: 6px;
        align-items: center;
        color: var(--pf-color-ink);
      }

      .pf-check input {
        width: auto;
      }

      label {
        display: grid;
        gap: 6px;
        font-size: 12px;
        color: var(--pf-color-ink-muted);
      }

      input,
      select {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 9px 10px;
        font: inherit;
        color: var(--pf-color-ink);
        background: #fff;
      }

      button {
        width: fit-content;
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 10px 14px;
        font-weight: 600;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
          cursor: default;
        }
      }

      .pf-secondary-button {
        border: 1px solid var(--pf-color-border);
        background: #fff;
        color: var(--pf-color-ink);
        padding: 8px 10px;
      }

      .pf-secondary-button--danger {
        color: var(--pf-color-danger);
      }

      .pf-table-button {
        border: 1px solid var(--pf-color-border);
        background: #fff;
        color: var(--pf-color-primary);
        padding: 6px 10px;
        font-size: 12px;

        &:disabled {
          color: var(--pf-color-ink-muted);
        }
      }

      .pf-totals {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
        margin-bottom: 16px;

        div {
          border: 1px solid var(--pf-color-border);
          border-radius: var(--pf-radius);
          padding: 10px;
        }

        span,
        strong {
          display: block;
        }

        span {
          color: var(--pf-color-ink-muted);
          font-size: 11px;
          text-transform: uppercase;
        }
      }

      dl {
        display: grid;
        grid-template-columns: 90px 1fr;
        gap: 8px 12px;
        margin: 0;
        font-size: 13px;
      }

      dt {
        color: var(--pf-color-ink-muted);
      }

      dd {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .pf-table-wrap {
        overflow-x: auto;
      }

      .pf-table {
        min-width: 940px;
        width: 100%;
        border-collapse: collapse;

        th,
        td {
          padding: 11px 12px;
          text-align: left;
          border-bottom: 1px solid var(--pf-color-border);
          font-size: 13px;
          white-space: nowrap;
        }

        th {
          background: #f1f5f9;
          font-weight: 600;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--pf-color-ink-muted);
        }
      }

      .pf-line-items {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        min-width: 240px;
      }

      .pf-line-item {
        border: 1px solid rgba(8, 116, 95, 0.25);
        border-radius: 999px;
        background: #ecfdf5;
        color: #08745f;
        padding: 3px 8px;
        font-size: 11px;
      }

      .pf-line-item--deduction {
        border-color: rgba(185, 28, 28, 0.22);
        background: #fef2f2;
        color: #b91c1c;
      }

      @media (max-width: 980px) {
        .pf-grid,
        .pf-form__grid,
        .pf-adjustment-row {
          grid-template-columns: 1fr;
        }

        .pf-form__wide {
          grid-column: auto;
        }
      }
    `,
  ],
})
export class PayRunsComponent implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly invalid = fieldHasError;

  readonly employees = signal<Employee[]>([]);
  readonly payRuns = signal<PayRunSummary[]>([]);
  readonly selectedRun = signal<PayRun | null>(null);
  readonly loading = signal(true);
  readonly loadingRunId = signal<string | null>(null);
  readonly saving = signal(false);
  /** The request awaiting confirmation; null while the form is being edited. */
  readonly review = signal<PayRunReview | null>(null);
  /** True after a failed attempt, until the request succeeds or is edited. */
  readonly retryable = signal(false);
  private attempt: { key: string; fingerprint: string } | null = null;
  readonly error = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  /** Screen-reader-only status text for submission results. */
  readonly announcement = signal('');
  // SNOV-340: option lists come from the framework catalog, not from this file.
  readonly payFrequencies = signal<PayFrequency[]>([]);
  /** Adjustment index -> index of the earlier adjustment it repeats. */
  readonly duplicates = signal<Map<number, number>>(new Map());
  readonly adjustmentItemTypes = signal<CatalogItem[]>([]);
  readonly payRunStatuses = signal<CatalogItem[]>([]);
  // Starting point for a monthly run; replaced once the catalogue says what is available.
  private readonly initial = suggestPayRun(12, todayIso());

  readonly form = new FormGroup({
    tax_year: new FormControl(this.initial.tax_year, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(2000), Validators.max(2100)],
    }),
    period_number: new FormControl(this.initial.period_number, {
      nonNullable: true,
      validators: [Validators.required, periodNumberValidator((code) => this.limitFor(code))],
    }),
    pay_frequency: new FormControl('monthly', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    period_start: new FormControl(this.initial.period_start, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    period_end: new FormControl(this.initial.period_end, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    payment_date: new FormControl(this.initial.payment_date, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    employee_id: new FormControl('', {
      nonNullable: true,
    }),
    adjustments: new FormArray<AdjustmentForm>([]),
  });

  ngOnInit(): void {
    const c = this.form.controls;
    c.period_end.addValidators(periodEndValidator);
    c.payment_date.addValidators(paymentDateValidator);
    const quietly = { emitEvent: false };
    // These checks compare two fields, so re-run them when the other one changes.
    c.period_start.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => c.period_end.updateValueAndValidity(quietly));
    c.tax_year.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => c.payment_date.updateValueAndValidity(quietly));
    c.pay_frequency.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.applySuggestion(false);
      c.period_number.updateValueAndValidity(quietly);
    });
    this.adjustments.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.duplicates.set(findDuplicateAdjustments(this.adjustments.getRawValue())));
    c.period_end.updateValueAndValidity(quietly);
    c.payment_date.updateValueAndValidity(quietly);

    this.loadFramework();
    this.loadRuns();
    this.loadEmployees();
  }

  private loadFramework(): void {
    this.api.framework().subscribe({
      next: (framework) => {
        this.payFrequencies.set(framework.pay_frequencies);
        const frequency = this.form.controls.pay_frequency;
        if (!framework.pay_frequencies.some((f) => f.code === frequency.value) && framework.pay_frequencies.length > 0) {
          frequency.setValue(framework.pay_frequencies[0].code);
        } else {
          this.applySuggestion(false);
        }
        this.form.controls.period_number.updateValueAndValidity({ emitEvent: false });
        this.adjustmentItemTypes.set(framework.adjustment_item_types);
        this.payRunStatuses.set(framework.pay_run_statuses);
      },
      error: (err) => this.error.set(toErrorMessage(err, 'Could not load the payroll framework')),
    });
  }

  /** Highest allowed period number for the selected frequency. */
  periodLimit(): { max: number | null; label: string } {
    return this.limitFor(this.form.controls.pay_frequency.value);
  }

  limitFor(code: string): { max: number | null; label: string } {
    const frequency = this.payFrequencies().find((f) => f.code === code);
    return {
      max: maxPeriodFor(this.payFrequencies(), code),
      label: (frequency?.label ?? code).toLowerCase(),
    };
  }

  frequencyLabel(): string {
    const code = this.form.controls.pay_frequency.value;
    return (this.payFrequencies().find((f) => f.code === code)?.label ?? code).toLowerCase();
  }

  taxYearText(taxYear: number): string {
    return taxYearLabel(taxYear);
  }

  periodHint(): string {
    const { max, label } = this.periodLimit();
    return max === null ? 'A whole number, starting at 1.' : `1 to ${max} for ${label} pay runs.`;
  }

  taxYearHint(): string {
    const year = Number(this.form.controls.tax_year.value);
    if (!Number.isInteger(year)) {
      return 'The year the tax year starts, e.g. 2026.';
    }
    const { start, end } = taxYearBounds(year);
    return `${taxYearLabel(year)}: ${formatLongDate(start)} to ${formatLongDate(end)}.`;
  }

  /**
   * Fills the period fields with the current period for the chosen frequency.
   * Unless forced, it leaves alone anything the user has already edited.
   */
  applySuggestion(force: boolean): void {
    const c = this.form.controls;
    const fields = [c.tax_year, c.period_number, c.period_start, c.period_end, c.payment_date];
    if (!force && fields.some((control) => control.dirty)) {
      return;
    }
    const perYear = this.periodLimit().max ?? 12;
    this.form.patchValue(suggestPayRun(perYear, todayIso()), { emitEvent: false });
    for (const control of fields) {
      control.markAsPristine();
      control.markAsUntouched();
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  codeDescribedBy(index: number, hasError: boolean): string | null {
    const ids: string[] = [];
    if (hasError) {
      ids.push(`pr-adj-${index}-code-error`);
    }
    if (this.duplicates().has(index)) {
      ids.push(`pr-adj-${index}-duplicate`);
    }
    return ids.join(' ') || null;
  }

  get adjustments(): FormArray<AdjustmentForm> {
    return this.form.controls.adjustments;
  }

  addAdjustment(): void {
    this.adjustments.push(
      new FormGroup({
        employee_id: new FormControl('', {
          nonNullable: true,
          validators: [Validators.required],
        }),
        item_type: new FormControl<string>('earning', {
          nonNullable: true,
          validators: [Validators.required],
        }),
        code: new FormControl('', {
          nonNullable: true,
          validators: [Validators.required, Validators.maxLength(40)],
        }),
        description: new FormControl('', {
          nonNullable: true,
          validators: [Validators.required, Validators.maxLength(255)],
        }),
        amount: new FormControl('', {
          nonNullable: true,
          validators: [Validators.required, moneyAmountValidator],
        }),
        taxable: new FormControl(true, { nonNullable: true }),
        pensionable: new FormControl(true, { nonNullable: true }),
      }),
    );
  }

  removeAdjustment(index: number): void {
    this.adjustments.removeAt(index);
  }

  /** Step 1: validate, then show everything that will be sent for confirmation. */
  reviewRun(): void {
    if (this.saving() || this.review()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(null);
      this.successMessage.set(null);
      this.announcement.set('Pay run not ready for review. Please correct the highlighted fields.');
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    const raw = this.form.getRawValue();
    const adjustments = raw.adjustments.map((adjustment) => ({
      employee_id: adjustment.employee_id,
      item_type: adjustment.item_type,
      code: adjustment.code.trim().toUpperCase(),
      description: adjustment.description.trim(),
      amount: normaliseMoney(adjustment.amount),
      taxable: adjustment.taxable,
      pensionable: adjustment.pensionable,
    }));
    const payload: PayRunCreate = {
      tax_year: raw.tax_year,
      period_number: raw.period_number,
      pay_frequency: raw.pay_frequency,
      period_start: raw.period_start,
      period_end: raw.period_end,
      payment_date: raw.payment_date,
      employee_ids: raw.employee_id ? [raw.employee_id] : undefined,
      adjustments: adjustments.length > 0 ? adjustments : undefined,
    };
    this.error.set(null);
    this.retryable.set(false);
    this.successMessage.set(null);
    this.review.set({
      payload,
      scope: raw.employee_id ? this.employeeName(raw.employee_id) : 'All eligible employees',
      adjustments: adjustments.map((a) => ({ ...a, employee: this.employeeName(a.employee_id) })),
    });
    this.announcement.set('Review the pay run, then confirm to calculate it.');
    setTimeout(() => this.focus('#pr-review-heading'));
  }

  /** Back to editing; nothing has been sent. */
  editRun(): void {
    if (this.saving()) {
      return;
    }
    this.review.set(null);
    this.error.set(null);
    this.retryable.set(false);
    this.announcement.set('Editing the pay run.');
    setTimeout(() => this.focus('#pr-tax_year'));
  }

  /**
   * Step 2: send the reviewed request. A second click while one is in flight is
   * ignored. The idempotency key follows the request: an unchanged request that
   * is retried after a failure reuses it, so a run that actually succeeded is
   * not calculated twice, while any change gets a fresh key.
   */
  confirmRun(): void {
    const review = this.review();
    if (!review || this.saving()) {
      return;
    }
    const fingerprint = JSON.stringify(review.payload);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { key: `ui-pay-run-${crypto.randomUUID()}`, fingerprint };
    }
    this.saving.set(true);
    this.error.set(null);
    this.successMessage.set(null);
    this.announcement.set('Calculating pay run…');
    this.api.createPayRun(review.payload, this.attempt.key).subscribe({
      next: (run) => {
        this.attempt = null;
        this.review.set(null);
        this.retryable.set(false);
        this.selectedRun.set(run);
        this.saving.set(false);
        this.successMessage.set('Pay run calculated.');
        this.announcement.set('Pay run calculated successfully.');
        this.loadRuns();
      },
      error: (err: unknown) => {
        const message = payRunErrorMessage(err);
        this.error.set(message);
        this.retryable.set(true);
        this.announcement.set(`Pay run failed. ${message}`);
        this.saving.set(false);
        setTimeout(() => this.focus('#pr-error'));
      },
    });
  }

  private focus(selector: string): void {
    (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)?.focus();
  }

  private employeeName(id: string): string {
    const employee = this.employees().find((e) => e.id === id);
    return employee ? `${employee.first_name} ${employee.last_name}` : 'Selected employee';
  }

  shortHash(value: string | null): string {
    return value ? `${value.slice(0, 10)}...` : '-';
  }

  selectRun(id: string): void {
    this.loadingRunId.set(id);
    this.error.set(null);
    this.api.getPayRun(id).subscribe({
      next: (run) => {
        this.selectedRun.set(run);
        this.loadingRunId.set(null);
      },
      error: (err) => {
        this.error.set(toErrorMessage(err, 'Could not load pay run evidence'));
        this.loadingRunId.set(null);
      },
    });
  }

  private loadRuns(): void {
    this.loading.set(true);
    this.api.listPayRuns().subscribe({
      next: (runs) => {
        this.payRuns.set(runs);
        this.loading.set(false);
        if (!this.selectedRun() && runs.length > 0) {
          this.selectRun(runs[0].id);
        }
      },
      error: (err) => {
        this.error.set(toErrorMessage(err, 'Could not load payroll runs'));
        this.loading.set(false);
      },
    });
  }

  private loadEmployees(): void {
    this.api.listEmployees().subscribe({
      next: (employees) => this.employees.set(employees),
      error: (err) => this.error.set(toErrorMessage(err, 'Could not load employees')),
    });
  }
}
