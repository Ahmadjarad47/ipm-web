import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { ApiError } from '@core/models/api-error.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Icon } from '@shared/ui/icon/icon';
import { PASSWORD_HINT, passwordErrorMessage, strongPassword } from '@shared/util/password-rules';
import { PasswordChange } from './password-change';

/**
 * The first password was set by an administrator, so the server refuses everything else until the user chooses their own
 * (spec 01). Also reachable on purpose later; the server checks the current password.
 */
@Component({
  selector: 'app-change-password',
  imports: [ReactiveFormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-shell.scss',
  template: `
    <div class="login">
      <section class="hero on-dark" aria-hidden="true">
        <span class="logo">م</span>
        <h2>نظام إدارة المشاريع الداخلي</h2>
        <p>خطوة أخيرة قبل البدء: اختر كلمة مرور خاصة بك لحماية حسابك.</p>
        <ul>
          <li>8 أحرف على الأقل</li>
          <li>تحتوي على حرف ورقم</li>
          <li>لا تشاركها مع أحد</li>
        </ul>
      </section>

      <section class="panel">
        <form id="cp-form" class="card form" [formGroup]="form" (ngSubmit)="submit()" novalidate [attr.aria-busy]="submitting()">
          <div class="brand-compact">
            <span class="logo logo--sm" aria-hidden="true">م</span>
            <span>نظام إدارة المشاريع الداخلي</span>
          </div>
          <h1>اختر كلمة مرور جديدة</h1>
          <p class="muted">كلمة المرور الحالية أعطاك إياها مدير النظام. اختر كلمة مرور خاصة بك للمتابعة.</p>

          @if (error()) {
            <div id="cp-error" class="alert alert--danger" role="alert">
              <app-icon class="alert__icon" name="alert" [size]="18" />
              <div class="alert__text">{{ error() }}</div>
            </div>
          }

          <div class="field">
            <label for="current">كلمة المرور الحالية</label>
            <div class="pw">
              <input id="current" class="input" [type]="show() ? 'text' : 'password'" formControlName="currentPassword" autocomplete="current-password" dir="ltr" aria-required="true"
                [attr.aria-invalid]="currentInvalid() ? 'true' : null" [attr.aria-describedby]="currentInvalid() ? 'current-err' : null" />
              <button type="button" class="btn btn--ghost pw-toggle" (click)="show.set(!show())" [attr.aria-pressed]="show()"
                [attr.aria-label]="show() ? 'إخفاء كلمات المرور' : 'إظهار كلمات المرور'">
                {{ show() ? 'إخفاء' : 'إظهار' }}
              </button>
            </div>
            @if (currentInvalid()) {
              <span id="current-err" class="error-text" role="alert">كلمة المرور الحالية مطلوبة.</span>
            }
          </div>
          <div class="field">
            <label for="next">كلمة المرور الجديدة</label>
            <input id="next" class="input" [type]="show() ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password" dir="ltr" aria-required="true"
              [attr.aria-invalid]="newError() ? 'true' : null" [attr.aria-describedby]="newError() ? 'next-hint next-err' : 'next-hint'" />
            <span id="next-hint" class="hint">{{ passwordHint }}.</span>
            @if (newError(); as msg) {
              <span id="next-err" class="error-text" role="alert">{{ msg }}</span>
            }
          </div>
          <div class="field">
            <label for="confirm">تأكيد كلمة المرور</label>
            <input id="confirm" class="input" [type]="show() ? 'text' : 'password'" formControlName="confirm" autocomplete="new-password" dir="ltr" aria-required="true"
              [attr.aria-invalid]="confirmError() ? 'true' : null" [attr.aria-describedby]="confirmError() ? 'confirm-err' : null" />
            @if (confirmError(); as msg) {
              <span id="confirm-err" class="error-text" role="alert">{{ msg }}</span>
            }
          </div>

          <button type="submit" class="btn btn--primary submit" [disabled]="submitting()" [attr.aria-busy]="submitting() ? 'true' : null">
            {{ submitting() ? 'جارٍ الحفظ…' : 'حفظ ومتابعة' }}
          </button>
          <button type="button" class="btn btn--ghost" (click)="auth.logout()">تسجيل الخروج</button>
        </form>
      </section>
    </div>
  `,
})
export class ChangePassword {
  protected readonly auth = inject(AuthService);
  private readonly passwordChange = inject(PasswordChange);
  private readonly router = inject(Router);
  private readonly preferences = inject(PreferencesStore);

  protected readonly form = inject(NonNullableFormBuilder).group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, strongPassword()]],
    confirm: ['', Validators.required],
  });
  protected readonly passwordHint = PASSWORD_HINT;
  protected readonly show = signal(false);
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  protected mismatch(): boolean {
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
      const target = this.form.invalid ? document.getElementById('cp-form')?.querySelector<HTMLElement>('input.ng-invalid') : document.getElementById('confirm');
      target?.focus();
      return;
    }
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.submitting.set(true);
    this.error.set(null);
    this.passwordChange.change(currentPassword, newPassword).subscribe({
      next: () => {
        void this.router.navigateByUrl(this.preferences.prefs().landingPage);
      },
      error: (e: ApiError) => {
        this.error.set(e.details?.['newPassword'] ?? e.message);
        this.submitting.set(false);
      },
    });
  }
}
