import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ALL_PERMISSIONS, PermissionScope } from '@core/auth/permissions';
import { ToastService } from '@core/notifications/toast.service';
import { RoleLookup, RolesApi } from '@domain/users/user.api';
import { Role } from '@domain/users/user.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { AdminNotice } from '../shared/admin-notice';
import { errorDetails } from '../shared/api-errors';
import { focusFirstInvalid } from '../shared/form-focus';
import { PermissionMatrix, PermissionStates } from './permission-matrix';

export interface RoleDialogData {
  /** `null` creates a role. */
  readonly role: Role | null;
}

function statesOf(role: Role | null): PermissionStates {
  const states: Partial<Record<(typeof ALL_PERMISSIONS)[number], 'grant' | 'deny'>> = {};
  for (const k of role?.permissions ?? []) states[k] = 'grant';
  for (const k of role?.denied ?? []) states[k] = 'deny'; // deny wins over a grant
  return states;
}

@Component({
  selector: 'app-role-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell, AdminNotice, PermissionMatrix],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `mat-form-field { width: 100%; }`,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل دور: ' + editing.name : 'دور جديد'">
      <form id="role-form" [formGroup]="form" (ngSubmit)="save()" class="stack">
        <div class="form-grid">
          <mat-form-field>
            <mat-label>المفتاح</mat-label>
            <input id="ro-key" matInput class="ltr" formControlName="key" autocomplete="off" required />
            <mat-hint>{{ editing ? 'ثابت ولا يتغير.' : 'يُحدَّد عند الإنشاء ولا يتغير لاحقًا: حروف إنجليزية صغيرة وأرقام و . _ - ، تبدأ بحرف.' }}</mat-hint>
            <mat-error>{{ keyError() }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>النطاق</mat-label>
            <mat-select id="ro-scope" formControlName="scope">
              <mat-option value="system">نظام</mat-option>
              <mat-option value="project">مشروع</mat-option>
            </mat-select>
            @if (editing) {
              <mat-hint>لا يتغير بعد الإنشاء.</mat-hint>
            }
          </mat-form-field>
          <mat-form-field>
            <mat-label>الاسم</mat-label>
            <input id="ro-name" matInput formControlName="name" required />
            <mat-error>الاسم مطلوب.</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>الوصف</mat-label>
            <input id="ro-desc" matInput formControlName="description" />
          </mat-form-field>
        </div>

        <app-admin-notice>المنع الصريح يتغلّب دائمًا على أي منح. أدوار المشروع تسري فقط داخل المشاريع التي أُسندت فيها.</app-admin-notice>
        <p class="muted">الصلاحيات الممنوحة: <strong>{{ grantedCount() }}</strong> · الممنوعة صراحة: <strong>{{ deniedCount() }}</strong></p>
        <app-permission-matrix [(states)]="states" />

        @for (d of details(); track d) {
          <p class="error-text" role="alert">{{ d }}</p>
        }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="role-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving() ? 'true' : null">{{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء الدور' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class RoleDialog {
  protected readonly ref = inject<DialogRef<Role>>(DialogRef);
  private readonly data = inject(DIALOG_DATA) as RoleDialogData;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(RolesApi);
  private readonly lookup = inject(RoleLookup);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  protected readonly editing = this.data.role;
  protected readonly saving = signal(false);
  protected readonly details = signal<readonly string[]>([]);
  protected readonly states = signal<PermissionStates>(statesOf(this.editing));
  protected readonly grantedCount = computed(() => ALL_PERMISSIONS.filter((k) => this.states()[k] === 'grant').length);
  protected readonly deniedCount = computed(() => ALL_PERMISSIONS.filter((k) => this.states()[k] === 'deny').length);

  protected readonly form = this.fb.group({
    key: this.fb.control({ value: this.editing?.key ?? '', disabled: !!this.editing }, [
      Validators.required,
      Validators.pattern(/^[a-z][a-z0-9_.-]{1,40}$/),
    ]),
    scope: this.fb.control<PermissionScope>({ value: this.editing?.scope ?? 'system', disabled: !!this.editing }),
    name: this.fb.control(this.editing?.name ?? '', Validators.required),
    description: this.fb.control(this.editing?.description ?? ''),
  });

  protected keyError(): string | null {
    const c = this.form.controls.key;
    if (!c.touched || !c.invalid) return null;
    return c.hasError('required') ? 'المفتاح مطلوب.' : 'المفتاح غير صالح: حروف إنجليزية صغيرة وأرقام و . _ - ، يبدأ بحرف (من 2 إلى 41 خانة).';
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid('role-form');
      return;
    }
    const v = this.form.getRawValue();
    const states = this.states();
    const common = {
      name: v.name.trim(),
      description: v.description.trim(),
      permissions: ALL_PERMISSIONS.filter((k) => states[k] === 'grant'),
      denied: ALL_PERMISSIONS.filter((k) => states[k] === 'deny'),
    };
    const request$ = this.editing
      ? this.api.update(this.editing.id, { ...common, version: this.editing.version })
      : this.api.create({ ...common, key: v.key, scope: v.scope, builtIn: false });

    this.saving.set(true);
    this.details.set([]);
    request$.subscribe({
      next: (saved) => {
        this.lookup.reload();
        this.auth.refreshSession().subscribe();
        this.toast.success('تم حفظ الدور');
        this.ref.close(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        if (this.editing && isApiError(e) && e.status === 409) {
          this.lookup.reload();
          this.ref.close();
          return;
        }
        this.details.set(errorDetails(e));
      },
    });
  }
}
