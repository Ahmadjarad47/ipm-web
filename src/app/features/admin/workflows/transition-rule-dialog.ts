import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { PERMISSION_LABELS } from '@core/auth/permission-labels';
import { ALL_PERMISSIONS, PermissionKey } from '@core/auth/permissions';
import { RoleLookup } from '@domain/users/user.api';
import { HELP } from '@shared/help/help-texts';
import { HelpTip } from '@shared/ui/help-tip/help-tip';
import { Icon } from '@shared/ui/icon/icon';
import { ADMIN_HELP } from '../shared/admin-help';
import {
  Transition,
  TRANSITION_RULE_WHEN_LABELS,
  TRANSITION_RULE_WHENS,
  TransitionRule,
  transitionRuleProblems,
  TransitionRuleWhen,
} from '@domain/workflow/workflow.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';

export interface TransitionRuleData {
  readonly fromName: string;
  readonly toName: string;
  readonly transition: Transition;
}

/** A rule row while it is edited: the role may still be empty. */
interface RuleDraft {
  readonly roleId: string;
  readonly when: TransitionRuleWhen;
}

/** Rule flags of one allowed transition (FR-WF-09, FR-REL-08) and who may take it (role rules, R12). */
@Component({
  selector: 'app-transition-rule-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatCheckbox, MatFormFieldModule, MatSelectModule, MatTooltip, DialogShell, HelpTip, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .opt { display: flex; align-items: center; gap: var(--s-1); }
    mat-form-field { width: 100%; }
    .roles { display: grid; gap: var(--s-2); padding-block-start: var(--s-3); border-block-start: 1px solid var(--c-border); }
    .roles h3 { margin: 0; font-size: var(--fs-md, 1rem); }
    .roles p { margin: 0; font-size: var(--fs-sm); }
    .rule-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: var(--s-2); align-items: center; }
    .rule-row .error-text { grid-column: 1 / -1; margin: 0; font-size: var(--fs-sm); }
    @media (max-width: 520px) { .rule-row { grid-template-columns: 1fr auto; } .rule-row .when { grid-column: 1; } }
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

        <section class="roles" aria-labelledby="rule-roles-title">
          <h3 id="rule-roles-title">من يحق له هذا الانتقال (حسب الدور)</h3>
          <p class="muted">
            بدون قواعد: متاح لكل من يملك صلاحية <span class="ltr">workflow.transition</span> في المشروع. مع القواعد: يلزم أن يملك المستخدم في المشروع أحد هذه الأدوار وأن يتحقق شرطها.
            مدير النظام غير مقيّد بها.
          </p>
          @for (r of rules(); track $index; let i = $index) {
            <div class="rule-row" role="group" [attr.aria-label]="'القاعدة ' + (i + 1)">
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>الدور</mat-label>
                <mat-select [id]="'rule-role-' + i" [value]="r.roleId" (selectionChange)="patchRule(i, { roleId: $event.value })">
                  @for (role of roleOptions(r.roleId); track role.id) {
                    <mat-option [value]="role.id">{{ role.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field class="when" subscriptSizing="dynamic">
                <mat-label>الشرط</mat-label>
                <mat-select [id]="'rule-when-' + i" [value]="r.when" (selectionChange)="patchRule(i, { when: $event.value })">
                  @for (w of whens; track w) { <mat-option [value]="w">{{ whenLabels[w] }}</mat-option> }
                </mat-select>
              </mat-form-field>
              <button type="button" mat-icon-button (click)="removeRule(i)" [attr.aria-label]="'حذف القاعدة ' + (i + 1)" matTooltip="حذف القاعدة"><app-icon name="trash" [size]="15" /></button>
              @if (problems()[i]; as p) { <p class="error-text" role="alert">{{ p }}</p> }
            </div>
          } @empty {
            <p class="muted">لا توجد قواعد أدوار: الانتقال مفتوح.</p>
          }
          <div><button type="button" mat-stroked-button (click)="addRule()"><app-icon name="plus" [size]="14" /> إضافة قاعدة</button></div>
        </section>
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
  private readonly roles = inject(RoleLookup);

  protected readonly permissions = ALL_PERMISSIONS;
  protected readonly labels = PERMISSION_LABELS;
  protected readonly help = ADMIN_HELP;
  protected readonly blockedHelp = HELP.blockedByOpenDependencies;
  protected readonly whens = TRANSITION_RULE_WHENS;
  protected readonly whenLabels = TRANSITION_RULE_WHEN_LABELS;
  protected readonly form = this.fb.group({
    permission: this.fb.control<PermissionKey | ''>(this.data.transition.permission ?? ''),
    requiresAssignee: this.fb.control(this.data.transition.requiresAssignee ?? false),
    requiresApproval: this.fb.control(this.data.transition.requiresApproval ?? false),
    blockedByOpenDependencies: this.fb.control(this.data.transition.blockedByOpenDependencies ?? false),
  });

  protected readonly rules = signal<readonly RuleDraft[]>(this.data.transition.rules ?? []);
  /** Shown once the admin tries to apply. */
  private readonly submitted = signal(false);
  protected readonly problems = computed(() => (this.submitted() ? transitionRuleProblems(this.rules()) : {}));
  private readonly projectRoles = computed(() => this.roles.items().filter((r) => r.scope === 'project'));

  /** Project roles; a rule's role that is no longer one of them (imported, or rescoped) stays listed so it is not lost silently. */
  protected roleOptions(currentId: string): readonly { readonly id: string; readonly name: string }[] {
    const list = this.projectRoles();
    if (!currentId || list.some((r) => r.id === currentId)) return list;
    return [...list, { id: currentId, name: this.roles.get(currentId)?.name ?? 'دور غير معروف' }];
  }

  protected addRule(): void {
    this.rules.update((list) => [...list, { roleId: '', when: 'always' }]);
  }

  protected removeRule(index: number): void {
    this.rules.update((list) => list.filter((_, i) => i !== index));
  }

  protected patchRule(index: number, change: Partial<RuleDraft>): void {
    this.rules.update((list) => list.map((r, i) => (i === index ? { ...r, ...change } : r)));
  }

  protected apply(): void {
    this.submitted.set(true);
    if (Object.keys(transitionRuleProblems(this.rules())).length) return;
    const v = this.form.getRawValue();
    const { fromStatusId, toStatusId } = this.data.transition;
    const rules: readonly TransitionRule[] = this.rules().map((r) => ({ roleId: r.roleId, when: r.when }));
    this.ref.close({
      fromStatusId,
      toStatusId,
      ...(v.permission ? { permission: v.permission } : {}),
      ...(v.requiresAssignee ? { requiresAssignee: true } : {}),
      ...(v.requiresApproval ? { requiresApproval: true } : {}),
      ...(v.blockedByOpenDependencies ? { blockedByOpenDependencies: true } : {}),
      ...(rules.length ? { rules } : {}),
    });
  }
}
