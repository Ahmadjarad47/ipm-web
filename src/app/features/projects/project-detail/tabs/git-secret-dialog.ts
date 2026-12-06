import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ToastService } from '@core/notifications/toast.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { Icon } from '@shared/ui/icon/icon';

export interface GitSecretData {
  readonly repoName: string;
  readonly secret: string;
}

/** One-time reveal of a rotated webhook secret: it is never returned again. */
@Component({
  selector: 'app-git-secret-dialog',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, DialogShell, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="السر الجديد لـ Webhook" [subtitle]="data.repoName">
      <p class="warn" role="alert"><app-icon name="alert" [size]="16" /> لن يُعرض مرة أخرى. انسخه الآن وحدّثه في إعدادات Webhook لدى مزوّد Git؛ إلى أن تفعل ذلك ستُرفض التسليمات الواردة.</p>
      <div class="row">
        <mat-form-field class="secret">
          <mat-label>السر الجديد</mat-label>
          <input matInput #secretInput class="ltr" dir="ltr" readonly [value]="data.secret" (focus)="$any($event.target).select()" />
        </mat-form-field>
        <button type="button" mat-flat-button (click)="copy()"><app-icon [name]="copied() ? 'check' : 'copy'" [size]="14" /> {{ copied() ? 'نُسخ' : 'نسخ' }}</button>
      </div>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">تم، نسخت السر</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .warn { display: flex; gap: var(--s-2); align-items: flex-start; margin: 0 0 var(--s-3); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--c-warning-bg); color: var(--c-warning); font-weight: 600; }
    .row { display: flex; gap: var(--s-2); align-items: center; }
    .secret { flex: 1; min-width: 0; }
    :host { display: block; max-inline-size: calc(100vw - 32px); }
    @media (max-width: 480px) {
      .row { flex-wrap: wrap; }
      .row button { flex: 1 1 100%; }
    }
  `,
})
export class GitSecretDialog {
  protected readonly data = inject(DIALOG_DATA) as GitSecretData;
  protected readonly ref = inject(DialogRef<void>);
  private readonly toast = inject(ToastService);
  protected readonly copied = signal(false);
  private readonly secretInput = viewChild<ElementRef<HTMLInputElement>>('secretInput');

  protected copy(): void {
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(this.data.secret))
      .then(() => {
        this.copied.set(true);
        this.toast.success('نُسخ السر');
      })
      .catch(() => {
        this.toast.error('تعذّر النسخ، حدّد النص وانسخه يدويًا');
        this.secretInput()?.nativeElement.select();
      });
  }
}
