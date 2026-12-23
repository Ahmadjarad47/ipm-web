import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-empty-state',
  imports: [Icon, MatButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty" role="status">
      <span class="ico"><app-icon [name]="icon()" size="tile" /></span>
      @if (heading()) {
        <h1>{{ title() }}</h1>
      } @else {
        <strong>{{ title() }}</strong>
      }
      @if (text()) {
        <p class="muted">{{ text() }}</p>
      }
      @if (actionLabel()) {
        <button type="button" mat-flat-button (click)="action.emit()">{{ actionLabel() }}</button>
      }
      <ng-content />
    </div>
  `,
  styles: `
    .empty { display: flex; flex-direction: column; align-items: center; gap: var(--s-2); padding: var(--s-8) var(--s-4); text-align: center; }
    .ico { display: grid; place-items: center; width: 56px; height: 56px; border-radius: var(--r-tile); background: var(--primary-soft); color: var(--icon-tile-fg); margin-bottom: var(--s-2); }
    h1 { margin: 0; font-size: inherit; font-weight: bolder; line-height: inherit; }
    p { max-width: 360px; font-size: var(--fs-sm); }
  `,
})
export class EmptyState {
  readonly icon = input('info');
  readonly title = input.required<string>();
  readonly text = input('');
  /** Renders the title as the page's <h1>; for full-page states only. */
  readonly heading = input(false);
  /** Convenience CTA; for anything richer project content instead. */
  readonly actionLabel = input('');
  readonly action = output<void>();
}
