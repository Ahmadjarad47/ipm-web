import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { debounceTime, Subject } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { CanDirective } from '@core/auth/can.directive';
import { Department } from '@domain/departments/department.models';
import { Badge } from '@shared/ui/badge/badge';
import { DataTable } from '@shared/ui/data-table/data-table';
import { CellContext, ColumnDef } from '@shared/ui/data-table/data-table.models';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { pluralAr } from '@shared/util/plural-ar';
import { DepartmentActions } from './department-actions';
import { redirectWhenForbidden } from './department-errors';
import { DepartmentListStore, DEPARTMENTS_TABLE_ID } from './department-list.store';

/** The departments the caller may see (a `departments.view` holder gets only their own), with manage actions. */
@Component({
  selector: 'app-departments-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CanDirective,
    PageHeader,
    DataTable,
    Badge,
    Icon,
    EmptyState,
    ErrorState,
    Skeleton,
  ],
  providers: [DepartmentListStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="الأقسام" subtitle="أقسام المؤسسة ولوحة أعمال كل قسم وأرشيفه">
      <button
        *appCan="'departments.manage'"
        type="button"
        mat-flat-button
        (click)="create()"
      >
        <app-icon name="plus" [size]="16" /> قسم جديد
      </button>
    </app-page-header>

    <section class="card">
      <div class="toolbar">
        <mat-form-field class="search" subscriptSizing="dynamic">
          <mat-label>بحث باسم القسم…</mat-label>
          <input
            matInput
            type="search"
            aria-label="بحث في الأقسام"
            [value]="store.query().search ?? ''"
            (input)="onSearch($event)"
          />
        </mat-form-field>
        <mat-form-field class="status" subscriptSizing="dynamic">
          <mat-label>الحالة</mat-label>
          <mat-select
            aria-label="تصفية بحالة القسم"
            [value]="activeFilter()"
            (selectionChange)="onActive($event.value)"
          >
            <mat-option value="">كل الحالات</mat-option>
            <mat-option value="true">نشط</mat-option>
            <mat-option value="false">معطّل</mat-option>
          </mat-select>
        </mat-form-field>
        <span class="spacer"></span>
        <span class="muted" aria-live="polite">{{ countLabel() }}</span>
      </div>
      @if (store.error(); as message) {
        <app-error-state
          title="تعذّر تحميل الأقسام"
          [text]="message"
          [correlationId]="store.failure()?.correlationId ?? null"
          (retry)="store.reload()"
        />
      } @else if (store.loading() && !store.items().length) {
        <div class="pad"><app-skeleton variant="table" [count]="5" /></div>
      } @else if (store.isEmpty() && store.query().page === 1) {
        @if (filtered()) {
          <app-empty-state
            icon="search"
            title="لا توجد أقسام مطابقة"
            text="جرّب تعديل البحث أو الفلتر."
            actionLabel="إعادة ضبط"
            (action)="store.resetFilters()"
          />
        } @else {
          <app-empty-state icon="users" title="لا توجد أقسام" text="لا يوجد قسم متاح لك لعرضه.">
            <button
              *appCan="'departments.manage'"
              type="button"
              mat-flat-button
              (click)="create()"
            >
              <app-icon name="plus" [size]="16" /> قسم جديد
            </button>
          </app-empty-state>
        }
      } @else {
        <app-data-table
          [tableId]="tableId"
          [rows]="store.items()"
          [columns]="columns()"
          [loading]="store.loading()"
          [total]="store.total()"
          [page]="store.query().page"
          [pageSize]="store.query().pageSize"
          caption="الأقسام"
          emptyTitle="لا توجد أقسام"
          (pageChange)="store.setPage($event)"
          (pageSizeChange)="store.setPageSize($event)"
          (rowClick)="open($event)"
        />
      }
    </section>

    <ng-template #nameTpl let-d>
      <span class="row">
        <a [routerLink]="['/departments', d.id]"
          ><strong>{{ d.name }}</strong></a
        >
        @if (d.isDefault) {
          <app-badge tone="gold">الافتراضي</app-badge>
        }
      </span>
    </ng-template>
    <ng-template #activeTpl let-d>
      <app-badge [tone]="d.active ? 'success' : 'neutral'" [dot]="true">{{
        d.active ? 'نشط' : 'معطّل'
      }}</app-badge>
    </ng-template>
    <ng-template #actionsTpl let-d>
      <span class="row actions">
        <button
          type="button"
          mat-button
          [attr.aria-label]="'تعديل القسم ' + d.name"
          (click)="edit(d)"
        >
          <app-icon name="edit" [size]="14" /> تعديل
        </button>
        <!-- The default department can never be deactivated. -->
        @if (!d.isDefault || !d.active) {
          <button
            type="button"
            mat-button
            [disabled]="actions.busy()"
            [attr.aria-label]="(d.active ? 'تعطيل القسم ' : 'تفعيل القسم ') + d.name"
            (click)="toggle(d)"
          >
            {{ d.active ? 'تعطيل' : 'تفعيل' }}
          </button>
        }
      </span>
    </ng-template>
  `,
  styles: `
    .pad {
      padding: var(--s-4);
    }
    .search {
      flex: 1 1 220px;
      max-inline-size: 320px;
    }
    .status {
      inline-size: 180px;
    }
    .actions {
      flex-wrap: nowrap;
      gap: var(--s-1);
    }
  `,
})
export class DepartmentsPage {
  protected readonly store = inject(DepartmentListStore);
  protected readonly actions = inject(DepartmentActions);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly search$ = new Subject<string>();
  protected readonly tableId = DEPARTMENTS_TABLE_ID;

  protected readonly activeFilter = computed(() =>
    String(this.store.query().filters?.active ?? ''),
  );
  protected readonly filtered = computed(
    () => !!(this.store.query().search?.trim() || this.activeFilter()),
  );
  protected readonly countLabel = computed(() =>
    this.store.loading() || this.store.error()
      ? ''
      : pluralAr(this.store.total(), {
          one: 'قسم واحد',
          two: 'قسمان',
          few: 'أقسام',
          many: 'قسمًا',
          zero: 'لا توجد أقسام',
        }),
  );

  private readonly nameTpl = viewChild.required<TemplateRef<CellContext<Department>>>('nameTpl');
  private readonly activeTpl =
    viewChild.required<TemplateRef<CellContext<Department>>>('activeTpl');
  private readonly actionsTpl =
    viewChild.required<TemplateRef<CellContext<Department>>>('actionsTpl');

  protected readonly columns = computed<readonly ColumnDef<Department>[]>(() => [
    { key: 'name', header: 'القسم', required: true, template: this.nameTpl() },
    { key: 'description', header: 'الوصف', hideOnMobile: true },
    {
      key: 'activeMemberCount',
      header: 'الموظفون النشطون',
      format: (d) =>
        pluralAr(d.activeMemberCount ?? 0, {
          one: 'موظف واحد',
          two: 'موظفان',
          few: 'موظفين',
          many: 'موظفًا',
          zero: 'لا يوجد موظفون',
        }),
    },
    { key: 'active', header: 'الحالة', template: this.activeTpl() },
    ...(this.auth.can('departments.manage')
      ? [
          {
            key: '_actions' as const,
            header: '',
            srHeader: 'الإجراءات',
            mobileLabel: 'الإجراءات',
            required: true,
            template: this.actionsTpl(),
          },
        ]
      : []),
  ]);

  constructor() {
    this.search$
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((q) => this.store.setSearch(q));
    redirectWhenForbidden(computed(() => (this.store.error() ? this.store.failure() : null)));
  }

  protected onSearch(event: Event): void {
    this.search$.next((event.target as HTMLInputElement).value);
  }

  protected onActive(value: string): void {
    this.store.setFilter('active', value || undefined);
  }

  protected open(department: Department): void {
    void this.router.navigate(['/departments', department.id]);
  }

  protected create(): void {
    this.actions.openForm(null).subscribe((changed) => this.refresh(changed));
  }

  protected edit(department: Department): void {
    this.actions.openForm(department.id).subscribe((changed) => this.refresh(changed));
  }

  protected toggle(department: Department): void {
    this.actions.toggleActive(department).subscribe((changed) => this.refresh(changed));
  }

  private refresh(changed: boolean): void {
    if (changed) this.store.reload();
  }
}
