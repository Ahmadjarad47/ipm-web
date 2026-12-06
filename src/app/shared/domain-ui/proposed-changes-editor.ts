import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { rxResource } from '@core/state/safe-resource';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { dateToIso, isoToDate } from '../util/date-field';
import { of } from 'rxjs';
import { ApprovalSubject } from '@domain/approvals/approval.models';
import { emptyPage, PagedResult } from '@core/models/entity.model';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { PRIORITY_LABELS, Priority, WorkItem } from '@domain/work-items/work-item.models';
import { Icon } from '../ui/icon/icon';

export type ProposedValues = Readonly<Record<string, string | number | null>>;

const LABELS: Readonly<Record<string, string>> = {
  name: 'الاسم',
  title: 'العنوان',
  description: 'الوصف',
  startDate: 'تاريخ البداية',
  endDate: 'تاريخ النهاية',
  dueDate: 'تاريخ الاستحقاق',
  ownerId: 'المالك',
  parentId: 'العمل الأب',
  priority: 'الأولوية',
  typeId: 'النوع',
  assigneeIds: 'المكلَّفون',
};

type Kind = 'text' | 'longtext' | 'date' | 'priority' | 'user' | 'type' | 'users' | 'parent';

const KINDS: Readonly<Record<string, Kind>> = {
  name: 'text',
  title: 'text',
  description: 'longtext',
  startDate: 'date',
  endDate: 'date',
  dueDate: 'date',
  priority: 'priority',
  ownerId: 'user',
  typeId: 'type',
  assigneeIds: 'users',
  parentId: 'parent',
};

interface Row {
  readonly field: string;
  readonly value: string;
}

/** Collects `proposedChanges` for a `sensitive.change` request: a protected field plus its new value. */
@Component({
  selector: 'app-proposed-changes-editor',
  imports: [FormsModule, MatButtonModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltip, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: grid; gap: var(--s-3); }
    .row { display: grid; grid-template-columns: 0.8fr 1.6fr auto; gap: var(--s-2); align-items: start; padding: var(--s-2); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface-2); }
    @media (max-width: 640px) { .row { grid-template-columns: 1fr; } }
    mat-form-field { display: block; width: 100%; }
    .err { color: var(--c-danger); font-size: var(--fs-xs); }
  `,
  template: `
    <strong id="pc-title">القيم المقترحة</strong>
    <p class="muted">اختر الحقل المحمي والقيمة الجديدة؛ لا تُطبَّق إلا بعد اكتمال الموافقة.</p>
    @for (r of rows(); track $index; let i = $index) {
      <div class="row">
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>الحقل</mat-label>
          <mat-select [attr.aria-label]="'الحقل ' + (i + 1)" [ngModel]="r.field" (ngModelChange)="patch(i, { field: $event, value: '' })">
            @for (f of availableFor(r.field); track f) {
              <mat-option [value]="f">{{ label(f) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <div>
          @switch (kind(r.field)) {
            @case ('longtext') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <textarea matInput rows="3" [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [ngModel]="r.value" (ngModelChange)="patch(i, { value: $event })"></textarea>
              </mat-form-field>
            }
            @case ('date') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <input matInput class="ltr" [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [matDatepicker]="picker" [value]="dates()[i]" (dateChange)="patch(i, { value: iso($event.value) })" />
                <mat-datepicker-toggle matIconSuffix [for]="picker" />
                <mat-datepicker #picker />
              </mat-form-field>
            }
            @case ('priority') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <mat-select [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [ngModel]="r.value" (ngModelChange)="patch(i, { value: $event })">
                  <mat-option value="">— اختر —</mat-option>
                  @for (p of priorities; track p) {
                    <mat-option [value]="p">{{ priorityLabels[p] }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            @case ('user') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <mat-select [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [ngModel]="r.value" (ngModelChange)="patch(i, { value: $event })">
                  <mat-option value="">— اختر —</mat-option>
                  @for (u of activeUsers(); track u.id) {
                    <mat-option [value]="u.id">{{ u.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            @case ('type') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <mat-select [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [ngModel]="r.value" (ngModelChange)="patch(i, { value: $event })">
                  <mat-option value="">— اختر —</mat-option>
                  @for (t of types.items(); track t.id) {
                    <mat-option [value]="t.id">{{ t.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            @case ('users') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>المكلَّفون الجدد</mat-label>
                <mat-select multiple [attr.aria-label]="'المكلَّفون الجدد'" [ngModel]="userSets()[i]" (ngModelChange)="setUsers(i, $event)">
                  @for (u of activeUsers(); track u.id) {
                    <mat-option [value]="u.id">{{ u.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            @case ('parent') {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <mat-select [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [ngModel]="r.value" (ngModelChange)="patch(i, { value: $event })">
                  <mat-option value="">— بلا أب —</mat-option>
                  @for (w of siblings(); track w.id) {
                    <mat-option [value]="w.id">{{ w.ref }} — {{ w.title }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            }
            @default {
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>القيمة الجديدة</mat-label>
                <input matInput [attr.aria-label]="'القيمة الجديدة ' + (i + 1)" [ngModel]="r.value" (ngModelChange)="patch(i, { value: $event })" />
              </mat-form-field>
            }
          }
          @if (errors()[r.field]; as e) {
            <span class="err" role="alert">{{ e }}</span>
          }
        </div>
        <button type="button" mat-icon-button [attr.aria-label]="'حذف الحقل ' + (i + 1)" matTooltip="حذف الحقل" [disabled]="rows().length === 1" (click)="remove(i)">
          <app-icon name="trash" [size]="15" />
        </button>
      </div>
    }
    @if (unused().length) {
      <div>
        <button type="button" mat-stroked-button (click)="add()"><app-icon name="plus" [size]="14" /> حقل آخر</button>
      </div>
    }
  `,
})
export class ProposedChangesEditor {
  /** Protected fields of the chosen template. */
  readonly fields = input.required<readonly string[]>();
  readonly subjectType = input.required<ApprovalSubject>();
  readonly subjectId = input.required<string>();
  /** Server validation details (field -> message) shown inline. */
  readonly errors = input<Readonly<Record<string, string>>>({});
  /** Values to send; only filled rows are included. */
  readonly value = model<ProposedValues>({});

  private readonly users = inject(UserLookup);
  protected readonly types = inject(WorkItemTypeLookup);
  private readonly workItems = inject(WorkItemsApi);

  protected readonly priorities = Object.keys(PRIORITY_LABELS) as Priority[];
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly activeUsers = computed(() => this.users.items().filter((u) => u.active));
  protected readonly rows = signal<readonly Row[]>([]);

  private readonly subject = rxResource<WorkItem | null, { type: ApprovalSubject; id: string }>({
    params: () => ({ type: this.subjectType(), id: this.subjectId() }),
    stream: ({ params }) => (params.type === 'work-item' ? this.workItems.getById(params.id) : of(null)),
    defaultValue: null,
  });

  private readonly siblingPage = rxResource<PagedResult<WorkItem>, string | undefined>({
    params: () => this.subject.value()?.projectId,
    stream: ({ params }) => (params ? this.workItems.list({ page: 1, pageSize: 100, filters: { projectId: params } }) : of(emptyPage<WorkItem>(100))),
    defaultValue: emptyPage<WorkItem>(100),
  });

  protected readonly siblings = computed(() => this.siblingPage.value().items.filter((w) => w.id !== this.subjectId()));
  protected readonly unused = computed(() => this.fields().filter((f) => !this.rows().some((r) => r.field === f)));

  constructor() {
    // (Re)seed rows whenever the protected-field list changes (e.g. another template was picked).
    effect(() => {
      const fields = this.fields();
      untracked(() => {
        const kept = this.rows().filter((r) => fields.includes(r.field));
        this.write(kept.length ? kept : fields[0] ? [{ field: fields[0], value: '' }] : []);
      });
    });
  }

  protected label(f: string): string {
    return LABELS[f] ?? f;
  }

  protected kind(f: string): Kind {
    return KINDS[f] ?? 'text';
  }

  protected availableFor(current: string): readonly string[] {
    return this.fields().filter((f) => f === current || !this.rows().some((r) => r.field === f));
  }

  protected csv(value: string): readonly string[] {
    return value.split(',').filter(Boolean);
  }

  protected add(): void {
    const next = this.unused()[0];
    if (next) this.write([...this.rows(), { field: next, value: '' }]);
  }

  protected remove(i: number): void {
    this.write(this.rows().filter((_, idx) => idx !== i));
  }

  protected patch(i: number, patch: Partial<Row>): void {
    this.write(this.rows().map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  protected readonly dates = computed(() => this.rows().map((r) => isoToDate(r.value)));
  protected readonly userSets = computed(() => this.rows().map((r) => this.csv(r.value)));

  protected iso(date: Date | null): string {
    return dateToIso(date) ?? '';
  }

  protected setUsers(i: number, ids: readonly string[]): void {
    this.patch(i, { value: [...new Set(ids)].sort().join(',') });
  }

  private write(rows: readonly Row[]): void {
    this.rows.set(rows);
    const out: Record<string, string | number | null> = {};
    for (const r of rows) {
      if (r.value !== '') out[r.field] = r.value;
    }
    this.value.set(out);
  }

}
