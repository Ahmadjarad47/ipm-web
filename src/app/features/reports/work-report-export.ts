import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectLookup } from '@domain/projects/project.api';
import { WorkReportApi } from '@domain/reports/report.api';
import { SettingsStore } from '@domain/settings/settings.api';
import { UserLookup } from '@domain/users/user.api';
import { pluralAr } from '@shared/util/plural-ar';
import { formatIsoDate, todayIso } from './report-filters.model';
import { RANGE_LABELS, rangeProblem, ReportRange, reportFileName, resolveRange } from './work-report.model';

/**
 * Downloads the work report as an Excel file: a ready-made month or a period of the user's own, for all projects, some of them, or one,
 * and for everyone or for one person (what they worked on across the chosen projects).
 */
@Component({
  selector: 'app-work-report-export',
  imports: [MatButtonModule, MatCheckbox, MatDatepickerModule, MatFormFieldModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="card card-body stack" aria-label="تنزيل تقرير العمل" (submit)="$event.preventDefault(); download()">
      <p class="muted">ملف Excel فيه ملخص لكل مشروع وقائمة بالأعمال التي أُنشئت أو تغيّرت حالتها أو تحدّثت خلال الفترة.</p>

      <div class="grid">
        <mat-form-field>
          <mat-label>الفترة</mat-label>
          <mat-select id="wr-range" [value]="range()" (selectionChange)="range.set(asRange($event.value)); datesTouched.set(false)">
            @for (r of ranges; track r.key) {
              <mat-option [value]="r.key">{{ r.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        @if (range() === 'custom') {
          <mat-form-field>
            <mat-label>من — إلى</mat-label>
            <mat-date-range-input [rangePicker]="rangePicker">
              <input matStartDate id="wr-from" dir="ltr" placeholder="من" [value]="fromDate()" (dateChange)="from.set(iso($event.value)); datesTouched.set(true)" />
              <input matEndDate id="wr-to" dir="ltr" placeholder="إلى" [value]="toDate()" (dateChange)="to.set(iso($event.value)); datesTouched.set(true)" />
            </mat-date-range-input>
            <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
            <mat-date-range-picker #rangePicker />
          </mat-form-field>
        }
        <mat-form-field>
          <mat-label>الشخص</mat-label>
          <mat-select id="wr-person" [value]="person()" (selectionChange)="person.set($event.value)">
            <mat-option value="">كل المكلَّفين</mat-option>
            @for (u of users.items(); track u.id) {
              <mat-option [value]="u.id">{{ u.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>

      <fieldset class="projects">
        <legend>المشاريع</legend>
        <mat-checkbox [checked]="allProjects()" (change)="toggleAll()">كل المشاريع المتاحة لي</mat-checkbox>
        @if (!allProjects()) {
          <div class="list" role="group" aria-label="اختر المشاريع">
            @for (p of projectOptions(); track p.id) {
              <mat-checkbox [checked]="chosen().has(p.id)" (change)="toggle(p.id)">{{ p.name }} <span class="muted ltr">{{ p.code }}</span></mat-checkbox>
            }
          </div>
        }
      </fieldset>

      @if (datesPending()) {
        <p class="muted" role="status">حدّد تاريخ البداية والنهاية لتفعيل زر التنزيل.</p>
      } @else if (problem(); as p) {
        <p class="err" role="alert">{{ p }}</p>
      } @else {
        <p class="muted" role="status">{{ summary() }}</p>
      }

      <div class="actions">
        <button type="submit" mat-flat-button [disabled]="!!problem() || busy()">{{ busy() ? 'جارٍ إعداد الملف…' : 'تنزيل التقرير (Excel)' }}</button>
      </div>
    </form>
  `,
  styles: `
    .stack { display: grid; gap: var(--s-4); }
    .grid { display: flex; flex-wrap: wrap; gap: var(--s-4); align-items: flex-end; }
    mat-form-field { min-width: 180px; }
    .projects { border: 1px solid var(--c-border); border-radius: var(--r-md); padding: var(--s-3) var(--s-4); display: grid; gap: var(--s-2); }
    .projects legend { font-weight: 600; padding-inline: var(--s-2); }
    .list { display: grid; gap: var(--s-1); max-height: 260px; overflow: auto; padding-block-start: var(--s-2); border-block-start: 1px solid var(--c-border); }
    .err { color: var(--c-danger); margin: 0; }
    .actions { display: flex; gap: var(--s-3); }
  `,
})
export class WorkReportExport {
  private readonly api = inject(WorkReportApi);
  private readonly settings = inject(SettingsStore);
  private readonly toast = inject(ToastService);
  private readonly projects = inject(ProjectLookup);
  protected readonly users = inject(UserLookup);

  protected readonly ranges = (Object.keys(RANGE_LABELS) as ReportRange[]).map((key) => ({ key, label: RANGE_LABELS[key] }));
  protected readonly range = signal<ReportRange>('last-month');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly person = signal('');
  protected readonly allProjects = signal(true);
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  /** A custom period is only reported as invalid once the user has touched its date fields. */
  protected readonly datesTouched = signal(false);

  protected readonly projectOptions = computed(() => this.projects.items());
  private readonly today = computed(() => todayIso(this.settings.value().timeZone));
  private readonly bounds = computed(() => resolveRange(this.range(), this.today(), { from: this.from(), to: this.to() }));

  protected readonly problem = computed(() => rangeProblem(this.bounds()) ?? (!this.allProjects() && this.chosen().size === 0 ? 'اختر مشروعًا واحدًا على الأقل.' : null));

  protected readonly datesPending = computed(() => this.range() === 'custom' && !this.datesTouched() && rangeProblem(this.bounds()) !== null);

  protected readonly summary = computed(() => {
    const { from, to } = this.bounds();
    const scope = this.allProjects() ? 'كل المشاريع المتاحة لي' : pluralAr(this.chosen().size, { one: 'مشروع واحد', two: 'مشروعان', few: 'مشاريع', many: 'مشروعًا' });
    const who = this.person() ? ` · ${this.users.get(this.person())?.name ?? ''}` : '';
    return `من ${formatIsoDate(from)} إلى ${formatIsoDate(to)} · ${scope}${who}`;
  });

  protected readonly fromDate = computed(() => isoToDate(this.from()));
  protected readonly toDate = computed(() => isoToDate(this.to()));

  protected iso(date: Date | null): string {
    return dateToIso(date) ?? '';
  }

  protected asRange(v: string): ReportRange {
    return this.ranges.find((r) => r.key === v)?.key ?? 'last-month';
  }

  protected toggleAll(): void {
    this.allProjects.update((v) => !v);
  }

  protected toggle(id: string): void {
    this.chosen.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected download(): void {
    if (this.problem() || this.busy()) return;
    const bounds = this.bounds();
    this.busy.set(true);
    this.api.download({ ...bounds, projectIds: this.allProjects() ? [] : [...this.chosen()], assigneeId: this.person() }).subscribe({
      next: (file) => {
        this.busy.set(false);
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = reportFileName(bounds);
        a.click();
        URL.revokeObjectURL(url);
        this.toast.success('تم تنزيل التقرير');
      },
      error: () => this.busy.set(false),
    });
  }
}
