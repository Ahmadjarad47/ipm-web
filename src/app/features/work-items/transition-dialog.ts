import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { ltr } from './work-item-utils';

export interface TransitionDialogData {
  readonly ref: string;
  readonly fromName: string;
  readonly toName: string;
}

let nextId = 0;

/** Optional comment prompt before a status transition (FR-WF-05). Closes with the comment text. */
@Component({
  selector: 'app-transition-dialog',
  imports: [FormsModule, DialogShell, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="تغيير الحالة" [subtitle]="ltr(data.ref) + ': ' + data.fromName + ' ← ' + data.toName">
      <mat-form-field class="full">
        <mat-label>تعليق (اختياري)</mat-label>
        <textarea matInput [id]="uid + '-tr-comment'" rows="3" [(ngModel)]="comment"></textarea>
      </mat-form-field>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="button" mat-flat-button (click)="ref.close(comment.trim())">تأكيد</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `:host { display: block; max-inline-size: calc(100vw - 32px); } .full { width: 100%; }`,
})
export class TransitionDialog {
  protected readonly uid = `transition${++nextId}`;
  protected readonly data = inject(DIALOG_DATA) as TransitionDialogData;
  protected readonly ref = inject(DialogRef<string>);
  protected comment = '';
  protected readonly ltr = ltr;
}
