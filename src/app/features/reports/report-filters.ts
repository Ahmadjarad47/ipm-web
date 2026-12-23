import { ChangeDetectionStrategy, Component, computed, inject, model } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';
import { STATUS_CATEGORIES, STATUS_CATEGORY_LABELS, StatusCategory } from '@domain/workflow/workflow.models';
import { DEFAULT_FILTERS, PERIOD_LABELS, ReportFilters, ReportPeriod } from './report-filters.model';

/** Shared filters bar for both report tabs (FR-UI-07). */
@Component({
  selector: 'app-report-filters',
  imports: [MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="filter-strip" aria-label="مرشحات التقرير" (submit)="$event.preventDefault()">
      <mat-form-field>
        <mat-label>المشروع</mat-label>
        <mat-select id="rf-project" [value]="filters().projectId" (selectionChange)="patch({ projectId: val($event.value) })">
          <mat-option value="">كل المشاريع المتاحة لي</mat-option>
          @for (p of projectOptions(); track p.id) {
            <mat-option [value]="p.id">{{ p.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field>
        <mat-label>الفترة</mat-label>
        <mat-select id="rf-period" [value]="filters().period" (selectionChange)="patch({ period: asPeriod($event.value) })">
          @for (p of periods; track p.key) {
            <mat-option [value]="p.key">{{ p.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (filters().period === 'custom') {
        <mat-form-field class="range">
          <mat-label>من — إلى</mat-label>
          <mat-date-range-input [rangePicker]="rangePicker">
            <input matStartDate id="rf-from" dir="ltr" placeholder="من" [value]="fromDate()" (dateChange)="patch({ from: iso($event.value) })" />
            <input matEndDate id="rf-to" dir="ltr" placeholder="إلى" [value]="toDate()" (dateChange)="patch({ to: iso($event.value) })" />
          </mat-date-range-input>
          <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
          <mat-date-range-picker #rangePicker />
        </mat-form-field>
      }
      <mat-form-field>
        <mat-label>فئة الحالة</mat-label>
        <mat-select id="rf-cat" [value]="filters().category" (selectionChange)="patch({ category: asCategory($event.value) })">
          <mat-option value="">كل الفئات</mat-option>
          @for (c of categories; track c.key) {
            <mat-option [value]="c.key">{{ c.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field>
        <mat-label>المكلّف</mat-label>
        <mat-select id="rf-user" [value]="filters().assigneeId" (selectionChange)="patch({ assigneeId: val($event.value) })">
          <mat-option value="">الجميع</mat-option>
          @for (u of users.items(); track u.id) {
            <mat-option [value]="u.id">{{ u.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (active()) {
        <button type="button" mat-button (click)="reset()">إعادة ضبط</button>
      }
    </form>
  `,
})
export class ReportFiltersBar {
  protected readonly projects = inject(ProjectLookup);
  protected readonly users = inject(UserLookup);

  readonly filters = model.required<ReportFilters>();

  protected readonly projectOptions = computed(() => this.projects.items().filter((p) => !p.archived));
  protected readonly periods = (Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((key) => ({ key, label: PERIOD_LABELS[key] }));
  protected readonly categories = STATUS_CATEGORIES.map((key) => ({ key, label: STATUS_CATEGORY_LABELS[key] }));

  protected readonly fromDate = computed(() => isoToDate(this.filters().from));
  protected readonly toDate = computed(() => isoToDate(this.filters().to));

  protected readonly active = computed(() => {
    const f = this.filters();
    return (Object.keys(DEFAULT_FILTERS) as (keyof ReportFilters)[]).some((k) => f[k] !== DEFAULT_FILTERS[k]);
  });

  protected val(v: string): string {
    return v;
  }

  protected iso(date: Date | null): string {
    return dateToIso(date) ?? '';
  }

  protected asPeriod(v: string): ReportPeriod {
    return this.periods.find((p) => p.key === v)?.key ?? 'all';
  }

  protected asCategory(v: string): StatusCategory | '' {
    return STATUS_CATEGORIES.find((c) => c === v) ?? '';
  }

  protected patch(change: Partial<ReportFilters>): void {
    this.filters.update((f) => ({ ...f, ...change }));
  }

  protected reset(): void {
    this.filters.set(DEFAULT_FILTERS);
  }
}
