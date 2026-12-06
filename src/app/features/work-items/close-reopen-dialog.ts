import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { ltr } from './work-item-utils';

export interface CloseReopenData {
  readonly mode: 'close' | 'reopen';
  readonly ref: string;
  /** Candidate target statuses; the choice is shown when there are several (or the server asked for one). */
  readonly choices: readonly { readonly id: string; readonly name: string }[];
  /** True when the server answered 400 "ambiguous target": the choice becomes mandatory. */
  readonly mustChoose: boolean;
  /** Text to prefill when the dialog reopens after the server asked for a target. */
  readonly initialComment?: string;
}

export interface CloseReopenResult {
  readonly comment: string;
  readonly toStatusId?: string;
}

let nextId = 0;

/** Close (optional comment) or reopen (mandatory reason) a work item; closes with the entered values. */
@Component({
  selector: 'app-close-reopen-dialog',
  imports: [ReactiveFormsModule, DialogShell, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="data.mode === 'close' ? 'إغلاق العمل' : 'إعادة فتح العمل'" [subtitle]="ltr(data.ref)">
      <form [id]="uid + '-cr-form'" class="stack" [formGroup]="form" (ngSubmit)="submit()">
        @if (showChoice()) {
          <mat-form-field class="full">
            <mat-label>الحالة المطلوبة</mat-label>
            <mat-select [id]="uid + '-cr-status'" formControlName="toStatusId" required [errorStateMatcher]="choiceMatcher">
              <mat-option value="">— اختر —</mat-option>
              @for (c of data.choices; track c.id) {
                <mat-option [value]="c.id">{{ c.name }}</mat-option>
              }
            </mat-select>
            @if (choiceInvalid()) {
              <mat-error>اختر الحالة المطلوبة.</mat-error>
            }
          </mat-form-field>
        }
        <mat-form-field class="full">
          <mat-label>{{ data.mode === 'close' ? 'تعليق (اختياري)' : 'سبب إعادة الفتح' }}</mat-label>
          <textarea
            matInput
            [id]="uid + '-cr-comment'"
            rows="3"
            formControlName="comment"
            [required]="data.mode === 'reopen'"
            [errorStateMatcher]="reasonMatcher"
          ></textarea>
          @if (reasonInvalid()) {
            <mat-error>سبب إعادة الفتح مطلوب.</mat-error>
          }
        </mat-form-field>
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" [attr.form]="uid + '-cr-form'" mat-flat-button>{{ data.mode === 'close' ? 'إغلاق العمل' : 'إعادة فتح' }}</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `:host { display: block; max-inline-size: calc(100vw - 32px); } .full { width: 100%; }`,
})
export class CloseReopenDialog {
  protected readonly uid = `close${++nextId}`;
  protected readonly data = inject(DIALOG_DATA) as CloseReopenData;
  protected readonly ref = inject(DialogRef<CloseReopenResult>);
  protected readonly ltr = ltr;

  protected readonly form = new FormGroup({
    toStatusId: new FormControl('', { nonNullable: true }),
    comment: new FormControl(this.data.initialComment ?? '', { nonNullable: true, validators: this.data.mode === 'reopen' ? [Validators.required, Validators.pattern(/\S/)] : [] }),
  });
  private readonly submitted = signal(false);

  protected readonly showChoice = computed(() => this.data.mustChoose || this.data.choices.length > 1);
  protected readonly choiceInvalid = (): boolean => this.submitted() && this.showChoice() && !this.form.controls.toStatusId.value;
  protected readonly reasonInvalid = (): boolean => this.submitted() && this.form.controls.comment.invalid;

  /** Errors show only after a submit attempt, as before. */
  protected readonly choiceMatcher: ErrorStateMatcher = { isErrorState: () => this.choiceInvalid() };
  protected readonly reasonMatcher: ErrorStateMatcher = { isErrorState: () => this.reasonInvalid() };

  protected submit(): void {
    this.submitted.set(true);
    const { toStatusId, comment } = this.form.getRawValue();
    if (this.form.controls.comment.invalid || (this.showChoice() && !toStatusId)) return;
    this.ref.close({ comment: comment.trim(), ...(toStatusId ? { toStatusId } : {}) } satisfies CloseReopenResult);
  }
}
