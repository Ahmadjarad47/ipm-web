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
        <app-icon name="close" size="lg" />
      </button>
    </header>
    <div mat-dialog-content class="db"><ng-content /></div>
    <footer mat-dialog-actions class="df"><ng-content select="[dialog-actions]" /></footer>
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 0; max-height: calc(100vh - 64px); max-height: var(--dialog-max-h, calc(100dvh - 64px)); }
    /* Itqan modal anatomy: header (17px title, muted subtitle, ghost close) · body · footer strip, divided by hairlines. */
    .dh { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 24px 14px; border-bottom: 1px solid var(--border); }
    .dh > div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .dh > button { flex-shrink: 0; margin-block-start: -4px; }
    h2 { margin: 0; padding: 0; font-size: 17px; font-weight: 700; line-height: 1.4; color: var(--text); text-wrap: balance; }
    h2::before { display: none; }
    p { margin-top: 2px; font-size: var(--fs-sm); color: var(--text-muted); }
    .db { flex: 1 1 auto; min-height: 0; max-height: none; padding: 20px 24px; overflow-y: auto; overscroll-behavior: contain; color: var(--text); }
    .df { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; min-height: 0; margin: 0; padding: 12px 24px; border-top: 1px solid var(--border); background: color-mix(in srgb, var(--surface-2) 70%, transparent); }
    .df:empty { display: none; }
    @media (max-width: 600px) { .df { padding-bottom: calc(12px + env(safe-area-inset-bottom)); } }
  `,
})
export class DialogShell {
  protected readonly ref = inject(DialogRef);
  protected readonly titleId = uniqueDialogId('dialog-title');
  readonly title = input.required<string>();
  readonly subtitle = input('');
}
