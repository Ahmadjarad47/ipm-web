import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector, input, OnDestroy, output, signal } from '@angular/core';

export interface MenuEntry {
  readonly key: string;
  readonly label: string;
  readonly hint?: string;
  readonly disabled?: boolean;
}

/** Viewport coordinates of the popup (physical, because they come from `getBoundingClientRect`). */
interface MenuPosition {
  readonly left: number;
  readonly top: number;
  readonly maxHeight: number;
}

const GAP = 4;
const EDGE = 8;

/**
 * Button + `role="menu"` popup. The trigger content is projected. Esc and outside click close it
 * (focus returns to the trigger on Esc), arrow keys / Home / End move between items.
 * The popup is `position: fixed`, so it is never clipped or scrolled by an overflowing ancestor
 * (e.g. a horizontally scrolling kanban board); it closes when the page or any container scrolls.
 */
@Component({
  selector: 'app-action-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:click)': 'onDocumentClick($event)', '(keydown.escape)': 'close(true)' },
  template: `
    <button
      type="button"
      [class]="triggerClass()"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="label()"
      [disabled]="disabled()"
      (click)="toggle()"
      (keydown.arrowdown)="openAndFocus($event)"
    >
      <ng-content />
    </button>
    @if (open()) {
      <ul
        class="menu"
        role="menu"
        [attr.aria-label]="label()"
        (keydown)="onKey($event)"
      >
        @for (e of entries(); track e.key) {
          <li role="none">
            <button type="button" role="menuitem" tabindex="-1" class="entry" [disabled]="e.disabled" (click)="choose(e)">
              <span>{{ e.label }}</span>
              @if (e.hint) {
                <span class="hint">{{ e.hint }}</span>
              }
            </button>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host { position: relative; display: inline-block; }
    .menu {
      position: fixed;
      visibility: hidden; /* shown by place() once measured, so it never jumps */
      z-index: 30;
      min-inline-size: 180px;
      margin: 0;
      padding: var(--s-1);
      list-style: none;
      background: var(--c-surface);
      border: 1px solid var(--c-border);
      border-radius: var(--r-md);
      box-shadow: var(--shadow-md, 0 4px 16px rgb(0 0 0 / 0.12));
    }
    .entry {
      display: flex;
      inline-size: 100%;
      align-items: center;
      justify-content: space-between;
      gap: var(--s-3);
      padding: var(--s-2) var(--s-3);
      border: 0;
      border-radius: var(--r-sm);
      background: none;
      color: var(--c-text);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .entry:hover:not(:disabled), .entry:focus-visible { background: var(--c-emerald-50); }
    .entry:disabled { color: var(--c-muted); cursor: not-allowed; }
    .hint { font-size: var(--fs-xs); color: var(--c-muted); }
    .menu { max-inline-size: calc(100vw - 16px); max-block-size: 70vh; overflow-y: auto; }
    @media (pointer: coarse), (max-width: 768px) {
      .entry { min-block-size: 44px; }
    }
  `,
})
export class ActionMenu implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly entries = input.required<readonly MenuEntry[]>();
  /** Accessible name of the button and of the menu. */
  readonly label = input.required<string>();
  readonly triggerClass = input('btn btn--outline');
  readonly disabled = input(false);
  /** Edge of the trigger the popup lines up with: `end` for triggers sitting at the inline-end of their container. */
  readonly align = input<'start' | 'end'>('start');
  readonly picked = output<string>();

  protected readonly open = signal(false);
  private readonly dismiss = (event: Event): void => {
    // Scrolling inside the popup itself must not close it.
    if (event.target instanceof Node && this.host.nativeElement.contains(event.target)) return;
    this.close(false);
  };

  ngOnDestroy(): void {
    this.unwatch();
  }

  protected toggle(): void {
    if (this.open()) this.close(false);
    else this.openAndFocus();
  }

  protected openAndFocus(event?: Event): void {
    event?.preventDefault();
    this.open.set(true);
    window.addEventListener('scroll', this.dismiss, true);
    window.addEventListener('resize', this.dismiss);
    // After the popup has rendered, so it can be measured, placed and focused.
    afterNextRender(
      () => {
        this.place();
        this.items()[0]?.focus();
      },
      { injector: this.injector },
    );
  }

  protected close(restoreFocus: boolean): void {
    if (!this.open()) return;
    this.open.set(false);
    this.unwatch();
    if (restoreFocus) this.host.nativeElement.querySelector<HTMLElement>('button')?.focus();
  }

  /**
   * Places the rendered popup next to the trigger from the trigger's rectangle: lined up with its start or
   * end edge, kept inside the viewport, below it unless more room is available above, and never taller
   * than the room it has.
   */
  private place(): void {
    const root = this.host.nativeElement;
    const trigger = root.querySelector<HTMLElement>('button');
    const menu = root.querySelector<HTMLElement>('.menu');
    if (!trigger || !menu) return;
    const rect = trigger.getBoundingClientRect();
    const rtl = getComputedStyle(trigger).direction === 'rtl';
    const width = menu.offsetWidth;
    const natural = menu.scrollHeight;
    const viewportWidth = document.documentElement.clientWidth;

    // `start` is the right edge in RTL and the left edge in LTR; `end` is the opposite.
    const rightAligned = (this.align() === 'start') === rtl;
    const left = rightAligned ? rect.right - width : rect.left;

    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    const cap = window.innerHeight * 0.7;
    const flip = natural > below && above > below;
    const maxHeight = Math.max(80, Math.min(cap, flip ? above : below));
    const height = Math.min(natural, maxHeight);

    // Written straight to the element (not through a signal) so it is visible and focusable right away.
    const placed: MenuPosition = {
      left: Math.min(Math.max(EDGE, left), Math.max(EDGE, viewportWidth - width - EDGE)),
      top: flip ? rect.top - GAP - height : rect.bottom + GAP,
      maxHeight,
    };
    menu.style.left = `${placed.left}px`;
    menu.style.top = `${placed.top}px`;
    menu.style.maxBlockSize = `${placed.maxHeight}px`;
    menu.style.visibility = 'visible';
  }

  private unwatch(): void {
    window.removeEventListener('scroll', this.dismiss, true);
    window.removeEventListener('resize', this.dismiss);
  }

  protected choose(entry: MenuEntry): void {
    this.close(true);
    this.picked.emit(entry.key);
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close(false);
  }

  protected onKey(event: KeyboardEvent): void {
    const items = this.items();
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'Tab') this.close(false);
    if (next >= 0) {
      event.preventDefault();
      items[next]?.focus();
    }
  }

  private items(): HTMLElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
  }
}
