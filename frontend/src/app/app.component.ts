import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';

import { AuthService } from './core/services/auth.service';

@Component({
  selector: 'pf-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="pf-skip" href="#main-content" (click)="skipToContent($event)">Skip to main content</a>

    <div class="pf-shell">
      <aside class="pf-sidebar" [class.pf-sidebar--open]="menuOpen()">
        <div class="pf-sidebar__bar">
          <div class="pf-brand">
            <span class="pf-brand__mark">PF</span>
            <div class="pf-brand__text">
              <strong>PayrollFuturistic</strong>
              <small>Snovasys - UK HMRC-ready</small>
            </div>
          </div>

          <button
            type="button"
            class="pf-menu-toggle"
            aria-controls="pf-menu"
            [attr.aria-expanded]="menuOpen()"
            (click)="toggleMenu()"
          >
            {{ menuOpen() ? 'Close menu' : 'Menu' }}
          </button>
        </div>

        <div id="pf-menu" class="pf-menu">
          <nav class="pf-nav" aria-label="Main">
            @if (auth.authenticated()) {
              <a routerLink="/" routerLinkActive="pf-nav__item--active" [routerLinkActiveOptions]="{ exact: true }" class="pf-nav__item">
                Dashboard
              </a>
              @if (auth.can('employees:read')) {
                <a routerLink="/employees" routerLinkActive="pf-nav__item--active" class="pf-nav__item">
                  Employees
                </a>
                <a routerLink="/framework" routerLinkActive="pf-nav__item--active" class="pf-nav__item">
                  Payroll framework
                </a>
              }
              @if (auth.can('payroll:read')) {
                <a routerLink="/pay-runs" routerLinkActive="pf-nav__item--active" class="pf-nav__item">
                  Payroll runs
                </a>
              }
              @if (auth.can('payslips:read')) {
                <a routerLink="/payslips" routerLinkActive="pf-nav__item--active" class="pf-nav__item">
                  My payslips
                </a>
              }
            }
            <a routerLink="/health" routerLinkActive="pf-nav__item--active" class="pf-nav__item">
              System health
            </a>
          </nav>

          <footer class="pf-sidebar__footer">
            @if (auth.authenticated()) {
              <button type="button" class="pf-logout" (click)="logout()">Sign out</button>
            }
            <small>Milestone 3 - Jun&nbsp;2026</small>
          </footer>
        </div>
      </aside>

      <main id="main-content" class="pf-main" tabindex="-1" #main>
        <router-outlet />
      </main>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
      }

      .pf-skip {
        position: absolute;
        left: 8px;
        top: -48px;
        z-index: 100;
        background: #fff;
        color: var(--pf-color-primary);
        padding: 10px 14px;
        border-radius: 8px;
        font-weight: 600;
        box-shadow: var(--pf-shadow);
      }

      .pf-skip:focus {
        top: 8px;
      }

      .pf-shell {
        display: grid;
        grid-template-columns: 260px 1fr;
        min-height: 100vh;
      }

      .pf-sidebar {
        background: var(--pf-color-primary);
        color: #fff;
        padding: 24px 20px;
        display: flex;
        flex-direction: column;
        gap: 24px;
      }

      .pf-sidebar__bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .pf-menu {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: 24px;
      }

      .pf-menu-toggle {
        display: none;
        border: 1px solid rgba(255, 255, 255, 0.4);
        border-radius: 8px;
        background: transparent;
        color: #fff;
        padding: 8px 12px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }

      .pf-brand {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .pf-brand__mark {
        width: 40px;
        height: 40px;
        border-radius: 8px;
        background: var(--pf-color-accent);
        color: #072a43;
        display: grid;
        place-items: center;
        font-weight: 800;
      }

      .pf-brand__text strong {
        display: block;
        font-size: 15px;
      }

      .pf-brand__text small {
        opacity: 0.75;
        font-size: 11px;
      }

      .pf-nav {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .pf-nav__item {
        color: #dbeafe;
        padding: 10px 12px;
        border-radius: 8px;
        font-size: 14px;
      }

      .pf-nav__item:hover {
        background: rgba(255, 255, 255, 0.06);
        text-decoration: none;
      }

      .pf-nav__item--active {
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
      }

      .pf-sidebar a:focus-visible,
      .pf-sidebar button:focus-visible {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }

      .pf-sidebar__footer {
        margin-top: auto;
        opacity: 0.85;
      }

      .pf-logout {
        display: block;
        width: 100%;
        margin-bottom: 10px;
        border: 1px solid rgba(255, 255, 255, 0.22);
        border-radius: 8px;
        background: transparent;
        color: #fff;
        padding: 8px 10px;
        cursor: pointer;
      }

      .pf-main {
        padding: 32px 40px;
        overflow-y: auto;
      }

      .pf-main:focus {
        outline: none;
      }

      @media (max-width: 760px) {
        .pf-shell {
          grid-template-columns: 1fr;
          grid-template-rows: auto 1fr;
        }

        .pf-sidebar {
          position: sticky;
          top: 0;
          z-index: 50;
          padding: 12px 16px;
          gap: 12px;
        }

        .pf-menu-toggle {
          display: inline-block;
        }

        .pf-menu {
          display: none;
          max-height: calc(100vh - 80px);
          overflow-y: auto;
        }

        .pf-sidebar--open .pf-menu {
          display: flex;
        }

        .pf-main {
          padding: 20px 16px;
        }
      }
    `,
  ],
})
export class AppComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  readonly menuOpen = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    let firstNavigation = true;

    this.router.events
      .pipe(
        takeUntilDestroyed(destroyRef),
        filter((event) => event instanceof NavigationStart),
      )
      .subscribe(() => this.menuOpen.set(false));

    // Move focus to the new page so keyboard and screen reader users start at its content.
    // Skipped on first load so the skip link stays the first tab stop.
    this.router.events
      .pipe(
        takeUntilDestroyed(destroyRef),
        filter((event) => event instanceof NavigationEnd),
      )
      .subscribe(() => {
        if (firstNavigation) {
          firstNavigation = false;
          return;
        }
        this.main().nativeElement.focus({ preventScroll: true });
        window.scrollTo({ top: 0 });
      });
  }

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  skipToContent(event: Event): void {
    event.preventDefault();
    this.main().nativeElement.focus();
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
