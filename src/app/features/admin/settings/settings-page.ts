import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { map, startWith } from 'rxjs';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { SettingsStore } from '@domain/settings/settings.api';
import { WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { HELP } from '@shared/help/help-texts';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { HelpTip } from '@shared/ui/help-tip/help-tip';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { DEFAULT_SETTINGS, IsoWeekday, PROGRESS_MODE_LABELS, ProgressMode, SettingsUpdate, sortWeekdays, SystemSettings, WEEKDAYS, workingDaysProblem } from '@domain/settings/settings.models';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { ADMIN_HELP } from '../shared/admin-help';
import { AdminNotice } from '../shared/admin-notice';
import { HasUnsavedChanges, warnBeforeUnload } from '../shared/unsaved-changes';
import { progressExample, sameIds } from './progress-example';

/** Extensions that may never be uploaded (FR-COL-05). */
const BLOCKED_EXTENSIONS: readonly string[] = ['exe', 'bat', 'cmd', 'sh', 'ps1', 'msi', 'js', 'vbs', 'jar', 'scr', 'dll', 'com'];

const TIME_ZONES: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'Asia/Riyadh', label: 'الرياض (Asia/Riyadh)' },
  { id: 'Asia/Dubai', label: 'دبي (Asia/Dubai)' },
  { id: 'Asia/Kuwait', label: 'الكويت (Asia/Kuwait)' },
  { id: 'Africa/Cairo', label: 'القاهرة (Africa/Cairo)' },
  { id: 'Asia/Amman', label: 'عمّان (Asia/Amman)' },
  { id: 'UTC', label: 'التوقيت العالمي (UTC)' },
];

type NumberKey = 'sessionHours' | 'commentEditHours' | 'attachmentMaxMb' | 'auditRetentionDays';
type BoolKey = 'allowCrossProjectRelations' | 'allowSelfApproval' | 'projectsPrivateByDefault';

/** The server may leave a setting out: the form and the dirty check must both read it with the same default. */
function withDefaults(s: SystemSettings): SystemSettings {
  const present = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== null));
  return { ...DEFAULT_SETTINGS, ...present } as SystemSettings;
}

/** Organisation settings (`settings.manage`); every change is audited (NFR-13). */
@Component({
  selector: 'app-settings-page',
  imports: [MatButtonModule, MatCard, MatCardContent, MatCheckbox, MatChipsModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggle, ReactiveFormsModule, PageHeader, AdminNotice, Icon, Skeleton, ErrorState, HelpTip],
  host: { '(window:beforeunload)': 'onUnload($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './settings-page.scss',
  template: `
    <app-page-header title="إعدادات النظام" subtitle="سياسات المؤسسة القابلة للضبط. كل تغيير يُسجَّل في سجل التدقيق." />

    @if (store.loading() && !store.current()) {
      <app-skeleton variant="detail" [count]="5" />
    } @else if (!store.current()) {
      <mat-card appearance="outlined"><app-error-state title="تعذّر تحميل الإعدادات" (retry)="store.reload()" /></mat-card>
    } @else {
      <form class="stack" [formGroup]="form" (ngSubmit)="save()" aria-label="إعدادات النظام">
        <mat-card appearance="outlined" aria-labelledby="g-session">
          <mat-card-content class="stack">
            <div><h2 id="g-session">الجلسات</h2><p class="muted">مدة بقاء الجلسة قبل طلب تسجيل الدخول من جديد.</p></div>
            <mat-form-field class="narrow">
              <mat-label>مدة الجلسة (ساعات)</mat-label>
              <input id="s-session" matInput class="ltr" type="number" min="1" max="24" formControlName="sessionHours" [errorStateMatcher]="m.sessionHours" />
              <mat-hint>من 1 إلى 24 ساعة. تُطبَّق على الجلسات الجديدة.</mat-hint>
              <mat-error>{{ errorOf('sessionHours', 'القيمة بين 1 و 24.') }}</mat-error>
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="g-collab">
          <mat-card-content class="stack">
            <div><h2 id="g-collab">التعاون</h2><p class="muted">قواعد التعليقات والنقاش.</p></div>
            <mat-form-field class="narrow">
              <mat-label>مهلة تعديل التعليق (ساعات)</mat-label>
              <input id="s-comment" matInput class="ltr" type="number" min="0" max="168" formControlName="commentEditHours" [errorStateMatcher]="m.commentEditHours" />
              <mat-hint>من 0 إلى 168 ساعة؛ 0 يعني منع التعديل بعد النشر.</mat-hint>
              <mat-error>{{ errorOf('commentEditHours', 'القيمة بين 0 و 168.') }}</mat-error>
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="g-att">
          <mat-card-content class="stack">
            <div><h2 id="g-att">المرفقات</h2><p class="muted">الحد الأقصى للحجم والامتدادات المسموحة.</p></div>
            <mat-form-field class="narrow">
              <mat-label>الحجم الأقصى للملف (ميغابايت)</mat-label>
              <input id="s-mb" matInput class="ltr" type="number" min="1" max="100" formControlName="attachmentMaxMb" [errorStateMatcher]="m.attachmentMaxMb" />
              <mat-hint>من 1 إلى 100.</mat-hint>
              <mat-error>{{ errorOf('attachmentMaxMb', 'القيمة بين 1 و 100.') }}</mat-error>
            </mat-form-field>
            <mat-form-field>
              <mat-label>الامتدادات المسموحة</mat-label>
              <mat-chip-grid #extGrid aria-label="الامتدادات المسموحة" [errorStateMatcher]="m.extensions">
                @for (ext of extensions(); track ext) {
                  <mat-chip-row (removed)="removeExtension(ext)">
                    <span class="ltr">{{ ext }}</span>
                    <button type="button" matChipRemove [attr.aria-label]="'إزالة الامتداد ' + ext"><app-icon name="close" size="sm" /></button>
                  </mat-chip-row>
                }
              </mat-chip-grid>
              <input id="s-ext" class="ltr" placeholder="مثال: pdf" autocomplete="off" [matChipInputFor]="extGrid" [matChipInputAddOnBlur]="false"
                [value]="extDraft()" (input)="extDraft.set($any($event.target).value)" (matChipInputTokenEnd)="addExtension()" />
              <button type="button" mat-stroked-button matSuffix (click)="addExtension()"><app-icon name="plus" /> إضافة</button>
              <mat-hint>أحرف إنجليزية صغيرة وأرقام بدون نقطة. الامتدادات التنفيذية محظورة دائمًا.</mat-hint>
              <mat-error>{{ extError() || serverErrors()['attachmentExtensions'] }}</mat-error>
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="g-pol">
          <mat-card-content class="stack">
            <div><h2 id="g-pol">السياسات</h2><p class="muted">قواعد الوصول والعلاقات والموافقات.</p></div>
            <mat-slide-toggle formControlName="allowCrossProjectRelations"><span class="opt"><strong>السماح بعلاقات بين المشاريع</strong><span class="hint">يتيح ربط أعمال من مشاريع مختلفة. الافتراضي: معطّل.</span></span></mat-slide-toggle>
            <mat-slide-toggle formControlName="projectsPrivateByDefault"><span class="opt"><strong>المشاريع الجديدة خاصة افتراضيًا</strong><span class="hint">لا يراها إلا أعضاؤها حتى يُغيَّر ذلك صراحةً.</span></span></mat-slide-toggle>
            <mat-slide-toggle formControlName="allowSelfApproval"><span class="opt"><strong>السماح بالموافقة الذاتية</strong><span class="hint">استثناء من منع الموافقة على طلبك.</span></span></mat-slide-toggle>
            @if (form.controls.allowSelfApproval.value) {
              <app-admin-notice tone="warning">تحذير: تفعيل الموافقة الذاتية يُضعف الفصل بين مقدِّم الطلب ومعتمِده. هذا استثناء يُسجَّل في سجل التدقيق، ولا يُنصح به إلا للضرورة.</app-admin-notice>
            }
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="g-prog">
          <mat-card-content class="stack">
            <div><h2 id="g-prog">احتساب التقدم</h2><p class="muted">أنواع الأعمال التي يُحتسب منها تقدم المشروع.</p></div>
            <fieldset class="types">
              <legend>الأنواع المحتسبة <app-help-tip [text]="progressHelp" /></legend>
              <div class="chk-list">
                @for (t of types(); track t.id) {
                  <mat-checkbox [checked]="includedTypeIds().includes(t.id)" (change)="toggleType(t.id, $event.checked)">
                    {{ t.name }}@if (!t.active) { <span class="muted"> (معطّل)</span> }
                  </mat-checkbox>
                } @empty {
                  <span class="muted">لا توجد أنواع.</span>
                }
              </div>
              <span class="hint">{{ includedTypeIds().length ? 'يُحتسب التقدم من الأنواع المحددة فقط.' : 'لم تُحدَّد أنواع: تُحتسب كل الأنواع (الافتراضي).' }}</span>
              @if (includedTypeIds().length) {
                <button type="button" mat-button class="clear" (click)="includedTypeIds.set([])">احتساب كل الأنواع</button>
              }
              @if (serverErrors()['progressIncludedTypeIds']; as e) { <span class="error-text" role="alert">{{ e }}</span> }
            </fieldset>
            <mat-form-field class="narrow">
              <mat-label>نسبة إنجاز العمل</mat-label>
              <mat-select id="s-progress-mode" formControlName="progressMode">
                @for (m of progressModes; track m) { <mat-option [value]="m">{{ progressModeLabels[m] }}</mat-option> }
              </mat-select>
              <mat-hint>{{ form.controls.progressMode.value === 'status' ? 'تأخذ كل حالة عمل نسبتها من شاشة «الحالات وسير العمل»، ولا تُعدَّل يدويًا.' : 'يكتب المكلّف نسبة الإنجاز (0–100) لكل عمل.' }}</mat-hint>
              <mat-error>{{ serverErrors()['progressMode'] }}</mat-error>
            </mat-form-field>
            <div class="example" role="note" aria-label="مثال حي على معادلة التقدم">
              <strong>{{ example().scope }} <app-help-tip [text]="progressRuleHelp" /></strong>
              <span>{{ example().formula }}</span>
              <span class="hl">{{ example().example }}</span>
            </div>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="g-days">
          <mat-card-content class="stack">
            <div><h2 id="g-days">أيام العمل</h2><p class="muted">الأيام التي تُحتسب منها مدة الأعمال (من تاريخ البدء إلى الاستحقاق).</p></div>
            <fieldset class="types">
              <legend>أيام العمل في الأسبوع</legend>
              <div class="chk-list">
                @for (d of weekdays; track d.day) {
                  <mat-checkbox [checked]="workingDays().includes(d.day)" (change)="toggleDay(d.day, $event.checked)">{{ d.label }}</mat-checkbox>
                }
              </div>
              <span class="hint">{{ workingDaysHint() }}</span>
              @if (workingDaysError(); as e) { <span class="error-text" role="alert">{{ e }}</span> }
            </fieldset>
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="g-ops">
          <mat-card-content class="stack">
            <div><h2 id="g-ops">التشغيل</h2><p class="muted">المنطقة الزمنية ومدة الاحتفاظ بسجل التدقيق.</p></div>
            <mat-form-field class="narrow">
              <mat-label>المنطقة الزمنية</mat-label>
              <mat-select id="s-tz" formControlName="timeZone" [errorStateMatcher]="m.timeZone">
                @for (z of zones(); track z.id) { <mat-option [value]="z.id">{{ z.label }}</mat-option> }
              </mat-select>
              <mat-hint>{{ timeZoneHint }}</mat-hint>
              <mat-error>{{ serverErrors()['timeZone'] }}</mat-error>
            </mat-form-field>
            <mat-form-field class="narrow">
              <mat-label>الاحتفاظ بسجل التدقيق (أيام)</mat-label>
              <input id="s-ret" matInput class="ltr" type="number" min="365" formControlName="auditRetentionDays" [errorStateMatcher]="m.auditRetentionDays" />
              <mat-hint>365 يومًا كحد أدنى @if (retentionYears(); as y) { — يعادل نحو {{ y }} سنة }.</mat-hint>
              <mat-error>{{ errorOf('auditRetentionDays', 'لا تقل المدة عن 365 يومًا.') }}</mat-error>
            </mat-form-field>
          </mat-card-content>
        </mat-card>

        @if (dirty()) {
          <div class="savebar" role="region" aria-label="حفظ التغييرات">
            <span class="muted">لديك تغييرات غير محفوظة. ستُسجَّل في سجل التدقيق.</span>
            <span class="spacer"></span>
            <button type="button" mat-stroked-button [disabled]="saving()" (click)="reset()">تراجع</button>
            <button type="submit" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving() ? 'true' : null">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ التغييرات' }}</button>
          </div>
        }
      </form>
    }
  `,
})
export class SettingsPage implements HasUnsavedChanges {
  protected readonly store = inject(SettingsStore);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly typeLookup = inject(WorkItemTypeLookup);

  protected readonly timeZoneHint = ADMIN_HELP.timeZone;
  protected readonly progressModes: readonly ProgressMode[] = ['manual', 'status'];
  protected readonly progressModeLabels = PROGRESS_MODE_LABELS;
  protected readonly progressHelp = ADMIN_HELP.progressTypes;
  protected readonly progressRuleHelp = HELP.progressRule;
  protected readonly types = computed(() => [...this.typeLookup.items()].sort((a, b) => a.order - b.order));
  protected readonly includedTypeIds = signal<readonly string[]>([]);
  protected readonly weekdays = WEEKDAYS;
  protected readonly workingDays = signal<readonly IsoWeekday[]>(DEFAULT_SETTINGS.workingDays);
  /** The local check (R13) once the admin unticked every day, or what the server refused. */
  protected readonly workingDaysError = computed(() => workingDaysProblem(this.workingDays()) ?? this.serverErrors()['workingDays'] ?? '');
  protected readonly workingDaysHint = computed(() => {
    const on = new Set(this.workingDays());
    const off = WEEKDAYS.filter((d) => !on.has(d.day)).map((d) => d.label);
    return off.length ? `العطلة الأسبوعية: ${off.join(' و')}.` : 'لا عطلة أسبوعية: كل الأيام أيام عمل.';
  });
  protected readonly example = computed(() =>
    progressExample(this.types().filter((t) => this.includedTypeIds().includes(t.id)).map((t) => t.name)),
  );

  private readonly saved = computed(() => withDefaults(this.store.value()));

  protected readonly zones = computed(() => {
    const tz = this.saved().timeZone;
    return TIME_ZONES.some((z) => z.id === tz) ? TIME_ZONES : [...TIME_ZONES, { id: tz, label: tz }];
  });

  protected readonly form = this.fb.group({
    sessionHours: this.fb.control(DEFAULT_SETTINGS.sessionHours, [Validators.required, Validators.min(1), Validators.max(24)]),
    commentEditHours: this.fb.control(DEFAULT_SETTINGS.commentEditHours, [Validators.required, Validators.min(0), Validators.max(168)]),
    attachmentMaxMb: this.fb.control(DEFAULT_SETTINGS.attachmentMaxMb, [Validators.required, Validators.min(1), Validators.max(100)]),
    auditRetentionDays: this.fb.control(DEFAULT_SETTINGS.auditRetentionDays, [Validators.required, Validators.min(365)]),
    allowCrossProjectRelations: this.fb.control(DEFAULT_SETTINGS.allowCrossProjectRelations),
    allowSelfApproval: this.fb.control(DEFAULT_SETTINGS.allowSelfApproval),
    projectsPrivateByDefault: this.fb.control(DEFAULT_SETTINGS.projectsPrivateByDefault),
    timeZone: this.fb.control(DEFAULT_SETTINGS.timeZone),
    progressMode: this.fb.control<ProgressMode>(DEFAULT_SETTINGS.progressMode),
  });

  protected readonly extensions = signal<readonly string[]>(DEFAULT_SETTINGS.attachmentExtensions);
  protected readonly extDraft = signal('');
  protected readonly extError = signal('');
  protected readonly saving = signal(false);
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});

  private readonly formValue = toSignal(this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  protected readonly dirty = computed(() => {
    const base = this.saved();
    const v = this.formValue();
    const exts = this.extensions();
    return (
      (Object.keys(v) as (keyof typeof v)[]).some((k) => v[k] !== base[k]) ||
      !sameIds(this.includedTypeIds(), base.progressIncludedTypeIds) ||
      sortWeekdays(this.workingDays()).join(',') !== sortWeekdays(base.workingDays).join(',') ||
      exts.length !== base.attachmentExtensions.length ||
      exts.some((e, i) => e !== base.attachmentExtensions[i])
    );
  });

  protected readonly retentionYears = computed(() => {
    const d = this.formValue().auditRetentionDays;
    return typeof d === 'number' && d > 0 ? (d / 365).toFixed(1).replace(/\.0$/, '') : '';
  });

  constructor() {
    // Load (or reload after a 409) the server record into the form.
    effect(() => {
      this.store.current();
      untracked(() => this.reset());
    });
  }

  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  protected onUnload(event: BeforeUnloadEvent): void {
    warnBeforeUnload(event, this.dirty());
  }

  protected toggleDay(day: IsoWeekday, checked: boolean): void {
    this.workingDays.update((days) => (checked ? sortWeekdays([...days, day]) : days.filter((d) => d !== day)));
  }

  protected toggleType(id: string, checked: boolean): void {
    this.includedTypeIds.update((ids) => (checked ? [...ids.filter((i) => i !== id), id] : ids.filter((i) => i !== id)));
  }

  /** Error state of each field: invalid after touch, or refused by the server. */
  protected readonly m = {
    sessionHours: { isErrorState: () => this.invalid('sessionHours') },
    commentEditHours: { isErrorState: () => this.invalid('commentEditHours') },
    attachmentMaxMb: { isErrorState: () => this.invalid('attachmentMaxMb') },
    auditRetentionDays: { isErrorState: () => this.invalid('auditRetentionDays') },
    timeZone: { isErrorState: () => !!this.serverErrors()['timeZone'] },
    extensions: { isErrorState: () => !!this.extError() || !!this.serverErrors()['attachmentExtensions'] },
  } satisfies Record<string, ErrorStateMatcher>;

  protected invalid(key: NumberKey): boolean {
    const c = this.form.controls[key];
    return (c.invalid && c.touched) || !!this.serverErrors()[key];
  }

  protected errorOf(key: NumberKey, fallback: string): string {
    return this.serverErrors()[key] ?? fallback;
  }

  protected reset(): void {
    const s = this.saved();
    this.form.reset({
      sessionHours: s.sessionHours,
      commentEditHours: s.commentEditHours,
      attachmentMaxMb: s.attachmentMaxMb,
      auditRetentionDays: s.auditRetentionDays,
      allowCrossProjectRelations: s.allowCrossProjectRelations,
      allowSelfApproval: s.allowSelfApproval,
      projectsPrivateByDefault: s.projectsPrivateByDefault,
      timeZone: s.timeZone,
      progressMode: s.progressMode,
    });
    this.extensions.set(s.attachmentExtensions);
    this.includedTypeIds.set(s.progressIncludedTypeIds);
    this.workingDays.set(s.workingDays);
    this.extDraft.set('');
    this.extError.set('');
    this.serverErrors.set({});
  }

  protected addExtension(): void {
    const ext = this.extDraft().trim().toLowerCase().replace(/^\./, '');
    if (!ext) return;
    if (!/^[a-z0-9]{1,10}$/.test(ext)) {
      this.extError.set('الامتداد أحرف إنجليزية وأرقام فقط، بدون نقطة (حتى 10 خانات).');
    } else if (BLOCKED_EXTENSIONS.includes(ext)) {
      this.extError.set(`الامتداد «${ext}» تنفيذي ومحظور لأسباب أمنية.`);
    } else if (this.extensions().includes(ext)) {
      this.extError.set('الامتداد مضاف مسبقًا.');
    } else {
      this.extensions.update((list) => [...list, ext]);
      this.extDraft.set('');
      this.extError.set('');
    }
  }

  protected removeExtension(ext: string): void {
    this.extensions.update((list) => list.filter((e) => e !== ext));
  }

  protected save(): void {
    if (this.form.invalid || workingDaysProblem(this.workingDays())) {
      this.form.markAllAsTouched();
      return;
    }
    const current = this.store.current();
    if (!current) return;
    const v = this.form.getRawValue();
    const changes: SettingsUpdate = {
      ...v,
      attachmentExtensions: this.extensions(),
      progressIncludedTypeIds: this.includedTypeIds(),
      workingDays: sortWeekdays(this.workingDays()),
      version: current.version,
    };
    this.saving.set(true);
    this.serverErrors.set({});
    this.store.update(changes).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success('تم حفظ الإعدادات. التغييرات مسجَّلة في سجل التدقيق.');
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (!isApiError(e)) return;
        if (e.status === 409) {
          // Someone else saved first: the interceptor toasted the message; load the fresh record.
          this.store.reload();
          this.toast.info('أُعيد تحميل الإعدادات لأن نسخة أحدث حُفظت. راجع القيم ثم أعد المحاولة.');
        } else {
          this.serverErrors.set(e.details ?? {});
        }
      },
    });
  }
}
