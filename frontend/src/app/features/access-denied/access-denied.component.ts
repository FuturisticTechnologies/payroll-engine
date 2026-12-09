import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'pf-access-denied',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-denied" role="alert">
      <h1>Access denied</h1>
      <p>You do not have permission to view this page. Ask your administrator if you need access.</p>
      <a routerLink="/">Back to dashboard</a>
    </section>
  `,
  styles: [
    `
      .pf-denied {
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
export class AccessDeniedComponent {}
