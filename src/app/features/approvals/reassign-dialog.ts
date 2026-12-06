import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApprovalRequestsApi } from '@domain/approvals/approval.api';
import { ApprovalRequest } from '@domain/approvals/approval.models';
import { UserLookup } from '@domain/users/user.api';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';

export interface ReassignData {
  readonly request: ApprovalRequest;
  readonly stageName: string;
}

let nextId = 0;

/** FR-APR-11: substitute the active stage approver with a mandatory reason. */
@Component({
  selector: 'app-reassign-dialog',
  imports: [FormsModule, DialogShell, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="إعادة تعيين المعتمد" [subtitle]="data.stageName">
      <mat-form-field class="full">
        <mat-label>المعتمد البديل</mat-label>
        <mat-select [id]="uid + '-ra-user'" required [errorStateMatcher]="approverMatcher" [ngModel]="approverId()" (ngModelChange)="approverId.set($event)">
          @for (u of candidates(); track u.id) {
            <mat-option [value]="u.id">{{ u.name }}</mat-option>
          }
        </mat-select>
        <mat-error role="alert">اختر المعتمد البديل</mat-error>
      </mat-form-field>
      <mat-form-field class="full">
        <mat-label>السبب</mat-label>
        <textarea matInput [id]="uid + '-ra-reason'" rows="3" required [errorStateMatcher]="reasonMatcher" [ngModel]="reason()" (ngModelChange)="reason.set($event)"></textarea>
        <mat-error role="alert">السبب إلزامي</mat-error>
      </mat-form-field>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="button" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()" (click)="submit()">
          {{ saving() ? 'جارٍ الحفظ…' : 'إعادة التعيين' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `:host { display: block; max-inline-size: calc(100vw - 32px); } .full { display: block; width: 100%; }`,
})
export class ReassignDialog {
  protected readonly uid = `reassign${++nextId}`;
  protected readonly data = inject(DIALOG_DATA) as ReassignData;
  protected readonly ref = inject(DialogRef<boolean>);
  private readonly api = inject(ApprovalRequestsApi);
  private readonly users = inject(UserLookup);

  protected readonly approverId = signal('');
  protected readonly reason = signal('');
  protected readonly touched = signal(false);
  protected readonly saving = signal(false);
  protected readonly approverMissing = computed(() => this.touched() && !this.approverId());
  protected readonly reasonMissing = computed(() => this.touched() && !this.reason().trim());

  protected readonly approverMatcher = { isErrorState: () => this.approverMissing() };
  protected readonly reasonMatcher = { isErrorState: () => this.reasonMissing() };

  protected readonly candidates = computed(() => this.users.items().filter((u) => u.active && u.id !== this.data.request.requesterId));

  protected submit(): void {
    this.touched.set(true);
    if (!this.approverId() || !this.reason().trim()) return;
    this.saving.set(true);
    this.api.reassign(this.data.request.id, this.approverId(), this.reason().trim()).subscribe({
      next: () => this.ref.close(true),
      error: () => this.saving.set(false),
    });
  }
}
