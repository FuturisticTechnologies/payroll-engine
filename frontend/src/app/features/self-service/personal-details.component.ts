import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, Employee } from '../../core/services/api.service';
import { ErrorStateComponent, LoadingStateComponent } from '../../shared/states';
import { FieldErrorComponent, fieldHasError } from '../../shared/forms';
import { toErrorMessage } from '../../core/errors/api-error';

type Remote<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'error'; message: string };

@Component({
  selector: 'pf-personal-details',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, LoadingStateComponent, ErrorStateComponent, FieldErrorComponent],
  template: `
    <section class="pf-page">
      <h1>Personal Details</h1>
      @switch (details().state) {
        @case ('loading') {
          <pf-loading-state message="Loading your details..." />
        }
        @case ('error') {
          <pf-error-state
            title="Could not load your personal details"
            [message]="details().message"
            (retry)="load()"
          />
        }
        @case ('ready') {
          <form [formGroup]="form" (ngSubmit)="submit()">
            <dl>
              <dt>First Name</dt>
              <dd>
                <input formControlName="first_name" />
                <pf-field-error [control]="form.controls.first_name" />
              </dd>
              <dt>Last Name</dt>
              <dd>
                <input formControlName="last_name" />
                <pf-field-error [control]="form.controls.last_name" />
              </dd>
              <dt>Email</dt>
              <dd>
                <input formControlName="email" />
                <pf-field-error [control]="form.controls.email" />
              </dd>
              <dt>National Insurance Number</dt>
              <dd>
                <input formControlName="national_insurance_number" />
                <pf-field-error [control]="form.controls.national_insurance_number" />
              </dd>
            </dl>
            <button type="submit" [disabled]="form.invalid || saving()">Request Correction</button>
          </form>
        }
      }
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .pf-page { max-width: 800px; margin: 0 auto; }
    dl { display: grid; grid-template-columns: 200px 1fr; gap: 10px; align-items: center; }
    dt { font-weight: bold; }
    input { width: 100%; }
  `]
})
export class PersonalDetailsComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly details = signal<Remote<Employee>>({ state: 'loading' });
  readonly saving = signal(false);

  readonly form = new FormGroup({
    first_name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    last_name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    national_insurance_number: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.details.set({ state: 'loading' });
    this.api.getPersonalDetails().subscribe({
      next: (data) => {
        this.details.set({ state: 'ready', data });
        this.form.patchValue(data);
      },
      error: (err) => this.details.set({ state: 'error', message: toErrorMessage(err, 'Could not load details') }),
    });
  }

  submit(): void {
    if (this.form.invalid) return;
    this.saving.set(true);
    this.api.submitPersonalDetailsCorrection(this.form.value).subscribe({
      next: () => {
        this.saving.set(false);
        alert('Correction requested');
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        alert('Error: ' + toErrorMessage(err, 'Failed to request correction'));
      }
    });
  }
}
