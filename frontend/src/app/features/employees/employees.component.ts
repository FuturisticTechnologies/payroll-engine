import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';

import { ApiService, CatalogItem, Employee } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { toErrorMessage } from '../../core/errors/api-error';
import {
  EmptyStateComponent,
  ErrorStateComponent,
  LoadingStateComponent,
} from '../../shared/states';
import { CatalogLabelPipe, UkDatePipe } from '../../shared/pipes';
import { EmployeeFormComponent } from './employee-form.component';

@Component({
  selector: 'pf-employees',
  standalone: true,
  imports: [
    CommonModule,
    LoadingStateComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    CatalogLabelPipe,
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
        <div class="pf-table-wrap">
          <table class="pf-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Email</th>
                <th>Employee no.</th>
                <th>NI</th>
                <th>Tax</th>
                <th>Status</th>
                <th>Start date</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              @for (e of employees(); track e.id) {
                <tr>
                  <td>{{ e.first_name }} {{ e.last_name }}</td>
                  <td>{{ e.email }}</td>
                  <td><code>{{ e.employee_number }}</code></td>
                  <td><code>{{ e.national_insurance_number }} / {{ e.ni_category }}</code></td>
                  <td><code>{{ e.tax_code }}</code></td>
                  <td>{{ e.employment_status | catalogLabel }}</td>
                  <td>{{ e.employment_start_date | ukDate }}</td>
                  <td>{{ e.job_title ?? '-' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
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

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-table-wrap {
        margin-top: 24px;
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

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listEmployees().subscribe({
      next: (list) => {
        this.employees.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(toErrorMessage(err, 'Could not load employees'));
        this.loading.set(false);
      },
    });
  }
}
