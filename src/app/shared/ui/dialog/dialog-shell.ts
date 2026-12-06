import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogActions, MatDialogContent, MatDialogTitle } from '@angular/material/dialog';
import { MatTooltip } from '@angular/material/tooltip';
import { Icon } from '../icon/icon';
import { DialogRef, uniqueDialogId } from './dialog.service';

/**
 * Standard dialog frame (Material dialog title / content / actions). Content goes in the default slot,
 * buttons in `[dialog-actions]`:
 *   <app-dialog-shell title="…"> … <ng-container dialog-actions> … </ng-container></app-dialog-shell>
 */
@Component({
  selector: 'app-dialog-shell',
  imports: [Icon, MatButtonModule, MatDialogTitle, MatDialogContent, MatDialogActions, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="dh">
      <div>
        <h2 mat-dialog-title [id]="titleId" data-dialog-title>{{ title() }}</h2>
        @if (subtitle()) {
          <p class="muted">{{ subtitle() }}</p>
        }
      </div>
      <button type="button" mat-icon-button (click)="ref.close()" aria-label="إغلاق" matTooltip="إغلاق">
        <app-icon name="close" />
      </button>
    </header>
    <div mat-dialog-content class="db"><ng-content /></div>
    <footer mat-dialog-actions class="df"><ng-content select="[dialog-actions]" /></footer>
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 0; max-height: calc(100vh - 64px); max-height: var(--dialog-max-h, calc(100dvh - 64px)); }
    .dh { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--s-3); padding: var(--s-5) var(--s-5) var(--s-3); border-bottom: 1px solid var(--c-border); }
    h2 { margin: 0; padding: 0; font-size: var(--fs-xl); line-height: 1.4; color: var(--c-emerald-900); }
    h2::before { display: none; }
    p { font-size: var(--fs-sm); }
    .db { flex: 1 1 auto; min-height: 0; max-height: none; padding: var(--s-5); overflow-y: auto; }
    .df { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--s-2); min-height: 0; padding: var(--s-4) var(--s-5); border-top: 1px solid var(--c-border); background: var(--c-surface-2); }
    .df:empty { display: none; }
  `,
})
export class DialogShell {
  protected readonly ref = inject(DialogRef);
  protected readonly titleId = uniqueDialogId('dialog-title');
  readonly title = input.required<string>();
  readonly subtitle = input('');
}
