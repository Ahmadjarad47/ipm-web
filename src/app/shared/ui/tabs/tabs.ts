import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, inject, input, model } from '@angular/core';
import { MatTabLink, MatTabNav, MatTabNavPanel } from '@angular/material/tabs';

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
    :host { display: block; }
    .tab { gap: 6px; font-weight: 600; opacity: 1; }
    @media (pointer: coarse), (max-width: 768px) { .tab { min-height: 44px; } }
    .count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: var(--r-pill); background: var(--c-emerald-50); font-size: var(--fs-xs); display: inline-grid; place-items: center; }
  `,
})
export class Tabs<K extends string = string> {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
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
  }
}
