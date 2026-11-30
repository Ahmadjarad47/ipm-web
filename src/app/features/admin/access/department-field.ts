import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { DepartmentLookup } from '@domain/departments/department.api';
import { Department } from '@domain/departments/department.models';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { DepartmentLoadError } from './department-load-error';

const GONE_MESSAGE = 'القسم الذي اخترته لم يعد متاحًا. اختر قسمًا من جديد.';
const PENDING_MESSAGE = 'انتظر حتى يكتمل تحميل الأقسام.';

/**
 * The «القسم» select of the user dialogs. It offers the active departments, plus the user's current one even when that is
 * inactive (it may be kept, not chosen anew). It never picks a department on the administrator's behalf, except that with
 * `autoSelectOnly` the single active department of the first load is taken. A chosen department that a reload no longer
 * offers is cleared, and the field asks to choose again.
 */
@Component({
  selector: 'app-department-field',
  imports: [ReactiveFormsModule, Icon, Skeleton, DepartmentLoadError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="field">
      <label [attr.for]="selectShown() ? fieldId() : null">
        القسم
        @if (required()) {
          <span class="req" aria-hidden="true">*</span>
        }
      </label>
      @if (departments.error()) {
        <app-department-load-error />
      } @else if (pending()) {
        <app-skeleton variant="lines" [count]="1" />
      } @else if (!options().length) {
        <span class="row" role="status">
          <span class="muted">لا توجد أقسام نشطة. أنشئ قسمًا أو فعّل قسمًا أولًا.</span>
          <button type="button" class="btn btn--ghost btn--sm" (click)="departments.reload()">
            <app-icon name="refresh" [size]="15" /> إعادة المحاولة
          </button>
        </span>
      } @else {
        <select
          [id]="fieldId()"
          class="select"
          [formControl]="control()"
          [attr.aria-required]="required() ? 'true' : null"
          [attr.aria-invalid]="message() ? 'true' : null"
          [attr.aria-describedby]="describedBy()"
          (change)="gone.set(false)"
        >
          <option value="" [disabled]="required()">اختر القسم</option>
          @for (d of options(); track d.id) {
            <option [value]="d.id">{{ d.name }}{{ d.active ? '' : ' (معطّل)' }}</option>
          }
        </select>
        @if (currentInactive()) {
          <span [id]="fieldId() + '-hint'" class="hint"
            >القسم الحالي معطّل. يبقى كما هو ما لم تنقل المستخدم إلى قسم نشط.</span
          >
        }
      }
      @if (message(); as text) {
        <span [id]="fieldId() + '-err'" class="error-text" role="alert">{{ text }}</span>
      }
    </div>
  `,
})
export class DepartmentField {
  protected readonly departments = inject(DepartmentLookup);

  readonly fieldId = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  /** The user's department as saved; empty for a new account (or an account that has none). */
  readonly current = input('');
  readonly required = input(true);
  readonly autoSelectOnly = input(false);
  readonly error = input<string | null>(null);

  /** The chosen department disappeared from the list and the choice was cleared. */
  protected readonly gone = signal(false);
  private loadedOnce = false;

  protected readonly options = computed(() =>
    this.departments.items().filter((d) => d.active || d.id === this.current()),
  );
  /** The first load is still running. */
  protected readonly pending = computed(
    () => this.departments.loading() && !this.departments.items().length,
  );
  protected readonly selectShown = computed(
    () => !this.departments.error() && !this.pending() && this.options().length > 0,
  );
  protected readonly currentInactive = computed(
    () => this.departments.get(this.current())?.active === false,
  );
  protected readonly message = computed(() => {
    if (this.gone()) return GONE_MESSAGE;
    // Nothing can be chosen yet, so «required» would be the wrong thing to say.
    return this.error() && this.pending() ? PENDING_MESSAGE : this.error();
  });
  protected readonly describedBy = computed(() => {
    const ids = [
      this.currentInactive() ? `${this.fieldId()}-hint` : '',
      this.message() ? `${this.fieldId()}-err` : '',
    ];
    return ids.filter(Boolean).join(' ') || null;
  });

  constructor() {
    effect(() => {
      // Only a finished, successful load says what is available.
      if (this.departments.loading() || this.departments.error()) return;
      const options = this.options();
      const control = this.control();
      // `untracked`: whatever the form reads while it updates must not become a dependency of this effect.
      untracked(() => this.reconcile(control, options));
    });
  }

  private reconcile(control: FormControl<string>, options: readonly Department[]): void {
    const first = !this.loadedOnce;
    this.loadedOnce = true;
    const chosen = control.value;
    if (chosen && chosen !== this.current() && !options.some((d) => d.id === chosen)) {
      this.gone.set(true);
      control.setValue('');
    } else if (first && !chosen && this.autoSelectOnly() && options.length === 1) {
      control.setValue(options[0].id);
    }
  }
}
