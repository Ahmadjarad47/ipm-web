import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, TemplateRef, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { debounceTime, distinctUntilChanged, Subject } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { CanDirective } from '@core/auth/can.directive';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectLookup, ProjectsApi } from '@domain/projects/project.api';
import { favoritesFirst, ProjectSummary } from '@domain/projects/project.models';
import { UserLookup } from '@domain/users/user.api';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { StatusBadge } from '@shared/domain-ui/domain-ui';
import { ProjectHealthPill } from '@shared/domain-ui/project-health';
import { FavoriteStar } from '@shared/domain-ui/favorite-star';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { DataTable } from '@shared/ui/data-table/data-table';
import { CellContext, ColumnDef } from '@shared/ui/data-table/data-table.models';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { FiltersPanel } from '@shared/ui/filters-panel/filters-panel';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Paginator } from '@shared/ui/paginator/paginator';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { ProjectForm, ProjectFormData } from './project-form/project-form';
import { ActiveFilter, parseSort, queryToParams } from './project-list-query';
import { PROJECTS_TABLE_ID, ProjectListStore } from './project-list-store';
import { ProjectProgress } from './project-progress';
import { arrangeTree, mergeRows, TreeRow } from './project-tree';

type ViewMode = 'table' | 'cards';

const VIEW_KEY = 'ipm.projects.view';

const SORT_OPTIONS = [
  { value: 'name:asc', label: 'الاسم (أ - ي)' },
  { value: 'code:asc', label: 'الرمز' },
  { value: 'endDate:asc', label: 'الأقرب انتهاءً' },
  { value: 'endDate:desc', label: 'الأبعد انتهاءً' },
  { value: 'progress:desc', label: 'الأعلى تقدّمًا' },
  { value: 'progress:asc', label: 'الأقل تقدّمًا' },
] as const;

function loadView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'table';
  } catch {
    return 'table';
  }
}

@Component({
  selector: 'app-projects-page',
  imports: [
    MatButtonModule, MatButtonToggleModule, MatCardModule, MatCheckbox, MatChipsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltip,
    CanDirective, DataTable, FiltersPanel, PageHeader, Icon, StatusBadge, Badge, AppDatePipe, UserNamePipe,
    ProjectProgress, ProjectHealthPill, FavoriteStar, EmptyState, ErrorState, Skeleton, Paginator, RouterLink,
  ],
  providers: [ProjectListStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './projects-page.html',
  styleUrl: './projects-page.scss',
})
export class ProjectsPage {
  protected readonly store = inject(ProjectListStore);
  protected readonly tableId = PROJECTS_TABLE_ID;
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly projectLookup = inject(ProjectLookup);
  private readonly projectsApi = inject(ProjectsApi);
  private readonly statuses = inject(StatusLookup);
  private readonly users = inject(UserLookup);
  private readonly auth = inject(AuthService);
  private readonly search$ = new Subject<string>();
  /** Formats the date chips exactly like the table cells (Latin digits, org time zone). */
  private readonly appDate = new AppDatePipe();

  constructor() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed()).subscribe((s) => this.store.setSearch(s));

    // Keep the URL in sync with the query (replaceUrl: filters never pollute browser history).
    effect(() => {
      const params = queryToParams(this.store.query());
      void this.router.navigate([], { relativeTo: this.route, queryParams: params, queryParamsHandling: 'merge', replaceUrl: true });
    });

    // Deep link: /projects?create=true opens the create dialog once.
    if (this.route.snapshot.queryParamMap.get('create') === 'true' && this.auth.can('projects.create')) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { create: null }, queryParamsHandling: 'merge', replaceUrl: true });
      queueMicrotask(() => this.create());
    }
  }

  protected readonly view = signal<ViewMode>(loadView());
  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly sortValue = computed(() => {
    const s = this.store.query().sort;
    return s ? `${s.field}:${s.direction}` : '';
  });
  protected readonly sortKnown = computed(() => SORT_OPTIONS.some((o) => o.value === this.sortValue()));
  protected readonly projectStatuses = computed(() => this.statuses.items().filter((s) => s.scope === 'project'));
  protected readonly activeUsers = computed(() => this.users.items().filter((u) => u.active));
  protected readonly filters = computed(() => (this.store.query().filters ?? {}) as Readonly<Record<string, string | boolean | undefined>>);
  protected readonly endFromDate = computed(() => isoToDate(this.filters()['endFrom'] as string | undefined));
  protected readonly startToDate = computed(() => isoToDate(this.filters()['startTo'] as string | undefined));
  protected readonly search = computed(() => this.store.query().search ?? '');
  protected readonly showArchived = computed(() => this.filters()['archived'] !== false);
  protected readonly favoritesOnly = computed(() => this.filters()['favorite'] === true);
  /** Starred projects first when the user chose no sort of their own. */
  protected readonly rows = computed(() => (this.store.query().sort ? this.store.items() : favoritesFirst(this.store.items())));
  protected readonly firstLoad = computed(() => this.store.loading() && this.store.items().length === 0);

  /** Chips for every filter that differs from the default view. */
  protected readonly activeFilters = computed<readonly ActiveFilter[]>(() => {
    const f = this.filters();
    const list: ActiveFilter[] = [];
    const text = (key: string): string | undefined => (typeof f[key] === 'string' && f[key] ? (f[key] as string) : undefined);
    if (this.search()) list.push({ key: 'search', label: `بحث: ${this.search()}` });
    const status = text('statusId');
    if (status) list.push({ key: 'statusId', label: `الحالة: ${this.statuses.get(status)?.name ?? status}` });
    const owner = text('ownerId');
    if (owner) list.push({ key: 'ownerId', label: `المالك: ${this.users.nameOf(owner)}` });
    const member = text('memberId');
    if (member) list.push({ key: 'memberId', label: `العضو: ${this.users.nameOf(member)}` });
    if (this.favoritesOnly()) list.push({ key: 'favorite', label: 'المفضّلة فقط' });
    if (this.showArchived()) list.push({ key: 'archived', label: 'يشمل المؤرشف' });
    const endFrom = text('endFrom');
    if (endFrom) list.push({ key: 'endFrom', label: `المشاريع المنتهية في أو بعد ${this.appDate.transform(endFrom)}` });
    const startTo = text('startTo');
    if (startTo) list.push({ key: 'startTo', label: `المشاريع التي تبدأ في أو قبل ${this.appDate.transform(startTo)}` });
    return list;
  });

  /** Active filters that live in the «فلاتر» panel (search and status have their own fields in the toolbar). */
  private readonly panelFilters = computed(() => this.activeFilters().filter((f) => f.key !== 'search' && f.key !== 'statusId'));
  protected readonly panelCount = computed(() => this.panelFilters().length);

  /** Clears only what the panel shows; the toolbar's search and status stay. */
  protected clearPanel(): void {
    for (const f of this.panelFilters()) this.removeFilter(f);
  }

  // ---------- tree: sub-projects drawn under their parent ----------

  /** Parents the user folded. */
  protected readonly collapsed = signal<ReadonlySet<string>>(new Set());
  /** Sub-projects loaded on demand (they were on another page or filtered out), per parent. */
  private readonly loadedChildren = signal<Readonly<Record<string, readonly ProjectSummary[]>>>({});
  protected readonly loadingChildren = signal<ReadonlySet<string>>(new Set());
  protected readonly treeRows = computed(() =>
    arrangeTree(mergeRows(this.rows(), Object.values(this.loadedChildren()).flat()), this.collapsed()),
  );
  protected readonly tableRows = computed(() => this.treeRows().map((r) => r.project));
  private readonly treeMeta = computed(() => new Map(this.treeRows().map((r) => [r.project.id, r])));

  protected rowMeta(id: string): TreeRow | undefined {
    return this.treeMeta().get(id);
  }

  /** Folds or unfolds a parent; unfolding loads the sub-projects that are not shown yet. */
  protected toggleChildren(row: TreeRow): void {
    const id = row.project.id;
    if (row.expanded) {
      this.collapsed.update((s) => new Set([...s, id]));
      return;
    }
    this.collapsed.update((s) => new Set([...s].filter((x) => x !== id)));
    if (!row.missingChildren || this.loadingChildren().has(id)) return;
    this.loadingChildren.update((s) => new Set([...s, id]));
    this.projectsApi.children(id).subscribe({
      next: (children) => {
        this.loadedChildren.update((m) => ({ ...m, [id]: children }));
        this.loadingChildren.update((s) => new Set([...s].filter((x) => x !== id)));
      },
      error: () => this.loadingChildren.update((s) => new Set([...s].filter((x) => x !== id))),
    });
  }

  private readonly healthTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('healthTpl');
  private readonly statusTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('statusTpl');
  private readonly progressTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('progressTpl');
  private readonly ownerTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('ownerTpl');
  private readonly startTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('startTpl');
  private readonly endTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('endTpl');
  private readonly nameTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('nameTpl');
  private readonly codeTpl = viewChild.required<TemplateRef<CellContext<ProjectSummary>>>('codeTpl');

  protected readonly columns = computed<readonly ColumnDef<ProjectSummary>[]>(() => [
    { key: 'code', header: 'الرمز', sortable: true, width: '110px', template: this.codeTpl() },
    { key: 'name', header: 'المشروع', sortable: true, required: true, template: this.nameTpl() },
    { key: 'statusId', header: 'الحالة', sortable: true, template: this.statusTpl() },
    { key: 'health', header: 'حالة السير', template: this.healthTpl(), hideOnMobile: true },
    { key: 'progress', header: 'التقدّم', sortable: true, width: '180px', template: this.progressTpl() },
    { key: 'ownerId', header: 'المالك', sortable: true, template: this.ownerTpl() },
    { key: 'startDate', header: 'البداية', sortable: true, hideOnMobile: true, template: this.startTpl() },
    { key: 'endDate', header: 'النهاية', sortable: true, hideOnMobile: true, template: this.endTpl() },
  ]);

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected onSearch(event: Event): void {
    this.search$.next(this.value(event));
  }

  protected onSort(value: string): void {
    this.store.setSort(parseSort(value || null));
  }

  protected onFilter(key: 'statusId' | 'ownerId' | 'memberId' | 'endFrom' | 'startTo', value: string): void {
    this.store.setProjectFilter(key, value || undefined);
  }

  protected onDateFilter(key: 'endFrom' | 'startTo', date: Date | null): void {
    this.onFilter(key, dateToIso(date) ?? '');
  }

  /** Checked = show archived too (filter removed); unchecked = active projects only. */
  protected onArchived(checked: boolean): void {
    this.store.setProjectFilter('archived', checked ? undefined : false);
  }

  /** Checked = only my favorite projects (`favorite=true`). */
  protected onFavorites(checked: boolean): void {
    this.store.setProjectFilter('favorite', checked || undefined);
  }

  /** A star changed: read the page again so the order (and the favorites filter) follow. */
  protected onStarred(): void {
    this.store.reload();
  }

  protected removeFilter(filter: ActiveFilter): void {
    if (filter.key === 'search') this.store.setSearch('');
    else if (filter.key === 'archived') this.store.setProjectFilter('archived', false);
    else if (filter.key === 'favorite') this.store.setProjectFilter('favorite', undefined);
    else this.store.setProjectFilter(filter.key, undefined);
  }

  protected setView(mode: ViewMode): void {
    this.view.set(mode);
    try {
      localStorage.setItem(VIEW_KEY, mode);
    } catch {
      /* preference just does not persist */
    }
  }

  protected open(project: ProjectSummary): void {
    void this.router.navigate(['/projects', project.id]);
  }

  protected create(): void {
    this.dialog
      .open<ProjectForm, ProjectFormData, ProjectSummary>(ProjectForm, { data: {}, width: DIALOG_WIDTH.md })
      .afterClosed.subscribe((created) => {
        if (!created) return;
        this.toast.success('تم إنشاء المشروع');
        this.auth.refreshSession().subscribe();
        this.projectLookup.reload();
        this.store.reload();
      });
  }
}
