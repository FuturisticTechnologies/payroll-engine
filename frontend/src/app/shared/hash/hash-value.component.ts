import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';

import { EMPTY_VALUE } from '../pipes/uk-currency.pipe';

/** How long the "Copied" confirmation stays on the button. */
export const COPIED_MS = 2000;

/**
 * Shows a full hash (never truncated, wrapping instead) with a copy button.
 * Copy results are announced to screen readers.
 */
@Component({
  selector: 'pf-hash-value',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (value(); as hash) {
      <span class="pf-hash">
        <code>{{ hash }}</code>
        <button type="button" (click)="copy()" [attr.aria-label]="'Copy ' + label()">
          {{ copied() ? 'Copied' : 'Copy' }}
        </button>
      </span>
      <span class="pf-sr-only" role="status" aria-live="polite">{{ status() }}</span>
    } @else {
      {{ empty }}
    }
  `,
  styles: [
    `
      .pf-hash {
        display: flex;
        align-items: flex-start;
        gap: 8px;
      }

      code {
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: 12px;
      }

      button {
        flex: none;
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        background: #fff;
        color: var(--pf-color-primary);
        padding: 2px 8px;
        font: inherit;
        font-size: 12px;
        cursor: pointer;
      }
    `,
  ],
})
export class HashValueComponent {
  private readonly destroyRef = inject(DestroyRef);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly value = input<string | null | undefined>(null);
  /** What is being copied, e.g. "entry hash"; used in the button's accessible name. */
  readonly label = input('hash');

  protected readonly empty = EMPTY_VALUE;
  readonly copied = signal(false);
  readonly status = signal('');

  constructor() {
    this.destroyRef.onDestroy(() => this.timer !== null && clearTimeout(this.timer));
  }

  async copy(): Promise<void> {
    const hash = this.value();
    if (!hash) {
      return;
    }
    try {
      await navigator.clipboard.writeText(hash);
    } catch {
      this.copied.set(false);
      this.status.set(`Could not copy the ${this.label()}. Select the text and copy it manually.`);
      return;
    }
    this.copied.set(true);
    this.status.set(`${this.label()} copied.`);
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => this.copied.set(false), COPIED_MS);
  }
}
