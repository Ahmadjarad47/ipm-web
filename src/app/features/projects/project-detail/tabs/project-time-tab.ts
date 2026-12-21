import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { rxResource } from '@core/state/safe-resource';
import { ProjectSummary } from '@domain/projects/project.models';
import { TimeEntriesApi } from '@domain/time/time.api';
import { TimeEntryPage } from '@domain/time/time.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { BoardItem } from '@domain/work-items/work-item.models';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Paginator } from '@shared/ui/paginator/paginator';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { EMPTY_TIME_FILTERS, hasTimeFilters, projectTimeQuery, ProjectTimeFilters, timeRangeProblem } from './time-filters';

const EMPTY_PAGE: TimeEntryPage = { items: [], page: 1, pageSize: 20, total: 0, totalHours: 0 };

/** «الوقت» tab of a project: the time logged on its work items, filtered by person and period, with the total hours. */
@Component({
  selector: 'app-project-time-tab',
  imports: [MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, RouterLink, EmptyState, ErrorState, Icon, Paginator, Skeleton, AppDatePipe, UserNamePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="filters" role="search" aria-label="تصفية الوقت المسجّل">
      @if (canViewAll()) {
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>الموظف</mat-label>
          <mat-select id="pt-user" [value]="filters().userId" (selectionChange)="patch({ userId: $event.value })">
            <mat-option [value]="null">الكل</mat-option>
            @for (u of people(); track u.id) { <mat-option [value]="u.id">{{ u.name }}</mat-option> }
          </mat-select>
        </mat-form-field>
      }
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>من</mat-label>
        <input matInput class="ltr" dir="ltr" id="pt-from" [matDatepicker]="fp" [value]="fromDate()" (dateChange)="patch({ from: iso($event.value) })" />
        <mat-datepicker-toggle matIconSuffix [for]="fp" />
        <mat-datepicker #fp />
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>إلى</mat-label>
        <input matInput class="ltr" dir="ltr" id="pt-to" [matDatepicker]="tp" [value]="toDate()" (dateChange)="patch({ to: iso($event.value) })" />
        <mat-datepicker-toggle matIconSuffix [for]="tp" />
        <mat-datepicker #tp />
      </mat-form-field>
      @if (hasFilters()) {
        <button type="button" mat-button (click)="clear()"><app-icon name="close" [size]="14" /> مسح الفلاتر</button>
      }
      <span class="spacer"></span>
      <div class="total" role="status">
        <app-icon name="clock" [size]="16" /> المجموع: <strong class="ltr">{{ totalText() }}</strong>
        @if (!canViewAll()) { <small class="muted">(سجلاتك فقط)</small> }
      </div>
    </div>
    @if (rangeProblem(); as p) { <p class="error-text" role="alert">{{ p }}</p> }

    @if (entries.error()) {
      <app-error-state title="تعذّر تحميل الوقت المسجّل" (retry)="entries.reload()" />
    } @else if (entries.isLoading() && !page().items.length) {
      <app-skeleton variant="table" [count]="4" />
    } @else if (!page().items.length) {
      <app-empty-state icon="clock" title="لا يوجد وقت مسجّل" [text]="hasFilters() ? 'لا توجد سجلات تطابق الفلاتر.' : 'يُسجَّل الوقت من تبويب «الوقت» في كل عمل.'" />
    } @else {
      <div class="scroll">
        <table class="ttable">
          <caption class="sr-only">الوقت المسجّل في المشروع</caption>
          <thead>
            <tr>
              <th scope="col">التاريخ</th>
              <th scope="col">الموظف</th>
              <th scope="col">العمل</th>
              <th scope="col">النشاط</th>
              <th scope="col" class="num">الساعات</th>
              <th scope="col">ملاحظة</th>
            </tr>
          </thead>
          <tbody>
            @for (e of page().items; track e.id) {
              <tr>
                <td class="nowrap">{{ e.spentOn | appDate }}</td>
                <td>{{ e.userName || (e.userId | userName) }}</td>
                <td>
                  @if (itemOf(e.workItemId); as w) {
                    <a [routerLink]="['/work-items', e.workItemId]"><span class="ltr">{{ w.ref }}</span> {{ w.title }}</a>
                  } @else {
                    <a [routerLink]="['/work-items', e.workItemId]">فتح العمل</a>
                  }
                </td>
                <td>{{ e.activityName || '—' }}</td>
                <td class="num ltr">{{ e.hours }}</td>
                <td class="comment" dir="auto">{{ e.comment || '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-paginator [page]="pageIndex()" [pageSize]="pageSize()" [total]="page().total" (pageChange)="pageIndex.set($event)" (pageSizeChange)="setPageSize($event)" />
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-3); }
    .filters { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); }
    .filters mat-form-field { inline-size: min(100%, 200px); }
    .total { display: inline-flex; align-items: center; gap: var(--s-2); }
    .scroll { overflow-x: auto; }
    .ttable { inline-size: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ttable th, .ttable td { padding: var(--s-2) var(--s-3); border-bottom: 1px solid var(--c-border); text-align: start; vertical-align: top; }
    .ttable th { color: var(--c-text-2); font-weight: 600; background: var(--c-surface-2); }
    .ttable .num { text-align: end; }
    .nowrap { white-space: nowrap; }
    .comment { max-inline-size: 320px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--c-text-2); }
    small { font-size: var(--fs-xs); }
  `,
})
export class ProjectTimeTab {
  private readonly api = inject(TimeEntriesApi);
  private readonly workItems = inject(WorkItemsApi);
  private readonly auth = inject(AuthService);
  private readonly users = inject(UserLookup);

  readonly project = input.required<ProjectSummary>();

  protected readonly filters = signal<ProjectTimeFilters>(EMPTY_TIME_FILTERS);
  protected readonly pageSize = signal(20);
  /** Back to the first page whenever the filters or the page size change. */
  protected readonly pageIndex = linkedSignal<unknown, number>({ source: () => [this.filters(), this.pageSize()], computation: () => 1 });

  protected readonly canViewAll = computed(() => this.auth.canAny(['time.view', 'time.manage'], this.project().id));
  protected readonly hasFilters = computed(() => hasTimeFilters(this.filters()));
  protected readonly rangeProblem = computed(() => timeRangeProblem(this.filters()));
  protected readonly fromDate = computed(() => isoToDate(this.filters().from));
  protected readonly toDate = computed(() => isoToDate(this.filters().to));
  protected readonly people = computed(() =>
    this.project()
      .members.map((m) => this.users.get(m.userId))
      .filter((u): u is NonNullable<typeof u> => !!u)
      .sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  );

  protected readonly entries = rxResource({
    params: () => (this.rangeProblem() ? undefined : projectTimeQuery(this.project().id, this.filters(), this.pageIndex(), this.pageSize())),
    stream: ({ params }) => this.api.list(params),
    defaultValue: EMPTY_PAGE,
  });
  protected readonly page = computed(() => (this.rangeProblem() ? EMPTY_PAGE : this.entries.value()));
  protected readonly totalText = computed(() => `${this.page().totalHours} س`);

  /** Reference and title of the project's work items, to name the entries (one call for the whole project). */
  private readonly board = rxResource({
    params: () => this.project().id,
    stream: ({ params }) => (this.auth.can('tasks.view', params) ? this.workItems.board(params) : of([] as readonly BoardItem[])),
    defaultValue: [] as readonly BoardItem[],
  });
  private readonly itemsById = computed(() => new Map(this.board.value().map((w) => [w.id, w])));

  protected itemOf(id: string): BoardItem | undefined {
    return this.itemsById().get(id);
  }

  protected iso(value: Date | null): string | null {
    return dateToIso(value);
  }

  protected patch(change: Partial<ProjectTimeFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
  }

  protected clear(): void {
    this.filters.set(EMPTY_TIME_FILTERS);
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
  }
}
