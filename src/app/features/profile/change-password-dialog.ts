import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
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
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, DialogShell, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `mat-form-field { width: 100%; }`,
  template: `
    <app-dialog-shell title="تغيير كلمة المرور">
      <form id="pw-form" class="stack" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        @if (error(); as msg) {
          <div id="pw-error" class="alert alert--danger" role="alert">
            <app-icon class="alert__icon" name="alert" [size]="18" />
            <div class="alert__text">{{ msg }}</div>
          </div>
        }
        <mat-form-field>
          <mat-label>كلمة المرور الحالية</mat-label>
          <input matInput id="pw-current" class="ltr" dir="ltr" [type]="visible().current ? 'text' : 'password'" formControlName="currentPassword" autocomplete="current-password" required />
          <button type="button" mat-button matSuffix class="pw-toggle" [attr.aria-pressed]="visible().current" (click)="toggle('current')">{{ visible().current ? 'إخفاء' : 'إظهار' }}</button>
          <mat-error>كلمة المرور الحالية مطلوبة.</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>كلمة المرور الجديدة</mat-label>
          <input matInput id="pw-next" class="ltr" dir="ltr" [type]="visible().next ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password" required />
          <button type="button" mat-button matSuffix class="pw-toggle" [attr.aria-pressed]="visible().next" (click)="toggle('next')">{{ visible().next ? 'إخفاء' : 'إظهار' }}</button>
          <mat-hint>{{ passwordHint }}.</mat-hint>
          <mat-error>{{ newError() }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>تأكيد كلمة المرور</mat-label>
          <input matInput id="pw-confirm" class="ltr" dir="ltr" [type]="visible().confirm ? 'text' : 'password'" formControlName="confirm" autocomplete="new-password" required
            [errorStateMatcher]="confirmMatcher" />
          <button type="button" mat-button matSuffix class="pw-toggle" [attr.aria-pressed]="visible().confirm" (click)="toggle('confirm')">{{ visible().confirm ? 'إخفاء' : 'إظهار' }}</button>
          <mat-error>{{ confirmError() }}</mat-error>
        </mat-form-field>
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="pw-form" mat-flat-button [disabled]="submitting()" [attr.aria-busy]="submitting() ? 'true' : null">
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

  protected readonly confirmMatcher: ErrorStateMatcher = { isErrorState: () => !!this.confirmError() };

  private mismatch(): boolean {
    const { newPassword, confirm } = this.form.getRawValue();
    return newPassword !== confirm;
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
