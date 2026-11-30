import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentLookup } from '@domain/departments/department.api';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { DepartmentLookupError } from './department-lookup-error';
import { asApiError } from './work-item-utils';

/** «سجل التكليف»: every period someone was assigned to the item, newest first. */
@Component({
  selector: 'app-assignment-history',
  imports: [AppDatePipe, UserNamePipe, EmptyState, ErrorState, Skeleton, DepartmentLookupError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (history.error()) {
      <app-error-state
        text="تعذّر تحميل سجل التكليف."
        [correlationId]="correlationId()"
        (retry)="history.reload()"
      />
    } @else if (history.isLoading() && !history.hasValue()) {
      <app-skeleton variant="table" [count]="4" />
    } @else if (rows().length) {
      @if (departments.error()) {
        <app-department-lookup-error />
      }
      <div class="scroll" role="region" aria-label="جدول سجل التكليف" tabindex="0">
        <table class="history">
          <caption class="sr-only">
            سجل تكليف العمل
          </caption>
          <thead>
            <tr>
              <th scope="col">المكلَّف</th>
              <th scope="col">القسم عند التكليف</th>
              <th scope="col">تاريخ التكليف</th>
              <th scope="col">كلّفه</th>
              <th scope="col">انتهاء التكليف</th>
              <th scope="col">أنهاه</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr>
                <td>{{ r.userId | userName }}</td>
                <td>
                  @if (departments.loading() && !departments.get(r.departmentId)) {
                    <span class="muted">جارٍ التحميل…</span>
                  } @else {
                    {{ departments.nameOf(r.departmentId) }}
                  }
                </td>
                <td>{{ r.assignedAt | appDate: true }}</td>
                <td>{{ r.assignedBy | userName }}</td>
                <td>
                  @if (r.unassignedAt) {
                    {{ r.unassignedAt | appDate: true }}
                  } @else {
                    <strong>مستمر</strong>
                  }
                </td>
                <td>{{ r.unassignedBy | userName }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <app-empty-state
        icon="history"
        title="لا يوجد سجل تكليف"
        text="لم يُكلَّف أحد بهذا العمل بعد."
      />
    }
  `,
  styles: `
    .scroll {
      overflow-x: auto;
    }
    .history {
      inline-size: 100%;
      border-collapse: collapse;
      font-size: var(--fs-sm);
    }
    th,
    td {
      padding: var(--s-2) var(--s-3);
      text-align: start;
      border-block-end: 1px solid var(--c-border);
    }
    th {
      color: var(--c-muted);
      font-weight: 600;
      white-space: nowrap;
    }
    td {
      vertical-align: top;
    }
    @media (max-width: 768px) {
      td {
        white-space: nowrap;
      }
    }
  `,
})
export class AssignmentHistory {
  private readonly api = inject(WorkItemsApi);
  protected readonly departments = inject(DepartmentLookup);

  readonly itemId = input.required<string>();
  /** Changes when the item reloads, so a new assignment shows up. */
  readonly version = input(0);

  protected readonly history = rxResource({
    params: () => ({ id: this.itemId(), version: this.version() }),
    stream: ({ params }) => this.api.assignments(params.id),
  });
  protected readonly rows = computed(() =>
    [...(this.history.value() ?? [])].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt)),
  );
  protected readonly correlationId = computed(() => {
    const error: unknown = this.history.error();
    // A resource wraps what is not an `Error` and keeps the original as `cause`.
    const cause = (error as { cause?: unknown } | undefined)?.cause ?? error;
    return asApiError(cause)?.correlationId ?? null;
  });
}
