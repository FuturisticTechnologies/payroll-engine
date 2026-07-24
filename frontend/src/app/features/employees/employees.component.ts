import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';

import { ApiService, CatalogItem, Employee } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { toErrorMessage } from '../../core/errors/api-error';
import {
  EmptyStateComponent,
  ErrorStateComponent,
  LoadingStateComponent,
} from '../../shared/states';
import { RouterLink } from '@angular/router';
import { CatalogLabelPipe, NiMaskPipe, UkDatePipe } from '../../shared/pipes';
import { EmployeeFormComponent } from './employee-form.component';
import {
  LOAD_PAGE_SIZE,
  SortDirection,
  SortKey,
  VIEW_PAGE_SIZE,
  filterEmployees,
  mergeEmployees,
  sortEmployees,
} from './employee-list';

@Component({
  selector: 'pf-employees',
  standalone: true,
  imports: [
    CommonModule,
    LoadingStateComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    CatalogLabelPipe,
    NiMaskPipe,
    RouterLink,
    UkDatePipe,
    EmployeeFormComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pf-page">
      <header class="pf-page__header">
        <div>
          <h1>Employees</h1>
          <p class="pf-muted">Employees on this tenant, with tax code and NI category.</p>
        </div>
        @if (canCreate() && !showForm()) {
          <button type="button" class="pf-primary" (click)="openForm()">Add employee</button>
        }
      </header>

      @if (notice()) {
        <p class="pf-notice" role="status">{{ notice() }}</p>
      }

      @if (showForm()) {
        @if (niCategories(); as categories) {
          <pf-employee-form
            [niCategories]="categories"
            (created)="onCreated($event)"
            (cancelled)="closeForm()"
          />
        } @else if (frameworkError()) {
          <pf-error-state
            title="Could not load the NI categories"
            [message]="frameworkError()!"
            (retry)="loadCategories()"
          />
        } @else {
          <pf-loading-state message="Loading form…" />
        }
      }

      @if (loading()) {
        <pf-loading-state message="Loading employees…" />
      } @else if (error()) {
        <pf-error-state title="Could not load employees" [message]="error()!" (retry)="load()" />
      } @else if (employees().length === 0) {
        <pf-empty-state title="No employees yet">
          @if (canCreate()) {
            Add your first employee to get started.
          } @else {
            Employees added to this tenant will appear here.
          }
        </pf-empty-state>
      } @else {
        <div class="pf-toolbar" role="search">
          <div class="pf-field">
            <label for="emp-search">Search</label>
            <input
              id="emp-search"
              type="search"
              placeholder="Name, email, number or job title"
              [value]="search()"
              (input)="onSearch($any($event.target).value)"
            />
          </div>
          <div class="pf-field">
            <label for="emp-status-filter">Status</label>
            <select id="emp-status-filter" (change)="onStatus($any($event.target).value)">
              <option value="" [selected]="status() === ''">All statuses</option>
              @for (value of statuses(); track value) {
                <option [value]="value" [selected]="value === status()">
                  {{ value | catalogLabel }}
                </option>
              }
            </select>
          </div>
          @if (search() || status()) {
            <button type="button" class="pf-secondary" (click)="clearFilters()">Clear filters</button>
          }
        </div>

        <p class="pf-coverage" role="status">
          @if (hasMore()) {
            Search, filters and sorting only cover the {{ employees().length }} employees loaded so
            far. More employees are available.
            <button type="button" class="pf-secondary" [disabled]="loadingMore()" (click)="loadMore()">
              {{ loadingMore() ? 'Loading…' : 'Load more employees' }}
            </button>
          } @else {
            All {{ employees().length }} employees are loaded.
          }
        </p>
        @if (loadMoreError()) {
          <p class="pf-error" role="alert">
            {{ loadMoreError() }}
            <button type="button" class="pf-secondary" (click)="loadMore()">Try again</button>
          </p>
        }

        @if (sorted().length === 0) {
          <pf-empty-state title="No employees match your search">
            <button type="button" class="pf-secondary" (click)="clearFilters()">Clear filters</button>
          </pf-empty-state>
        } @else {
          <p class="pf-muted pf-range" aria-live="polite">
            Showing {{ rangeStart() }}–{{ rangeEnd() }} of {{ sorted().length }}
            {{ search() || status() ? 'matching' : 'loaded' }} employees
          </p>
          <div class="pf-table-wrap">
            <table class="pf-table">
              <thead>
                <tr>
                <th scope="col" [attr.aria-sort]="ariaSort('name')">
                  <button type="button" class="pf-sort" (click)="sortBy('name')">
                    Employee <span aria-hidden="true">{{ sortIndicator('name') }}</span>
                  </button>
                </th>
                <th scope="col" [attr.aria-sort]="ariaSort('email')">
                  <button type="button" class="pf-sort" (click)="sortBy('email')">
                    Email <span aria-hidden="true">{{ sortIndicator('email') }}</span>
                  </button>
                </th>
                <th scope="col" [attr.aria-sort]="ariaSort('employee_number')">
                  <button type="button" class="pf-sort" (click)="sortBy('employee_number')">
                    Employee no. <span aria-hidden="true">{{ sortIndicator('employee_number') }}</span>
                  </button>
                </th>
                  <th scope="col">NI</th>
                  <th scope="col">Tax</th>
                <th scope="col" [attr.aria-sort]="ariaSort('employment_status')">
                  <button type="button" class="pf-sort" (click)="sortBy('employment_status')">
                    Status <span aria-hidden="true">{{ sortIndicator('employment_status') }}</span>
                  </button>
                </th>
                <th scope="col" [attr.aria-sort]="ariaSort('employment_start_date')">
                  <button type="button" class="pf-sort" (click)="sortBy('employment_start_date')">
                    Start date <span aria-hidden="true">{{ sortIndicator('employment_start_date') }}</span>
                  </button>
                </th>
                  <th scope="col">Role</th>
                </tr>
              </thead>
              <tbody>
                @for (e of pageItems(); track e.id) {
                  <tr>
                    <td>
                      <a [routerLink]="['/employees', e.id]">{{ e.first_name }} {{ e.last_name }}</a>
                    </td>
                    <td>{{ e.email }}</td>
                    <td><code>{{ e.employee_number }}</code></td>
                    <td><code>{{ e.national_insurance_number | niMask }} / {{ e.ni_category }}</code></td>
                    <td><code>{{ e.tax_code }}</code></td>
                    <td>{{ e.employment_status | catalogLabel }}</td>
                    <td>{{ e.employment_start_date | ukDate }}</td>
                    <td>{{ e.job_title ?? '-' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          @if (totalPages() > 1) {
            <nav class="pf-pager" aria-label="Employee pages">
              <button type="button" class="pf-secondary" [disabled]="currentPage() === 1" (click)="goToPage(currentPage() - 1)">
                Previous
              </button>
              <span>Page {{ currentPage() }} of {{ totalPages() }}</span>
              <button type="button" class="pf-secondary" [disabled]="currentPage() === totalPages()" (click)="goToPage(currentPage() + 1)">
                Next
              </button>
            </nav>
          }
        }
      }
    </section>
  `,
  styles: [
    `
      .pf-page {
        max-width: 1180px;
      }

      h1 {
        margin: 0 0 4px;
      }

      .pf-page__header {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        align-items: flex-start;
      }

      .pf-primary {
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 10px 14px;
        font-weight: 600;
        cursor: pointer;
      }

      .pf-notice {
        margin: 16px 0 0;
        color: #08745f;
      }

      .pf-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        align-items: flex-end;
        margin-top: 24px;
      }

      .pf-field {
        display: grid;
        gap: 6px;
        font-size: 12px;
        color: var(--pf-color-ink-muted);
      }

      input[type='search'],
      select {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 9px 10px;
        font: inherit;
        color: var(--pf-color-ink);
        background: #fff;
        min-width: 220px;
      }

      .pf-secondary {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        background: #fff;
        color: var(--pf-color-ink);
        padding: 8px 12px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
          cursor: default;
        }
      }

      .pf-coverage {
        margin: 16px 0 0;
        padding: 10px 12px;
        border-radius: var(--pf-radius);
        background: #f1f5f9;
        color: var(--pf-color-ink);
        font-size: 13px;
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
      }

      .pf-error {
        color: var(--pf-color-danger);
        margin: 10px 0 0;
      }

      .pf-range {
        margin-top: 16px;
        font-size: 13px;
      }

      .pf-sort {
        border: 0;
        background: none;
        padding: 0;
        font: inherit;
        font-weight: 600;
        text-transform: inherit;
        letter-spacing: inherit;
        color: inherit;
        cursor: pointer;
      }

      .pf-pager {
        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: center;
        margin-top: 16px;
        font-size: 13px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-table-wrap {
        margin-top: 12px;
        overflow-x: auto;
        background: var(--pf-color-surface);
        box-shadow: var(--pf-shadow);
        border-radius: var(--pf-radius);
      }

      .pf-table {
        min-width: 920px;
        width: 100%;
        border-collapse: collapse;

        th,
        td {
          padding: 12px 14px;
          text-align: left;
          border-bottom: 1px solid var(--pf-color-border);
          font-size: 14px;
          white-space: nowrap;
        }

        th {
          background: #f1f5f9;
          font-weight: 600;
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--pf-color-ink-muted);
        }

        tbody tr:last-child td {
          border-bottom: none;
        }
      }
    `,
  ],
})
export class EmployeesComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly employees = signal<Employee[]>([]);
  /** How many records the server has returned so far; the next page starts here. */
  private serverCount = 0;
  readonly hasMore = signal(false);
  readonly loadingMore = signal(false);
  readonly loadMoreError = signal<string | null>(null);

  readonly search = signal('');
  readonly status = signal('');
  readonly sortKey = signal<SortKey | null>(null);
  readonly sortDirection = signal<SortDirection>('asc');
  private readonly page = signal(1);

  readonly statuses = computed(() =>
    [...new Set(this.employees().map((employee) => employee.employment_status))].sort(),
  );
  readonly sorted = computed(() =>
    sortEmployees(
      filterEmployees(this.employees(), this.search(), this.status()),
      this.sortKey(),
      this.sortDirection(),
    ),
  );
  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.sorted().length / VIEW_PAGE_SIZE)),
  );
  readonly currentPage = computed(() => Math.min(this.page(), this.totalPages()));
  readonly pageItems = computed(() => {
    const start = (this.currentPage() - 1) * VIEW_PAGE_SIZE;
    return this.sorted().slice(start, start + VIEW_PAGE_SIZE);
  });
  readonly rangeStart = computed(() =>
    this.sorted().length === 0 ? 0 : (this.currentPage() - 1) * VIEW_PAGE_SIZE + 1,
  );
  readonly rangeEnd = computed(
    () => (this.currentPage() - 1) * VIEW_PAGE_SIZE + this.pageItems().length,
  );

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly showForm = signal(false);
  readonly notice = signal<string | null>(null);
  /** NI categories from the framework catalogue; null until loaded. */
  readonly niCategories = signal<CatalogItem[] | null>(null);
  readonly frameworkError = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  canCreate(): boolean {
    return this.auth.can('employees:write');
  }

  openForm(): void {
    this.notice.set(null);
    this.showForm.set(true);
    if (this.niCategories() === null) {
      this.loadCategories();
    }
  }

  closeForm(): void {
    this.showForm.set(false);
  }

  loadCategories(): void {
    this.frameworkError.set(null);
    this.api.framework().subscribe({
      next: (framework) => this.niCategories.set(framework.ni_categories),
      error: (err) =>
        this.frameworkError.set(toErrorMessage(err, 'Could not load the NI categories')),
    });
  }

  onCreated(employee: Employee): void {
    this.employees.update((list) => [employee, ...list]);
    this.showForm.set(false);
    this.notice.set(`${employee.first_name} ${employee.last_name} was added.`);
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.page.set(1);
  }

  onStatus(value: string): void {
    this.status.set(value);
    this.page.set(1);
  }

  clearFilters(): void {
    this.search.set('');
    this.status.set('');
    this.page.set(1);
  }

  sortBy(key: SortKey): void {
    if (this.sortKey() === key) {
      this.sortDirection.update((direction) => (direction === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortKey.set(key);
      this.sortDirection.set('asc');
    }
    this.page.set(1);
  }

  ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
    if (this.sortKey() !== key) {
      return 'none';
    }
    return this.sortDirection() === 'asc' ? 'ascending' : 'descending';
  }

  sortIndicator(key: SortKey): string {
    if (this.sortKey() !== key) {
      return '';
    }
    return this.sortDirection() === 'asc' ? '▲' : '▼';
  }

  goToPage(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.totalPages()));
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.loadMoreError.set(null);
    this.api.listEmployees(LOAD_PAGE_SIZE, 0).subscribe({
      next: (list) => {
        this.employees.set(list);
        this.serverCount = list.length;
        this.hasMore.set(list.length === LOAD_PAGE_SIZE);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(toErrorMessage(err, 'Could not load employees'));
        this.loading.set(false);
      },
    });
  }

  /** Fetches the next batch; search, filters and sorting then include it. */
  loadMore(): void {
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    this.api.listEmployees(LOAD_PAGE_SIZE, this.serverCount).subscribe({
      next: (list) => {
        this.employees.update((current) => mergeEmployees(current, list));
        this.serverCount += list.length;
        this.hasMore.set(list.length === LOAD_PAGE_SIZE);
        this.loadingMore.set(false);
      },
      error: (err) => {
        this.loadMoreError.set(toErrorMessage(err, 'Could not load more employees'));
        this.loadingMore.set(false);
      },
    });
  }
}
