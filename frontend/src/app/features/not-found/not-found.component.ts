import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'pf-not-found',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-not-found">
      <h1>Page not found</h1>
      <p>The page you are looking for does not exist or has moved.</p>
      <a routerLink="/">Back to dashboard</a>
    </section>
  `,
  styles: [
    `
      .pf-not-found {
        max-width: 480px;
      }

      h1 {
        margin: 0 0 8px;
      }

      p {
        color: var(--pf-color-ink-muted);
        margin: 0 0 16px;
      }
    `,
  ],
})
export class NotFoundComponent {}
