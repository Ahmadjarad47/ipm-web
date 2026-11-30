import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DepartmentLookup } from '@domain/departments/department.api';
import { Icon } from '@shared/ui/icon/icon';

/** Compact «the departments did not load» line with a retry, for places too small for the full error panel. */
@Component({
  selector: 'app-department-load-error',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'row', role: 'alert' },
  template: `
    <span class="error-text">
      تعذّر تحميل الأقسام.
      @if (departments.correlationId(); as id) {
        رمز التتبع: <span class="ltr">{{ id }}</span>
      }
    </span>
    <button type="button" class="btn btn--ghost btn--sm" (click)="departments.reload()">
      <app-icon name="refresh" [size]="15" /> إعادة المحاولة
    </button>
  `,
})
export class DepartmentLoadError {
  protected readonly departments = inject(DepartmentLookup);
}
