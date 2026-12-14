import { Routes } from '@angular/router';

import { authGuard } from './core/guards/auth.guard';
import { permissionGuard } from './core/guards/permission.guard';

export const appRoutes: Routes = [
  {
    path: 'login',
    title: 'Sign in',
    loadComponent: () =>
      import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    pathMatch: 'full',
    title: 'Dashboard',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'self-service',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/self-service/self-service.routes').then((m) => m.SELF_SERVICE_ROUTES),
  },
  {
    path: 'access-denied',
    title: 'Access denied',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/access-denied/access-denied.component').then(
        (m) => m.AccessDeniedComponent,
      ),
  },
  {
    path: 'employees',
    title: 'Employees',
    canActivate: [permissionGuard],
    data: { permission: 'employees:read' },
    loadComponent: () =>
      import('./features/employees/employees.component').then((m) => m.EmployeesComponent),
  },
  {
    path: 'employees/:id',
    title: 'Employee details',
    canActivate: [permissionGuard],
    data: { permission: 'employees:read' },
    loadComponent: () =>
      import('./features/employees/employee-detail.component').then(
        (m) => m.EmployeeDetailComponent,
      ),
  },
  {
    path: 'framework',
    title: 'Payroll framework',
    canActivate: [permissionGuard],
    data: { permission: 'employees:read' },
    loadComponent: () =>
      import('./features/framework/framework.component').then((m) => m.FrameworkComponent),
  },
  {
    path: 'pay-runs',
    title: 'Payroll runs',
    canActivate: [permissionGuard],
    data: { permission: 'payroll:read' },
    loadComponent: () =>
      import('./features/pay-runs/pay-runs.component').then((m) => m.PayRunsComponent),
  },
  {
    path: 'pay-runs/:id',
    title: 'Pay run details',
    canActivate: [permissionGuard],
    data: { permission: 'payroll:read' },
    loadComponent: () =>
      import('./features/pay-runs/pay-run-detail.component').then((m) => m.PayRunDetailComponent),
  },
  {
    path: 'pay-runs/:id/reconciliation',
    title: 'Pay run reconciliation',
    canActivate: [permissionGuard],
    data: { permission: 'payroll:read' },
    loadComponent: () =>
      import('./features/pay-runs/pay-run-reconciliation.component').then(
        (m) => m.PayRunReconciliationComponent,
      ),
  },
  {
    path: 'payslips',
    title: 'My payslips',
    canActivate: [permissionGuard],
    data: { permission: 'payslips:read' },
    loadComponent: () =>
      import('./features/payslips/payslips.component').then((m) => m.PayslipsComponent),
  },
  {
    path: 'payslips/:id',
    title: 'Payslip',
    canActivate: [permissionGuard],
    data: { permission: 'payslips:read' },
    loadComponent: () =>
      import('./features/payslips/payslip-detail.component').then((m) => m.PayslipDetailComponent),
  },
  {
    path: 'health',
    title: 'System health',
    loadComponent: () =>
      import('./features/health/health.component').then((m) => m.HealthComponent),
  },
  {
    path: '**',
    title: 'Page not found',
    loadComponent: () =>
      import('./features/not-found/not-found.component').then((m) => m.NotFoundComponent),
  },
];
