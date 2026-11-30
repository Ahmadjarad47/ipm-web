import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, defer, finalize, map, Observable, of, switchMap, tap } from 'rxjs';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { DepartmentsApi } from '@domain/departments/department.api';
import { Department } from '@domain/departments/department.models';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import {
  DepartmentDialog,
  DepartmentDialogData,
  DepartmentDialogResult,
} from './department-dialog';

/** The manage actions shared by the list and the detail page. Each emits `true` when the screen should reload. */
@Injectable({ providedIn: 'root' })
export class DepartmentActions {
  private readonly api = inject(DepartmentsApi);
  private readonly dialog = inject(DialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  /** An activation change is being saved. */
  readonly busy = signal(false);

  /** `null` creates a department. */
  openForm(id: string | null): Observable<boolean> {
    return this.dialog
      .open<DepartmentDialog, DepartmentDialogData, DepartmentDialogResult>(DepartmentDialog, {
        data: { id },
        width: DIALOG_WIDTH.sm,
      })
      .afterClosed.pipe(map((result) => !!result));
  }

  toggleActive(department: Department): Observable<boolean> {
    const activate = !department.active;
    const confirmed = activate
      ? of(true)
      : this.confirm.confirm({
          title: 'تعطيل القسم',
          message: `لن يقبل القسم «${department.name}» موظفين أو تكليفات جديدة، ويبقى أرشيفه ولوحته متاحين.`,
          confirmText: 'تعطيل',
          danger: true,
        });
    return confirmed.pipe(switchMap((ok) => (ok ? this.save(department, activate) : of(false))));
  }

  private save(department: Department, activate: boolean): Observable<boolean> {
    // A list row carries no version (0): the API layer then reads the current one first.
    const version = department.version || undefined;
    return defer(() => {
      this.busy.set(true);
      return activate
        ? this.api.activate(department.id, version)
        : this.api.deactivate(department.id, version);
    }).pipe(
      tap(() => this.toast.success(activate ? 'تم تفعيل القسم' : 'تم تعطيل القسم')),
      map(() => true),
      // The interceptor already shows the server's message (active members left, default department, stale version…).
      catchError((error: unknown) => {
        const status = isApiError(error) ? error.status : 0;
        if (status === 403) void this.router.navigate(['/forbidden']);
        return of([404, 409, 412].includes(status));
      }),
      finalize(() => this.busy.set(false)),
    );
  }
}
