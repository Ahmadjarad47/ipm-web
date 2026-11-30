import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { DEFAULT_PAGE_SIZE } from '@core/models/entity.model';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentsApi } from '@domain/departments/department.api';
import { DepartmentMember } from '@domain/departments/department.models';
import { AppDatePipe } from '@shared/pipes/pipes';
import { Avatar } from '@shared/ui/avatar/avatar';
import { Badge } from '@shared/ui/badge/badge';
import { DataTable } from '@shared/ui/data-table/data-table';
import { CellContext, ColumnDef, loadTablePrefs } from '@shared/ui/data-table/data-table.models';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { apiErrorOf, redirectWhenForbidden } from './department-errors';
import { keepWhileLoading } from './keep-while-loading';

const TABLE_ID = 'department-members';

/** The department's members, optionally with everyone who has left it. */
@Component({
  selector: 'app-department-members',
  imports: [DataTable, Avatar, Badge, AppDatePipe, EmptyState, ErrorState, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-label="موظفو القسم">
      <div class="toolbar">
        <label class="checkbox">
          <input type="checkbox" [checked]="includeFormer()" (change)="onFormer($event)" />
          يشمل الموظفين السابقين
        </label>
      </div>
      @if (members.error()) {
        <app-error-state
          title="تعذّر تحميل موظفي القسم"
          [correlationId]="failure()?.correlationId ?? null"
          (retry)="members.reload()"
        />
      } @else if (shown(); as result) {
        @if (!result.items.length && result.total === 0 && !members.isLoading()) {
          <app-empty-state
            icon="users"
            [title]="
              includeFormer() ? 'لم ينتمِ أي موظف إلى هذا القسم' : 'لا يوجد موظفون في هذا القسم'
            "
            [actionLabel]="includeFormer() ? '' : 'عرض الموظفين السابقين'"
            (action)="includeFormer.set(true)"
          />
        } @else {
          <app-data-table
            [tableId]="tableId"
            [rows]="result.items"
            [columns]="columns()"
            [loading]="members.isLoading()"
            [total]="result.total"
            [page]="page()"
            [pageSize]="pageSize()"
            [clickable]="false"
            caption="موظفو القسم"
            emptyTitle="لا يوجد موظفون في هذه الصفحة"
            (pageChange)="page.set($event)"
            (pageSizeChange)="setPageSize($event)"
          />
        }
      } @else {
        <div class="pad"><app-skeleton variant="table" [count]="5" /></div>
      }
    </section>

    <ng-template #nameTpl let-m>
      <span class="row">
        <app-avatar [name]="m.name" [size]="30" />
        <strong>{{ m.name }}</strong>
        @if (!m.active) {
          <app-badge tone="neutral">حساب معطّل</app-badge>
        }
      </span>
    </ng-template>
    <ng-template #fromTpl let-m>{{ m.from | appDate }}</ng-template>
    <ng-template #toTpl let-m>
      @if (m.to) {
        {{ m.to | appDate }}
      } @else {
        <app-badge tone="success">حتى الآن</app-badge>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .pad {
      padding: var(--s-4);
    }
  `,
})
export class DepartmentMembers {
  private readonly api = inject(DepartmentsApi);

  readonly departmentId = input.required<string>();

  protected readonly tableId = TABLE_ID;
  protected readonly includeFormer = signal(false);
  protected readonly pageSize = signal(loadTablePrefs(TABLE_ID).pageSize ?? DEFAULT_PAGE_SIZE);

  private readonly scope = computed(() => ({
    id: this.departmentId(),
    includeFormer: this.includeFormer(),
  }));
  protected readonly page = linkedSignal({ source: this.scope, computation: () => 1 });

  private readonly request = computed(() => ({
    ...this.scope(),
    page: this.page(),
    pageSize: this.pageSize(),
  }));
  protected readonly members = rxResource({
    params: () => this.request(),
    stream: ({ params: { id, ...query } }) => this.api.members(id, query),
  });
  protected readonly failure = computed(() => apiErrorOf(this.members.error()));
  /** The previous page stays on screen (dimmed) while the next one loads. */
  protected readonly shown = keepWhileLoading(this.members);

  private readonly nameTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentMember>>>('nameTpl');
  private readonly fromTpl =
    viewChild.required<TemplateRef<CellContext<DepartmentMember>>>('fromTpl');
  private readonly toTpl = viewChild.required<TemplateRef<CellContext<DepartmentMember>>>('toTpl');

  protected readonly columns = computed<readonly ColumnDef<DepartmentMember>[]>(() => [
    { key: 'name', header: 'الموظف', required: true, template: this.nameTpl() },
    { key: 'title', header: 'المسمى الوظيفي' },
    { key: 'from', header: 'منذ', template: this.fromTpl() },
    { key: 'to', header: 'إلى', template: this.toTpl() },
  ]);

  constructor() {
    redirectWhenForbidden(this.failure);
  }

  protected onFormer(event: Event): void {
    this.includeFormer.set((event.target as HTMLInputElement).checked);
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }
}
