import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

/**
 * Focusable "?" icon button with a Material tooltip. Opens on hover, keyboard focus or click/tap;
 * closes on Esc, blur or pointer leave. The text is also announced as the button's description.
 *   <label>الحقل <app-help-tip [text]="HELP.progressRule" /></label>
 */
@Component({
  selector: 'app-help-tip',
  imports: [MatIconButton, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button #tip="matTooltip" type="button" mat-icon-button class="q" [attr.aria-label]="label()" [matTooltip]="text()"
      matTooltipClass="help-tip-panel" matTooltipPosition="below" (click)="tip.show()">?</button>
  `,
  styles: `
    :host { display: inline-flex; vertical-align: middle; margin-inline-start: var(--s-1); }
    .q { --mat-icon-button-state-layer-size: 28px; --mat-icon-button-icon-size: 14px; width: 28px; height: 28px; padding: 0; border: 1px solid var(--c-border-strong); border-radius: 50%; background: var(--c-surface); color: var(--c-emerald-700); font-size: var(--fs-xs); font-weight: 700; cursor: help; }
    .q:hover { background: var(--c-emerald-50); }
    @media (pointer: coarse) { .q { --mat-icon-button-state-layer-size: 44px; width: 44px; height: 44px; } }
  `,
})
export class HelpTip {
  readonly text = input.required<string>();
  readonly label = input('مساعدة');
}
