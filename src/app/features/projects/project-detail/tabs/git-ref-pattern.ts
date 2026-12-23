import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectsApi } from '@domain/projects/project.api';
import { ProjectSummary } from '@domain/projects/project.models';
import { defaultRefPattern } from '@domain/git/ref-pattern';
import { effectivePattern, testRefPattern } from './git-logic';

let nextId = 0;

/** The project's work item reference pattern with a live tester. Shown to `git.manage` holders. */
@Component({
  selector: 'app-git-ref-pattern',
  imports: [FormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined" [attr.aria-labelledby]="uid + '-title'">
     <mat-card-content>
      <h2 class="section-title" [id]="uid + '-title'">نمط رمز العمل في Git</h2>
      <p class="muted">يُربط كل إيداع أو فرع أو طلب دمج برمز العمل الذي يطابق هذا النمط (مجموعة التقاط واحدة).</p>
      <mat-form-field>
        <mat-label>النمط (تعبير نمطي)</mat-label>
        <input matInput [id]="uid + '-pattern'" class="ltr" dir="ltr" autocomplete="off" spellcheck="false" [ngModel]="draft()" (ngModelChange)="draft.set($event); serverError.set('')" [errorStateMatcher]="errorMatcher" />
        <mat-hint>الافتراضي: <span class="ltr">{{ defaultPattern() }}</span></mat-hint>
        <mat-error>{{ shownError() }}</mat-error>
      </mat-form-field>
      <mat-form-field>
        <mat-label>اختبار — الصق رسالة إيداع أو اسم فرع</mat-label>
        <textarea matInput [id]="uid + '-sample'" class="ltr" dir="ltr" rows="2" [ngModel]="sample()" (ngModelChange)="sample.set($event)" placeholder="feat: login page (ERP-104)"></textarea>
      </mat-form-field>
      @if (sample().trim()) {
        <div class="result" role="status" aria-live="polite">
          @if (test().error) {
            <span class="error">لا يمكن الاختبار: {{ test().error }}</span>
          } @else {
            <p class="ltr preview" dir="ltr">
              @for (s of test().segments; track $index) {
                @if (s.match) {
                  <mark>{{ s.text }}</mark>
                } @else {
                  <span>{{ s.text }}</span>
                }
              }
            </p>
            <strong>{{ test().refs.length ? 'الرموز المكتشفة:' : 'لم يُكتشف أي رمز عمل.' }}</strong>
            @for (r of test().refs; track r) {
              <span class="ltr ref">{{ r }}</span>
            }
          }
        </div>
      }
      <div class="actions">
        <button type="button" mat-flat-button [disabled]="saving() || !dirty() || !!clientError()" (click)="save()">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ النمط' }}</button>
        <button type="button" mat-stroked-button [disabled]="saving() || draft() === defaultPattern()" (click)="reset()">استعادة الافتراضي</button>
      </div>
     </mat-card-content>
    </mat-card>
  `,
  styles: `
    :host { display: block; margin-block-start: var(--s-6); }
    .error { color: var(--c-danger); font-size: var(--fs-xs); }
    mat-form-field { display: block; width: 100%; margin-block-end: var(--s-2); }
    .result { display: grid; gap: var(--s-2); padding: var(--s-3); border-radius: var(--r-md); background: var(--c-surface-2); margin-block: var(--s-3); }
    .preview { margin: 0; white-space: pre-wrap; word-break: break-all; }
    mark { background: var(--c-gold-100); color: var(--c-text); padding: 0 2px; border-radius: var(--r-xs); font-weight: 700; }
    .ref { color: var(--link); font-weight: 700; }
    .actions { display: flex; gap: var(--s-2); flex-wrap: wrap; margin-block-start: var(--s-3); }
    .result { overflow-wrap: anywhere; min-inline-size: 0; }
    .ref { overflow-wrap: anywhere; }
    @media (max-width: 768px) {
      .actions button { flex: 1 1 100%; }
    }
  `,
})
export class GitRefPattern {
  readonly project = input.required<ProjectSummary>();
  readonly changed = output<void>();
  protected readonly uid = `rp${++nextId}`;

  private readonly api = inject(ProjectsApi);
  private readonly toast = inject(ToastService);

  protected readonly defaultPattern = computed(() => defaultRefPattern(this.project().code));
  private readonly saved = computed(() => effectivePattern(this.project().refPattern, this.project().code));
  protected readonly draft = linkedSignal(() => this.saved());
  protected readonly sample = signal('');
  protected readonly saving = signal(false);
  protected readonly serverError = signal('');
  protected readonly errorMatcher: ErrorStateMatcher = { isErrorState: () => !!this.shownError() };

  protected readonly dirty = computed(() => this.draft().trim() !== this.saved());
  protected readonly test = computed(() => testRefPattern(this.draft().trim(), this.project().code, this.sample()));
  /** Validation of the pattern itself (same rules as the server), even before anything is pasted. */
  protected readonly clientError = computed(() => testRefPattern(this.draft().trim(), this.project().code, '').error);
  protected readonly shownError = computed(() => this.serverError() || (this.draft().trim() ? this.clientError() : 'النمط فارغ.'));

  protected save(): void {
    if (this.clientError()) return;
    this.persist(this.draft().trim() === this.defaultPattern() ? null : this.draft().trim(), 'حُفظ النمط');
  }

  protected reset(): void {
    this.draft.set(this.defaultPattern());
    this.persist(null, 'استُعيد النمط الافتراضي');
  }

  private persist(pattern: string | null, message: string): void {
    this.saving.set(true);
    this.serverError.set('');
    this.api.setRefPattern(this.project().id, pattern).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success(message);
        this.changed.emit();
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (isApiError(e)) this.serverError.set(e.details?.['refPattern'] ?? e.message);
      },
    });
  }
}
