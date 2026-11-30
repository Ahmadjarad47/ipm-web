import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { DepartmentLookup } from '@domain/departments/department.api';
import { ProjectLookup } from '@domain/projects/project.api';
import { RoleLookup, UserLookup, UsersApi } from '@domain/users/user.api';
import { User } from '@domain/users/user.models';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { Avatar } from '@shared/ui/avatar/avatar';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { PASSWORD_HINT, passwordMessage } from '@shared/util/password-rules';
import { ActiveToggle } from '../shared/active-toggle';
import { AdminNotice } from '../shared/admin-notice';
import { focusFirstInvalid } from '../shared/form-focus';
import { DepartmentField } from './department-field';

const FIELD_KEYS: readonly string[] = ['name', 'email', 'title', 'managerId', 'departmentId', 'systemRoleIds', 'active'];

/** Edit profile, manager, activation and system roles of a user; reset password. Own roles/activation are locked. */
@Component({
  selector: 'app-user-dialog',
  imports: [
    ReactiveFormsModule,
    DialogShell,
    Avatar,
    ActiveToggle,
    AdminNotice,
    Icon,
    DepartmentField,
    AppDatePipe,
    UserNamePipe,
    EmptyState,
    ErrorState,
    Skeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="user.name" [subtitle]="'@' + user.username">
      <div class="stack">
        <div class="row">
          <app-avatar [name]="user.name" [size]="44" />
          <span class="muted">اسم المستخدم لا يتغيّر: <span class="ltr">{{ user.username }}</span></span>
        </div>

        @if (isSelf()) {
          <app-admin-notice tone="warning">لا يمكنك تعديل أدوارك أو تعطيل حسابك بنفسك؛ اطلب ذلك من مدير آخر (يرفضه الخادم أيضًا).</app-admin-notice>
        }

        @if (formError(); as msg) {
          <div class="alert alert--danger" role="alert">
            <app-icon class="alert__icon" name="alert" [size]="18" />
            <div class="alert__text">
              <strong>{{ msg }}</strong>
              @for (e of extraErrors(); track e.key) {
                <p>{{ e.message }}</p>
              }
            </div>
          </div>
        }

        <form id="ud-form" [formGroup]="form" (ngSubmit)="save()" class="stack" novalidate>
          <div class="field">
            <label for="ud-name">الاسم <span class="req" aria-hidden="true">*</span></label>
            <input id="ud-name" class="input" formControlName="name" aria-required="true" [attr.aria-invalid]="bad('name') ? 'true' : null" [attr.aria-describedby]="bad('name') ? 'ud-name-err' : null" />
            @if (bad('name')) { <span id="ud-name-err" class="error-text" role="alert">{{ serverErrors()['name'] ?? 'الاسم مطلوب.' }}</span> }
          </div>
          <div class="field">
            <label for="ud-email">البريد الإلكتروني <span class="req" aria-hidden="true">*</span></label>
            <input id="ud-email" class="input ltr" type="email" formControlName="email" aria-required="true" [attr.aria-invalid]="bad('email') ? 'true' : null" [attr.aria-describedby]="bad('email') ? 'ud-email-err' : null" />
            @if (bad('email')) { <span id="ud-email-err" class="error-text" role="alert">{{ serverErrors()['email'] ?? 'أدخل بريدًا إلكترونيًا صحيحًا.' }}</span> }
          </div>
          <div class="field">
            <label for="ud-title">المسمى الوظيفي</label>
            <input id="ud-title" class="input" formControlName="title" [attr.aria-invalid]="bad('title') ? 'true' : null" [attr.aria-describedby]="bad('title') ? 'ud-title-err' : null" />
            @if (bad('title')) { <span id="ud-title-err" class="error-text" role="alert">{{ serverErrors()['title'] ?? 'الحد الأقصى 100 حرف.' }}</span> }
          </div>
          <div class="field">
            <label for="ud-manager">المدير المباشر</label>
            <select id="ud-manager" class="select" formControlName="managerId">
              <option value="">بدون مدير</option>
              @for (m of managers(); track m.id) {
                <option [value]="m.id">{{ m.name }}</option>
              }
            </select>
            <span class="hint">يُستخدم لتحديد «المدير المباشر» في مسارات الموافقة.</span>
            @if (serverErrors()['managerId']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
          </div>
          <div>
            <app-department-field fieldId="ud-department" [control]="form.controls.departmentId" [current]="user.departmentId"
              [required]="!!user.departmentId" [error]="departmentError()" />
            <div class="transfer" aria-live="polite">
              @if (transferring()) {
                <app-admin-notice tone="warning">الأعمال المفتوحة تبقى مسجّلة على القسم السابق.</app-admin-notice>
              }
            </div>
          </div>
        </form>

        @if (lockedOut()) {
          <app-admin-notice tone="warning">
            الحساب مقفل مؤقتًا بسبب محاولات دخول فاشلة متكررة.
            @if (canAssign()) {
              <button type="button" class="btn btn--outline" [disabled]="unlocking()" [attr.aria-busy]="unlocking() ? 'true' : null" (click)="unlock()">
                <app-icon name="lock" [size]="16" /> {{ unlocking() ? 'جارٍ الفك…' : 'فك القفل الآن' }}
              </button>
            }
          </app-admin-notice>
        }

        <div class="row">
          <app-active-toggle [checked]="active()" [disabled]="locked()" label="الحساب نشط" (toggled)="active.set($event)" />
          <span>{{ active() ? 'الحساب نشط' : 'الحساب معطّل' }}</span>
        </div>
        @if (deactivationWarning(); as w) {
          <app-admin-notice tone="warning">{{ w }}</app-admin-notice>
        }

        <fieldset class="roles">
          <legend>أدوار النظام</legend>
          @for (r of systemRoles(); track r.id) {
            <label class="checkbox">
              <input type="checkbox" [checked]="roleIds().includes(r.id)" [disabled]="locked()" (change)="toggleRole(r.id, $any($event.target).checked)" />
              {{ r.name }} <span class="ltr muted">{{ r.key }}</span>
            </label>
          } @empty {
            <span class="muted">لا توجد أدوار نظام.</span>
          }
          @if (serverErrors()['systemRoleIds']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
        </fieldset>

        @if (canAssign()) {
          <section class="history" aria-labelledby="ud-history-title">
            <h3 id="ud-history-title">سجل الأقسام</h3>
            @if (history.error()) {
              <app-error-state title="تعذّر تحميل سجل الأقسام" (retry)="history.reload()" />
            } @else if (history.isLoading()) {
              <app-skeleton variant="lines" [count]="2" />
            } @else if (periods().length) {
              <ul>
                @for (p of periods(); track p.departmentId + p.from) {
                  <li>
                    <strong>{{ p.departmentName }}</strong>
                    <span class="muted">
                      من {{ p.from | appDate: true }}
                      @if (p.to) {
                        إلى {{ p.to | appDate: true }}
                      } @else {
                        حتى الآن
                      }
                      @if (p.changedBy) {
                        · بواسطة {{ p.changedBy | userName }}
                      }
                    </span>
                  </li>
                }
              </ul>
            } @else {
              <app-empty-state icon="history" title="لا يوجد سجل أقسام" />
            }
          </section>

          <section class="reset" aria-labelledby="ud-reset-title">
            <h3 id="ud-reset-title">كلمة المرور</h3>
            <p class="muted">تحدّد كلمة مرور مؤقتة وتُنهى جلسات المستخدم الحالية فورًا، ويُطلب منه تغييرها عند أول دخول.</p>
            @if (resetDone()) {
              <app-admin-notice tone="warning">تم تعيين كلمة المرور وإنهاء جميع جلسات هذا المستخدم. أرسلها له عبر قناة آمنة.</app-admin-notice>
            } @else {
              <div class="link-box">
                <div class="pw">
                  <input id="ud-temp-pw" class="input ltr" [type]="showPassword() ? 'text' : 'password'" autocomplete="new-password" aria-label="كلمة المرور المؤقتة" placeholder="كلمة المرور المؤقتة"
                    [value]="newPassword()" [attr.aria-invalid]="passwordError() || resetError() ? 'true' : null" [attr.aria-describedby]="tempPasswordDescribedBy()"
                    (input)="newPassword.set($any($event.target).value)" (blur)="passwordTouched.set(true)" />
                  <button type="button" class="btn btn--ghost btn--sm pw__toggle" [attr.aria-pressed]="showPassword()" (click)="showPassword.set(!showPassword())">
                    {{ showPassword() ? 'إخفاء' : 'إظهار' }}
                  </button>
                </div>
                <button type="button" class="btn btn--outline" [disabled]="resetting()" [attr.aria-busy]="resetting() ? 'true' : null" (click)="reset()">
                  <app-icon name="lock" [size]="16" /> {{ resetting() ? 'جارٍ التعيين…' : 'تعيين كلمة المرور' }}
                </button>
              </div>
              <span id="ud-temp-pw-hint" class="hint">{{ passwordHint }}.</span>
              @if (passwordError(); as e) { <span id="ud-temp-pw-err" class="error-text" role="alert">{{ e }}</span> }
            }
            @if (resetError(); as e) { <p id="ud-temp-pw-reset-err" class="error-text" role="alert">{{ e }}</p> }
          </section>
        }
      </div>
      <ng-container dialog-actions>
        <button type="button" class="btn btn--outline" (click)="ref.close()">إغلاق</button>
        <button type="submit" form="ud-form" class="btn btn--primary" [disabled]="!canAssign() || saving()" [attr.aria-busy]="saving() ? 'true' : null">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .roles { display: flex; flex-direction: column; gap: var(--s-2); margin: 0; padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); }
    legend { padding-inline: var(--s-2); font-size: var(--fs-sm); font-weight: 600; color: var(--c-text-2); }
    .alert p { margin: var(--s-1) 0 0; }
    .reset { display: grid; gap: var(--s-2); padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); }
    .reset p { margin: 0; font-size: var(--fs-sm); }
    .history { display: grid; gap: var(--s-2); padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); }
    .history ul { display: grid; gap: var(--s-2); margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); }
    .history li { display: flex; flex-wrap: wrap; gap: var(--s-1) var(--s-3); align-items: baseline; }
    h3 { font-size: var(--fs-md); }
    .transfer app-admin-notice { margin-block-start: var(--s-2); }
    .link-box { display: flex; gap: var(--s-2); flex-wrap: wrap; }
    .pw { position: relative; flex: 1; min-width: min(100%, 220px); }
    .pw .input { padding-inline-end: 64px; }
    .pw__toggle { position: absolute; inset-block: 4px; inset-inline-end: 4px; height: auto; }
  `,
})
export class UserDialog {
  protected readonly ref = inject<DialogRef<User>>(DialogRef);
  protected readonly user = inject(DIALOG_DATA) as User;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(UsersApi);
  private readonly userLookup = inject(UserLookup);
  private readonly projects = inject(ProjectLookup);
  private readonly roles = inject(RoleLookup);
  private readonly departments = inject(DepartmentLookup);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly isSelf = computed(() => this.auth.user()?.id === this.user.id);
  protected readonly canAssign = computed(() => this.auth.can('permissions.assign'));
  /** Roles and activation are locked for yourself and without the permission (the server re-checks). */
  protected readonly locked = computed(() => this.isSelf() || !this.canAssign());
  protected readonly systemRoles = computed(() => this.roles.items().filter((r) => r.scope === 'system'));
  protected readonly managers = computed(() => this.userLookup.items().filter((u) => u.active && u.id !== this.user.id));

  protected readonly active = signal(this.user.active);
  protected readonly roleIds = signal<readonly string[]>(this.user.systemRoleIds);
  protected readonly saving = signal(false);
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly extraErrors = computed(() =>
    Object.entries(this.serverErrors()).filter(([key]) => !FIELD_KEYS.includes(key)).map(([key, message]) => ({ key, message })),
  );

  protected readonly lockedOut = signal(this.user.lockedOut ?? false);
  protected readonly unlocking = signal(false);

  protected readonly resetDone = signal(false);
  protected readonly newPassword = signal('');
  protected readonly resetting = signal(false);
  protected readonly resetError = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly passwordTouched = signal(false);
  protected readonly passwordHint = PASSWORD_HINT;
  protected readonly passwordError = computed(() => (this.passwordTouched() ? passwordMessage(this.newPassword()) : null));
  protected readonly tempPasswordDescribedBy = computed(() =>
    ['ud-temp-pw-hint', this.passwordError() ? 'ud-temp-pw-err' : '', this.resetError() ? 'ud-temp-pw-reset-err' : ''].filter(Boolean).join(' '),
  );

  protected readonly form = this.fb.group({
    name: this.fb.control(this.user.name, Validators.required),
    email: this.fb.control(this.user.email, [Validators.required, Validators.email]),
    title: this.fb.control(this.user.title, Validators.maxLength(100)),
    managerId: this.fb.control(this.user.managerId ?? ''),
    // Required only for an account that has a department, and never while the list failed to load: neither a missing
    // department nor a failed lookup may block the rest of the profile.
    departmentId: this.fb.control(this.user.departmentId, (c) =>
      this.user.departmentId && !this.departments.error() && !c.value ? { required: true } : null,
    ),
  });

  private readonly departmentId = toSignal(this.form.controls.departmentId.valueChanges, {
    initialValue: this.user.departmentId,
  });
  /** The user is being moved from one department to another. */
  protected readonly transferring = computed(
    () =>
      !!this.user.departmentId &&
      !!this.departmentId() &&
      this.departmentId() !== this.user.departmentId,
  );

  /** Read only by those who may assign (the server refuses everyone else). */
  protected readonly history = rxResource({
    params: () => (this.canAssign() ? this.user.id : undefined),
    stream: ({ params }) => this.api.departmentHistory(params),
  });
  /** Newest first. */
  protected readonly periods = computed(() =>
    [...(this.history.value() ?? [])].sort((a, b) => b.from.localeCompare(a.from)),
  );

  constructor() {
    if (!this.canAssign()) this.form.disable();
  }

  /** Impact of deactivating, computed from the cached project list. */
  protected readonly deactivationWarning = computed(() => {
    if (this.active() || !this.user.active) return null;
    const live = this.projects.items().filter((p) => !p.archived);
    const owned = live.filter((p) => p.ownerId === this.user.id);
    const memberOf = live.filter((p) => p.members.some((m) => m.userId === this.user.id)).length;
    if (!owned.length && !memberOf) return 'تعطيل الحساب يُنهي جلسات المستخدم فورًا. تبقى بياناته وسجلّه كما هي.';
    const parts: string[] = [];
    if (owned.length) parts.push(`مالك لـ ${owned.length} مشروع (${owned.map((p) => p.name).join('، ')})`);
    if (memberOf) parts.push(`عضو في ${memberOf} مشروع`);
    return `هذا المستخدم ${parts.join(' و')}. التعطيل يُنهي جلساته فورًا، وتبقى الأعمال المفتوحة المكلَّف بها كما هي ويجب إعادة تكليفها. أعد تعيين مالك المشروع قبل التعطيل.`;
  });

  protected bad(key: 'name' | 'email' | 'title'): boolean {
    const c = this.form.controls[key];
    return (c.invalid && c.touched) || !!this.serverErrors()[key];
  }

  protected departmentError(): string | null {
    const server = this.serverErrors()['departmentId'];
    if (server) return server;
    const c = this.form.controls.departmentId;
    return c.touched && c.invalid ? 'القسم مطلوب.' : null;
  }

  protected toggleRole(id: string, checked: boolean): void {
    this.roleIds.update((ids) => (checked ? [...ids.filter((i) => i !== id), id] : ids.filter((i) => i !== id)));
  }

  protected save(): void {
    // Its rule also depends on whether the department list loaded.
    this.form.controls.departmentId.updateValueAndValidity();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid('ud-form');
      return;
    }
    const v = this.form.getRawValue();
    const rolesChanged = this.roleIds().length !== this.user.systemRoleIds.length || this.roleIds().some((id) => !this.user.systemRoleIds.includes(id));
    const departmentChanged = !!v.departmentId && v.departmentId !== this.user.departmentId;
    // Only send what changed: self-edits must not include roles/activation (the server rejects them).
    this.saving.set(true);
    this.serverErrors.set({});
    this.formError.set(null);
    this.api
      .update(this.user.id, {
        name: v.name.trim(),
        email: v.email.trim(),
        title: v.title.trim(),
        ...(v.managerId || this.user.managerId ? { managerId: v.managerId || undefined } : {}),
        ...(departmentChanged ? { departmentId: v.departmentId } : {}),
        ...(this.active() !== this.user.active ? { active: this.active() } : {}),
        ...(rolesChanged ? { systemRoleIds: this.roleIds() } : {}),
        version: this.user.version,
      })
      .subscribe({
        next: (saved) => {
          this.userLookup.reload();
          this.auth.refreshSession().subscribe();
          this.toast.success('تم حفظ المستخدم');
          this.ref.close(saved);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          if (!isApiError(e)) return;
          if (e.serverCode === 'Department.Inactive') {
            // The chosen department was deactivated meanwhile: say why and refresh the choices.
            this.departments.reload();
            this.formError.set(e.message);
            return;
          }
          if (e.status === 409 || e.status === 412) {
            // Stale version: reload and close so the next edit starts fresh.
            this.userLookup.reload();
            this.ref.close();
            return;
          }
          this.serverErrors.set(e.details ?? {});
          // 422 covers "last administrator" and "cannot deactivate yourself"; 403 covers role grants beyond your own rights.
          if (e.status === 422 || e.status === 403 || !e.details) this.formError.set(e.message);
        },
      });
  }

  protected unlock(): void {
    this.unlocking.set(true);
    this.api.unlock(this.user.id).subscribe({
      next: () => {
        this.unlocking.set(false);
        this.lockedOut.set(false);
        this.userLookup.reload();
        this.toast.success('تم فك قفل الحساب');
      },
      error: () => this.unlocking.set(false), // the interceptor already toasted the reason
    });
  }

  protected reset(): void {
    this.passwordTouched.set(true);
    if (passwordMessage(this.newPassword())) {
      document.getElementById('ud-temp-pw')?.focus();
      return;
    }
    this.confirm
      .confirm({
        title: 'إعادة تعيين كلمة المرور',
        message: `ستُعيَّن كلمة مرور مؤقتة لـ «${this.user.name}» وتُنهى جلساته الحالية. هل تريد المتابعة؟`,
        confirmText: 'تعيين كلمة المرور',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.resetting.set(true);
        this.resetError.set(null);
        this.api.resetPassword(this.user.id, this.newPassword()).subscribe({
          next: () => {
            this.resetting.set(false);
            this.resetDone.set(true);
            this.newPassword.set('');
            this.passwordTouched.set(false);
            this.showPassword.set(false);
          },
          error: (e: unknown) => {
            this.resetting.set(false);
            if (isApiError(e)) this.resetError.set(e.message);
          },
        });
      });
  }

}
