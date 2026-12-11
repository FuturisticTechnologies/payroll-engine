import { Routes } from '@angular/router';

import { authGuard } from '../../core/guards/auth.guard';

import { PayHistoryComponent } from './pay-history.component';
import { PersonalDetailsComponent } from './personal-details.component';

export const SELF_SERVICE_ROUTES: Routes = [
  {
    path: 'pay-history',
    title: 'Pay History',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pay-history.component').then((m) => m.PayHistoryComponent),
  },
  {
    path: 'personal-details',
    title: 'Personal Details',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./personal-details.component').then((m) => m.PersonalDetailsComponent),
  },
];
