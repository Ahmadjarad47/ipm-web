import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, TemplateRef, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { MatCard } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime, distinctUntilChanged, Subject } from 'rxjs';
import { CanDirective } from '@core/auth/can.directive';
import { ToastService } from '@core/notifications/toast.service';
import { DepartmentLookup } from '@domain/departments/department.api';
import { RoleLookup, UsersApi } from '@domain/users/user.api';
import { User } from '@domain/users/user.models';
import { Badge } from '@shared/ui/badge/badge';
import { CellContext, ColumnDef } from '@shared/ui/data-table/data-table.models';
import { DataTable } from '@shared/ui/data-table/data-table';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { FiltersPanel } from '@shared/ui/filters-panel/filters-panel';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { pluralAr } from '@shared/util/plural-ar';
import { DepartmentLoadError } from './department-load-error';
import { UserCreateDialog } from './user-create-dialog';
import { UserDialog } from './user-dialog';
import { UserListStore } from './user-list.store';

@Component({
  selector: 'app-users-tab',
  imports: [MatButton, MatCard, MatFormFieldModule, MatInput, MatSelectModule, DataTable, FiltersPanel, Badge, Icon, CanDirective, EmptyState, ErrorState, Skeleton, DepartmentLoadError],
  providers: [UserListStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined">
      <div class="toolbar">
        <mat-form-field class="search">
          <mat-label>بحث</mat-label>
          <input matInput type="search" placeholder="الاسم أو اسم المستخدم أو البريد" aria-label="بحث في المستخدمين" (input)="search$.next($any($event.target).value)" />
        </mat-form-field>
        <mat-form-field>
          <mat-label>الحالة</mat-label>
          <mat-select aria-label="تصفية بحالة الحساب" [value]="filterValue('active')" (selectionChange)="setFilter('active', $event.value)">
            <mat-option value="">كل الحالات</mat-option>
            <mat-option value="true">نشط</mat-option>
            <mat-option value="false">معطّل</mat-option>
          </mat-select>
        </mat-form-field>
        <app-filters-panel label="فلاتر المستخدمين" [count]="panelCount()" (cleared)="clearPanel()">
          <mat-form-field class="wide">
            <mat-label>دور النظام</mat-label>
            <mat-select aria-label="تصفية بدور النظام" [value]="filterValue('systemRoleIds')" (selectionChange)="setFilter('systemRoleIds', $event.value)">
              <mat-option value="">كل الأدوار</mat-option>
              @for (r of systemRoles(); track r.id) {
                <mat-option [value]="r.id">{{ r.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field class="wide">
            <mat-label>القسم</mat-label>
            <mat-select aria-label="تصفية بالقسم" [disabled]="departmentsPending()" [value]="departmentFilter()" (selectionChange)="setFilter('departmentId', $event.value)">
              <mat-option value="">{{ departmentsPending() ? 'جارٍ تحميل الأقسام…' : 'كل الأقسام' }}</mat-option>
              @for (d of departmentOptions(); track d.id) {
                <mat-option [value]="d.id">{{ d.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </app-filters-panel>
        @if (departments.error()) {
          <app-department-load-error />
        }
        <span class="spacer"></span>
        <span class="muted" aria-live="polite">{{ countLabel() }}</span>
        <button *appCan="'roles.manage'" type="button" mat-flat-button (click)="create()">
          <app-icon name="plus" /> مستخدم جديد
        </button>
      </div>
      @if (store.error(); as err) {
        <app-error-state title="تعذّر تحميل المستخدمين" [text]="err" (retry)="store.reload()" />
      } @else if (store.loading() && !store.items().length) {
        <div class="pad"><app-skeleton variant="table" [count]="6" /></div>
      } @else if (store.isEmpty()) {
        <app-empty-state icon="users" title="لا يوجد مستخدمون مطابقون" text="جرّب تعديل البحث أو الفلاتر، أو أنشئ حسابًا جديدًا.">
          <button *appCan="'roles.manage'" type="button" mat-flat-button (click)="create()">
            <app-icon name="plus" /> مستخدم جديد
          </button>
        </app-empty-state>
      } @else {
        <app-data-table tableId="admin-users" [rows]="store.items()" [columns]="columns()" [loading]="store.loading()" [total]="store.total()"
          [page]="store.query().page" [pageSize]="store.query().pageSize" [sort]="store.query().sort" caption="المستخدمون"
          emptyTitle="لا يوجد مستخدمون" (sortChange)="store.setSort($event)" (pageChange)="store.setPage($event)"
          (pageSizeChange)="store.setPageSize($event)" (rowClick)="open($event)" />
      }
    </mat-card>

    <ng-template #nameTpl let-u>
      <span class="row"><strong>{{ u.name }}</strong></span>
    </ng-template>
    <ng-template #usernameTpl let-u><span class="ltr">{{ u.username }}</span></ng-template>
    <ng-template #emailTpl let-u><span class="ltr">{{ u.email }}</span></ng-template>
    <ng-template #rolesTpl let-u>
      <span class="row">
        @for (id of u.systemRoleIds; track id) {
          <app-badge tone="emerald">{{ roles.get(id)?.name ?? id }}</app-badge>
        } @empty {
          <span class="muted">—</span>
        }
      </span>
    </ng-template>
    <ng-template #departmentTpl let-u>
      @if (departments.get(u.departmentId); as d) {
        {{ d.name }}
        @if (!d.active) {
          <span class="muted">(معطّل)</span>
        }
      } @else {
        <span class="muted">{{ departmentsPending() ? 'جارٍ التحميل…' : '—' }}</span>
      }
    </ng-template>
    <ng-template #activeTpl let-u>
      <app-badge [tone]="u.active ? 'success' : 'neutral'" [dot]="true">{{ u.active ? 'نشط' : 'معطّل' }}</app-badge>
      @if (u.lockedOut) {
        <app-badge tone="warning" [dot]="true">مقفل</app-badge>
        <button *appCan="'permissions.assign'" type="button" mat-stroked-button (click)="unlock(u, $event)">
          <app-icon name="lock" /> فك القفل
        </button>
      }
    </ng-template>
  `,
  styles: `
    .pad { padding: var(--s-4); }
    @media (max-width: 640px) {
      .toolbar > mat-form-field.mat-mdc-form-field { flex: 1 1 100%; min-inline-size: 0; max-inline-size: none; }
    }
  `,
})
export class UsersTab {
  protected readonly store = inject(UserListStore);
  protected readonly roles = inject(RoleLookup);
  protected readonly departments = inject(DepartmentLookup);
  private readonly dialog = inject(DialogService);
  private readonly usersApi = inject(UsersApi);
  private readonly toast = inject(ToastService);

  protected readonly search$ = new Subject<string>();
  protected readonly countLabel = computed(() =>
    pluralAr(this.store.total(), { one: 'مستخدم واحد', two: 'مستخدمان', few: 'مستخدمين', many: 'مستخدمًا', zero: 'لا يوجد مستخدمون' }),
  );
  protected readonly systemRoles = computed(() => this.roles.items().filter((r) => r.scope === 'system'));
  /** The first load of the department names (a reload keeps showing the ones already there). */
  protected readonly departmentsPending = computed(
    () => this.departments.loading() && !this.departments.items().length,
  );
  protected readonly departmentFilter = computed(() => String(this.store.query().filters?.departmentId ?? ''));
  /** The list stays filtered when the names cannot be (re)loaded, so the chosen option stays, under a stand-in label. */
  protected readonly departmentOptions = computed(() => {
    const options = this.departments.items().map((d) => ({ id: d.id, label: d.active ? d.name : `${d.name} (معطّل)` }));
    const chosen = this.departmentFilter();
    return chosen && !this.departments.get(chosen) ? [...options, { id: chosen, label: 'القسم المحدّد' }] : options;
  });
  /** The email column is hidden unless the server returned at least one address (it is blanked without `roles.manage`). */
  private readonly hasEmail = computed(() => this.store.items().some((u) => !!u.email));

  private readonly nameTpl = viewChild.required<TemplateRef<CellContext<User>>>('nameTpl');
  private readonly usernameTpl = viewChild.required<TemplateRef<CellContext<User>>>('usernameTpl');
  private readonly emailTpl = viewChild.required<TemplateRef<CellContext<User>>>('emailTpl');
  private readonly rolesTpl = viewChild.required<TemplateRef<CellContext<User>>>('rolesTpl');
  private readonly departmentTpl = viewChild.required<TemplateRef<CellContext<User>>>('departmentTpl');
  private readonly activeTpl = viewChild.required<TemplateRef<CellContext<User>>>('activeTpl');

  protected readonly columns = computed<readonly ColumnDef<User>[]>(() => [
    { key: 'name', header: 'المستخدم', sortable: true, required: true, template: this.nameTpl() },
    { key: 'username', header: 'اسم المستخدم', sortable: true, template: this.usernameTpl(), hideOnMobile: true },
    { key: 'email', header: 'البريد', sortable: true, template: this.emailTpl(), hideOnMobile: true, hidden: !this.hasEmail() },
    { key: 'title', header: 'المسمى الوظيفي', sortable: true, hideOnMobile: true },
    { key: 'departmentId', header: 'القسم', template: this.departmentTpl() },
    { key: '_roles', header: 'أدوار النظام', template: this.rolesTpl() },
    { key: 'active', header: 'الحالة', sortable: true, template: this.activeTpl() },
  ]);

  constructor() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(inject(DestroyRef))).subscribe((q) => this.store.setSearch(q.trim()));
  }

  protected filterValue(field: 'active' | 'systemRoleIds'): string {
    return String(this.store.query().filters?.[field] ?? '');
  }

  /** Role and department, the two filters in the «فلاتر» panel. */
  protected readonly panelCount = computed(() => [this.store.query().filters?.systemRoleIds, this.store.query().filters?.departmentId].filter(Boolean).length);

  protected clearPanel(): void {
    this.setFilter('systemRoleIds', '');
    this.setFilter('departmentId', '');
  }

  protected setFilter(field: 'active' | 'systemRoleIds' | 'departmentId', value: string): void {
    this.store.setFilter(field, value || undefined);
  }

  /** Create an internal account; the dialog reloads the user lookup itself. */
  protected create(): void {
    this.dialog
      .open<UserCreateDialog, void, User>(UserCreateDialog, { width: DIALOG_WIDTH.md })
      .afterClosed.subscribe((created) => {
        if (created) this.store.reload();
      });
  }

  /** Lifts the sign-in lockout of a user straight from the list (the row click must not open the dialog). */
  protected unlock(user: User, event: Event): void {
    event.stopPropagation();
    this.usersApi.unlock(user.id).subscribe(() => {
      this.toast.success(`تم فك قفل حساب «${user.name}»`);
      this.store.reload();
    });
  }

  protected open(user: User): void {
    this.dialog
      .open<UserDialog, User, User>(UserDialog, { data: user, width: DIALOG_WIDTH.md })
      .afterClosed.subscribe(() => {
        this.store.reload();
      });
  }
}
