import { DestroyRef, ChangeDetectionStrategy, Component, ElementRef, OnInit, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { toErrorMessage } from '../../core/errors/api-error';
import {
  ApiService,
  CatalogItem,
  EmploymentContract,
  EmploymentContractCreate,
  PayFrequency,
} from '../../core/services/api.service';
import { FieldErrorComponent, cleanNumber, fieldHasError, focusFirstInvalid } from '../../shared/forms';
import {
  ContractConflict,
  OVERLAP_MESSAGE,
  PRIMARY_MESSAGE,
  contractConflict,
  endNotBeforeStart,
  findOverlap,
  hasPrimary,
  hoursValidator,
  salaryValidator,
} from './contract-rules';

@Component({
  selector: 'pf-contract-form',
  standalone: true,
  imports: [ReactiveFormsModule, FieldErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="pf-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <h3>Add contract</h3>
      <p class="pf-muted">Fields marked <span class="pf-required" aria-hidden="true">*</span> are required.</p>

      <div class="pf-grid">
        <div class="pf-field">
          <label for="ct-contract_type">Contract type <span class="pf-required" aria-hidden="true">*</span></label>
          <select id="ct-contract_type" formControlName="contract_type" aria-required="true">
            @for (type of contractTypes(); track type.code) {
              <option [value]="type.code">{{ type.label }}</option>
            }
          </select>
        </div>

        <div class="pf-field">
          <label for="ct-pay_frequency">Pay frequency <span class="pf-required" aria-hidden="true">*</span></label>
          <select id="ct-pay_frequency" formControlName="pay_frequency" aria-required="true">
            @for (frequency of payFrequencies(); track frequency.code) {
              <option [value]="frequency.code">{{ frequency.label }}</option>
            }
          </select>
        </div>

        <div class="pf-field">
          <label for="ct-annual_salary">Annual salary (£) <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="ct-annual_salary"
            type="text"
            inputmode="decimal"
            formControlName="annual_salary"
            autocomplete="off"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.annual_salary) ? 'true' : null"
            [attr.aria-describedby]="'ct-salary-hint' + (invalid(form.controls.annual_salary) ? ' ct-annual_salary-error' : '')"
          />
          <small id="ct-salary-hint" class="pf-muted">Pay runs use this to work out pay, so a missing salary pays £0.</small>
          <pf-field-error errorId="ct-annual_salary-error" label="Annual salary" [control]="form.controls.annual_salary" />
        </div>

        <div class="pf-field">
          <label for="ct-weekly_hours">Weekly hours</label>
          <input
            id="ct-weekly_hours"
            type="text"
            inputmode="decimal"
            formControlName="weekly_hours"
            autocomplete="off"
            [attr.aria-invalid]="invalid(form.controls.weekly_hours) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.weekly_hours) ? 'ct-weekly_hours-error' : null"
          />
          <pf-field-error errorId="ct-weekly_hours-error" label="Weekly hours" [control]="form.controls.weekly_hours" />
        </div>

        <div class="pf-field">
          <label for="ct-effective_from">Start date <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="ct-effective_from"
            type="date"
            formControlName="effective_from"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.effective_from) || conflict()?.field === 'effective_from' ? 'true' : null"
            [attr.aria-describedby]="startDescribedBy()"
          />
          <pf-field-error errorId="ct-effective_from-error" label="Start date" [control]="form.controls.effective_from" />
          @if (conflict()?.field === 'effective_from') {
            <p class="pf-field-error" id="ct-effective_from-conflict">{{ conflict()!.message }}</p>
          }
        </div>

        <div class="pf-field">
          <label for="ct-effective_to">End date</label>
          <input
            id="ct-effective_to"
            type="date"
            formControlName="effective_to"
            [attr.aria-invalid]="invalid(form.controls.effective_to) ? 'true' : null"
            [attr.aria-describedby]="'ct-to-hint' + (invalid(form.controls.effective_to) ? ' ct-effective_to-error' : '')"
          />
          <small id="ct-to-hint" class="pf-muted">Leave blank if the contract has no end date.</small>
          <pf-field-error errorId="ct-effective_to-error" label="End date" [control]="form.controls.effective_to" />
        </div>
      </div>

      <div class="pf-check">
        <input
          id="ct-is_primary"
          type="checkbox"
          formControlName="is_primary"
          [attr.aria-invalid]="conflict()?.field === 'is_primary' ? 'true' : null"
          [attr.aria-describedby]="primaryDescribedBy()"
        />
        <label for="ct-is_primary">Primary contract</label>
      </div>
      <small id="ct-primary-hint" class="pf-muted">
        Pay runs only use an employee's primary contract.
        @if (primaryExists()) {
          This employee already has a primary contract, so a new one can't also be primary.
        }
      </small>
      @if (conflict()?.field === 'is_primary') {
        <p class="pf-field-error" id="ct-primary-conflict">{{ conflict()!.message }}</p>
      }

      @if (error()) {
        <p class="pf-error" role="alert">{{ error() }}</p>
      }

      <div class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</div>

      <div class="pf-actions">
        <button type="submit" [disabled]="saving()">{{ saving() ? 'Adding…' : 'Add contract' }}</button>
        <button type="button" class="pf-secondary" [disabled]="saving()" (click)="cancelled.emit()">Cancel</button>
      </div>
    </form>
  `,
  styles: [
    `
      .pf-form {
        display: grid;
        gap: 14px;
        margin-top: 16px;
        padding-top: 16px;
        border-top: 1px solid var(--pf-color-border);
      }

      h3 {
        margin: 0;
        font-size: 14px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }

      .pf-field {
        display: grid;
        gap: 6px;
        align-content: start;
        font-size: 12px;
        color: var(--pf-color-ink-muted);
      }

      .pf-field-error {
        margin: 0;
        color: var(--pf-color-danger);
        font-size: 12px;
      }

      .pf-check {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
      }

      input:not([type='checkbox']),
      select {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 9px 10px;
        font: inherit;
        color: var(--pf-color-ink);
        background: #fff;
      }

      .pf-error {
        color: var(--pf-color-danger);
        margin: 0;
      }

      .pf-actions {
        display: flex;
        gap: 10px;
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
          cursor: default;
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
export class ContractFormComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);

  readonly employeeId = input.required<string>();
  readonly contractTypes = input.required<CatalogItem[]>();
  readonly payFrequencies = input.required<PayFrequency[]>();
  /** The employee's existing contracts, used to catch clashes before submitting. */
  readonly existing = input<EmploymentContract[]>([]);

  readonly created = output<EmploymentContract>();
  readonly cancelled = output<void>();

  protected readonly invalid = fieldHasError;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly conflict = signal<ContractConflict | null>(null);
  readonly announcement = signal('');

  readonly form = new FormGroup({
    contract_type: new FormControl('permanent', { nonNullable: true, validators: [Validators.required] }),
    pay_frequency: new FormControl('monthly', { nonNullable: true, validators: [Validators.required] }),
    annual_salary: new FormControl('', { nonNullable: true, validators: [Validators.required, salaryValidator] }),
    weekly_hours: new FormControl('', { nonNullable: true, validators: [hoursValidator] }),
    effective_from: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    effective_to: new FormControl('', { nonNullable: true, validators: [endNotBeforeStart] }),
    is_primary: new FormControl(true, { nonNullable: true }),
  });

  private attempt: { key: string; fingerprint: string } | null = null;

  primaryExists(): boolean {
    return hasPrimary(this.existing());
  }

  ngOnInit(): void {
    // A second primary is rejected, so do not tick the box by default when one exists.
    this.form.controls.is_primary.setValue(!this.primaryExists(), { emitEvent: false });

    this.form.controls.effective_from.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.form.controls.effective_to.updateValueAndValidity({ emitEvent: false }));
    // Any edit makes an earlier clash message stale.
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.conflict.set(null);
      this.error.set(null);
    });
  }

  startDescribedBy(): string | null {
    const ids: string[] = [];
    if (fieldHasError(this.form.controls.effective_from)) {
      ids.push('ct-effective_from-error');
    }
    if (this.conflict()?.field === 'effective_from') {
      ids.push('ct-effective_from-conflict');
    }
    return ids.join(' ') || null;
  }

  primaryDescribedBy(): string {
    return 'ct-primary-hint' + (this.conflict()?.field === 'is_primary' ? ' ct-primary-conflict' : '');
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.announcement.set('Contract not added. Please correct the highlighted fields.');
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }

    const payload = this.payload();
    const clash = this.localConflict(payload);
    if (clash) {
      this.showConflict(clash);
      return;
    }

    const fingerprint = JSON.stringify(payload);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { key: `ui-contract-${crypto.randomUUID()}`, fingerprint };
    }

    this.saving.set(true);
    this.error.set(null);
    this.announcement.set('Adding contract…');
    this.api.createContract(payload, this.attempt.key).subscribe({
      next: (contract) => {
        this.saving.set(false);
        this.attempt = null;
        this.announcement.set('Contract added.');
        this.created.emit(contract);
      },
      error: (err: unknown) => this.handleError(err),
    });
  }

  /** The same overlap and primary rules the API enforces, from the loaded history. */
  private localConflict(payload: EmploymentContractCreate): ContractConflict | null {
    if (findOverlap(this.existing(), payload.effective_from, payload.effective_to)) {
      return { field: 'effective_from', message: OVERLAP_MESSAGE };
    }
    if (payload.is_primary && this.primaryExists()) {
      return { field: 'is_primary', message: PRIMARY_MESSAGE };
    }
    return null;
  }

  private showConflict(clash: ContractConflict): void {
    this.conflict.set(clash);
    this.announcement.set(`Contract not added. ${clash.message}`);
    setTimeout(() =>
      (this.host.nativeElement as HTMLElement)
        .querySelector<HTMLElement>(clash.field === 'is_primary' ? '#ct-is_primary' : '#ct-effective_from')
        ?.focus(),
    );
  }

  private handleError(err: unknown): void {
    this.saving.set(false);
    const clash = contractConflict(err);
    if (clash) {
      this.attempt = null;
      this.showConflict(clash);
      return;
    }
    const message = toErrorMessage(err, 'Could not add the contract');
    this.error.set(message);
    this.announcement.set(`Contract not added. ${message}`);
  }

  private payload(): EmploymentContractCreate {
    const raw = this.form.getRawValue();
    const optional = (value: string) => cleanNumber(value) || null;
    return {
      employee_id: this.employeeId(),
      contract_type: raw.contract_type,
      pay_frequency: raw.pay_frequency,
      annual_salary: optional(raw.annual_salary),
      weekly_hours: optional(raw.weekly_hours),
      effective_from: raw.effective_from,
      effective_to: raw.effective_to || null,
      currency: 'GBP',
      is_primary: raw.is_primary,
    };
  }
}
