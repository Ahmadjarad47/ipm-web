import { ChangeDetectionStrategy, Component, effect, input, output, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { Icon } from '@shared/ui/icon/icon';

export interface MenuAction {
  readonly key: string;
  readonly label: string;
  readonly icon?: string;
  readonly danger?: boolean;
}

/** «المزيد» dropdown on Material's menu (keyboard handling, focus return and outside-click closing come with it). */
@Component({
  selector: 'app-actions-menu',
  imports: [MatButtonModule, MatMenuModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" mat-stroked-button [matMenuTriggerFor]="menu" [disabled]="disabled()" [attr.aria-busy]="disabled()">
      {{ label() }} <app-icon name="chevronDown" [size]="14" />
    </button>
    <mat-menu #menu="matMenu" xPosition="before">
      @for (item of items(); track item.key) {
        <button type="button" mat-menu-item [class.danger]="item.danger" (click)="select.emit(item.key)">
          @if (item.icon) {
            <app-icon [name]="item.icon" [size]="16" />
          }
          <span>{{ item.label }}</span>
        </button>
      }
    </mat-menu>
  `,
  styles: `
    :host { display: inline-flex; }
    .danger { color: var(--c-danger); }
  `,
})
export class ActionsMenu {
  readonly items = input.required<readonly MenuAction[]>();
  readonly label = input('المزيد');
  /** Disables the trigger (and closes the menu) while an action is running. */
  readonly disabled = input(false);
  readonly select = output<string>();

  private readonly trigger = viewChild.required(MatMenuTrigger);

  constructor() {
    effect(() => {
      if (this.disabled()) this.trigger().closeMenu();
    });
  }
}
