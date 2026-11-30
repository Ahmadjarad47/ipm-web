import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { ToastService } from '@core/notifications/toast.service';
import { DialogService } from '../dialog/dialog.service';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-toast-host',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The wrapper moves into the open modal dialog (see syncPlacement), carrying the live regions with it. -->
    <div #wrap class="wrap">
      <div class="sr-only" role="status" aria-live="polite">
        @for (t of toast.toasts(); track t.id) {
          @if (t.kind !== 'error') {
            <div>{{ t.message }}</div>
          }
        }
      </div>
      <div class="sr-only" role="alert">
        @for (t of toast.toasts(); track t.id) {
          @if (t.kind === 'error') {
            <div>{{ t.message }}</div>
          }
        }
      </div>
      <div #host class="host" popover="manual">
        @for (t of toast.toasts(); track t.id) {
          <div [class]="'toast toast--' + t.kind" [class.enter]="!seen.has(t.id)"
            (mouseenter)="toast.pause(t.id)" (mouseleave)="toast.resume(t.id)"
            (focusin)="toast.pause(t.id)" (focusout)="toast.resume(t.id)">
            <app-icon [name]="t.kind === 'success' ? 'checkCircle' : t.kind === 'error' ? 'alert' : 'info'" />
            <span class="msg">{{ t.message }}</span>
            @if (t.action; as a) {
              <button type="button" class="act" (click)="toast.runAction(t.id)">{{ a.label }}</button>
            }
            <button type="button" class="x" (click)="toast.dismiss(t.id)" aria-label="إغلاق"><app-icon name="close" [size]="14" /></button>
          </div>
        }
      </div>
    </div>
  `,
  styles: `
    .wrap { display: contents; }
    /* popover="manual" puts the host in the top layer, so toasts are never clipped by a dialog. */
    .host { position: fixed; inset: auto; inset-block-end: var(--s-5); inset-inline: 0; margin: 0 auto; z-index: 1000; display: flex; flex-direction: column; gap: var(--s-2); width: min(440px, calc(100vw - 32px)); height: auto; padding: 0; border: 0; overflow: visible; background: transparent; color: inherit; pointer-events: none; }
    .host[popover]:not(:popover-open) { display: none; }
    .toast { pointer-events: auto; display: flex; align-items: center; gap: var(--s-3); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--c-ink-1); color: #fff; box-shadow: var(--shadow-lg); }
    .toast.enter { animation: up .2s ease-out; }
    .toast--error { background: color-mix(in srgb, var(--c-danger-solid) 80%, black); }
    .toast--success app-icon { color: var(--c-gold-300); }
    .msg { flex: 1; font-size: var(--fs-md); }
    .act { min-height: 44px; min-width: 44px; padding: 0 var(--s-3); border: 1px solid rgb(255 255 255 / 45%); border-radius: var(--r-sm); background: transparent; color: #fff; font-weight: 700; cursor: pointer; }
    .act:hover { background: rgb(255 255 255 / 14%); }
    .x { min-width: 44px; min-height: 44px; border: 0; background: none; color: inherit; opacity: .8; cursor: pointer; display: grid; place-items: center; }
    .toast :focus-visible { box-shadow: 0 0 0 2px var(--c-gold-300); outline: 2px solid transparent; }
    @keyframes up { from { opacity: 0; transform: translateY(8px); } }
  `,
})
export class ToastHost {
  protected readonly toast = inject(ToastService);
  private readonly dialogs = inject(DialogService);
  private readonly wrapEl = viewChild<ElementRef<HTMLElement>>('wrap');
  private readonly hostEl = viewChild<ElementRef<HTMLElement>>('host');
  /** Toasts already rendered once: they do not replay the enter animation when the host is re-shown. */
  protected readonly seen = new Set<number>();
  private home: HTMLElement | null = null;

  constructor() {
    afterRenderEffect(() => {
      const toasts = this.toast.toasts();
      const dialog = this.dialogs.topDialog();
      const wrap = this.wrapEl()?.nativeElement;
      const el = this.hostEl()?.nativeElement;
      for (const t of toasts) this.seen.add(t.id);
      if (wrap && el) this.syncPlacement(wrap, el, toasts.length, dialog);
    });
  }

  /**
   * A modal dialog makes everything outside it inert, so while one is open the toast wrapper lives inside it
   * (clicks, hover-pause and undo keep working) and moves home when the last dialog closes. The popover
   * (top layer) keeps it from being clipped by the dialog's overflow.
   */
  private syncPlacement(wrap: HTMLElement, el: HTMLElement, count: number, dialog: HTMLElement | null): void {
    if (typeof el.showPopover !== 'function') return; // no Popover API (old browsers, jsdom): plain fixed positioning
    try {
      this.home ??= wrap.parentElement;
      const target = dialog ?? this.home;
      if (target && wrap.parentElement !== target) {
        if (el.matches(':popover-open')) el.hidePopover();
        target.appendChild(wrap);
      }
      const open = el.matches(':popover-open');
      if (count === 0) {
        if (open) el.hidePopover();
      } else if (!open) {
        el.showPopover();
      }
    } catch {
      /* popover state changed concurrently; the next toast or dialog change retries */
    }
  }
}
