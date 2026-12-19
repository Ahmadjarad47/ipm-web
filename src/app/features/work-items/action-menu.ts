import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';

export interface MenuEntry {
  readonly key: string;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

/** How the trigger looks: an icon button, an outlined button, a filled one, or a bare button around the projected content. */
export type MenuTrigger = 'icon' | 'stroked' | 'flat' | 'plain';

/**
 * Button + Material menu. The trigger content is projected. Esc, outside click, arrow keys and focus return
 * are handled by `mat-menu`, whose panel lives in an overlay, so an overflowing ancestor (e.g. a horizontally
 * scrolling kanban board) never clips it.
 */
@Component({
  selector: 'app-action-menu',
  imports: [NgTemplateOutlet, MatButtonModule, MatMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #content><ng-content /></ng-template>
    @switch (trigger()) {
      @case ('icon') {
        <button type="button" mat-icon-button [matMenuTriggerFor]="menu" [attr.aria-label]="label()" [disabled]="disabled()">
          <ng-container *ngTemplateOutlet="content" />
        </button>
      }
      @case ('flat') {
        <button type="button" mat-flat-button [matMenuTriggerFor]="menu" [attr.aria-label]="label()" [disabled]="disabled()">
          <ng-container *ngTemplateOutlet="content" />
        </button>
      }
      @case ('plain') {
        <button type="button" class="plain" [matMenuTriggerFor]="menu" [attr.aria-label]="label()" [disabled]="disabled()">
          <ng-container *ngTemplateOutlet="content" />
        </button>
      }
      @default {
        <button type="button" mat-stroked-button [matMenuTriggerFor]="menu" [attr.aria-label]="label()" [disabled]="disabled()">
          <ng-container *ngTemplateOutlet="content" />
        </button>
      }
    }
    <mat-menu #menu="matMenu" [aria-label]="label()">
      @for (e of entries(); track e.key) {
        <button type="button" mat-menu-item [disabled]="e.disabled" (click)="picked.emit(e.key)">
          <span>{{ e.label }}</span>
          @if (e.hint) {
            <span class="hint">{{ e.hint }}</span>
          }
        </button>
      }
    </mat-menu>
  `,
  styles: `
    :host { display: inline-block; }
    .plain { display: inline-flex; padding: 0; border: 0; background: none; color: inherit; font: inherit; border-radius: var(--r-pill); cursor: pointer; }
    .plain:disabled { cursor: default; opacity: .6; }
    .plain:focus-visible { outline: none; box-shadow: var(--focus-ring); }
    .hint { margin-inline-start: var(--s-3); font-size: var(--fs-xs); color: var(--c-muted); }
  `,
})
export class ActionMenu {
  readonly entries = input.required<readonly MenuEntry[]>();
  /** Accessible name of the button and of the menu. */
  readonly label = input.required<string>();
  readonly trigger = input<MenuTrigger>('stroked');
  readonly disabled = input(false);
  readonly picked = output<string>();
}
