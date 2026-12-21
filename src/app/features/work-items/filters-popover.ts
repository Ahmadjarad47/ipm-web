import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { rxResource } from '@core/state/safe-resource';
import { AuthService } from '@core/auth/auth.service';
import { FilterValue } from '@core/models/entity.model';
import { ProjectLookup } from '@domain/projects/project.api';
import { favoritesFirst } from '@domain/projects/project.models';
import { VersionsApi } from '@domain/projects/version.api';
import { ProjectVersion, sortVersions } from '@domain/projects/version.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { Icon } from '@shared/ui/icon/icon';
import { dateToIso, isoToDate } from '@shared/util/date-field';
import { pluralAr } from '@shared/util/plural-ar';
import { asList, FilterMap } from './work-item-filters';
import { ltr, PRIORITY_OPTIONS, WORK_ITEM_COUNT } from './work-item-utils';

export interface PickedItem {
  readonly id: string;
  readonly ref: string;
}

/** How many matches the item picker loads. */
const PICKER_LIMIT = 20;

/** Search-as-you-type autocomplete of work items (by ref or title); emits the chosen item or `null` to clear. */
@Component({
  selector: 'app-item-filter-picker',
  imports: [MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-form-field>
      <mat-label>{{ label() }}</mat-label>
      <input
        matInput
        [id]="fieldId()"
        [matAutocomplete]="auto"
        autocomplete="off"
        placeholder="بحث بالمرجع أو العنوان"
        [attr.aria-label]="label() + ' — النتائج'"
        [value]="shown()"
        (input)="onType($event)"
      />
      <mat-autocomplete #auto="matAutocomplete" [displayWith]="display" (optionSelected)="onPick($event.option.value)">
        <mat-option value="">— بدون —</mat-option>
        @if (value() && !inResults()) {
          <mat-option [value]="value()">{{ valueLabel() }}</mat-option>
        }
        @for (c of results.value()?.items ?? []; track c.id) {
          <mat-option [value]="c.id">{{ ltr(c.ref) }} — {{ c.title }}</mat-option>
        }
        @if (results.isLoading()) {
          <mat-option disabled value="__loading">جارٍ التحميل…</mat-option>
        }
      </mat-autocomplete>
      @if (capped(); as hint) {
        <mat-hint>{{ hint }}</mat-hint>
      }
    </mat-form-field>
  `,
  styles: `mat-form-field { inline-size: 100%; }`,
})
export class ItemFilterPicker {
  private readonly api = inject(WorkItemsApi);

  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly value = input<string>('');
  readonly valueLabel = input<string>('');
  /** Limits the matches to one project (e.g. the work item an agenda item links to). */
  readonly projectId = input<string | null>(null);
  readonly picked = output<PickedItem | null>();

  protected readonly ltr = ltr;
  protected readonly search = signal('');
  /** What the user is typing; `null` while the box should show the picked item. */
  private readonly typed = signal<string | null>(null);
  protected readonly shown = computed(() => this.typed() ?? (this.value() ? ltr(this.valueLabel()) : ''));
  protected readonly results = rxResource({
    params: () => ({ search: this.search(), projectId: this.projectId() }),
    stream: ({ params }) => this.api.list({ page: 1, pageSize: PICKER_LIMIT, search: params.search, ...(params.projectId ? { filters: { projectId: params.projectId } } : {}) }),
  });
  protected readonly capped = computed(() => {
    const page = this.results.value();
    return page && page.total > page.items.length ? `يُعرض أول ${pluralAr(page.items.length, WORK_ITEM_COUNT)} فقط؛ اكتب في البحث لتضييق النتائج.` : '';
  });
  protected readonly inResults = computed(() => (this.results.value()?.items ?? []).some((i) => i.id === this.value()));

  /** The text put in the box when an option is chosen. */
  protected readonly display = (id: string | null): string => {
    if (!id) return '';
    const item = this.results.value()?.items.find((i) => i.id === id);
    return item ? ltr(item.ref) : ltr(this.valueLabel());
  };

  protected onType(event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.typed.set(text);
    this.search.set(text);
  }

  protected onPick(id: string): void {
    this.typed.set(null);
    const item = this.results.value()?.items.find((i) => i.id === id);
    this.picked.emit(item ? { id: item.id, ref: item.ref } : null);
  }
}

type Tri = 'any' | 'true' | 'false';
let nextId = 0;

/** «فلاتر» popover (FR-TSK-05, FR-REL-14). Every change is emitted at once; the page owns the state. */
@Component({
  selector: 'app-filters-popover',
  imports: [Icon, ItemFilterPicker, MatButtonModule, MatCheckbox, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatMenuModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" mat-stroked-button [matMenuTriggerFor]="menu" #trigger="matMenuTrigger">
      <app-icon name="filter" [size]="16" /> فلاتر
      @if (activeCount()) {
        <span class="count">{{ activeCount() }}</span>
        <span class="sr-only">فلاتر نشطة</span>
      }
    </button>
    <mat-menu #menu="matMenu" class="filters-menu" aria-label="الفلاتر">
      <div class="panel" (click)="$event.stopPropagation()" (keydown)="keep($event)">
        <div class="grid">
          <mat-form-field>
            <mat-label>المشروع</mat-label>
            <mat-select [id]="uid + '-f-project'" [value]="text1('projectId')" (selectionChange)="setValue('projectId', $event.value)">
              <mat-option value="">كل المشاريع</mat-option>
              @for (p of activeProjects(); track p.id) {
                <mat-option [value]="p.id">{{ ltr(p.code) }} — {{ p.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          @if (text1('projectId')) {
            <mat-form-field>
              <mat-label>الإصدار</mat-label>
              <mat-select [id]="uid + '-f-version'" [value]="text1('versionId')" (selectionChange)="setValue('versionId', $event.value)">
                <mat-option value="">كل الإصدارات</mat-option>
                @for (v of versions(); track v.id) {
                  <mat-option [value]="v.id">{{ v.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          }
          <mat-form-field>
            <mat-label>المسؤول</mat-label>
            <mat-select [id]="uid + '-f-accountable'" [value]="text1('accountableId')" (selectionChange)="setValue('accountableId', $event.value)">
              <mat-option value="">الكل</mat-option>
              @for (u of activeUsers(); track u.id) {
                <mat-option [value]="u.id">{{ u.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <fieldset class="group">
            <legend>النوع</legend>
            @for (t of activeTypes(); track t.id) {
              <mat-checkbox [checked]="has('typeId', t.id)" (change)="toggle('typeId', t.id)">{{ t.name }}</mat-checkbox>
            }
          </fieldset>

          <fieldset class="group">
            <legend>الحالة</legend>
            @for (s of statuses(); track s.id) {
              <mat-checkbox [checked]="has('statusId', s.id)" (change)="toggle('statusId', s.id)">{{ s.name }}</mat-checkbox>
            }
          </fieldset>

          <fieldset class="group">
            <legend>الأولوية</legend>
            @for (o of priorities; track o.value) {
              <mat-checkbox [checked]="has('priority', o.value)" (change)="toggle('priority', o.value)">{{ o.label }}</mat-checkbox>
            }
          </fieldset>

          <fieldset class="group scroll">
            <legend>المكلّف</legend>
            <mat-checkbox [checked]="flag('unassigned')" (change)="setFlag('unassigned', $event.checked)">غير مُكلَّف</mat-checkbox>
            <mat-checkbox [checked]="mine()" (change)="toggleMine($event.checked)">أعمالي</mat-checkbox>
            @for (u of activeUsers(); track u.id) {
              <mat-checkbox [checked]="has('assigneeIds', u.id)" (change)="toggle('assigneeIds', u.id)">{{ u.name }}</mat-checkbox>
            }
          </fieldset>

          <fieldset class="range">
            <legend>تاريخ الاستحقاق</legend>
            <mat-form-field>
              <mat-label>من</mat-label>
              <input matInput [id]="uid + '-f-due-from'" [matDatepicker]="dueFrom" [value]="dateOf('dueFrom')" (dateChange)="setDate('dueFrom', $event.value)" />
              <mat-datepicker-toggle matIconSuffix [for]="dueFrom" />
              <mat-datepicker #dueFrom />
            </mat-form-field>
            <mat-form-field>
              <mat-label>إلى</mat-label>
              <input matInput [id]="uid + '-f-due-to'" [matDatepicker]="dueTo" [value]="dateOf('dueTo')" (dateChange)="setDate('dueTo', $event.value)" />
              <mat-datepicker-toggle matIconSuffix [for]="dueTo" />
              <mat-datepicker #dueTo />
            </mat-form-field>
          </fieldset>

          <fieldset class="range">
            <legend>تاريخ الإنشاء</legend>
            <mat-form-field>
              <mat-label>من</mat-label>
              <input matInput [id]="uid + '-f-cr-from'" [matDatepicker]="crFrom" [value]="dateOf('createdFrom')" (dateChange)="setDate('createdFrom', $event.value)" />
              <mat-datepicker-toggle matIconSuffix [for]="crFrom" />
              <mat-datepicker #crFrom />
            </mat-form-field>
            <mat-form-field>
              <mat-label>إلى</mat-label>
              <input matInput [id]="uid + '-f-cr-to'" [matDatepicker]="crTo" [value]="dateOf('createdTo')" (dateChange)="setDate('createdTo', $event.value)" />
              <mat-datepicker-toggle matIconSuffix [for]="crTo" />
              <mat-datepicker #crTo />
            </mat-form-field>
          </fieldset>

          <app-item-filter-picker [fieldId]="uid + '-f-parent'" label="الأب" [value]="text1('parentId')" [valueLabel]="labelOf('parentId')" (picked)="setItem('parentId', $event)" />
          <app-item-filter-picker [fieldId]="uid + '-f-blocked-by'" label="محجوب بواسطة" [value]="text1('blockedBy')" [valueLabel]="labelOf('blockedBy')" (picked)="setItem('blockedBy', $event)" />
          <app-item-filter-picker [fieldId]="uid + '-f-blocking'" label="يحجب" [value]="text1('blocking')" [valueLabel]="labelOf('blocking')" (picked)="setItem('blocking', $event)" />

          <mat-form-field>
            <mat-label>له أعمال فرعية</mat-label>
            <mat-select [id]="uid + '-f-children'" [value]="tri('hasChildren')" (selectionChange)="setTri('hasChildren', $event.value)">
              <mat-option value="any">الكل</mat-option>
              <mat-option value="true">نعم</mat-option>
              <mat-option value="false">لا</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>له اعتماديات</mat-label>
            <mat-select [id]="uid + '-f-deps'" [value]="tri('hasDependency')" (selectionChange)="setTri('hasDependency', $event.value)">
              <mat-option value="any">الكل</mat-option>
              <mat-option value="true">نعم</mat-option>
              <mat-option value="false">لا</mat-option>
            </mat-select>
          </mat-form-field>

          <div class="group">
            <mat-checkbox [checked]="flag('unblocked')" (change)="setFlag('unblocked', $event.checked)">غير محجوب</mat-checkbox>
            <mat-checkbox [checked]="flag('overdue')" (change)="setFlag('overdue', $event.checked)">متأخرة فقط</mat-checkbox>
            <mat-checkbox [checked]="flag('watchedByMe')" (change)="setFlag('watchedByMe', $event.checked)">أتابعها</mat-checkbox>
          </div>
        </div>
        <div class="foot">
          <button type="button" mat-button [disabled]="!activeCount()" (click)="clearAll.emit()">مسح الكل</button>
          <button type="button" mat-flat-button (click)="trigger.closeMenu()">تم</button>
        </div>
      </div>
    </mat-menu>
  `,
  styles: `
    :host { display: inline-block; }
    .count { min-inline-size: 20px; block-size: 20px; padding-inline: 6px; border-radius: var(--r-pill); background: var(--c-primary); color: var(--c-on-primary, var(--c-surface)); font-size: var(--fs-xs); display: inline-grid; place-items: center; }
    .panel { padding: var(--s-4); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--s-4); align-items: start; }
    fieldset { border: 0; margin: 0; padding: 0; min-inline-size: 0; }
    legend { font-weight: 600; margin-block-end: var(--s-1); padding: 0; }
    .group { display: flex; flex-direction: column; gap: var(--s-1); }
    .scroll { max-block-size: 180px; overflow: auto; }
    .range { display: flex; flex-direction: column; gap: var(--s-1); }
    .foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--s-2); margin-block-start: var(--s-4); padding-block-start: var(--s-3); border-block-start: 1px solid var(--c-border); }
  `,
})
export class FiltersPopover {
  private readonly auth = inject(AuthService);
  private readonly projects = inject(ProjectLookup);
  private readonly typeLookup = inject(WorkItemTypeLookup);
  private readonly statusLookup = inject(StatusLookup);
  private readonly users = inject(UserLookup);
  private readonly versionsApi = inject(VersionsApi);

  readonly filters = input.required<FilterMap>();
  /** Display text of picked items (id -> ref), resolved by the page. */
  readonly itemLabels = input<Readonly<Record<string, string>>>({});
  readonly filtersChange = output<FilterMap>();
  readonly itemPicked = output<PickedItem>();
  readonly clearAll = output<void>();

  protected readonly ltr = ltr;
  protected readonly uid = `wi-f${++nextId}`;
  protected readonly priorities = PRIORITY_OPTIONS;

  /** Open projects, my favorites first. */
  protected readonly activeProjects = computed(() => favoritesFirst(this.projects.items().filter((p) => !p.archived)));
  protected readonly activeTypes = computed(() => this.typeLookup.items().filter((t) => t.active));
  protected readonly statuses = computed(() => this.statusLookup.items().filter((s) => s.scope === 'work-item' && s.active).sort((a, b) => a.order - b.order));
  protected readonly activeUsers = computed(() => this.users.items().filter((u) => u.active));
  /** Versions belong to one project: offered only once a project is chosen. */
  private readonly versionList = rxResource({
    params: () => this.text1('projectId') || undefined,
    stream: ({ params }) => this.versionsApi.forProject(params),
    defaultValue: [] as readonly ProjectVersion[],
  });
  protected readonly versions = computed(() => sortVersions(this.versionList.value()));
  protected readonly activeCount = computed(() =>
    Object.values(this.filters()).filter((v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)).length,
  );
  protected readonly mine = computed(() => {
    const me = this.auth.user()?.id;
    const list = asList(this.filters()['assigneeIds']);
    return !!me && list.length === 1 && list[0] === me;
  });

  protected has(key: string, value: string): boolean {
    return asList(this.filters()[key]).includes(value);
  }

  protected flag(key: string): boolean {
    return this.filters()[key] === true;
  }

  protected text1(key: string): string {
    return asList(this.filters()[key])[0] ?? '';
  }

  protected labelOf(key: string): string {
    const id = this.text1(key);
    return this.itemLabels()[id] ?? id;
  }

  protected tri(key: string): Tri {
    const v = this.filters()[key];
    return v === true ? 'true' : v === false ? 'false' : 'any';
  }

  protected toggle(key: string, value: string): void {
    const list = asList(this.filters()[key]);
    this.set(key, list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  }

  protected toggleMine(checked: boolean): void {
    const me = this.auth.user()?.id;
    this.set('assigneeIds', checked && me ? [me] : undefined);
  }

  protected setFlag(key: string, checked: boolean): void {
    this.set(key, checked ? true : undefined);
  }

  protected setTri(key: string, v: Tri): void {
    this.set(key, v === 'true' ? true : v === 'false' ? false : undefined);
  }

  protected setValue(key: string, value: string): void {
    // A version belongs to one project: changing the project drops it.
    if (key === 'projectId' && value !== this.text1('projectId')) {
      const next: Record<string, FilterValue> = { ...this.filters() };
      delete next['versionId'];
      if (value) next['projectId'] = value;
      else delete next['projectId'];
      this.filtersChange.emit(next);
      return;
    }
    this.set(key, value || undefined);
  }

  protected dateOf(key: string): Date | null {
    return isoToDate(this.text1(key));
  }

  protected setDate(key: string, date: Date | null): void {
    this.set(key, dateToIso(date) ?? undefined);
  }

  /** Keys typed inside the panel must not drive the menu's own navigation; Escape still closes it. */
  protected keep(event: KeyboardEvent): void {
    if (event.key !== 'Escape') event.stopPropagation();
  }

  protected setItem(key: string, item: PickedItem | null): void {
    if (item) this.itemPicked.emit(item);
    this.set(key, item?.id);
  }

  private set(key: string, value: FilterValue | undefined): void {
    const next: Record<string, FilterValue> = { ...this.filters() };
    if (value === undefined || value === '' || (Array.isArray(value) && !value.length)) delete next[key];
    else next[key] = value;
    this.filtersChange.emit(next);
  }
}
