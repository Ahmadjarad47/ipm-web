import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { DepartmentLookup } from '@domain/departments/department.api';
import { RoleLookup, UserCreate, UserLookup, UsersApi } from '@domain/users/user.api';
import { User } from '@domain/users/user.models';
import { DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { Icon } from '@shared/ui/icon/icon';
import { PASSWORD_HINT, passwordErrorMessage, strongPassword } from '@shared/util/password-rules';
import { AdminNotice } from '../shared/admin-notice';
import { focusFirstInvalid } from '../shared/form-focus';
import { DepartmentField } from './department-field';

type CreateKey = 'username' | 'name' | 'email' | 'password' | 'departmentId';

/** Create an internal account. */
@Component({
  selector: 'app-user-create-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatCheckbox, MatFormFieldModule, MatInputModule, DialogShell, AdminNotice, Icon, DepartmentField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    mat-form-field { width: 100%; }
    .roles { display: flex; flex-direction: column; gap: var(--s-2); margin: 0; padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); }
    legend { padding-inline: var(--s-2); font-size: var(--fs-sm); font-weight: 600; color: var(--c-text-2); }
  `,
  template: `
    <app-dialog-shell title="مستخدم جديد">
      <form id="uc-form" [formGroup]="form" (ngSubmit)="save()" class="stack" novalidate>
        <app-admin-notice>تحدّد أنت كلمة المرور الأولى، ويُطلب من المستخدم تغييرها عند أول دخول.</app-admin-notice>
        @if (formError(); as msg) {
          <div class="alert alert--danger" role="alert">
            <app-icon class="alert__icon" name="alert" [size]="18" />
            <div class="alert__text">{{ msg }}</div>
          </div>
        }
        <mat-form-field>
          <mat-label>اسم المستخدم</mat-label>
          <input id="uc-username" matInput class="ltr" formControlName="username" autocomplete="off" required [errorStateMatcher]="matchers.username" />
          <mat-hint>أحرف إنجليزية صغيرة، تبدأ بحرف، من 3 إلى 31 خانة (أرقام و . _ - مسموحة).</mat-hint>
          <mat-error>{{ errorOf('username') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الاسم</mat-label>
          <input id="uc-name" matInput formControlName="name" required [errorStateMatcher]="matchers.name" />
          <mat-error>{{ errorOf('name') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>البريد الإلكتروني</mat-label>
          <input id="uc-email" matInput class="ltr" type="email" formControlName="email" required [errorStateMatcher]="matchers.email" />
          <mat-error>{{ errorOf('email') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>كلمة المرور الأولى</mat-label>
          <input id="uc-password" matInput class="ltr" type="password" formControlName="password" autocomplete="new-password" required [errorStateMatcher]="matchers.password" />
          <mat-hint>{{ passwordHint }}.</mat-hint>
          <mat-error>{{ errorOf('password') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>المسمى الوظيفي</mat-label>
          <input id="uc-title" matInput formControlName="title" [errorStateMatcher]="matchers.title" />
          <mat-error>{{ serverErrors()['title'] }}</mat-error>
        </mat-form-field>
        <app-department-field fieldId="uc-department" [control]="form.controls.departmentId" [autoSelectOnly]="true" [error]="errorOf('departmentId')" />
        <fieldset class="roles">
          <legend>أدوار النظام</legend>
          @for (r of systemRoles(); track r.id) {
            <mat-checkbox [checked]="roleIds().includes(r.id)" (change)="toggleRole(r.id, $event.checked)">
              {{ r.name }} <span class="ltr muted">{{ r.key }}</span>
            </mat-checkbox>
          } @empty {
            <span class="muted">لا توجد أدوار نظام.</span>
          }
          @if (serverErrors()['systemRoleIds']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
        </fieldset>
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="uc-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving() ? 'true' : null">{{ saving() ? 'جارٍ الإنشاء…' : 'إنشاء المستخدم' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class UserCreateDialog {
  protected readonly ref = inject<DialogRef<User>>(DialogRef);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(UsersApi);
  private readonly userLookup = inject(UserLookup);
  private readonly roles = inject(RoleLookup);
  private readonly departments = inject(DepartmentLookup);
  private readonly toast = inject(ToastService);

  protected readonly passwordHint = PASSWORD_HINT;
  protected readonly systemRoles = computed(() => this.roles.items().filter((r) => r.scope === 'system'));
  protected readonly roleIds = signal<readonly string[]>([]);
  protected readonly saving = signal(false);
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});
  /** Non-field failures, e.g. 403 «لا تملك حق تفويض الدور …» when granting a role beyond your own rights. */
  protected readonly formError = signal<string | null>(null);

  protected readonly form = this.fb.group({
    username: this.fb.control('', [Validators.required, Validators.pattern(/^[a-z][a-z0-9._-]{2,30}$/)]),
    name: this.fb.control('', Validators.required),
    email: this.fb.control('', [Validators.required, Validators.email]),
    title: this.fb.control(''),
    password: this.fb.control('', [Validators.required, strongPassword()]),
    departmentId: this.fb.control('', Validators.required),
  });
  /** The department field also changes the value itself; reading this re-renders its error then. */
  private readonly departmentId = toSignal(this.form.controls.departmentId.valueChanges);

  /** Server message first, otherwise the client-side one for the first failing rule (only once the field was touched). */
  /** Error state of each field follows the message shown (server or client side). */
  protected readonly matchers: Record<CreateKey | 'title', ErrorStateMatcher> = {
    username: { isErrorState: () => !!this.errorOf('username') },
    name: { isErrorState: () => !!this.errorOf('name') },
    email: { isErrorState: () => !!this.errorOf('email') },
    password: { isErrorState: () => !!this.errorOf('password') },
    departmentId: { isErrorState: () => !!this.errorOf('departmentId') },
    title: { isErrorState: () => !!this.serverErrors()['title'] },
  };

  protected errorOf(key: CreateKey): string | null {
    const server = this.serverErrors()[key] || (key === 'password' ? this.serverErrors()['newPassword'] : undefined);
    if (server) return server;
    if (key === 'departmentId') this.departmentId();
    const c = this.form.controls[key];
    if (!c.touched || !c.invalid) return null;
    switch (key) {
      case 'username':
        return c.hasError('required') ? 'اسم المستخدم مطلوب.' : 'صيغة اسم المستخدم غير صحيحة.';
      case 'name':
        return 'الاسم مطلوب.';
      case 'email':
        return c.hasError('required') ? 'البريد الإلكتروني مطلوب.' : 'أدخل بريدًا إلكترونيًا صحيحًا.';
      case 'password':
        return passwordErrorMessage(c.errors);
      case 'departmentId':
        return 'القسم مطلوب.';
    }
  }

  protected toggleRole(id: string, checked: boolean): void {
    this.roleIds.update((ids) => (checked ? [...ids.filter((i) => i !== id), id] : ids.filter((i) => i !== id)));
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid('uc-form');
      return;
    }
    const v = this.form.getRawValue();
    const payload: UserCreate = {
      username: v.username.trim(),
      name: v.name.trim(),
      email: v.email.trim(),
      title: v.title.trim(),
      systemRoleIds: this.roleIds(),
      password: v.password,
      departmentId: v.departmentId,
    };
    this.saving.set(true);
    this.serverErrors.set({});
    this.formError.set(null);
    this.api.create(payload).subscribe({
      next: (created) => {
        this.userLookup.reload();
        this.toast.success('تم إنشاء المستخدم');
        this.ref.close(created);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        this.serverErrors.set(e.details ?? {});
        if (e.status === 403 || !e.details) this.formError.set(e.message);
        // The chosen department was deactivated meanwhile: refresh the choices (the field then asks again).
        if (e.serverCode === 'Department.Inactive') this.departments.reload();
      },
    });
  }
}
