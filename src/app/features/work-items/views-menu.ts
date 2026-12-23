import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { Observable, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { isApiError, isNotAvailable } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { SavedViewsApi } from '@domain/views/saved-view.api';
import { SavedView, SavedViewSave, savedViewProblem } from '@domain/views/saved-view.models';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { Icon } from '@shared/ui/icon/icon';
import { canonicalState, DefaultView, migrateLocalViews, readDefaultView, ViewState, writeDefaultView } from './saved-views';

export type { ViewMode } from './work-item-filters';
export type { ViewState } from './saved-views';
export { loadDefaultView } from './saved-views';

interface NamedView {
  readonly id: string;
  readonly name: string;
  readonly state: ViewState;
  readonly builtIn: boolean;
  /** The server record (absent for built-in views). */
  readonly saved?: SavedView;
}

let nextId = 0;

/**
 * «العروض المحفوظة»: built-in views, my private views and the public ones (of the project the list is scoped to, and of
 * everyone), all kept on the server (R9). Public views of others are read-only unless the server says `canEdit`; saving a
 * public view needs `views.publish`. The default view stays a preference of this browser.
 */
@Component({
  selector: 'app-views-menu',
  imports: [FormsModule, Icon, MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, MatMenuModule, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" mat-stroked-button [matMenuTriggerFor]="menu" #trigger="matMenuTrigger">
      <app-icon name="layers" /> العروض المحفوظة
      @if (dirty()) {
        <span class="dirty" aria-hidden="true">●</span>
        <span class="sr-only">(معدّل)</span>
      }
      <app-icon name="chevronDown" />
    </button>
    <mat-menu #menu="matMenu" class="views-menu" aria-label="العروض المحفوظة">
      <div class="panel" (click)="$event.stopPropagation()" (keydown)="keep($event)">
        @for (group of groups(); track group.key) {
          @if (group.views.length) {
            @if (group.title) { <div class="group" role="presentation">{{ group.title }}</div> }
            <ul class="list">
              @for (v of group.views; track v.id) {
                <li class="item">
                  <button type="button" mat-button class="apply" [class.active]="v.id === activeId()" [attr.aria-current]="v.id === activeId() ? 'true' : null" (click)="choose(v); trigger.closeMenu()">
                    @if (v.saved?.isPublic) { <app-icon name="users" /> }
                    {{ v.name }}
                    @if (v.saved && !v.saved.isMine) { <span class="tag">{{ v.saved.ownerName }}</span> }
                    @if (v.id === defaultId()) { <span class="tag">افتراضي</span> }
                  </button>
                  @if (v.id !== defaultId()) {
                    <button type="button" mat-button [attr.aria-label]="'تعيين العرض «' + v.name + '» كافتراضي'" (click)="makeDefault(v)">تعيين كافتراضي</button>
                  } @else {
                    <button type="button" mat-button [attr.aria-label]="'إلغاء تعيين العرض «' + v.name + '» كافتراضي'" (click)="clearDefault()">إلغاء الافتراضي</button>
                  }
                  @if (v.saved?.canEdit) {
                    <button type="button" mat-icon-button [attr.aria-label]="'حذف ' + v.name" [matTooltip]="'حذف ' + v.name" [disabled]="busy()" (click)="remove(v); trigger.closeMenu()">
                      <app-icon name="trash" />
                    </button>
                  } @else if (v.saved) {
                    <span class="ro" matTooltip="عرض عام للقراءة فقط" aria-label="للقراءة فقط"><app-icon name="lock" /></span>
                  }
                </li>
              }
            </ul>
          }
        }
        @if (views.isLoading() && !views.hasValue()) {
          <p class="muted state">جارٍ تحميل العروض…</p>
        } @else if (missing()) {
          <p class="muted state">حفظ العروض غير متوفّر على الخادم حالياً.</p>
        } @else if (views.error()) {
          <p class="error-text state" role="alert">تعذّر تحميل العروض المحفوظة. <button type="button" mat-button (click)="views.reload()">إعادة المحاولة</button></p>
        }
        @if (!missing()) {
        <div class="save">
          <mat-form-field class="name">
            <mat-label>اسم العرض</mat-label>
            <input matInput [id]="uid + '-name'" maxlength="120" [(ngModel)]="name" (keydown.enter)="save()" />
          </mat-form-field>
          <mat-checkbox [checked]="isPublic()" [disabled]="!canPublish()" (change)="isPublic.set($event.checked)"
            [matTooltip]="canPublish() ? publicHint() : 'نشر عرض عام يحتاج صلاحية «حفظ عروض عامة»'">عام</mat-checkbox>
          <button type="button" mat-flat-button [disabled]="!name.trim() || busy()" [attr.aria-busy]="busy()" (click)="save()">حفظ العرض الحالي</button>
          @if (error(); as e) { <span class="error-text" role="alert">{{ e }}</span> }
        </div>
        }
      </div>
    </mat-menu>
  `,
  styles: `
    :host { display: inline-block; }
    .panel { padding: var(--s-2); }
    .group { padding: var(--s-2) var(--s-2) 0; font-size: var(--fs-xs); font-weight: 600; color: var(--c-muted); }
    .list { list-style: none; margin: 0; padding: 0; }
    .item { display: flex; align-items: center; gap: var(--s-1); flex-wrap: wrap; }
    .apply { flex: 1; justify-content: flex-start; text-align: start; overflow-wrap: anywhere; }
    .apply.active { font-weight: 700; }
    .tag { margin-inline-start: var(--s-2); font-size: var(--fs-xs); color: var(--c-muted); }
    .ro { display: inline-flex; padding-inline: var(--s-2); color: var(--c-muted); }
    .dirty { color: var(--c-gold-600); }
    .state { margin: var(--s-2); font-size: var(--fs-sm); }
    .save { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); padding-top: var(--s-2); margin-top: var(--s-2); border-top: 1px solid var(--c-border); }
    .save .error-text { flex-basis: 100%; }
    .name { min-inline-size: 0; flex: 1; }
  `,
})
export class ViewsMenu {
  private readonly statuses = inject(StatusLookup);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(SavedViewsApi);
  private readonly auth = inject(AuthService);

  readonly userId = input.required<string>();
  readonly current = input.required<ViewState>();
  /** The project the list is scoped to: its public views are listed, and a public view is saved for it. */
  readonly projectId = input<string | null>(null);
  readonly apply = output<ViewState>();

  protected name = '';
  protected readonly uid = `views-menu-${++nextId}`;
  protected readonly isPublic = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly defaultOverride = signal<DefaultView | null | undefined>(undefined);
  /** The view last applied or saved; the list is "dirty" when the current state drifts from it. */
  private readonly applied = signal<{ readonly id: string; readonly state: ViewState } | null>(null);

  /** The server views; the browser's old views are moved there first, once. */
  protected readonly missing = computed(() => isNotAvailable(this.views.error()));

  protected readonly views = rxResource({
    params: () => ({ userId: this.userId(), projectId: this.projectId() }),
    stream: ({ params }) => migrateLocalViews(this.api, params.userId).pipe(switchMap(() => this.api.list(params.projectId))),
    defaultValue: [] as readonly SavedView[],
  });

  /** R9: a public view of the project needs `views.publish` there; a public view for everyone needs it system-wide. */
  protected readonly canPublish = computed(() => this.auth.can('views.publish', this.projectId()));
  protected readonly publicHint = computed(() => (this.projectId() ? 'يراه كل أعضاء المشروع' : 'يراه كل المستخدمين'));

  protected readonly defaultId = computed(() => {
    const override = this.defaultOverride();
    return (override === undefined ? readDefaultView(this.userId()) : override)?.id ?? null;
  });
  protected readonly activeId = computed(() => this.applied()?.id ?? null);
  protected readonly dirty = computed(() => {
    const applied = this.applied();
    return !!applied && canonicalState(applied.state) !== canonicalState(this.current());
  });

  private readonly builtIns = computed<readonly NamedView[]>(() => {
    const me = this.userId();
    const list: NamedView[] = [
      { id: 'b-mine', name: 'أعمالي', builtIn: true, state: { filters: { assigneeIds: [me] }, view: 'table' } },
      { id: 'b-overdue', name: 'المتأخرة', builtIn: true, state: { filters: { overdue: true }, view: 'table' } },
    ];
    const review = this.statuses.items().find((s) => s.scope === 'work-item' && s.key === 'in_review');
    if (review) list.push({ id: 'b-review', name: 'قيد المراجعة', builtIn: true, state: { filters: { statusId: [review.id] }, view: 'table' } });
    return list;
  });

  private readonly savedViews = computed<readonly NamedView[]>(() =>
    [...this.views.value()]
      .filter((v) => !!v.state && typeof v.state === 'object')
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
      .map((v) => ({ id: v.id, name: v.name, state: v.state as ViewState, builtIn: false, saved: v })),
  );

  protected readonly groups = computed(() => [
    { key: 'built-in', title: '', views: this.builtIns() },
    { key: 'mine', title: 'عروضي', views: this.savedViews().filter((v) => v.saved?.isMine) },
    { key: 'public', title: 'عروض عامة', views: this.savedViews().filter((v) => !v.saved?.isMine) },
  ]);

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
    const state = this.current();
    const problem = savedViewProblem(name, state);
    this.error.set(problem ?? '');
    if (problem) return;
    const isPublic = this.isPublic() && this.canPublish();
    // Only a view I may change is overwritten; a read-only public view of the same name is left alone.
    const existing = this.savedViews().find((v) => v.name === name && v.saved?.canEdit && (v.saved.isMine || v.saved.isPublic === isPublic));
    if (!existing?.saved) {
      this.store(name, state, isPublic, undefined);
      return;
    }
    const target = existing.saved;
    this.confirm
      .confirm({ title: 'استبدال العرض', message: `يوجد عرض محفوظ باسم «${name}». هل تريد استبداله بالفلاتر الحالية؟`, confirmText: 'استبدال' })
      .subscribe((ok) => {
        if (ok) this.store(name, state, isPublic, target);
      });
  }

  /** Creates the view, or overwrites `target` (keeping its default flag). */
  private store(name: string, state: ViewState, isPublic: boolean, target: SavedView | undefined): void {
    // Private views follow me everywhere; a public one belongs to the project the list is scoped to (or to everyone).
    const body: SavedViewSave<ViewState> = { name, projectId: isPublic ? this.projectId() : (target?.projectId ?? null), isPublic, state };
    this.busy.set(true);
    const request$: Observable<SavedView | void> = target ? this.api.update(target.id, body, target.version) : this.api.create(body);
    request$.subscribe({
      next: (created) => {
        this.busy.set(false);
        const id = target?.id ?? (created ? created.id : '');
        if (target && this.defaultId() === target.id) this.setDefault({ id: target.id, state });
        this.applied.set({ id, state });
        this.name = '';
        this.isPublic.set(false);
        this.toast.success(target ? 'تم استبدال العرض' : isPublic ? 'تم حفظ العرض العام' : 'تم حفظ العرض');
        this.views.reload();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        if (!isApiError(e)) return;
        if (e.status === 409 || e.status === 412) this.views.reload();
        else this.error.set(Object.values(e.details ?? {})[0] ?? e.message);
      },
    });
  }

  protected makeDefault(v: NamedView): void {
    this.setDefault({ id: v.id, state: v.state });
    this.toast.success(`«${v.name}» هو العرض الافتراضي الآن`);
  }

  protected clearDefault(): void {
    this.setDefault(null);
  }

  private setDefault(value: DefaultView | null): void {
    this.defaultOverride.set(value);
    writeDefaultView(this.userId(), value);
  }

  protected remove(v: NamedView): void {
    const saved = v.saved;
    if (!saved) return;
    this.confirm
      .confirm({ title: 'حذف العرض', message: saved.isPublic ? `حذف العرض العام «${v.name}»؟ سيختفي عند كل من يراه.` : `حذف العرض «${v.name}»؟`, confirmText: 'حذف', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        const wasDefault = this.defaultId() === v.id;
        this.busy.set(true);
        this.api.remove(saved.id, saved.version).subscribe({
          next: () => {
            this.busy.set(false);
            if (wasDefault) this.clearDefault();
            this.views.reload();
            this.toast.undoable(`تم حذف العرض «${v.name}»`, () => {
              this.api.create({ name: saved.name, projectId: saved.projectId, isPublic: saved.isPublic, state: saved.state }).subscribe((restored) => {
                if (wasDefault && restored) this.setDefault({ id: restored.id, state: v.state });
                this.views.reload();
              });
            });
          },
          error: () => {
            this.busy.set(false);
            this.views.reload();
          },
        });
      });
  }
}
