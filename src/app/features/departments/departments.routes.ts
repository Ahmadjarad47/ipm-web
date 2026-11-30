import { Routes } from '@angular/router';
import { ROUTE_CRUMBS } from '@core/layout/route-crumbs';

const HOME = { label: 'الرئيسية', link: '/dashboard' };

/** `data.crumbs` is the full trail (see RouteCrumbs); the detail page shows the department name once loaded. */
export const DEPARTMENT_ROUTES: Routes = [
  {
    path: '',
    title: 'الأقسام',
    data: { [ROUTE_CRUMBS]: [HOME, { label: 'الأقسام' }] },
    loadComponent: () => import('./departments-page').then((m) => m.DepartmentsPage),
  },
  {
    path: ':id',
    title: 'تفاصيل القسم',
    data: {
      [ROUTE_CRUMBS]: [HOME, { label: 'الأقسام', link: '/departments' }, { label: 'تفاصيل القسم' }],
    },
    loadComponent: () => import('./department-detail').then((m) => m.DepartmentDetail),
  },
];
