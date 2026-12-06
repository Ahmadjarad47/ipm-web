import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { Icon } from '@shared/ui/icon/icon';
import { GIT_CONNECTORS } from '@domain/git/git-connector';
import { providerLabel, webhookSteps } from './git-logic';
import { ProjectsApi } from '@domain/projects/project.api';
import { ProjectSummary, Repository } from '@domain/projects/project.models';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';

let nextId = 0;

export interface RepositoryConnectData {
  readonly projectId: string;
}

@Component({
  selector: 'app-repository-connect-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatExpansionModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    mat-form-field { width: 100%; }
    .secret-row { display: flex; gap: var(--s-2); align-items: flex-start; }
    .secret-row mat-form-field { flex: 1; min-width: 0; }
    .secret-row button { margin-block-start: 4px; }
    .setup { margin-block-start: var(--s-4); box-shadow: none; border: 1px solid var(--c-border); }
    .steps { margin: var(--s-2) 0; padding-inline-start: var(--s-5); display: grid; gap: var(--s-2); }
    .code { background: var(--c-surface-2); padding: 2px 6px; border-radius: 4px; word-break: break-all; overflow-wrap: anywhere; }
    @media (max-width: 640px) { .secret-row { flex-wrap: wrap; } .secret-row mat-form-field { flex-basis: 100%; } }
  `,
  template: `
    <app-dialog-shell title="ربط مستودع">
      <form [id]="uid" [formGroup]="form" (ngSubmit)="submit()" novalidate class="form-grid">
        <mat-form-field>
          <mat-label>المزوّد</mat-label>
          <mat-select [id]="uid + '-provider'" formControlName="provider" required>
            @for (p of providers; track p.value) {
              <mat-option [value]="p.value">{{ p.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>اسم المستودع</mat-label>
          <input matInput [id]="uid + '-name'" class="ltr" dir="ltr" formControlName="name" placeholder="owner/repository" autocomplete="off" required [errorStateMatcher]="matcher('name')" />
          <mat-error>{{ serverErrors()['name'] || 'الصيغة: owner/repository' }}</mat-error>
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>الرابط</mat-label>
          <input matInput [id]="uid + '-url'" class="ltr" dir="ltr" type="url" inputmode="url" formControlName="url" placeholder="https://git.example.com/owner/repository" autocomplete="off" required [errorStateMatcher]="matcher('url')" />
          <mat-error>{{ serverErrors()['url'] || 'أدخل رابط https صالحًا' }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الفرع الافتراضي</mat-label>
          <input matInput [id]="uid + '-branch'" class="ltr" dir="ltr" formControlName="defaultBranch" autocomplete="off" required [errorStateMatcher]="matcher('defaultBranch')" />
          <mat-error>{{ serverErrors()['defaultBranch'] || 'الفرع مطلوب' }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>رمز الوصول</mat-label>
          <input matInput [id]="uid + '-token'" class="ltr" dir="ltr" type="password" formControlName="accessToken" autocomplete="new-password" required [errorStateMatcher]="matcher('accessToken')" />
          <mat-hint>يُحفظ في مخزن الأسرار ولا يُعرض مرة أخرى</mat-hint>
          <mat-error>{{ serverErrors()['accessToken'] || 'رمز الوصول مطلوب' }}</mat-error>
        </mat-form-field>
        <div class="span-2 secret-row">
          <mat-form-field>
            <mat-label>سر توقيع Webhook</mat-label>
            <input matInput #secretInput [id]="uid + '-secret'" class="ltr" dir="ltr" [type]="secretVisible() ? 'text' : 'password'" formControlName="webhookSecret" autocomplete="new-password" required [errorStateMatcher]="matcher('webhookSecret')" />
            <mat-hint>أدخله نفسه في إعدادات Webhook لدى مزوّد Git؛ لن يُعرض مرة أخرى</mat-hint>
            <mat-error>{{ serverErrors()['webhookSecret'] || 'السر مطلوب (16 حرفًا على الأقل)' }}</mat-error>
          </mat-form-field>
          <button type="button" mat-stroked-button (click)="generate()">توليد</button>
          <button type="button" mat-button [disabled]="!form.controls.webhookSecret.value" (click)="copySecret()">
            <app-icon name="copy" [size]="14" /> نسخ
          </button>
        </div>
      </form>
      <mat-expansion-panel class="setup" appearance="flat">
        <mat-expansion-panel-header>
          <mat-panel-title>خطوات إعداد Webhook في {{ providerName() }}</mat-panel-title>
        </mat-expansion-panel-header>
        <ol class="steps">
          @for (s of steps(); track $index) {
            <li>{{ s.text }} @if (s.code) { <span class="ltr code">{{ s.code }}</span> }</li>
          }
        </ol>
        <p class="muted">رابط الحمولة يظهر في تبويب Git بعد الربط. السر يُعرض لك الآن فقط ولا يمكن استرجاعه؛ يمكن تدويره لاحقًا.</p>
      </mat-expansion-panel>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" [attr.form]="uid" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'جارٍ الربط…' : 'ربط' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class RepositoryConnectDialog {
  protected readonly uid = `repo-form-${++nextId}`;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(ProjectsApi);
  private readonly data = inject(DIALOG_DATA) as RepositoryConnectData;
  protected readonly ref = inject(DialogRef<ProjectSummary>);
  private readonly toast = inject(ToastService);

  protected readonly providers = (Object.keys(GIT_CONNECTORS) as Repository['provider'][]).map((value) => ({ value, label: providerLabel(value) }));
  protected readonly saving = signal(false);
  /** The webhook secret is shown as plain text only when copying failed, so the user can select and copy it by hand. */
  protected readonly secretVisible = signal(false);
  private readonly secretInput = viewChild<ElementRef<HTMLInputElement>>('secretInput');
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});

  protected readonly form = this.fb.group({
    provider: this.fb.control<Repository['provider']>('gitea', Validators.required),
    name: this.fb.control('', [Validators.required, Validators.pattern(/^[\w.-]+\/[\w.-]+$/)]),
    url: this.fb.control('', [Validators.required, Validators.pattern(/^https:\/\/\S+$/)]),
    defaultBranch: this.fb.control('main', Validators.required),
    accessToken: this.fb.control('', Validators.required),
    webhookSecret: this.fb.control('', [Validators.required, Validators.minLength(16)]),
  });

  private readonly provider = toSignal(this.form.controls.provider.valueChanges, { initialValue: this.form.controls.provider.value });
  /** Helper text comes from the provider's connector, never hard-coded per provider. */
  protected readonly steps = computed(() => webhookSteps(this.provider()));
  protected readonly providerName = computed(() => providerLabel(this.provider()));

  protected generate(): void {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const secret = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    this.form.controls.webhookSecret.setValue(secret);
    this.form.controls.webhookSecret.markAsTouched();
  }

  protected copySecret(): void {
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(this.form.controls.webhookSecret.value))
      .then(() => this.toast.success('نُسخ السر'))
      .catch(() => {
        this.toast.error('تعذّر النسخ، حدّد النص وانسخه يدويًا');
        this.secretVisible.set(true);
        setTimeout(() => {
          const el = this.secretInput()?.nativeElement;
          el?.focus();
          el?.select();
        });
      });
  }

  private readonly matchers = new Map<string, ErrorStateMatcher>();

  /** Shows a field's error for client validation and for errors the server returned for it. */
  protected matcher(name: keyof typeof this.form.controls): ErrorStateMatcher {
    let m = this.matchers.get(name);
    if (!m) {
      m = { isErrorState: () => this.showError(name) };
      this.matchers.set(name, m);
    }
    return m;
  }

  protected showError(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return (c.invalid && c.touched) || !!this.serverErrors()[name];
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.serverErrors.set({});
    this.api.connectRepository(this.data.projectId, this.form.getRawValue()).subscribe({
      next: (saved) => {
        this.clearToken();
        this.saving.set(false);
        this.ref.close(saved);
      },
      error: (err: unknown) => {
        this.clearToken();
        this.saving.set(false);
        if (isApiError(err)) this.serverErrors.set(err.details ?? {});
      },
    });
  }

  private clearToken(): void {
    this.form.controls.accessToken.reset('');
    this.form.controls.webhookSecret.reset('');
  }
}
