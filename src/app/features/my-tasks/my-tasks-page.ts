import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { debounceTime, Subject } from 'rxjs';
import { ListCache } from '@core/state/list-cache';
import { rxResource } from '@core/state/safe-resource';
import { MyTasksApi } from '@domain/work-items/my-tasks.api';
import { MyTasksState, MyTasksSummary, PRIORITY_LABELS, Priority, TaskBucket } from '@domain/work-items/work-item.models';
import { PriorityBadge, StatusBadge, TypeChip } from '@shared/domain-ui/domain-ui';
import { AppDatePipe, RelativeTimePipe } from '@shared/pipes/pipes';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { KpiCard } from '@shared/ui/kpi-card/kpi-card';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Paginator } from '@shared/ui/paginator/paginator';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { TabItem, Tabs } from '@shared/ui/tabs/tabs';
import { formatNumber } from '@shared/util/format';
import { PluralForms, pluralAr } from '@shared/util/plural-ar';
import { groupByBucket, parsePriorities, toggle } from './my-tasks-groups';

const TASKS: PluralForms = { one: 'مهمة واحدة', two: 'مهمتان', few: 'مهام', many: 'مهمة', zero: 'لا مهام' };
const DEFAULT_PAGE_SIZE = 50;
const EMPTY_SUMMARY: MyTasksSummary = { open: 0, overdue: 0, dueToday: 0, dueThisWeek: 0, done: 0, byProject: [] };

/** «مهامي»: everything assigned to the signed-in user across projects, grouped by due date (open) or newest first (done). */
@Component({
  selector: 'app-my-tasks-page',
  imports: [
    RouterLink, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule, PageHeader, KpiCard, Tabs, EmptyState, ErrorState, Skeleton, Paginator, Icon,
    StatusBadge, TypeChip, PriorityBadge, AppDatePipe, RelativeTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-tasks-page.html',
  styleUrl: './my-tasks-page.scss',
})
export class MyTasksPage {
  private readonly api = inject(MyTasksApi);
  private readonly cache = inject(ListCache);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly snapshot = this.route.snapshot.queryParamMap;
  protected readonly tab = signal<MyTasksState>(this.snapshot.get('tab') === 'done' ? 'done' : 'open');
  protected readonly projectId = signal(this.snapshot.get('project') ?? '');
  protected readonly priorities = signal<readonly Priority[]>(parsePriorities(this.snapshot.get('priority')));
  protected readonly search = signal(this.snapshot.get('q') ?? '');
  protected readonly page = signal(Math.max(1, Number(this.snapshot.get('page')) || 1));
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);

  protected readonly priorityOptions = (Object.keys(PRIORITY_LABELS) as Priority[]).map((key) => ({ key, label: PRIORITY_LABELS[key] }));
  protected readonly fmt = formatNumber;

  private readonly searchInput$ = new Subject<string>();
  private readonly collapsed = signal<ReadonlySet<TaskBucket>>(new Set());

  protected readonly tasks = rxResource({
    params: () => ({ state: this.tab(), projectId: this.projectId(), priorities: this.priorities(), q: this.search(), page: this.page(), pageSize: this.pageSize() }),
    stream: ({ params }) =>
      this.cache.through(
        `my-tasks:${JSON.stringify(params)}`,
        this.api.list({ ...params, projectId: params.projectId || undefined, priorities: params.priorities.length ? params.priorities : undefined, q: params.q || undefined }),
      ),
  });

  /** Kept across reloads so the KPIs and tab counts do not blink while another tab or filter loads. */
  private readonly lastSummary = signal<MyTasksSummary>(EMPTY_SUMMARY);
  protected readonly summary = this.lastSummary.asReadonly();
  protected readonly summaryKnown = signal(false);

  /** The first load failed: there are no numbers to show, and nothing is loading. */
  protected readonly summaryFailed = computed(() => !this.summaryKnown() && !!this.tasks.error());

  protected readonly items = computed(() => (this.tasks.hasValue() ? this.tasks.value()!.page.items : []));
  protected readonly total = computed(() => (this.tasks.hasValue() ? this.tasks.value()!.page.total : 0));
  protected readonly groups = computed(() => groupByBucket(this.items()).map((g) => ({ ...g, count: pluralAr(g.items.length, TASKS), collapsed: this.collapsed().has(g.bucket) })));

  protected readonly tabs = computed<readonly TabItem<MyTasksState>[]>(() => [
    { key: 'open', label: this.summaryKnown() ? `مفتوحة (${formatNumber(this.summary().open)})` : 'مفتوحة' },
    { key: 'done', label: this.summaryKnown() ? `منجزة (${formatNumber(this.summary().done)})` : 'منجزة' },
  ]);

  protected readonly filtersActive = computed(() => !!this.projectId() || this.priorities().length > 0 || !!this.search());
  protected readonly loadingFirst = computed(() => this.tasks.isLoading() && !this.tasks.hasValue());
  /** Nothing assigned at all (no filter narrowing the list), as opposed to nothing matching the filters. */
  protected readonly nothingAssigned = computed(() => !this.filtersActive() && this.summaryKnown() && this.summary().open + this.summary().done === 0);

  constructor() {
    effect(() => {
      if (this.tasks.hasValue()) {
        this.lastSummary.set(this.tasks.value()!.summary);
        this.summaryKnown.set(true);
      }
    });
    effect(() => {
      void this.router.navigate([], {
        relativeTo: this.route,
        replaceUrl: true,
        queryParams: {
          tab: this.tab() === 'done' ? 'done' : null,
          project: this.projectId() || null,
          priority: this.priorities().join(',') || null,
          q: this.search() || null,
          page: this.page() > 1 ? this.page() : null,
        },
      });
    });
    this.searchInput$.pipe(debounceTime(300), takeUntilDestroyed(inject(DestroyRef))).subscribe((q) => {
      this.search.set(q.trim());
      this.page.set(1);
    });
  }

  protected setTab(tab: MyTasksState): void {
    this.tab.set(tab);
    this.page.set(1);
  }

  protected setProject(id: string): void {
    this.projectId.set(this.projectId() === id ? '' : id);
    this.page.set(1);
  }

  protected togglePriority(p: Priority): void {
    this.priorities.update((list) => toggle(list, p));
    this.page.set(1);
  }

  protected onSearch(event: Event): void {
    this.searchInput$.next((event.target as HTMLInputElement).value);
  }

  protected resetFilters(): void {
    this.projectId.set('');
    this.priorities.set([]);
    this.search.set('');
    this.page.set(1);
  }

  protected toggleGroup(bucket: TaskBucket): void {
    this.collapsed.update((s) => {
      const next = new Set(s);
      if (!next.delete(bucket)) next.add(bucket);
      return next;
    });
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }
}
