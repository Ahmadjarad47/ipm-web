import { Routes } from '@angular/router';
import { ROUTE_CRUMBS } from '@core/layout/route-crumbs';

export const MY_TASKS_ROUTES: Routes = [
  {
    path: '',
    title: 'مهامي',
    data: { [ROUTE_CRUMBS]: [{ label: 'الرئيسية', link: '/dashboard' }, { label: 'مهامي' }] },
    loadComponent: () => import('./my-tasks-page').then((m) => m.MyTasksPage),
  },
];
