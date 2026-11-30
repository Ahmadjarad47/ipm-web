import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';

let nextId = 0;

/**
 * Focusable "?" with a popover. Opens on click/focus/hover; closes on a second click, Esc, blur or outside click.
 * The bubble is a `popover="manual"` element (top layer) positioned with `position: fixed`, so it is never
 * clipped by a dialog body or a scroll container.
 *   <label>الحقل <app-help-tip [text]="HELP.progressRule" /></label>
 */
@Component({
  selector: 'app-help-tip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(keydown.escape)': 'close($event)',
    '(focusout)': 'onFocusOut($event)',
    '(mouseenter)': 'onEnter()',
    '(mouseleave)': 'onLeave()',
    '(document:click)': 'onDocClick($event)',
  },
  template: `
    <button #btn type="button" class="q" [attr.aria-label]="label()" [attr.aria-expanded]="open()"
      [attr.aria-describedby]="open() ? id : null" (pointerdown)="pointerActive = true" (pointercancel)="pointerActive = false" (pointerleave)="pointerActive = false"
      (click)="onClick()" (focus)="onFocus()">?</button>
    <span #pop class="pop" [class.open]="open()" popover="manual" role="tooltip" [id]="id">{{ text() }}</span>
  `,
  styles: `
    :host { position: relative; display: inline-flex; vertical-align: middle; margin-inline-start: var(--s-1); }
    .q { display: inline-grid; place-items: center; min-width: 24px; min-height: 24px; padding: 0; border: 1px solid var(--c-border-strong); border-radius: 50%; background: var(--c-surface); color: var(--c-emerald-700); font-size: var(--fs-xs); font-weight: 700; cursor: help; }
    .q:hover { background: var(--c-emerald-50); }
    @media (pointer: coarse) { .q { min-width: 44px; min-height: 44px; } }
    /* top/left are set inline from the button's rect (viewport coordinates). */
    .pop { display: none; position: fixed; inset: auto; margin: 0; border: 0; overflow: visible; z-index: 60; width: max-content; max-width: min(300px, 80vw); padding: var(--s-2) var(--s-3); border-radius: var(--r-sm); background: var(--c-ink-2); color: #fff; font-size: var(--fs-sm); font-weight: 400; line-height: 1.6; box-shadow: var(--shadow-lg); white-space: normal; }
    .pop.open { display: block; }
    .pop:popover-open { display: block; }
  `,
})
export class HelpTip {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly text = input.required<string>();
  readonly label = input('مساعدة');

  protected readonly id = `help-tip-${++nextId}`;
  protected readonly open = signal(false);
  private readonly btn = viewChild.required<ElementRef<HTMLElement>>('btn');
  private readonly pop = viewChild.required<ElementRef<HTMLElement>>('pop');
  /** What opened the bubble: a click or keyboard focus can be toggled shut by the next click; hover cannot. */
  private openedBy: 'hover' | 'focus' | 'click' | null = null;
  protected pointerActive = false;

  constructor() {
    afterRenderEffect((onCleanup) => {
      const open = this.open();
      const pop = this.pop().nativeElement;
      const hasPopover = typeof pop.showPopover === 'function';
      try {
        if (!open) {
          if (hasPopover && pop.matches(':popover-open')) pop.hidePopover();
          return;
        }
        if (hasPopover && !pop.matches(':popover-open')) pop.showPopover();
      } catch {
        /* already in the requested state */
      }
      this.place(pop);
      const reposition = (): void => this.place(pop);
      window.addEventListener('resize', reposition);
      window.addEventListener('scroll', reposition, true);
      onCleanup(() => {
        window.removeEventListener('resize', reposition);
        window.removeEventListener('scroll', reposition, true);
      });
    });
  }

  protected onEnter(): void {
    if (this.open()) return;
    this.openedBy = 'hover';
    this.open.set(true);
  }

  protected onFocus(): void {
    if (this.open()) return;
    // A pointer press focuses the button too; that is not "keyboard focus", the click decides.
    this.openedBy = this.pointerActive ? 'hover' : 'focus';
    this.open.set(true);
  }

  protected onClick(): void {
    this.pointerActive = false;
    if (this.open() && (this.openedBy === 'click' || this.openedBy === 'focus')) {
      this.openedBy = null;
      this.open.set(false);
    } else {
      this.openedBy = 'click';
      this.open.set(true);
    }
  }

  /** Below the button (above when there is no room), aligned to its start edge, clamped to the viewport. */
  private place(pop: HTMLElement): void {
    const margin = 8;
    const b = this.btn().nativeElement.getBoundingClientRect();
    const p = pop.getBoundingClientRect();
    let top = b.bottom + 6;
    if (top + p.height > window.innerHeight - margin && b.top - 6 - p.height >= margin) top = b.top - 6 - p.height;
    const rtl = getComputedStyle(this.host.nativeElement).direction === 'rtl';
    const left = rtl ? b.right - p.width : b.left;
    pop.style.top = `${Math.max(margin, top)}px`;
    pop.style.left = `${Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - p.width - margin))}px`;
  }

  protected close(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation(); // do not also close a surrounding dialog
    this.open.set(false);
    this.openedBy = null;
  }

  protected onFocusOut(event: FocusEvent): void {
    if (!this.host.nativeElement.contains(event.relatedTarget as Node | null)) this.open.set(false);
  }

  protected onLeave(): void {
    if (!this.host.nativeElement.contains(document.activeElement)) this.open.set(false);
  }

  protected onDocClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
