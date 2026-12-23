import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { Icon } from '../icon/icon';

/**
 * Focusable help icon button with a Material tooltip. Opens on hover, keyboard focus or click/tap;
 * closes on Esc, blur or pointer leave. The text is also announced as the button's description.
 *   <label>الحقل <app-help-tip [text]="HELP.progressRule" /></label>
 */
@Component({
  selector: 'app-help-tip',
  imports: [MatIconButton, MatTooltip, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button #tip="matTooltip" type="button" mat-icon-button class="q" [attr.aria-label]="label()" [matTooltip]="text()"
      matTooltipClass="help-tip-panel" matTooltipPosition="below" (click)="tip.show()"><app-icon name="help" /></button>
  `,
  styles: `
    :host { display: inline-flex; vertical-align: middle; margin-inline-start: var(--s-1); }
    .q { --mat-icon-button-state-layer-size: var(--control-h-sm); width: var(--control-h-sm); height: var(--control-h-sm); padding: 0; --control-radius: var(--control-radius-sm); color: var(--text-muted); cursor: help; }
    .q:hover { color: var(--link); }
  `,
})
export class HelpTip {
  readonly text = input.required<string>();
  readonly label = input('مساعدة');
}
