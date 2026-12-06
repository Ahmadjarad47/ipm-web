import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';

export interface TransitionDialogData {
  readonly projectName: string;
  readonly toStatusName: string;
  readonly requiresApproval: boolean;
}

let nextId = 0;

/** Collects the optional comment for a project status transition; closes with the comment (or undefined when cancelled). */
@Component({
  selector: 'app-transition-dialog',
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="'نقل المشروع إلى «' + data.toStatusName + '»'" [subtitle]="data.projectName">
      @if (data.requiresApproval) {
        <p class="muted">هذا الانتقال يتطلب موافقة معتمدة مسبقًا.</p>
      }
      <mat-form-field class="comment">
        <mat-label>تعليق (اختياري)</mat-label>
        <textarea matInput [id]="uid" rows="3" [ngModel]="comment()" (ngModelChange)="comment.set($event)"></textarea>
      </mat-form-field>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="button" mat-flat-button (click)="ref.close(comment().trim())">تأكيد الانتقال</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `.comment { display: block; width: 100%; }`,
})
export class TransitionDialog {
  protected readonly data = inject(DIALOG_DATA) as TransitionDialogData;
  protected readonly ref = inject(DialogRef<string>);
  protected readonly uid = `pt-comment-${++nextId}`;
  protected readonly comment = signal('');
}
