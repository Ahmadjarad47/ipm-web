import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { Icon } from '@shared/ui/icon/icon';

/**
 * «فلاتر» button with the less used filters of a list in a panel. How filters are shown across the app:
 * - long lists: search and the main filter in the toolbar, the rest here, active ones as chips under the toolbar;
 * - dashboards and reports: every filter in one light `.filter-strip`, since each one changes the whole page;
 * - small lists inside a tab: one row (`.filters--plain`), no panel.
 * Projected fields take one of two columns; add the class `wide` for a full row (styles: `.filters-panel` in _material.scss).
 */
@Component({
  selector: 'app-filters-panel',
  imports: [Icon, MatButtonModule, MatMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" mat-stroked-button [matMenuTriggerFor]="menu" #trigger="matMenuTrigger">
      <app-icon name="filter" /> فلاتر
      @if (count()) {
        <span class="count">{{ count() }}</span>
        <span class="sr-only">فلاتر نشطة</span>
      }
    </button>
    <mat-menu #menu="matMenu" class="filters-menu filters-menu--sm" [aria-label]="label()">
      <div class="filters-panel" (click)="$event.stopPropagation()" (keydown)="keepOpen($event)">
        <div class="filters-panel__grid"><ng-content /></div>
        <div class="filters-panel__foot">
          <button type="button" mat-button [disabled]="!count()" (click)="cleared.emit()">مسح الفلاتر</button>
          <button type="button" mat-flat-button (click)="trigger.closeMenu()">تم</button>
        </div>
      </div>
    </mat-menu>
  `,
  styles: `
    :host { display: inline-block; }
    .count { display: inline-grid; place-items: center; min-inline-size: 20px; block-size: 20px; padding-inline: 6px; border-radius: var(--r-pill); background: var(--c-primary); color: var(--c-on-primary); font-size: var(--fs-xs); font-weight: 700; }
  `,
})
export class FiltersPanel {
  /** Active filters among the projected fields. */
  readonly count = input(0);
  readonly label = input('الفلاتر');
  readonly cleared = output<void>();

  /** Typing in a field must not reach the menu's own keyboard handling; Escape still closes the panel. */
  protected keepOpen(event: KeyboardEvent): void {
    if (event.key !== 'Escape') event.stopPropagation();
  }
}
