import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { AuthService } from '@core/auth/auth.service';
import {
  DateFormatPreference,
  DensityPreference,
  LANDING_PAGES,
  NotifyEvent,
  PreferencesStore,
  ThemePreference,
} from '@core/preferences/preferences.store';
import { RoleLookup, UserLookup } from '@domain/users/user.api';
import { AppDatePipe } from '@shared/pipes/pipes';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { ChangePasswordDialog } from './change-password-dialog';
import { TelegramLinkCard } from './telegram-link-card';

const NOTIFY_LABELS: readonly { readonly key: NotifyEvent; readonly label: string }[] = [
  { key: 'assignment', label: 'إسناد عمل إليّ' },
  { key: 'mention', label: 'إشارة إليّ في تعليق' },
  { key: 'approvalRequest', label: 'طلب موافقة بانتظاري' },
  { key: 'decision', label: 'قرار على طلب أرسلته' },
  { key: 'comment', label: 'تعليق جديد على عمل أتابعه' },
];

const THEMES: readonly { readonly value: ThemePreference; readonly label: string }[] = [
  { value: 'light', label: 'فاتح' },
  { value: 'dark', label: 'داكن' },
  { value: 'auto', label: 'تلقائي (حسب النظام)' },
];

@Component({
  selector: 'app-profile-page',
  imports: [
    PageHeader, AppDatePipe, TelegramLinkCard,
    MatButtonModule, MatCardModule, MatCheckbox, MatFormFieldModule, MatRadioModule, MatSelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="الملف الشخصي" subtitle="بيانات حسابك وتفضيلات الواجهة." />

    <div class="grid cols">
      <mat-card appearance="outlined" role="region" aria-labelledby="acc-h">
        <mat-card-content>
          <h2 id="acc-h" class="section-title">بيانات الحساب</h2>
          @if (auth.user(); as user) {
            <dl class="kv">
              <dt>الاسم</dt><dd>{{ user.name }}</dd>
              <dt>البريد الإلكتروني</dt><dd><span class="ltr" dir="ltr">{{ user.email }}</span></dd>
              <dt>المسمى الوظيفي</dt><dd>{{ user.title || '—' }}</dd>
              <dt>الأدوار</dt><dd>{{ roles() || '—' }}</dd>
            </dl>
            <p class="muted hint">هذه البيانات للقراءة فقط؛ يعدّلها مدير النظام.</p>
          }
        </mat-card-content>
      </mat-card>

      <mat-card appearance="outlined" role="region" aria-labelledby="sess-h">
        <mat-card-content>
          <h2 id="sess-h" class="section-title">الجلسة</h2>
          <dl class="kv">
            <dt>تنتهي في</dt><dd>{{ auth.session()?.expiresAt | appDate: true }}</dd>
          </dl>
          <button type="button" mat-stroked-button (click)="auth.logout()">تسجيل الخروج</button>
        </mat-card-content>
      </mat-card>

      <mat-card appearance="outlined" role="region" aria-labelledby="pw-h">
        <mat-card-content>
          <h2 id="pw-h" class="section-title">كلمة المرور</h2>
          <p class="muted hint">اختر كلمة مرور جديدة تعرفها وحدك. تحتاج إلى كلمة المرور الحالية.</p>
          <button type="button" mat-stroked-button (click)="changePassword()">تغيير كلمة المرور</button>
        </mat-card-content>
      </mat-card>

      <app-telegram-link-card />
    </div>

    <mat-card id="preferences" appearance="outlined" role="region" aria-labelledby="pref-h">
      <mat-card-content class="prefs">
        <h2 id="pref-h" class="section-title">تفضيلات الواجهة</h2>
        <p class="muted hint">تُحفظ هذه التفضيلات في هذا المتصفح فقط ولا تؤثر على الخادم.</p>

        <div class="form-grid">
          <mat-form-field>
            <mat-label>صفحة البدء بعد الدخول</mat-label>
            <mat-select id="landing" [value]="prefs().landingPage" (selectionChange)="prefsStore.update({ landingPage: $event.value })">
              @for (p of landingPages; track p.link) {
                <mat-option [value]="p.link">{{ p.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>كثافة الجداول الافتراضية</mat-label>
            <mat-select id="density" [value]="prefs().tableDensity" (selectionChange)="setDensity($event.value)">
              <mat-option value="comfortable">مريحة</mat-option>
              <mat-option value="compact">مضغوطة</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field>
            <mat-label>عرض التواريخ</mat-label>
            <mat-select id="datefmt" [value]="prefs().dateFormat" (selectionChange)="setDateFormat($event.value)">
              <mat-option value="relative">نسبي (قبل ساعتين)</mat-option>
              <mat-option value="absolute">مطلق (12 يناير 2026)</mat-option>
            </mat-select>
            <mat-hint>تلميح لشاشات القوائم؛ بعض الشاشات تعرض التاريخ المطلق دائمًا.</mat-hint>
          </mat-form-field>
          <fieldset class="fs">
            <legend>المظهر</legend>
            <mat-radio-group class="seg" name="theme" [value]="prefs().theme" (change)="prefsStore.update({ theme: $event.value })">
              @for (t of themes; track t.value) {
                <mat-radio-button [value]="t.value">{{ t.label }}</mat-radio-button>
              }
            </mat-radio-group>
          </fieldset>
        </div>

        <fieldset class="fs">
          <legend>إشعارات الواجهة</legend>
          @for (n of notify; track n.key) {
            <mat-checkbox [checked]="prefs().notify[n.key]" (change)="prefsStore.setNotify(n.key, $event.checked)">{{ n.label }}</mat-checkbox>
          }
          <mat-checkbox [checked]="prefs().notifySound" (change)="prefsStore.setNotifySound($event.checked)">صوت عند وصول إشعار</mat-checkbox>
        </fieldset>

        <div class="actions">
          <button type="button" mat-stroked-button (click)="prefsStore.reset()">استعادة الافتراضي</button>
        </div>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .cols { grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: var(--s-4); margin-bottom: var(--s-4); }
    .kv { margin: 0 0 var(--s-3); }
    .hint { font-size: var(--fs-sm); margin-bottom: var(--s-3); }
    .prefs { display: flex; flex-direction: column; gap: var(--s-4); }
    .fs { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; }
    .fs legend { font-size: var(--fs-sm); font-weight: 600; color: var(--c-text-2); padding: 0 0 var(--s-2); }
    .seg { display: flex; flex-direction: row; flex-wrap: wrap; gap: var(--s-4); }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; }
    .kv dd { overflow-wrap: anywhere; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); }
    @media (max-width: 480px) { .actions .mat-mdc-button-base { inline-size: 100%; } }
  `,
})
export class ProfilePage {
  protected readonly auth = inject(AuthService);
  protected readonly prefsStore = inject(PreferencesStore);
  private readonly dialog = inject(DialogService);
  private readonly users = inject(UserLookup);
  private readonly roleLookup = inject(RoleLookup);

  protected readonly prefs = this.prefsStore.prefs;
  protected readonly landingPages = LANDING_PAGES;
  protected readonly themes = THEMES;
  protected readonly notify = NOTIFY_LABELS;

  protected readonly roles = computed(() => {
    const me = this.users.get(this.auth.user()?.id);
    return (me?.systemRoleIds ?? [])
      .map((id) => this.roleLookup.get(id)?.name)
      .filter((n): n is string => !!n)
      .join('، ');
  });

  protected changePassword(): void {
    this.dialog.open<ChangePasswordDialog, void, true>(ChangePasswordDialog, { width: DIALOG_WIDTH.sm });
  }

  protected setDensity(value: DensityPreference): void {
    this.prefsStore.update({ tableDensity: value });
  }

  protected setDateFormat(value: DateFormatPreference): void {
    this.prefsStore.update({ dateFormat: value });
  }
}
