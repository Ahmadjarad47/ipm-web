import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentsApi } from '@domain/departments/department.api';
import { DepartmentWorkCount, DepartmentWorkFilter } from '@domain/departments/department.models';
import {
  STATUS_CATEGORIES,
  STATUS_CATEGORY_LABELS,
  StatusCategory,
} from '@domain/workflow/workflow.models';
import { DataTable } from '@shared/ui/data-table/data-table';
import { CellContext, ColumnDef } from '@shared/ui/data-table/data-table.models';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { KpiCard } from '@shared/ui/kpi-card/kpi-card';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { apiErrorOf, redirectWhenForbidden } from './department-errors';
import { DepartmentOptions } from './department-options';
import { keepWhileLoading } from './keep-while-loading';

/** Stable system categories map to semantic design tokens. */
const CATEGORY_COLORS: Record<StatusCategory, string> = {
  'not-started': 'var(--c-neutral)',
  active: 'var(--c-success)',
  blocked: 'var(--c-warning)',
  done: 'var(--c-info)',
  cancelled: 'var(--c-danger)',
};

interface CountRow extends DepartmentWorkCount {
  readonly id: string;
  readonly name: string;
  /** Set when the caller may open the project behind the row. */
  readonly link: string | null;
}

/** Counts of the work currently assigned to the department. */
@Component({
  selector: 'app-department-dashboard',
  imports: [RouterLink, KpiCard, DataTable, EmptyState, ErrorState, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (stats.error()) {
      <section class="card">
        <app-error-state
          title="تعذّر تحميل لوحة القسم"
          [correlationId]="failure()?.correlationId ?? null"
          (retry)="stats.reload()"
        />
      </section>
    } @else if (shown(); as s) {
      <p class="muted note">{{ scopeNote() }}</p>
      <div [class.busy]="stats.isLoading()" [attr.aria-busy]="stats.isLoading()">
        @if (!s.total) {
          <section class="card">
            @if (filtered()) {
              <app-empty-state
                icon="search"
                title="لا توجد أعمال مطابقة"
                text="لا يوجد عمل يطابق الفلاتر المختارة."
                actionLabel="إعادة ضبط الفلاتر"
                (action)="resetFilters.emit()"
              />
            } @else {
              <app-empty-state
                icon="list"
                title="لا توجد أعمال حالية"
                text="لا توجد أعمال مسندة حاليًا إلى أي من موظفي القسم. تجد الأعمال السابقة في الأرشيف."
              />
            }
          </section>
        } @else {
          <section class="grid grid--3 kpis" aria-label="مؤشرات القسم">
            <app-kpi-card label="إجمالي الأعمال" icon="list" [value]="s.total" />
            <app-kpi-card
              label="قيد الانتظار"
              icon="calendar"
              tone="gold"
              [value]="s.pending"
              hint="في فئة «لم يبدأ»."
            />
            <app-kpi-card
              label="قيد التنفيذ"
              icon="flow"
              tone="info"
              [value]="s.inProgress"
              hint="النشطة والمحجوبة."
            />
            <app-kpi-card label="منجزة" icon="checkCircle" [value]="s.completed" />
            <app-kpi-card
              label="متأخرة"
              icon="alert"
              tone="danger"
              [value]="s.overdue"
              hint="مفتوحة وتجاوزت تاريخ الاستحقاق."
            />
            <app-kpi-card label="ملغاة" icon="close" tone="gold" [value]="s.cancelled" />
          </section>

          <section class="card card-body block" aria-labelledby="dd-categories">
            <h2 class="section-title" id="dd-categories">توزيع الأعمال حسب الفئة</h2>
            <ul class="bars">
              @for (b of categoryBars(); track b.key) {
                <li>
                  <span class="lbl">{{ b.label }}</span>
                  <span class="bar" aria-hidden="true">
                    <span [style.inline-size.%]="b.percent" [style.background]="b.color"></span>
                  </span>
                  <span class="num"
                    >{{ b.count }} <small class="muted">({{ b.percent }}%)</small></span
                  >
                </li>
              }
            </ul>
          </section>

          <div class="tables">
            <section class="card" aria-labelledby="dd-projects">
              <h2 class="section-title head" id="dd-projects">حسب المشروع</h2>
              <app-data-table
                [rows]="projectRows()"
                [columns]="projectColumns()"
                [clickable]="false"
                caption="أعمال القسم حسب المشروع"
                emptyTitle="لا توجد بيانات"
              />
            </section>
            <section class="card" aria-labelledby="dd-employees">
              <h2 class="section-title head" id="dd-employees">حسب الموظف</h2>
              <p class="muted shared">العمل المشترك يُحتسب لكل مكلَّف به.</p>
              <app-data-table
                [rows]="employeeRows()"
                [columns]="employeeColumns()"
                [clickable]="false"
                caption="أعمال القسم حسب الموظف"
                emptyTitle="لا توجد بيانات"
              />
            </section>
          </div>
        }
      </div>
    } @else {
      <app-skeleton variant="card" [count]="6" />
      <div class="block"><app-skeleton variant="table" [count]="4" /></div>
    }

    <ng-template #nameTpl let-row>
      @if (row.link) {
        <a [routerLink]="row.link">{{ row.name }}</a>
      } @else {
        <span>{{ row.name }}</span>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .busy {
      opacity: 0.6;
      transition: opacity 0.2s;
    }
    .note {
      margin: 0 0 var(--s-3);
      font-size: var(--fs-sm);
    }
    .kpis,
    .block {
      margin-block-end: var(--s-4);
    }
    .bars {
      display: grid;
      gap: var(--s-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .bars li {
      display: grid;
      grid-template-columns: 90px 1fr 90px;
      align-items: center;
      gap: var(--s-3);
      font-size: var(--fs-sm);
    }
    .bar {
      block-size: 8px;
      border-radius: var(--r-pill);
      background: var(--c-surface-2);
      overflow: hidden;
    }
    .bar span {
      display: block;
      block-size: 100%;
      border-radius: inherit;
    }
    .num {
      text-align: end;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .tables {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: var(--s-4);
    }
    .head {
      margin: 0;
      padding: var(--s-4) var(--s-4) var(--s-2);
    }
    .shared {
      margin: 0;
      padding-inline: var(--s-4);
      font-size: var(--fs-xs);
    }
    @media (max-width: 1000px) {
      .tables {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class DepartmentDashboard {
  private readonly api = inject(DepartmentsApi);
  private readonly auth = inject(AuthService);
  private readonly options = inject(DepartmentOptions);

  readonly departmentId = input.required<string>();
  readonly filter = input.required<DepartmentWorkFilter>();
  readonly filtered = input(false);
  readonly resetFilters = output<void>();

  private readonly request = computed(() => ({ id: this.departmentId(), filter: this.filter() }));
  protected readonly stats = rxResource({
    params: () => this.request(),
    stream: ({ params }) => this.api.stats(params.id, params.filter),
  });
  /** The previous counts stay (dimmed) while refiltering; a failure never renders as zero. */
  protected readonly shown = keepWhileLoading(this.stats);
  protected readonly failure = computed(() => apiErrorOf(this.stats.error()));

  /** Without a system-wide grant the server counts only the projects the caller may see. */
  protected readonly scopeNote = computed(() => {
    const base = 'الأعمال المسندة حاليًا إلى موظفي القسم، دون المؤرشفة';
    const all = this.auth.can('tasks.view') || this.auth.can('departments.tasks.view');
    return all ? `${base}.` : `${base}، ضمن المشاريع المتاحة لك فقط.`;
  });

  protected readonly categoryBars = computed(() => {
    const by = this.shown()?.byCategory ?? {};
    const total = STATUS_CATEGORIES.reduce((sum, c) => sum + (by[c] ?? 0), 0);
    return STATUS_CATEGORIES.map((c) => ({
      key: c,
      label: STATUS_CATEGORY_LABELS[c],
      count: by[c] ?? 0,
      percent: total ? Math.round(((by[c] ?? 0) / total) * 100) : 0,
      color: CATEGORY_COLORS[c],
    }));
  });

  protected readonly projectRows = computed<readonly CountRow[]>(() =>
    (this.shown()?.byProject ?? [])
      .map((p) => ({
        ...p,
        id: p.projectId,
        name: p.projectName,
        link: this.auth.can('projects.view', p.projectId) ? `/projects/${p.projectId}` : null,
      }))
      .sort((a, b) => b.total - a.total),
  );

  protected readonly employeeRows = computed<readonly CountRow[]>(() =>
    (this.shown()?.byEmployee ?? [])
      .map((e) => ({
        ...e,
        id: e.userId,
        name: this.options.employeeName(e.userId),
        link: null,
      }))
      .sort((a, b) => b.total - a.total),
  );

  private readonly nameTpl = viewChild.required<TemplateRef<CellContext<CountRow>>>('nameTpl');

  protected readonly projectColumns = computed(() => this.countColumns('المشروع'));
  protected readonly employeeColumns = computed(() => this.countColumns('الموظف'));

  constructor() {
    redirectWhenForbidden(this.failure);
    effect(() => {
      const stats = this.shown();
      if (stats) untracked(() => this.options.learnProjects(stats.byProject));
    });
  }

  private countColumns(header: string): readonly ColumnDef<CountRow>[] {
    return [
      { key: 'name', header, template: this.nameTpl() },
      { key: 'total', header: 'الإجمالي' },
      { key: 'completed', header: 'المنجزة' },
      { key: 'overdue', header: 'المتأخرة' },
    ];
  }
}
