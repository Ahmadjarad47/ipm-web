import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { PageTitle } from '@core/layout/title-strategy';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentsApi } from '@domain/departments/department.api';
import { Department, DepartmentWorkFilter } from '@domain/departments/department.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { UserLookup } from '@domain/users/user.api';
import { Badge } from '@shared/ui/badge/badge';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { TabItem, Tabs } from '@shared/ui/tabs/tabs';
import { orgToday } from '@shared/util/org-date';
import { DepartmentActions } from './department-actions';
import { DepartmentArchive } from './department-archive';
import { DepartmentDashboard } from './department-dashboard';
import { apiErrorOf, redirectWhenForbidden } from './department-errors';
import { DepartmentFilterBar } from './department-filter-bar';
import {
  DEFAULT_DEPARTMENT_FILTERS,
  DepartmentFilters,
  departmentFiltersFromQuery,
  departmentFiltersToQuery,
  hasWorkFilters,
  isInvalidRange,
  toDepartmentWorkFilter,
} from './department-filters';
import { DepartmentMembers } from './department-members';
import { DepartmentStructure } from './department-structure/department-structure';
import { DepartmentOptions } from './department-options';

type DetailTab = 'dashboard' | 'archive' | 'members' | 'structure';

/** `loading` while the caller's own department is not known yet. */
type WorkAccess = 'loading' | 'allowed' | 'denied';

/** For small plain objects built with a stable key order. */
function sameValue<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

@Component({
  selector: 'app-department-detail',
  imports: [
    MatButtonModule,
    RouterLink,
    PageHeader,
    Badge,
    Icon,
    Tabs,
    EmptyState,
    ErrorState,
    Skeleton,
    DepartmentFilterBar,
    DepartmentDashboard,
    DepartmentArchive,
    DepartmentMembers,
    DepartmentStructure,
  ],
  providers: [DepartmentOptions],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (failure()?.status === 404) {
      <app-empty-state icon="users" title="غير موجود" text="القسم المطلوب غير موجود.">
        <a mat-stroked-button routerLink="/departments">العودة إلى الأقسام</a>
      </app-empty-state>
    } @else if (department(); as d) {
      <app-page-header [title]="d.name" [crumbs]="crumbs()">
        @if (d.isDefault) {
          <app-badge tone="gold">الافتراضي</app-badge>
        }
        <app-badge [tone]="d.active ? 'success' : 'neutral'" [dot]="true">{{
          d.active ? 'نشط' : 'معطّل'
        }}</app-badge>
        @if (canManage()) {
          <button type="button" mat-stroked-button (click)="edit(d)">
            <app-icon name="edit" [size]="16" /> تعديل
          </button>
          @if (!d.isDefault || !d.active) {
            <button
              type="button"
              mat-flat-button
              [class.mat-danger]="d.active"
              [disabled]="actions.busy() || resource.isLoading()"
              [attr.aria-busy]="actions.busy()"
              (click)="toggle(d)"
            >
              {{ d.active ? 'تعطيل' : 'تفعيل' }}
            </button>
          }
        }
      </app-page-header>

      @if (resource.error()) {
        <div class="alert alert--danger block" role="alert">
          <app-icon class="alert__icon" name="alert" [size]="18" />
          <div class="alert__text">
            تعذّر تحديث بيانات القسم؛ ما تراه قد لا يكون الأحدث.
            <button type="button" mat-button (click)="resource.reload()">
              إعادة المحاولة
            </button>
          </div>
        </div>
      }
      @if (d.description) {
        <p class="block">{{ d.description }}</p>
      }
      @if (d.isDefault && canManage()) {
        <p class="muted block">القسم الافتراضي لا يمكن تعطيله.</p>
      }

      @switch (access()) {
        @case ('loading') {
          <app-skeleton variant="detail" [count]="4" />
        }
        @case ('denied') {
          <section class="card">
            <app-empty-state
              icon="shield"
              title="لا تملك صلاحية عرض أعمال هذا القسم"
              text="لوحة القسم وأرشيفه وموظفوه متاحة لمن يملك صلاحية عرض كل الأقسام، أو لموظفي القسم نفسه."
            />
          </section>
        }
        @default {
          <section class="card block">
            <app-tabs
              [tabs]="tabs()"
              [active]="active()"
              panelPrefix="dep-panel-"
              (activeChange)="setTab($event)"
            />
          </section>
          <div
            role="tabpanel"
            [id]="'dep-panel-' + active()"
            [attr.aria-labelledby]="'tab-' + active()"
          >
            @if (active() === 'members') {
              <app-department-members [departmentId]="d.id" />
            } @else if (active() === 'structure') {
              <app-department-structure [departmentId]="d.id" [active]="d.active" />
            } @else {
              <app-department-filter-bar
                [filters]="filters()"
                (changed)="patch($event)"
                (reset)="resetFilters()"
              />
              @if (!invalidRange()) {
                @if (active() === 'archive') {
                  <app-department-archive
                    [departmentId]="d.id"
                    [filter]="workFilter()"
                    [search]="filters().search"
                    [hideArchived]="filters().hideArchived"
                    [filtered]="filtered()"
                    (changed)="patch($event)"
                    (resetFilters)="resetAll()"
                  />
                } @else {
                  <app-department-dashboard
                    [departmentId]="d.id"
                    [filter]="workFilter()"
                    [filtered]="filtered()"
                    (resetFilters)="resetFilters()"
                  />
                }
              }
            }
          </div>
        }
      }
    } @else if (resource.error()) {
      <app-error-state
        title="تعذّر تحميل القسم"
        [correlationId]="failure()?.correlationId ?? null"
        (retry)="resource.reload()"
      />
    } @else {
      <app-skeleton variant="detail" [count]="5" />
    }
  `,
  styles: `
    .block {
      margin-block-end: var(--s-4);
    }
  `,
})
export class DepartmentDetail {
  /** Bound from the `:id` route param (withComponentInputBinding). */
  readonly id = input.required<string>();
  /** Bound from `?tab=`; unknown values fall back to the first tab. */
  readonly tab = input<string | undefined>(undefined);

  protected readonly actions = inject(DepartmentActions);
  private readonly api = inject(DepartmentsApi);
  private readonly auth = inject(AuthService);
  private readonly users = inject(UserLookup);
  private readonly settings = inject(SettingsStore);
  private readonly options = inject(DepartmentOptions);
  private readonly pageTitle = inject(PageTitle);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly resource = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.getById(params),
  });
  /** A failed or running refresh keeps the last good copy of the SAME department on screen. */
  protected readonly department = linkedSignal<Department | undefined, Department | undefined>({
    source: () => this.resource.value(),
    computation: (value, previous) =>
      value ?? (previous?.value?.id === this.id() ? previous.value : undefined),
  });
  protected readonly failure = computed(() => apiErrorOf(this.resource.error()));
  protected readonly canManage = computed(() => this.auth.can('departments.manage'));

  /**
   * Mirrors the server rule for the dashboard, archive and members: every department with `departments.view_all`, only
   * the caller's own with `departments.view`. When the own department cannot be told, the server decides.
   */
  protected readonly access = computed<WorkAccess>(() => {
    if (this.auth.can('departments.view_all')) return 'allowed';
    if (!this.auth.can('departments.view')) return 'denied';
    const own = this.users.get(this.auth.user()?.id)?.departmentId;
    if (own) return own === this.id() ? 'allowed' : 'denied';
    return this.users.loading() ? 'loading' : 'allowed';
  });

  protected readonly tabs = computed<readonly TabItem<DetailTab>[]>(() => [
    { key: 'dashboard', label: 'اللوحة' },
    { key: 'archive', label: 'الأرشيف' },
    { key: 'members', label: 'الموظفون', count: this.department()?.activeMemberCount ?? null },
    { key: 'structure', label: 'الهيكلية' },
  ]);
  protected readonly active = computed<DetailTab>(
    () => this.tabs().find((t) => t.key === this.tab())?.key ?? 'dashboard',
  );

  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  /** Edited here and written to the query string; a query string changed from outside replaces them. */
  protected readonly filters = linkedSignal<ParamMap, DepartmentFilters>({
    source: this.queryParams,
    computation: (params) => departmentFiltersFromQuery((k) => params.get(k)),
    equal: sameValue,
  });
  protected readonly filtered = computed(() => hasWorkFilters(this.filters()));
  protected readonly invalidRange = computed(() => isInvalidRange(this.filters()));
  /** Compared by value, so typing in the archive search does not reload what the shared filters feed. */
  protected readonly workFilter = computed<DepartmentWorkFilter>(
    () => toDepartmentWorkFilter(this.filters(), orgToday(this.settings.value().timeZone)),
    { equal: sameValue },
  );

  protected readonly crumbs = computed(() => [
    { label: 'الرئيسية', link: '/dashboard' },
    { label: 'الأقسام', link: '/departments' },
    { label: this.department()?.name ?? 'تفاصيل القسم' },
  ]);

  constructor() {
    redirectWhenForbidden(this.failure);
    // Names for the filters are requested only once the caller is known to have access.
    effect(() => {
      const id = this.department()?.id;
      const allowed = this.access() === 'allowed';
      untracked(() => this.options.departmentId.set(allowed && id ? id : null));
    });
    effect(() => {
      const queryParams = departmentFiltersToQuery(this.filters());
      untracked(
        () =>
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams,
            queryParamsHandling: 'merge',
            replaceUrl: true,
          }),
      );
    });
    effect(() => {
      const name = this.department()?.name;
      if (name) this.pageTitle.set(name);
    });
  }

  protected setTab(key: DetailTab): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: key === 'dashboard' ? null : key, folder: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected patch(change: Partial<DepartmentFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
  }

  /** The shared filters; what was typed in the archive search stays. */
  protected resetFilters(): void {
    this.filters.update((f) => ({
      ...DEFAULT_DEPARTMENT_FILTERS,
      search: f.search,
      hideArchived: f.hideArchived,
    }));
  }

  protected resetAll(): void {
    this.filters.set(DEFAULT_DEPARTMENT_FILTERS);
  }

  protected edit(department: Department): void {
    this.actions.openForm(department.id).subscribe((changed) => this.refresh(changed));
  }

  protected toggle(department: Department): void {
    this.actions.toggleActive(department).subscribe((changed) => this.refresh(changed));
  }

  private refresh(changed: boolean): void {
    if (changed) this.resource.reload();
  }
}
