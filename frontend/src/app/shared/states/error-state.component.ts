import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Shown when a request failed. Emits `retry` when the user asks to try again. */
@Component({
  selector: 'pf-error-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pf-state" role="alert">
      <p class="pf-state__title">{{ title() }}</p>
      <p class="pf-state__message">{{ message() }}</p>
      <button type="button" class="pf-state__retry" (click)="retry.emit()">Try again</button>
    </div>
  `,
  styles: [
    `
      .pf-state {
        margin-top: 24px;
        padding: 20px 24px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-left: 4px solid var(--pf-color-danger);
        border-radius: var(--pf-radius);
      }

      .pf-state__title {
        margin: 0;
        font-weight: 600;
        color: var(--pf-color-danger);
      }

      .pf-state__message {
        margin: 6px 0 14px;
      }

      .pf-state__retry {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        background: #fff;
        color: var(--pf-color-ink);
        padding: 8px 12px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }

      .pf-state__retry:focus-visible {
        outline: 2px solid var(--pf-color-primary);
        outline-offset: 2px;
      }
    `,
  ],
})
export class ErrorStateComponent {
  readonly title = input('Something went wrong');
  readonly message = input.required<string>();
  readonly retry = output<void>();
}
