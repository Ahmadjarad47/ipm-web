import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { debounceTime, filter as when, Subject } from 'rxjs';
import { DEFAULT_PAGE_SIZE, Sort } from '@core/models/entity.model';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentsApi } from '@domain/departments/department.api';
import {
  DepartmentArchiveAssignee,
  DepartmentArchiveQuery,
  DepartmentArchiveRow,
  DepartmentArchiveSort,
  DepartmentWorkFilter,
} from '@domain/departments/department.models';
import { PriorityBadge, StatusBadge, TypeChip } from '@shared/domain-ui/domain-ui';
import { AppDatePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { DataTable } from '@shared/ui/data-table/data-table';
import { CellContext, ColumnDef, loadTablePrefs } from '@shared/ui/data-table/data-table.models';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { pluralAr } from '@shared/util/plural-ar';
import { apiErrorOf, redirectWhenForbidden } from './department-errors';
import { DepartmentFilters } from './department-filters';
import { DepartmentOptions } from './department-options';
import { keepWhileLoading } from './keep-while-loading';

const TABLE_ID = 'department-archive';

/** Table column → the sort name the API knows. */
const SORT_FIELDS: Partial<Record<keyof DepartmentArchiveRow, DepartmentArchiveSort>> = {
  ref: 'ref',
  title: 'title',
  statusId: 'status',
  dueDate: 'dueDate',
  completedAt: 'completedAt',
};

interface ArchivePerson {
  readonly userId: string;
  /** Still assigned. */
  readonly current: boolean;
}

/** One entry per person: someone assigned, removed and assigned again appears once, as current. */
function people(assignees: readonly DepartmentArchiveAssignee[]): readonly ArchivePerson[] {
  const byUser = new Map<string, boolean>();
  for (const a of assignees) byUser.set(a.userId, a.isCurrent || !!byUser.get(a.userId));
  return [...byUser].map(([userId, current]) => ({ userId, current }));
}

/** Every work item ever assigned to someone while they were in the department. */
@Component({
  selector: 'app-department-archive',
  imports: [
    RouterLink,
    MatCheckbox,
    MatFormFieldModule,
    MatInputModule,
    DataTable,
    Badge,
    StatusBadge,
    PriorityBadge,
    TypeChip,
    AppDatePipe,
    EmptyState,
    ErrorState,
    Skeleton,
    Icon,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-label="أرشيف أعمال القسم">
      <div class="toolbar">
        <mat-form-field class="search" subscriptSizing="dynamic">
          <mat-label>بحث في أعمال القسم…</mat-label>
          <input
            matInput
            type="search"
            aria-label="بحث في أرشيف القسم"
            [value]="search()"
            (input)="onSearch($event)"
          />
        </mat-form-field>
        <mat-checkbox [checked]="!hideArchived()" (change)="changed.emit({ hideArchived: !$event.checked })">
          يشمل الأعمال المؤرشفة
        </mat-checkbox>
        <span class="spacer"></span>
        <span class="muted" aria-live="polite">{{ countLabel() }}</span>
      </div>
      @if (rows.error()) {
        <app-error-state
          title="تعذّر تحميل الأرشيف"
          [correlationId]="failure()?.correlationId ?? null"
          (retry)="rows.reload()"
        />
      } @else if (shown(); as result) {
        @if (!result.items.length && result.total === 0 && !rows.isLoading()) {
          @if (narrowed()) {
            <app-empty-state
              icon="search"
              title="لا توجد أعمال مطابقة"
              text="جرّب تعديل البحث أو الفلاتر."
              actionLabel="إعادة ضبط الفلاتر"
              (action)="resetFilters.emit()"
            />
          } @else {
            <app-empty-state
              icon="archive"
              title="لا يوجد أرشيف بعد"
              text="تظهر هنا الأعمال التي كُلِّف بها موظفو القسم."
            />
          }
        } @else {
          <app-data-table
            [tableId]="tableId"
            [rows]="result.items"
            [columns]="columns()"
            [loading]="rows.isLoading()"
            [total]="result.total"
            [page]="page()"
            [pageSize]="pageSize()"
            [sort]="sort()"
            [clickable]="false"
            caption="أرشيف أعمال القسم"
            emptyTitle="لا توجد أعمال في هذه الصفحة"
            (sortChange)="setSort($event)"
            (pageChange)="page.set($event)"
            (pageSizeChange)="setPageSize($event)"
          />
        }
      } @else {
        <div class="pad"><app-skeleton variant="table" [count]="6" /></div>
      }
    </section>

    <ng-template #refTpl let-row>
      @if (row.canOpen) {
        <a class="ref" [routerLink]="['/work-items', row.workItemId]"
          ><span class="ltr">{{ row.ref }}</span></a
        >
      } @else {
        <span class="ref" title="لا تملك صلاحية فتح هذا العمل">
          <span class="ltr">{{ row.ref }}</span>
          <app-icon name="lock" [size]="13" />
          <span class="sr-only">(لا تملك صلاحية فتح هذا العمل)</span>
        </span>
      }
    </ng-template>
    <ng-template #titleTpl let-row>
      <span class="row title">
        <app-type-chip [typeId]="row.typeId" [iconOnly]="true" />
        <span>{{ row.title }}</span>
        @if (row.isArchived) {
          <app-badge tone="neutral">مؤرشف</app-badge>
        }
      </span>
    </ng-template>
    <ng-template #statusTpl let-row><app-status-badge [statusId]="row.statusId" /></ng-template>
    <ng-template #priorityTpl let-row><app-priority-badge [priority]="row.priority" /></ng-template>
    <ng-template #assigneesTpl let-row>
      <ul class="people">
        @for (p of peopleOf(row); track p.userId) {
          <li>
            {{ options.employeeName(p.userId) }}
            @if (!p.current) {
              <span class="muted">(انتهى تكليفه)</span>
            }
          </li>
        } @empty {
          <li class="muted">—</li>
        }
      </ul>
    </ng-template>
    <ng-template #dueTpl let-row>
      <span class="row title">
        {{ row.dueDate | appDate }}
        @if (row.isOverdue) {
          <app-badge tone="danger">متأخر</app-badge>
        }
      </span>
    </ng-template>
    <ng-template #completedTpl let-row>{{ row.completedAt | appDate }}</ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .pad {
      padding: var(--s-4);
    }
    .title {
      gap: var(--s-2);
    }
    .people {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .ref {
      display: inline-flex;
      align-items: center;
      gap: var(--s-1);
    }
    @media (pointer: coarse), (max-width: 767.98px) {
      a.ref {
        min-block-size: 44px;
        min-inline-size: 44px;
      }
    }
  `,
})
export class DepartmentArchive {
  private readonly api = inject(DepartmentsApi);
  protected readonly options = inject(DepartmentOptions);

  readonly departmentId = input.required<string>();
  readonly filter = input.required<DepartmentWorkFilter>();
  readonly search = input('');
  readonly hideArchived = input(false);
  /** True while the shared filters narrow the result. */
  readonly filtered = input(false);
  readonly changed = output<Partial<DepartmentFilters>>();
  readonly resetFilters = output<void>();

  protected readonly tableId = TABLE_ID;
  protected readonly pageSize = signal(loadTablePrefs(TABLE_ID).pageSize ?? DEFAULT_PAGE_SIZE);
  protected readonly sort = signal<Sort<DepartmentArchiveRow> | undefined>(undefined);

  private readonly scope = computed(() => ({
    id: this.departmentId(),
    filter: this.filter(),
    search: this.search(),
    hideArchived: this.hideArchived(),
  }));
  /** Any change of what is listed goes back to the first page. */
  protected readonly page = linkedSignal({ source: this.scope, computation: () => 1 });

  private readonly request = computed<{ id: string; query: DepartmentArchiveQuery }>(() => {
    const { id, filter, search, hideArchived } = this.scope();
    const sort = this.sort();
    const field = sort && SORT_FIELDS[sort.field];
    return {
      id,
      query: {
        ...filter,
        page: this.page(),
        pageSize: this.pageSize(),
        search: search || undefined,
        includeArchived: !hideArchived,
        sort: field ? { field, direction: sort.direction } : undefined,
      },
    };
  });

  protected readonly rows = rxResource({
    params: () => this.request(),
    stream: ({ params }) => this.api.archive(params.id, params.query),
  });
  protected readonly failure = computed(() => apiErrorOf(this.rows.error()));
  /** The previous page stays on screen (dimmed) while the next one loads, so the table keeps focus and layout. */
  protected readonly shown = keepWhileLoading(this.rows);

  protected readonly narrowed = computed(
    () => this.filtered() || !!this.search().trim() || this.hideArchived(),
  );
  protected readonly countLabel = computed(() => {
    const result = this.rows.value();
    return result
      ? pluralAr(result.total, {
          one: 'عمل واحد',
          two: 'عملان',
          few: 'أعمال',
          many: 'عملًا',
          zero: 'لا توجد أعمال',
        })
      : '';
  });

  private readonly refTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('refTpl');
  private readonly titleTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('titleTpl');
  private readonly statusTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('statusTpl');
  private readonly priorityTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('priorityTpl');
  private readonly assigneesTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('assigneesTpl');
  private readonly dueTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('dueTpl');
  private readonly completedTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentArchiveRow>>>('completedTpl');

  protected readonly columns = computed<readonly ColumnDef<DepartmentArchiveRow>[]>(() => [
    { key: 'ref', header: 'الرمز', sortable: true, required: true, template: this.refTpl() },
    { key: 'title', header: 'العمل', sortable: true, required: true, template: this.titleTpl() },
    { key: 'projectName', header: 'المشروع' },
    { key: 'statusId', header: 'الحالة', sortable: true, template: this.statusTpl() },
    { key: 'priority', header: 'الأولوية', hideOnMobile: true, template: this.priorityTpl() },
    { key: 'assignees', header: 'مكلَّفو القسم', template: this.assigneesTpl() },
    { key: 'dueDate', header: 'الاستحقاق', sortable: true, template: this.dueTpl() },
    { key: 'completedAt', header: 'تاريخ الإنجاز', sortable: true, template: this.completedTpl() },
  ]);

  private readonly search$ = new Subject<string>();

  constructor() {
    this.search$
      .pipe(
        debounceTime(300),
        when((term) => term !== this.search()),
        takeUntilDestroyed(),
      )
      .subscribe((search) => this.changed.emit({ search }));
    redirectWhenForbidden(this.failure);
    effect(() => {
      const result = this.shown();
      if (result) untracked(() => this.options.learnProjects(result.items));
    });
  }

  protected peopleOf(row: DepartmentArchiveRow): readonly ArchivePerson[] {
    return people(row.assignees);
  }

  protected onSearch(event: Event): void {
    // Not trimmed: the box shows this value back; the request trims it.
    this.search$.next((event.target as HTMLInputElement).value);
  }

  protected setSort(sort: Sort<DepartmentArchiveRow> | undefined): void {
    this.sort.set(sort);
    this.page.set(1);
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }
}
