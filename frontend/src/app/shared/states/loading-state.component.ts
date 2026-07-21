import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'pf-loading-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pf-state" role="status" aria-live="polite">
      <span class="pf-state__spinner" aria-hidden="true"></span>
      <span>{{ message() }}</span>
    </div>
  `,
  styles: [
    `
      .pf-state {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-top: 24px;
        color: var(--pf-color-ink-muted);
      }

      .pf-state__spinner {
        width: 16px;
        height: 16px;
        border: 2px solid var(--pf-color-border);
        border-top-color: var(--pf-color-primary);
        border-radius: 50%;
        animation: pf-spin 0.8s linear infinite;
      }

      @keyframes pf-spin {
        to {
          transform: rotate(360deg);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .pf-state__spinner {
          animation: none;
        }
      }
    `,
  ],
})
export class LoadingStateComponent {
  readonly message = input('Loading…');
}
