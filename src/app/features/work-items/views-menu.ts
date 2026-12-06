import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { FilterValue, Sort } from '@core/models/entity.model';
import { ToastService } from '@core/notifications/toast.service';
import { WorkItem } from '@domain/work-items/work-item.models';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { Icon } from '@shared/ui/icon/icon';
import { ViewMode } from './work-item-filters';

export type { ViewMode } from './work-item-filters';

/** Everything a saved view restores: filters, view mode, sort and search text. */
export interface ViewState {
  readonly filters: Readonly<Record<string, FilterValue>>;
  readonly view: ViewMode;
  readonly sort?: Sort<WorkItem>;
  readonly search?: string;
}

interface SavedView {
  readonly id: string;
  readonly name: string;
  readonly state: ViewState;
}

interface NamedView {
  readonly id: string;
  readonly name: string;
  readonly state: ViewState;
  readonly builtIn: boolean;
}

let nextId = 0;

const storageKey = (userId: string): string => `ipm.views.${userId}`;
const defaultKey = (userId: string): string => `ipm.views.default.${userId}`;

function read(userId: string): readonly SavedView[] {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SavedView[]).filter((v) => typeof v?.id === 'string' && typeof v?.name === 'string' && !!v.state) : [];
  } catch {
    return [];
  }
}

function write(userId: string, views: readonly SavedView[]): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(views));
  } catch {
    /* storage unavailable: views live for this session only */
  }
}

interface DefaultView {
  readonly id: string;
  readonly state: ViewState;
}

function readDefault(userId: string): DefaultView | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(defaultKey(userId)) ?? 'null') as DefaultView | null;
    return parsed && typeof parsed.id === 'string' && parsed.state ? parsed : null;
  } catch {
    return null;
  }
}

function writeDefault(userId: string, value: DefaultView | null): void {
  try {
    if (value) localStorage.setItem(defaultKey(userId), JSON.stringify(value));
    else localStorage.removeItem(defaultKey(userId));
  } catch {
    /* storage unavailable: the default is not persisted */
  }
}

/** The user's default saved view, applied when the list opens without URL parameters. */
export function loadDefaultView(userId: string): ViewState | null {
  return readDefault(userId)?.state ?? null;
}

const canonical = (s: ViewState): string =>
  JSON.stringify({ f: Object.entries(s.filters).sort(([a], [b]) => a.localeCompare(b)), v: s.view, s: s.sort ?? null, q: s.search ?? '' });

/** «العروض المحفوظة»: built-in and per-user saved filter sets. Persisted in localStorage when available. */
@Component({
  selector: 'app-views-menu',
  imports: [FormsModule, Icon, MatButtonModule, MatFormFieldModule, MatInputModule, MatMenuModule, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" mat-stroked-button [matMenuTriggerFor]="menu" #trigger="matMenuTrigger">
      <app-icon name="layers" [size]="16" /> العروض المحفوظة
      @if (dirty()) {
        <span class="dirty" aria-hidden="true">●</span>
        <span class="sr-only">(معدّل)</span>
      }
      <app-icon name="chevronDown" [size]="14" />
    </button>
    <mat-menu #menu="matMenu" class="views-menu" aria-label="العروض المحفوظة">
      <div class="panel" (click)="$event.stopPropagation()" (keydown)="keep($event)">
        <ul class="list">
          @for (v of all(); track v.id) {
            <li class="item">
              <button type="button" mat-button class="apply" [class.active]="v.id === activeId()" [attr.aria-current]="v.id === activeId() ? 'true' : null" (click)="choose(v); trigger.closeMenu()">
                {{ v.name }}
                @if (v.id === defaultId()) {
                  <span class="tag">افتراضي</span>
                }
              </button>
              @if (v.id !== defaultId()) {
                <button type="button" mat-button [attr.aria-label]="'تعيين العرض «' + v.name + '» كافتراضي'" (click)="makeDefault(v)">تعيين كافتراضي</button>
              } @else {
                <button type="button" mat-button [attr.aria-label]="'إلغاء تعيين العرض «' + v.name + '» كافتراضي'" (click)="clearDefault()">إلغاء الافتراضي</button>
              }
              @if (!v.builtIn) {
                <button type="button" mat-icon-button [attr.aria-label]="'حذف ' + v.name" [matTooltip]="'حذف ' + v.name" (click)="remove(v); trigger.closeMenu()">
                  <app-icon name="trash" [size]="14" />
                </button>
              }
            </li>
          }
        </ul>
        <div class="save">
          <mat-form-field class="name">
            <mat-label>اسم العرض</mat-label>
            <input matInput [id]="uid + '-name'" [(ngModel)]="name" (keydown.enter)="save()" />
          </mat-form-field>
          <button type="button" mat-flat-button [disabled]="!name.trim()" (click)="save()">حفظ العرض الحالي</button>
        </div>
      </div>
    </mat-menu>
  `,
  styles: `
    :host { display: inline-block; }
    .panel { padding: var(--s-2); }
    .list { list-style: none; margin: 0; padding: 0; }
    .item { display: flex; align-items: center; gap: var(--s-1); flex-wrap: wrap; }
    .apply { flex: 1; justify-content: flex-start; text-align: start; overflow-wrap: anywhere; }
    .apply.active { font-weight: 700; }
    .tag { margin-inline-start: var(--s-2); font-size: var(--fs-xs); color: var(--c-muted); }
    .dirty { color: var(--c-gold-600); }
    .save { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); padding-top: var(--s-2); margin-top: var(--s-2); border-top: 1px solid var(--c-border); }
    .name { min-inline-size: 0; flex: 1; }
  `,
})
export class ViewsMenu {
  private readonly statuses = inject(StatusLookup);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly userId = input.required<string>();
  readonly current = input.required<ViewState>();
  readonly apply = output<ViewState>();

  protected name = '';
  protected readonly uid = `views-menu-${++nextId}`;
  private readonly saved = signal<readonly SavedView[] | null>(null);
  private readonly defaultOverride = signal<DefaultView | null | undefined>(undefined);
  /** The view last applied or saved; the list is "dirty" when the current state drifts from it. */
  private readonly applied = signal<{ readonly id: string; readonly state: ViewState } | null>(null);

  private readonly stored = computed(() => this.saved() ?? read(this.userId()));
  protected readonly defaultId = computed(() => {
    const override = this.defaultOverride();
    return (override === undefined ? readDefault(this.userId()) : override)?.id ?? null;
  });
  protected readonly activeId = computed(() => this.applied()?.id ?? null);
  protected readonly dirty = computed(() => {
    const applied = this.applied();
    return !!applied && canonical(applied.state) !== canonical(this.current());
  });

  protected readonly all = computed<readonly NamedView[]>(() => {
    const me = this.userId();
    const builtIns: NamedView[] = [
      { id: 'b-mine', name: 'أعمالي', builtIn: true, state: { filters: { assigneeIds: [me] }, view: 'table' } },
      { id: 'b-overdue', name: 'المتأخرة', builtIn: true, state: { filters: { overdue: true }, view: 'table' } },
    ];
    const review = this.statuses.items().find((s) => s.scope === 'work-item' && s.key === 'in_review');
    if (review) builtIns.push({ id: 'b-review', name: 'قيد المراجعة', builtIn: true, state: { filters: { statusId: [review.id] }, view: 'table' } });
    return [...builtIns, ...this.stored().map((v) => ({ ...v, builtIn: false }))];
  });

  /** Keys typed inside the panel must not drive the menu's own navigation; Escape still closes it. */
  protected keep(event: KeyboardEvent): void {
    if (event.key !== 'Escape') event.stopPropagation();
  }

  protected choose(v: NamedView): void {
    this.applied.set({ id: v.id, state: v.state });
    this.apply.emit(v.state);
  }

  protected save(): void {
    const name = this.name.trim();
    if (!name) return;
    const existing = this.stored().find((v) => v.name === name);
    if (!existing) {
      this.store(name, undefined);
      return;
    }
    this.confirm
      .confirm({ title: 'استبدال العرض', message: `يوجد عرض محفوظ باسم «${name}». هل تريد استبداله بالفلاتر الحالية؟`, confirmText: 'استبدال' })
      .subscribe((ok) => {
        if (ok) this.store(name, existing.id);
      });
  }

  /** Persists the current state under `name`; reusing `id` keeps an overwritten view's default flag. */
  private store(name: string, id: string | undefined): void {
    const view: SavedView = { id: id ?? `v-${Date.now()}`, name, state: this.current() };
    this.persist([...this.stored().filter((v) => v.id !== view.id), view]);
    if (id && this.defaultId() === id) {
      const value: DefaultView = { id, state: view.state };
      this.defaultOverride.set(value);
      writeDefault(this.userId(), value);
    }
    this.applied.set({ id: view.id, state: view.state });
    this.name = '';
    this.toast.success(id ? 'تم استبدال العرض' : 'تم حفظ العرض');
  }

  protected makeDefault(v: NamedView): void {
    const value: DefaultView = { id: v.id, state: v.state };
    this.defaultOverride.set(value);
    writeDefault(this.userId(), value);
    this.toast.success(`«${v.name}» هو العرض الافتراضي الآن`);
  }

  protected clearDefault(): void {
    this.defaultOverride.set(null);
    writeDefault(this.userId(), null);
  }

  protected remove(v: NamedView): void {
    this.confirm
      .confirm({ title: 'حذف العرض', message: `حذف العرض «${v.name}»؟`, confirmText: 'حذف', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        const before = this.stored();
        const wasDefault = this.defaultId() === v.id;
        this.persist(before.filter((x) => x.id !== v.id));
        if (wasDefault) this.clearDefault();
        this.toast.undoable(`تم حذف العرض «${v.name}»`, () => {
          this.persist(before);
          if (wasDefault) this.makeDefault(v);
        });
      });
  }

  private persist(views: readonly SavedView[]): void {
    this.saved.set(views);
    write(this.userId(), views);
  }
}
