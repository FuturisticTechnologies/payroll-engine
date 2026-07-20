import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Shown when a request succeeded but there is nothing to list. Projected content adds detail or actions. */
@Component({
  selector: 'pf-empty-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pf-state">
      <p class="pf-state__title">{{ title() }}</p>
      <div class="pf-state__body"><ng-content /></div>
    </div>
  `,
  styles: [
    `
      .pf-state {
        margin-top: 24px;
        padding: 24px;
        background: var(--pf-color-surface);
        border: 1px dashed var(--pf-color-border);
        border-radius: var(--pf-radius);
      }

      .pf-state__title {
        margin: 0;
        font-weight: 600;
      }

      .pf-state__body {
        margin-top: 6px;
        color: var(--pf-color-ink-muted);
      }

      .pf-state__body:empty {
        display: none;
      }
    `,
  ],
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
}
