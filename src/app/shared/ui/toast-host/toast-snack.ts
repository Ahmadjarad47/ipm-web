import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_SNACK_BAR_DATA, MatSnackBarAction, MatSnackBarActions, MatSnackBarLabel } from '@angular/material/snack-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { ToastService } from '@core/notifications/toast.service';
import { Icon } from '../icon/icon';

export interface ToastSnackData {
  readonly id: number;
}

/** Content of one Material snack bar: icon, message, optional action (e.g. undo) and a close button. */
@Component({
  selector: 'app-toast-snack',
  imports: [Icon, MatButtonModule, MatSnackBarLabel, MatSnackBarActions, MatSnackBarAction, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'snack',
    '(mouseenter)': 'toast.pause(id)',
    '(mouseleave)': 'toast.resume(id)',
    '(focusin)': 'toast.pause(id)',
    '(focusout)': 'toast.resume(id)',
  },
  template: `
    @if (item(); as t) {
      <app-icon class="kind" [name]="t.kind === 'success' ? 'checkCircle' : t.kind === 'error' ? 'alert' : 'info'" />
      <span matSnackBarLabel class="msg">{{ t.message }}</span>
      <span matSnackBarActions>
        @if (t.action; as a) {
          <button type="button" mat-button matSnackBarAction (click)="toast.runAction(id)">{{ a.label }}</button>
        }
        <button type="button" mat-icon-button class="x" (click)="toast.dismiss(id)" aria-label="إغلاق" matTooltip="إغلاق">
          <app-icon name="close" [size]="14" />
        </button>
      </span>
    }
  `,
  styles: `
    :host { display: flex; align-items: center; gap: var(--s-3); }
    .kind { flex: none; margin-inline-start: var(--s-3); }
    :host-context(.app-toast--success) .kind { color: var(--c-gold-300); }
    .msg { flex: 1; padding-inline: 0; font-size: var(--fs-md); }
    .x { color: inherit; --mat-icon-button-icon-color: currentColor; }
  `,
})
export class ToastSnack {
  protected readonly toast = inject(ToastService);
  protected readonly id = (inject(MAT_SNACK_BAR_DATA) as ToastSnackData).id;
  protected readonly item = computed(() => this.toast.toasts().find((t) => t.id === this.id) ?? null);
}
