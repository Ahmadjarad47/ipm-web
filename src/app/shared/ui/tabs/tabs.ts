import { afterNextRender, afterRenderEffect, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, model, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { MatTabLink, MatTabNav, MatTabNavPanel } from '@angular/material/tabs';
import { prefersReducedMotion } from '@shared/util/platform';

export interface TabItem<K extends string = string> {
  readonly key: K;
  readonly label: string;
  readonly count?: number | null;
}

/**
 * Generic, keyboard-accessible tab bar (Material `mat-tab-nav-bar`); bind with `[(active)]`.
 * The panel content is rendered by the parent, which can label itself with `aria-labelledby="<idPrefix><key>"`.
 */
@Component({
  selector: 'app-tabs',
  imports: [MatTabNav, MatTabLink, MatTabNavPanel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav mat-tab-nav-bar role="tablist" [tabPanel]="panel">
      @for (t of tabs(); track t.key) {
        <button type="button" mat-tab-link role="tab" class="tab" [id]="idPrefix() + t.key" [active]="t.key === active()"
          [attr.aria-selected]="t.key === active()" (click)="active.set(t.key)">
          {{ t.label }}
          @if (t.count !== undefined && t.count !== null) {
            <span class="count">{{ t.count }}</span>
          }
        </button>
      }
    </nav>
    <!-- Material requires a panel; the real panel lives in the parent, which the tabs point to via aria-controls. -->
    <mat-tab-nav-panel #panel hidden aria-hidden="true" />
  `,
  styles: `
    /* contain: the full row of labels must not set the page width (it pushed phones to ~860px);
       the bar takes the width of its slot and Material paginates the labels inside it. */
    :host { display: block; contain: inline-size; }
    .tab { gap: 6px; font-weight: 600; opacity: 1; }
    @media (pointer: coarse), (max-width: 768px) { .tab { min-height: 44px; } }
    .count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: var(--r-pill); background: var(--c-emerald-50); font-size: var(--fs-xs); display: inline-grid; place-items: center; }
  `,
})
export class Tabs<K extends string = string> {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly nav = viewChild.required(MatTabNav);
  readonly tabs = input.required<readonly TabItem<K>[]>();
  readonly active = model.required<K>();
  /** Prefix for the tab element ids; set a unique one when two tab bars share a page. */
  readonly idPrefix = input('tab-');
  /** When set, each tab gets `aria-controls="<panelPrefix><key>"`; give the matching panels that id. */
  readonly panelPrefix = input<string | null>(null);

  constructor() {
    // Material's tab link owns `aria-controls` (null without its own panel), so the parent's panel id is set after render.
    afterRenderEffect(() => {
      const prefix = this.panelPrefix();
      this.tabs();
      for (const el of this.host.nativeElement.querySelectorAll<HTMLElement>('[mat-tab-link]')) {
        const key = el.id.slice(this.idPrefix().length);
        if (prefix) el.setAttribute('aria-controls', prefix + key);
        else el.removeAttribute('aria-controls');
      }
    });

    // Switching tabs slides the new panel in from the side of the chosen tab. Panels are the parent's,
    // found by their aria-labelledby (= idPrefix + key); the first render and an unchanged tab do not animate.
    const doc = inject(DOCUMENT);
    let shown: K | undefined;
    afterRenderEffect(() => {
      const key = this.active();
      const before = shown;
      shown = key;
      if (before === undefined || before === key || prefersReducedMotion()) return;
      const panel = doc.querySelector<HTMLElement>(`[role="tabpanel"][aria-labelledby="${CSS.escape(this.idPrefix() + key)}"]`);
      if (!panel?.animate) return;
      const keys = this.tabs().map((t) => t.key);
      const forward = keys.indexOf(key) > keys.indexOf(before);
      const rtl = getComputedStyle(this.host.nativeElement).direction === 'rtl';
      const dx = (forward !== rtl ? 1 : -1) * 16;
      panel.animate(
        [
          { opacity: 0, transform: `translateX(${dx}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    });

    // Material scrolls the active tab into view only when the selection changes. When the bar
    // shrinks after layout or labels grow (counts arrive), the active tab can end up hidden behind
    // the pagination arrows, so bring it back whenever the bar or its labels change size.
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => {
        const nav = this.nav();
        nav.updatePagination();
        nav._scrollToLabel(nav.selectedIndex);
      });
      afterNextRender(() => {
        observer.observe(this.host.nativeElement);
        const labels = this.host.nativeElement.querySelector('.mat-mdc-tab-links');
        if (labels) observer.observe(labels);
      });
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
  }
}
