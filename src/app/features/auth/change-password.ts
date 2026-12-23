import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { ApiError } from '@core/models/api-error.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { Icon } from '@shared/ui/icon/icon';
import { PASSWORD_HINT, passwordErrorMessage, strongPassword } from '@shared/util/password-rules';
import { PasswordChange } from './password-change';
import { BrandLogo } from '@shared/ui/brand-logo/brand-logo';

/**
 * The first password was set by an administrator, so the server refuses everything else until the user chooses their own
 * (spec 01). Also reachable on purpose later; the server checks the current password.
 */
@Component({
  selector: 'app-change-password',
  imports: [BrandLogo, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './auth-shell.scss',
  template: `
    <div class="login">
      <section class="hero on-dark" aria-hidden="true">
        <app-brand-logo class="hero-logo" [height]="120" [onDark]="true" />
        <h2>رعد لإدارة المشاريع</h2>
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
            <app-brand-logo [height]="48" />
            <span>رعد لإدارة المشاريع</span>
          </div>
          <h1>اختر كلمة مرور جديدة</h1>
          <p class="muted">كلمة المرور الحالية أعطاك إياها مدير النظام. اختر كلمة مرور خاصة بك للمتابعة.</p>

          @if (error()) {
            <div id="cp-error" class="alert alert--danger" role="alert">
              <app-icon class="alert__icon" name="alert" size="lg" />
              <div class="alert__text">{{ error() }}</div>
            </div>
          }

          <mat-form-field>
            <mat-label>كلمة المرور الحالية</mat-label>
            <input matInput id="current" [type]="show() ? 'text' : 'password'" formControlName="currentPassword" autocomplete="current-password" dir="ltr" required />
            <button type="button" mat-button matSuffix class="pw-toggle" (click)="show.set(!show())" [attr.aria-pressed]="show()"
              [attr.aria-label]="show() ? 'إخفاء كلمات المرور' : 'إظهار كلمات المرور'">
              {{ show() ? 'إخفاء' : 'إظهار' }}
            </button>
            <mat-error>كلمة المرور الحالية مطلوبة.</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>كلمة المرور الجديدة</mat-label>
            <input matInput id="next" [type]="show() ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password" dir="ltr" required />
            <mat-hint>{{ passwordHint }}.</mat-hint>
            <mat-error>{{ newError() }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>تأكيد كلمة المرور</mat-label>
            <input matInput id="confirm" [type]="show() ? 'text' : 'password'" formControlName="confirm" autocomplete="new-password" dir="ltr" required
              [errorStateMatcher]="confirmMatcher" />
            <mat-error>{{ confirmError() }}</mat-error>
          </mat-form-field>

          <button type="submit" mat-flat-button class="submit" [disabled]="submitting()" [attr.aria-busy]="submitting() ? 'true' : null">
            {{ submitting() ? 'جارٍ الحفظ…' : 'حفظ ومتابعة' }}
          </button>
          <button type="button" mat-button (click)="auth.logout()">تسجيل الخروج</button>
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

  /** The confirmation control is valid on its own; it is in error when it differs from the new password. */
  protected readonly confirmMatcher: ErrorStateMatcher = { isErrorState: () => !!this.confirmError() };

  protected mismatch(): boolean {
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
