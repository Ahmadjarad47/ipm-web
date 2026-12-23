import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, Signal, untracked } from '@angular/core';
import { MatButton, MatButtonModule } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Observable } from 'rxjs';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { Badge } from '@shared/ui/badge/badge';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DIALOG_WIDTH, DialogRef, DialogService } from '@shared/ui/dialog/dialog.service';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { ActiveToggle } from './active-toggle';
import { AdminNotice } from './admin-notice';

/** A named kind an admin keeps (time activities, document types): ordered, deactivated instead of deleted, one default at most. */
export interface NamedKind {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  readonly isDefault: boolean;
  readonly version: number;
}

export interface NamedKindSave {
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  readonly isDefault: boolean;
}

/** Everything that differs between two kinds screens: the wording, the cached list and the write calls. */
export interface KindsAdminConfig {
  /** Page and table title, e.g. «أنواع النشاط». */
  readonly title: string;
  readonly subtitle: string;
  readonly notice: string;
  /** «نوع نشاط جديد» / «تعديل نوع النشاط». */
  readonly newTitle: string;
  readonly editTitle: string;
  /** Under the dialog title: where the kind is chosen. */
  readonly dialogHint: string;
  /** Toasts: «تم إنشاء نوع النشاط», «تم حفظ نوع النشاط», «تم تفعيل…», «تم تعطيل…». */
  readonly created: string;
  readonly saved: string;
  readonly activated: string;
  readonly deactivated: string;
  readonly empty: string;
  readonly store: {
    readonly items: Signal<readonly NamedKind[]>;
    readonly loading: Signal<boolean>;
    readonly error: Signal<unknown>;
    reload(): void;
    afterWrite<T>(request$: Observable<T>): Observable<T>;
  };
  readonly api: {
    create(body: NamedKindSave): Observable<unknown>;
    update(id: string, body: NamedKindSave, version: number): Observable<unknown>;
  };
}

interface KindDialogData {
  readonly config: KindsAdminConfig;
  readonly kind: NamedKind | null;
  readonly nextOrder: number;
}

/** Create / rename a kind. Kinds are deactivated, never deleted; one at most is the default. */
@Component({
  selector: 'app-kind-dialog',
  imports: [MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? data.config.editTitle : data.config.newTitle" [subtitle]="data.config.dialogHint">
      <form id="kind-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field class="span-2">
          <mat-label>الاسم</mat-label>
          <input matInput id="kind-name" maxlength="100" required [value]="name()" (input)="name.set($any($event.target).value)" />
          @if (errors()['name']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>الترتيب</mat-label>
          <input matInput id="kind-order" class="ltr" dir="ltr" type="number" min="0" [value]="sortOrder()" (input)="sortOrder.set(+$any($event.target).value)" />
          @if (errors()['sortOrder']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <div class="checks">
          <mat-checkbox [checked]="active()" (change)="active.set($event.checked)">نشط</mat-checkbox>
          <mat-checkbox [checked]="isDefault()" (change)="isDefault.set($event.checked)">النوع الافتراضي</mat-checkbox>
        </div>
        @if (isDefault() && !active()) { <p class="error-text span-2">النوع الافتراضي يجب أن يكون نشطًا.</p> }
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="kind-form" mat-flat-button [disabled]="saving() || (isDefault() && !active())" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); align-items: center; }
    .form-grid .span-2 { grid-column: 1 / -1; }
    .checks { display: flex; flex-direction: column; gap: var(--s-1); }
  `,
})
export class KindDialog {
  protected readonly ref = inject<DialogRef<unknown>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as KindDialogData;

  protected readonly editing = this.data.kind;
  protected readonly name = signal(this.editing?.name ?? '');
  protected readonly sortOrder = signal(this.editing?.sortOrder ?? this.data.nextOrder);
  protected readonly active = signal(this.editing?.active ?? true);
  protected readonly isDefault = signal(this.editing?.isDefault ?? false);
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  protected save(): void {
    const name = this.name().trim();
    if (!name) {
      this.errors.set({ name: 'الاسم مطلوب' });
      return;
    }
    const body: NamedKindSave = { name, sortOrder: Number.isFinite(this.sortOrder()) ? this.sortOrder() : 0, active: this.active(), isDefault: this.isDefault() };
    const api = this.data.config.api;
    const request$ = this.editing ? api.update(this.editing.id, body, this.editing.version) : api.create(body);
    this.saving.set(true);
    this.errors.set({});
    this.formError.set('');
    request$.subscribe({
      next: (saved) => this.ref.close(saved ?? true),
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (this.editing && (e.status === 409 || e.status === 412) && !e.details?.['name']) return this.ref.close();
        // 409 on create: the name is taken.
        if (e.status === 409 && !e.details) {
          this.errors.set({ name: e.message });
          return;
        }
        this.errors.set(e.details ?? {});
        if (!e.details?.['name'] && !e.details?.['sortOrder']) this.formError.set(e.message);
      },
    });
  }
}

/** The admin screen of a kinds list (`settings.manage`): ordered table, activation toggle, create and edit dialog. Nothing is deleted. */
@Component({
  selector: 'app-kinds-admin',
  imports: [MatButton, MatCard, MatCardContent, PageHeader, Icon, Badge, Skeleton, ErrorState, ActiveToggle, AdminNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-table.scss',
  template: `
    <app-page-header [title]="config().title" [subtitle]="config().subtitle" />

    <div class="stack">
      <app-admin-notice>{{ config().notice }}</app-admin-notice>

      @if (config().store.error() && !items().length) {
        <mat-card appearance="outlined"><app-error-state [title]="'تعذّر تحميل ' + config().title" [error]="config().store.error()" (retry)="config().store.reload()" /></mat-card>
      } @else if (config().store.loading() && !items().length) {
        <app-skeleton variant="table" [count]="4" />
      } @else {
        <mat-card appearance="outlined" aria-labelledby="kinds-title">
          <mat-card-content class="row">
            <h2 class="section-title" id="kinds-title">{{ config().title }}</h2>
            <span class="spacer"></span>
            <button type="button" mat-flat-button (click)="open(null)"><app-icon name="plus" /> نوع جديد</button>
          </mat-card-content>
          <div class="scroll">
            <table class="atable">
              <caption class="sr-only">{{ config().title }}</caption>
              <thead>
                <tr>
                  <th scope="col">النوع</th>
                  <th scope="col" class="num">الترتيب</th>
                  <th scope="col" class="num">نشط</th>
                  <th scope="col"><span class="sr-only">إجراءات</span></th>
                </tr>
              </thead>
              <tbody>
                @for (a of items(); track a.id) {
                  <tr [class.muted]="!a.active">
                    <td>
                      {{ a.name }}
                      @if (a.isDefault) { <app-badge tone="gold">افتراضي</app-badge> }
                    </td>
                    <td class="num">{{ a.sortOrder }}</td>
                    <td class="num">
                      <app-active-toggle [checked]="a.active" [disabled]="a.isDefault && a.active" [label]="'تفعيل ' + a.name" (toggled)="setActive(a, $event)" />
                    </td>
                    <td class="actions"><button type="button" mat-button (click)="open(a)" [attr.aria-label]="'تعديل ' + a.name"><app-icon name="edit" /> تعديل</button></td>
                  </tr>
                } @empty {
                  <tr><td colspan="4" class="muted">{{ config().empty }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </mat-card>
      }
    </div>
  `,
})
export class KindsAdmin {
  readonly config = input.required<KindsAdminConfig>();

  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected readonly items = computed(() => [...this.config().store.items()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ar')));

  constructor() {
    // Admins see the latest list, not the copy cached at sign-in.
    effect(() => {
      const store = this.config().store;
      untracked(() => store.reload());
    });
  }

  protected open(kind: NamedKind | null): void {
    const config = this.config();
    const nextOrder = config.store.items().reduce((max, a) => Math.max(max, a.sortOrder), 0) + 1;
    this.dialog
      .open<KindDialog, KindDialogData, unknown>(KindDialog, { data: { config, kind, nextOrder }, width: DIALOG_WIDTH.sm })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success(kind ? config.saved : config.created);
        config.store.reload();
      });
  }

  protected setActive(kind: NamedKind, active: boolean): void {
    const config = this.config();
    const body: NamedKindSave = { name: kind.name, sortOrder: kind.sortOrder, active, isDefault: kind.isDefault };
    config.store.afterWrite(config.api.update(kind.id, body, kind.version)).subscribe({
      next: () => this.toast.success(active ? config.activated : config.deactivated),
      error: () => config.store.reload(),
    });
  }
}
