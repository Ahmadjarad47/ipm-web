import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DepartmentLookup } from '@domain/departments/department.api';
import { Icon } from '@shared/ui/icon/icon';

/** Compact «the departments did not load» line with a retry; whatever surrounds it stays usable. */
@Component({
  selector: 'app-department-lookup-error',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'row', role: 'alert' },
  template: `
    <span class="error-text">
      تعذّر تحميل الأقسام. {{ consequence() }}
      @if (departments.correlationId(); as id) {
        رمز التتبع: <span class="ltr">{{ id }}</span>
      }
    </span>
    <button type="button" class="btn btn--ghost btn--sm" (click)="departments.reload()">
      <app-icon name="refresh" [size]="15" /> إعادة المحاولة
    </button>
  `,
})
export class DepartmentLookupError {
  protected readonly departments = inject(DepartmentLookup);
  /** What the screen does without the list. */
  readonly consequence = input('');
}
