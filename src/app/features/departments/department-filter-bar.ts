import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { STATUS_CATEGORIES, STATUS_CATEGORY_LABELS } from '@domain/workflow/workflow.models';
import { Icon } from '@shared/ui/icon/icon';
import {
  DEPARTMENT_PERIOD_LABELS,
  DepartmentFilters,
  DepartmentPeriod,
  hasWorkFilters,
  isInvalidRange,
} from './department-filters';
import { DepartmentOptions, FilterOption } from './department-options';

/** Keeps a chosen value visible (under a stand-in label) while its option is not, or not yet, in the list. */
function withChosen(
  options: readonly FilterOption[],
  chosen: string,
  standIn: string,
): readonly FilterOption[] {
  return !chosen || options.some((o) => o.id === chosen)
    ? options
    : [...options, { id: chosen, label: standIn }];
}

/** Project, employee, status category and period: shared by the dashboard and the archive. */
@Component({
  selector: 'app-department-filter-bar',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="card card-body fbar"
      aria-label="مرشحات أعمال القسم"
      (submit)="$event.preventDefault()"
    >
      <div class="field">
        <label for="df-project">المشروع</label>
        <select
          id="df-project"
          class="select"
          [attr.aria-busy]="options.projectsLoading()"
          (change)="changed.emit({ projectId: value($event) })"
        >
          <option value="" [selected]="!filters().projectId">
            {{ options.projectsLoading() ? 'جارٍ تحميل المشاريع…' : 'كل المشاريع المتاحة لي' }}
          </option>
          @for (p of projects(); track p.id) {
            <option [value]="p.id" [selected]="p.id === filters().projectId">{{ p.label }}</option>
          }
        </select>
      </div>
      <div class="field">
        <label for="df-user">الموظف</label>
        <select
          id="df-user"
          class="select"
          [attr.aria-busy]="options.employeesLoading()"
          (change)="changed.emit({ assigneeId: value($event) })"
        >
          <option value="" [selected]="!filters().assigneeId">
            {{ options.employeesLoading() ? 'جارٍ تحميل الموظفين…' : 'كل الموظفين' }}
          </option>
          @for (u of employees(); track u.id) {
            <option [value]="u.id" [selected]="u.id === filters().assigneeId">{{ u.label }}</option>
          }
        </select>
      </div>
      <div class="field">
        <label for="df-category">فئة الحالة</label>
        <select id="df-category" class="select" (change)="onCategory($event)">
          <option value="" [selected]="!filters().category">كل الفئات</option>
          @for (c of categories; track c.key) {
            <option [value]="c.key" [selected]="c.key === filters().category">{{ c.label }}</option>
          }
        </select>
      </div>
      <div class="field">
        <label for="df-period">الفترة</label>
        <select id="df-period" class="select" (change)="onPeriod($event)">
          @for (p of periods; track p.key) {
            <option [value]="p.key" [selected]="p.key === filters().period">{{ p.label }}</option>
          }
        </select>
      </div>
      @if (filters().period === 'custom') {
        <div class="field">
          <label for="df-from">من</label>
          <input
            id="df-from"
            type="date"
            class="input"
            dir="ltr"
            [value]="filters().from"
            [attr.max]="filters().to || null"
            [attr.aria-invalid]="invalidRange() ? 'true' : null"
            [attr.aria-describedby]="invalidRange() ? 'df-range-err' : null"
            (change)="changed.emit({ from: value($event) })"
          />
        </div>
        <div class="field">
          <label for="df-to">إلى</label>
          <input
            id="df-to"
            type="date"
            class="input"
            dir="ltr"
            [value]="filters().to"
            [attr.min]="filters().from || null"
            [attr.aria-invalid]="invalidRange() ? 'true' : null"
            [attr.aria-describedby]="invalidRange() ? 'df-range-err' : null"
            (change)="changed.emit({ to: value($event) })"
          />
        </div>
      }
      <button
        type="button"
        class="btn btn--ghost btn--sm reset"
        [disabled]="!filtersActive()"
        (click)="reset.emit()"
      >
        إعادة ضبط
      </button>
      @if (invalidRange()) {
        <p id="df-range-err" class="error-text full" role="alert">
          تاريخ «من» يجب ألا يكون بعد تاريخ «إلى».
        </p>
      }
      @if (options.employeesError()) {
        <p class="row full" role="alert">
          <span class="error-text">تعذّر تحميل قائمة الموظفين.</span>
          <button type="button" class="btn btn--ghost btn--sm" (click)="options.reloadEmployees()">
            <app-icon name="refresh" [size]="15" /> إعادة المحاولة
          </button>
        </p>
      }
      @if (options.projectsError()) {
        <p class="row full" role="alert">
          <span class="error-text">تعذّر تحميل قائمة المشاريع.</span>
          <button type="button" class="btn btn--ghost btn--sm" (click)="options.reloadProjects()">
            <app-icon name="refresh" [size]="15" /> إعادة المحاولة
          </button>
        </p>
      }
    </form>
  `,
  styles: `
    .fbar {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--s-4);
      margin-block-end: var(--s-4);
    }
    .field {
      min-inline-size: 150px;
    }
    .full {
      flex-basis: 100%;
      margin: 0;
    }
    @media (max-width: 639px) {
      .field,
      .reset {
        flex: 1 1 100%;
        min-inline-size: 0;
      }
    }
  `,
})
export class DepartmentFilterBar {
  protected readonly options = inject(DepartmentOptions);

  readonly filters = input.required<DepartmentFilters>();
  readonly changed = output<Partial<DepartmentFilters>>();
  /** Clears the shared filters (the archive's own search is left alone). */
  readonly reset = output<void>();

  protected readonly periods = (Object.keys(DEPARTMENT_PERIOD_LABELS) as DepartmentPeriod[]).map(
    (key) => ({ key, label: DEPARTMENT_PERIOD_LABELS[key] }),
  );
  protected readonly categories = STATUS_CATEGORIES.map((key) => ({
    key,
    label: STATUS_CATEGORY_LABELS[key],
  }));
  protected readonly projects = computed(() =>
    withChosen(this.options.projectOptions(), this.filters().projectId, 'المشروع المحدّد'),
  );
  protected readonly employees = computed(() =>
    withChosen(this.options.employees(), this.filters().assigneeId, 'الموظف المحدّد'),
  );
  protected readonly invalidRange = computed(() => isInvalidRange(this.filters()));
  protected readonly filtersActive = computed(() => hasWorkFilters(this.filters()));

  protected value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected onCategory(event: Event): void {
    const value = this.value(event);
    this.changed.emit({ category: STATUS_CATEGORIES.find((c) => c === value) ?? '' });
  }

  protected onPeriod(event: Event): void {
    const value = this.value(event);
    this.changed.emit({ period: this.periods.find((p) => p.key === value)?.key ?? 'all' });
  }
}
