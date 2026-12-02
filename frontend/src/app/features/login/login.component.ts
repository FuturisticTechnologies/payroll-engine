import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';

import { safeReturnUrl } from '../../core/auth/return-url';
import { AuthService } from '../../core/services/auth.service';
import { FieldErrorComponent, fieldHasError, focusFirstInvalid } from '../../shared/forms';

@Component({
  selector: 'pf-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FieldErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-login">
      <div class="pf-login__panel">
        <h1>Sign in</h1>
        <p class="pf-muted">Enter your account details to continue.</p>

        @if (sessionExpired()) {
          <p class="pf-notice" role="status">
            Your session has expired. Please sign in again to continue.
          </p>
        }

        <form [formGroup]="form" (ngSubmit)="submit()">
          <p class="pf-muted pf-hint">Fields marked <span class="pf-required" aria-hidden="true">*</span> are required.</p>

          <div class="pf-field">
            <label for="login-email">
              <span>Email <span class="pf-required" aria-hidden="true">*</span></span>
            </label>
            <input
              id="login-email"
              type="email"
              formControlName="email"
              autocomplete="username"
              autofocus
              [attr.aria-invalid]="invalid(form.controls.email) ? 'true' : null"
              [attr.aria-describedby]="invalid(form.controls.email) ? 'login-email-error' : null"
              aria-required="true"
            />
            <pf-field-error errorId="login-email-error" label="Email" [control]="form.controls.email" />
          </div>

          <div class="pf-field">
            <label for="login-password">
              <span>Password <span class="pf-required" aria-hidden="true">*</span></span>
            </label>
            <input
              id="login-password"
              type="password"
              formControlName="password"
              autocomplete="current-password"
              [attr.aria-invalid]="invalid(form.controls.password) ? 'true' : null"
              [attr.aria-describedby]="invalid(form.controls.password) ? 'login-password-error' : null"
              aria-required="true"
            />
            <pf-field-error errorId="login-password-error" label="Password" [control]="form.controls.password" />
          </div>

          @if (error()) {
            <p class="pf-error" role="alert">{{ error() }}</p>
          }

          <div class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</div>

          <button type="submit" [disabled]="loading()">
            {{ loading() ? 'Signing in...' : 'Sign in' }}
          </button>
        </form>
      </div>
    </section>
  `,
  styles: [
    `
      .pf-login {
        min-height: calc(100vh - 64px);
        display: grid;
        align-items: center;
        max-width: 420px;
      }

      .pf-login__panel {
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        box-shadow: var(--pf-shadow);
        padding: 24px;
      }

      h1 {
        margin: 0 0 6px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0 0 20px;
      }

      form {
        display: grid;
        gap: 14px;
      }

      .pf-field {
        display: grid;
        gap: 6px;
      }

      .pf-hint {
        margin: 0;
        font-size: 12px;
      }

      label {
        display: grid;
        gap: 6px;
        font-size: 13px;
        color: var(--pf-color-ink-muted);
      }

      input {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 10px 12px;
        font: inherit;
        color: var(--pf-color-ink);
      }

      button {
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 11px 14px;
        font-weight: 600;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
          cursor: default;
        }
      }

      .pf-notice {
        margin: 0 0 16px;
        padding: 10px 12px;
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        background: #fffbeb;
        color: #92400e;
        font-size: 13px;
      }

      .pf-error {
        color: var(--pf-color-danger);
        margin: 0;
        font-size: 13px;
      }
    `,
  ],
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly invalid = fieldHasError;

  // Captured once so the notice survives while the user types; cleared on successful sign-in.
  readonly sessionExpired = signal(this.auth.sessionExpired());

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Screen-reader-only status text for submission results. */
  readonly announcement = signal('');
  readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(8)],
    }),
  });

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.announcement.set('Sign in not submitted. Please correct the highlighted fields.');
      // Wait for the error state to render, then move focus to the first problem field.
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.announcement.set('Signing in…');
    this.auth.login(this.form.getRawValue()).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigateByUrl(
          safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')),
        );
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(signInErrorMessage(err));
        this.announcement.set('Sign in failed.');
      },
    });
  }
}

/** Distinguishes the failures a user can act on: bad credentials, disabled account, no server. */
export function signInErrorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return 'Cannot reach the server. Check your connection and try again.';
    }
    if (err.status === 401) {
      return 'Incorrect email or password.';
    }
    if (err.status === 403) {
      return 'This account has been disabled. Contact your administrator.';
    }
    if (err.status === 429) {
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    }
    if (err.status >= 500) {
      return 'The server hit a problem. Please try again shortly.';
    }
  }
  return 'Sign in failed. Please try again.';
}
