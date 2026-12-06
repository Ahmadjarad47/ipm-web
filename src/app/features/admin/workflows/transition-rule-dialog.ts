import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { PERMISSION_LABELS } from '@core/auth/permission-labels';
import { ALL_PERMISSIONS, PermissionKey } from '@core/auth/permissions';
import { HELP } from '@shared/help/help-texts';
import { HelpTip } from '@shared/ui/help-tip/help-tip';
import { ADMIN_HELP } from '../shared/admin-help';
import { Transition } from '@domain/workflow/workflow.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';

export interface TransitionRuleData {
  readonly fromName: string;
  readonly toName: string;
  readonly transition: Transition;
}

/** Rule flags of one allowed transition (FR-WF-09, FR-REL-08). */
@Component({
  selector: 'app-transition-rule-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatCheckbox, MatFormFieldModule, MatSelectModule, DialogShell, HelpTip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .opt { display: flex; align-items: center; gap: var(--s-1); }
    mat-form-field { width: 100%; }
  `,
  template: `
    <app-dialog-shell title="قواعد الانتقال" [subtitle]="data.fromName + ' ← ' + data.toName">
      <form id="rule-form" [formGroup]="form" (ngSubmit)="apply()" class="stack">
        <mat-form-field>
          <mat-label>صلاحية إضافية (اختياري)</mat-label>
          <mat-select id="rule-perm" class="ltr" formControlName="permission">
            <mat-option value="">— بدون —</mat-option>
            @for (p of permissions; track p) {
              <mat-option [value]="p">{{ p }} — {{ labels[p] }}</mat-option>
            }
          </mat-select>
          <app-help-tip matSuffix [text]="help.transitionPermission" />
          <mat-hint>تُطلب فوق صلاحية <span class="ltr">workflow.transition</span>.</mat-hint>
        </mat-form-field>
        <div class="opt"><mat-checkbox formControlName="requiresAssignee">يتطلب وجود مكلَّف بالعمل</mat-checkbox><app-help-tip [text]="help.requiresAssignee" /></div>
        <div class="opt"><mat-checkbox formControlName="requiresApproval">يتطلب موافقة معتمدة</mat-checkbox><app-help-tip [text]="help.requiresApproval" /></div>
        <div class="opt"><mat-checkbox formControlName="blockedByOpenDependencies">يُرفض عند وجود اعتماديات «تحجب» مفتوحة</mat-checkbox><app-help-tip [text]="blockedHelp" /></div>
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="rule-form" mat-flat-button>تطبيق</button>
      </ng-container>
    </app-dialog-shell>
  `,
})
export class TransitionRuleDialog {
  protected readonly ref = inject<DialogRef<Transition>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as TransitionRuleData;
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly permissions = ALL_PERMISSIONS;
  protected readonly labels = PERMISSION_LABELS;
  protected readonly help = ADMIN_HELP;
  protected readonly blockedHelp = HELP.blockedByOpenDependencies;
  protected readonly form = this.fb.group({
    permission: this.fb.control<PermissionKey | ''>(this.data.transition.permission ?? ''),
    requiresAssignee: this.fb.control(this.data.transition.requiresAssignee ?? false),
    requiresApproval: this.fb.control(this.data.transition.requiresApproval ?? false),
    blockedByOpenDependencies: this.fb.control(this.data.transition.blockedByOpenDependencies ?? false),
  });

  protected apply(): void {
    const v = this.form.getRawValue();
    const { fromStatusId, toStatusId } = this.data.transition;
    this.ref.close({
      fromStatusId,
      toStatusId,
      ...(v.permission ? { permission: v.permission } : {}),
      ...(v.requiresAssignee ? { requiresAssignee: true } : {}),
      ...(v.requiresApproval ? { requiresApproval: true } : {}),
      ...(v.blockedByOpenDependencies ? { blockedByOpenDependencies: true } : {}),
    });
  }
}
