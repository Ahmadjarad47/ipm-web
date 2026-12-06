import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Decision } from '@domain/approvals/approval.models';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';

export interface DecisionDialogData {
  readonly decision: Exclude<Decision, 'approve'>;
  readonly requestTitle: string;
}

let nextId = 0;

/** Reject / Return: the comment is mandatory and validated live. Closes with the trimmed comment. */
@Component({
  selector: 'app-decision-dialog',
  imports: [FormsModule, DialogShell, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="title" [subtitle]="data.requestTitle">
      <p>{{ intro }}</p>
      <mat-form-field class="full">
        <mat-label>التعليق</mat-label>
        <textarea matInput [id]="uid + '-dd-comment'" rows="4" required [attr.aria-describedby]="uid + '-dd-hint'"
          [errorStateMatcher]="matcher" [ngModel]="comment()" (ngModelChange)="comment.set($event); touched.set(true)"></textarea>
        <mat-hint [id]="uid + '-dd-hint'">{{ valid() ? 'جاهز — سيظهر التعليق لمقدّم الطلب.' : 'التعليق إلزامي عند الرفض أو الإرجاع.' }}</mat-hint>
        <mat-error role="alert">التعليق إلزامي عند الرفض أو الإرجاع.</mat-error>
      </mat-form-field>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="button" mat-flat-button [class.mat-danger]="data.decision === 'reject'"
          [disabled]="!valid()" (click)="ref.close(comment().trim())">{{ confirmText }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `:host { display: block; max-inline-size: calc(100vw - 32px); } .full { display: block; width: 100%; }`,
})
export class DecisionDialog {
  protected readonly uid = `decision${++nextId}`;
  protected readonly data = inject(DIALOG_DATA) as DecisionDialogData;
  protected readonly ref = inject(DialogRef<string>);
  protected readonly comment = signal('');
  protected readonly touched = signal(false);
  protected readonly valid = computed(() => !!this.comment().trim());
  protected readonly matcher = { isErrorState: () => this.touched() && !this.valid() };

  protected readonly title = this.data.decision === 'reject' ? 'رفض الطلب' : 'إرجاع الطلب للتعديل';
  protected readonly confirmText = this.data.decision === 'reject' ? 'تأكيد الرفض' : 'تأكيد الإرجاع';
  protected readonly intro =
    this.data.decision === 'reject'
      ? 'الرفض نهائي لهذا الإصدار؛ اذكر السبب ليفهمه مقدّم الطلب.'
      : 'سيُعاد الطلب إلى مقدّمه للتعديل ثم إعادة التقديم؛ اذكر المطلوب تعديله.';
}
