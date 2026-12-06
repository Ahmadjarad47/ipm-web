import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { dateToIso, isoToDate } from '@shared/util/date-field';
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
  imports: [Icon, MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      class="card card-body fbar"
      aria-label="مرشحات أعمال القسم"
      (submit)="$event.preventDefault()"
    >
      <mat-form-field>
        <mat-label>المشروع</mat-label>
        <mat-select
          id="df-project"
          [value]="filters().projectId"
          [attr.aria-busy]="options.projectsLoading()"
          (selectionChange)="changed.emit({ projectId: $event.value })"
        >
          <mat-option value="">
            {{ options.projectsLoading() ? 'جارٍ تحميل المشاريع…' : 'كل المشاريع المتاحة لي' }}
          </mat-option>
          @for (p of projects(); track p.id) {
            <mat-option [value]="p.id">{{ p.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field>
        <mat-label>الموظف</mat-label>
        <mat-select
          id="df-user"
          [value]="filters().assigneeId"
          [attr.aria-busy]="options.employeesLoading()"
          (selectionChange)="changed.emit({ assigneeId: $event.value })"
        >
          <mat-option value="">
            {{ options.employeesLoading() ? 'جارٍ تحميل الموظفين…' : 'كل الموظفين' }}
          </mat-option>
          @for (u of employees(); track u.id) {
            <mat-option [value]="u.id">{{ u.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field>
        <mat-label>فئة الحالة</mat-label>
        <mat-select id="df-category" [value]="filters().category" (selectionChange)="onCategory($event.value)">
          <mat-option value="">كل الفئات</mat-option>
          @for (c of categories; track c.key) {
            <mat-option [value]="c.key">{{ c.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field>
        <mat-label>الفترة</mat-label>
        <mat-select id="df-period" [value]="filters().period" (selectionChange)="onPeriod($event.value)">
          @for (p of periods; track p.key) {
            <mat-option [value]="p.key">{{ p.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (filters().period === 'custom') {
        <mat-form-field>
          <mat-label>من — إلى</mat-label>
          <mat-date-range-input [rangePicker]="rangePicker" [attr.aria-describedby]="invalidRange() ? 'df-range-err' : null">
            <input
              matStartDate
              id="df-from"
              dir="ltr"
              placeholder="من"
              [value]="fromDate()"
              [attr.aria-invalid]="invalidRange() ? 'true' : null"
              (dateChange)="changed.emit({ from: iso($event.value) })"
            />
            <input
              matEndDate
              id="df-to"
              dir="ltr"
              placeholder="إلى"
              [value]="toDate()"
              [attr.aria-invalid]="invalidRange() ? 'true' : null"
              (dateChange)="changed.emit({ to: iso($event.value) })"
            />
          </mat-date-range-input>
          <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
          <mat-date-range-picker #rangePicker />
        </mat-form-field>
      }
      <button
        type="button"
        mat-button
        class="reset"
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
          <button type="button" mat-button (click)="options.reloadEmployees()">
            <app-icon name="refresh" [size]="15" /> إعادة المحاولة
          </button>
        </p>
      }
      @if (options.projectsError()) {
        <p class="row full" role="alert">
          <span class="error-text">تعذّر تحميل قائمة المشاريع.</span>
          <button type="button" mat-button (click)="options.reloadProjects()">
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
    mat-form-field {
      min-inline-size: 170px;
    }
    .full {
      flex-basis: 100%;
      margin: 0;
    }
    @media (max-width: 639px) {
      mat-form-field,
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

  protected readonly fromDate = computed(() => isoToDate(this.filters().from));
  protected readonly toDate = computed(() => isoToDate(this.filters().to));

  protected iso(date: Date | null): string {
    return dateToIso(date) ?? '';
  }

  protected onCategory(value: string): void {
    this.changed.emit({ category: STATUS_CATEGORIES.find((c) => c === value) ?? '' });
  }

  protected onPeriod(value: string): void {
    this.changed.emit({ period: this.periods.find((p) => p.key === value)?.key ?? 'all' });
  }
}
