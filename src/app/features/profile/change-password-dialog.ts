import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { PasswordChange } from '@features/auth/password-change';
import { DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { Icon } from '@shared/ui/icon/icon';
import { PASSWORD_HINT, passwordErrorMessage, strongPassword } from '@shared/util/password-rules';

type PasswordField = 'current' | 'next' | 'confirm';

/** Self-service password change from the profile page (current password, new password, confirmation). */
@Component({
  selector: 'app-change-password-dialog',
  imports: [ReactiveFormsModule, DialogShell, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .pw { position: relative; }
    .pw .input { padding-inline-end: 72px; }
    .pw__toggle { position: absolute; inset-block: 4px; inset-inline-end: 4px; height: auto; }
  `,
  template: `
    <app-dialog-shell title="تغيير كلمة المرور">
      <form id="pw-form" class="stack" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        @if (error(); as msg) {
          <div id="pw-error" class="alert alert--danger" role="alert">
            <app-icon class="alert__icon" name="alert" [size]="18" />
            <div class="alert__text">{{ msg }}</div>
          </div>
        }
        <div class="field">
          <label for="pw-current">كلمة المرور الحالية <span class="req" aria-hidden="true">*</span></label>
          <div class="pw">
            <input id="pw-current" class="input ltr" [type]="visible().current ? 'text' : 'password'" formControlName="currentPassword" autocomplete="current-password" aria-required="true"
              [attr.aria-invalid]="currentInvalid() ? 'true' : null" [attr.aria-describedby]="currentInvalid() ? 'pw-current-err' : null" />
            <button type="button" class="btn btn--ghost btn--sm pw__toggle" [attr.aria-pressed]="visible().current" (click)="toggle('current')">{{ visible().current ? 'إخفاء' : 'إظهار' }}</button>
          </div>
          @if (currentInvalid()) { <span id="pw-current-err" class="error-text" role="alert">كلمة المرور الحالية مطلوبة.</span> }
        </div>
        <div class="field">
          <label for="pw-next">كلمة المرور الجديدة <span class="req" aria-hidden="true">*</span></label>
          <div class="pw">
            <input id="pw-next" class="input ltr" [type]="visible().next ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password" aria-required="true"
              [attr.aria-invalid]="newError() ? 'true' : null" [attr.aria-describedby]="newError() ? 'pw-next-hint pw-next-err' : 'pw-next-hint'" />
            <button type="button" class="btn btn--ghost btn--sm pw__toggle" [attr.aria-pressed]="visible().next" (click)="toggle('next')">{{ visible().next ? 'إخفاء' : 'إظهار' }}</button>
          </div>
          <span id="pw-next-hint" class="hint">{{ passwordHint }}.</span>
          @if (newError(); as msg) { <span id="pw-next-err" class="error-text" role="alert">{{ msg }}</span> }
        </div>
        <div class="field">
          <label for="pw-confirm">تأكيد كلمة المرور <span class="req" aria-hidden="true">*</span></label>
          <div class="pw">
            <input id="pw-confirm" class="input ltr" [type]="visible().confirm ? 'text' : 'password'" formControlName="confirm" autocomplete="new-password" aria-required="true"
              [attr.aria-invalid]="confirmError() ? 'true' : null" [attr.aria-describedby]="confirmError() ? 'pw-confirm-err' : null" />
            <button type="button" class="btn btn--ghost btn--sm pw__toggle" [attr.aria-pressed]="visible().confirm" (click)="toggle('confirm')">{{ visible().confirm ? 'إخفاء' : 'إظهار' }}</button>
          </div>
          @if (confirmError(); as msg) { <span id="pw-confirm-err" class="error-text" role="alert">{{ msg }}</span> }
        </div>
      </form>
      <ng-container dialog-actions>
        <button type="button" class="btn btn--outline" (click)="ref.close()">إلغاء</button>
        <button type="submit" form="pw-form" class="btn btn--primary" [disabled]="submitting()" [attr.aria-busy]="submitting() ? 'true' : null">
          {{ submitting() ? 'جارٍ الحفظ…' : 'تغيير كلمة المرور' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class ChangePasswordDialog {
  protected readonly ref = inject<DialogRef<true>>(DialogRef);
  private readonly passwordChange = inject(PasswordChange);
  private readonly toast = inject(ToastService);

  protected readonly passwordHint = PASSWORD_HINT;
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly visible = signal<Readonly<Record<PasswordField, boolean>>>({ current: false, next: false, confirm: false });

  protected readonly form = inject(NonNullableFormBuilder).group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, strongPassword()]],
    confirm: ['', Validators.required],
  });

  protected toggle(field: PasswordField): void {
    this.visible.update((v) => ({ ...v, [field]: !v[field] }));
  }

  private mismatch(): boolean {
    const { newPassword, confirm } = this.form.getRawValue();
    return newPassword !== confirm;
  }

  protected currentInvalid(): boolean {
    const c = this.form.controls.currentPassword;
    return c.touched && c.invalid;
  }

  protected newError(): string | null {
    const c = this.form.controls.newPassword;
    return c.touched ? passwordErrorMessage(c.errors) : null;
  }

  protected confirmError(): string | null {
    const c = this.form.controls.confirm;
    if (!c.touched) return null;
    if (c.hasError('required')) return 'أكّد كلمة المرور.';
    return this.mismatch() ? 'كلمتا المرور غير متطابقتين.' : null;
  }

  protected submit(): void {
    if (this.form.invalid || this.mismatch()) {
      this.form.markAllAsTouched();
      const target = this.form.invalid ? document.getElementById('pw-form')?.querySelector<HTMLElement>('input.ng-invalid') : document.getElementById('pw-confirm');
      target?.focus();
      return;
    }
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.submitting.set(true);
    this.error.set(null);
    this.passwordChange.change(currentPassword, newPassword).subscribe({
      next: () => {
        this.toast.success('تم تغيير كلمة المرور');
        this.ref.close(true);
      },
      error: (e: ApiError) => {
        this.error.set(e.details?.['newPassword'] ?? e.details?.['currentPassword'] ?? e.message);
        this.submitting.set(false);
      },
    });
  }
}
