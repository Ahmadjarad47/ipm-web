import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input } from '@angular/core';
import { RouteCrumbs } from '@core/layout/route-crumbs';
import { NAVIGATION } from '@core/layout/navigation';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../icon/icon';

export interface Crumb {
  readonly label: string;
  readonly link?: string | readonly unknown[];
}

/**
 * Page title in the Itqan layout: brand icon tile, eyebrow, title, subtitle, and an action slot at the end:
 * `<app-page-header title="…"><button …/></app-page-header>`.
 * A top-level page takes its icon and eyebrow from its sidebar entry (NAVIGATION) unless they are given;
 * a page with crumbs shows the trail instead of the icon.
 */
@Component({
  selector: 'app-page-header',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head" [class.head--icon]="!!shownIcon()">
      @if (shownIcon(); as name) {
        <span class="head__icon"><app-icon [name]="name" size="tile" /></span>
      }
      <div class="head__text">
        @if (crumbs().length) {
          <nav class="crumbs" aria-label="مسار التنقل">
            @for (c of crumbs(); track c.label + (c.link ?? "")) {
              @if (c.link) {
                <a [routerLink]="c.link">{{ c.label }}</a>
              } @else {
                <span aria-current="page">{{ c.label }}</span>
              }
              @if (!$last) {
                <app-icon name="chevronLeft" size="sm" />
              }
            }
          </nav>
        } @else if (shownEyebrow(); as eb) {
          <span class="head__eyebrow">{{ eb }}</span>
        }
        <h1>{{ title() }}</h1>
      </div>
      @if (subtitle()) {
        <p>{{ subtitle() }}</p>
      }
    </div>
    <div class="actions"><ng-content /></div>
  `,
  styles: `
    :host { display: flex; align-items: center; justify-content: space-between; gap: var(--s-4); flex-wrap: wrap; margin-bottom: var(--s-6); }
    /* The tile is centred on the eyebrow + title block; the subtitle runs under the title. */
    .head { flex: 1 1 28rem; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); column-gap: 16px; align-items: center; }
    .head--icon { grid-template-columns: auto minmax(0, 1fr); }
    .head--icon > p { grid-column: 2; }
    /* Calm tile: soft green, solid two-tone icon, no ornament. */
    .head__icon { width: 56px; height: 56px; border-radius: var(--r-tile); display: grid; place-items: center; color: var(--icon-tile-fg); background: var(--primary-soft); }
    @media (forced-colors: active) { .head__icon { border: 1px solid CanvasText; } }
    .head__text { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
    .head__eyebrow { font-size: var(--fs-xs); font-weight: 600; line-height: 1.5; color: var(--accent-text); }
    h1 { font-size: var(--fs-h1); color: var(--text); }
    p { max-inline-size: 70ch; justify-self: start; margin-top: var(--s-1); color: var(--text-muted); font-size: var(--fs-sm); line-height: 1.6; text-wrap: pretty; }
    .crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-bottom: 6px; font-size: var(--fs-sm); color: var(--text-muted); }
    .crumbs > :is(a, span) {
      display: inline-flex; align-items: center; min-height: 30px; padding: 4px 12px; max-width: 100%;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.2;
      border-radius: var(--field-radius-sm); background: var(--m-frost); box-shadow: 0 0 0 1px var(--m-ring);
      transition: background-color var(--dur-fast), color var(--dur-fast);
    }
    .crumbs > a { color: var(--text-muted); text-decoration: none; }
    .crumbs > a:hover { background: var(--menu-hover); color: var(--link); }
    .crumbs > span { background: var(--surface); color: var(--text); font-weight: 600; }
    .crumbs > app-icon { color: var(--text-subtle); margin-inline: 2px; }
    .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-inline-start: auto; }
    .actions:empty { display: none; }
    @media (max-width: 640px) {
      :host { flex-direction: column; align-items: stretch; }
      /* stacked: the 28rem basis would become a height */
      .head { flex: none; }
      .actions { margin-inline-start: 0; justify-content: flex-start; }
      .head__icon { width: 48px; height: 48px; border-radius: var(--r-tile); }
    }
  `,
})
export class PageHeader {
  readonly title = input.required<string>();
  readonly subtitle = input('');
  readonly crumbs = input<readonly Crumb[]>([]);
  /** Icon in the brand tile; defaults to the sidebar icon of the current page. Pass '' to hide it. */
  readonly icon = input<string | undefined>(undefined);
  /** Small gold line above the title; defaults to the sidebar section of the current page. */
  readonly eyebrow = input<string | undefined>(undefined);

  private readonly url = inject(Router).url.split(/[?#]/)[0];
  private readonly navEntry = (() => {
    let best: { icon: string; section: string; length: number } | null = null;
    for (const section of NAVIGATION) {
      for (const item of section.items) {
        if ((this.url === item.link || this.url.startsWith(item.link + '/')) && (!best || item.link.length > best.length)) {
          best = { icon: item.icon, section: section.title ?? 'عام', length: item.link.length };
        }
      }
    }
    return best;
  })();

  protected readonly shownIcon = computed(() => {
    const given = this.icon();
    if (given !== undefined) return given || null;
    return this.crumbs().length ? null : (this.navEntry?.icon ?? null);
  });

  protected readonly shownEyebrow = computed(() => this.eyebrow() ?? this.navEntry?.section ?? null);

  constructor() {
    // While this header shows crumbs itself, the shell hides its own trail.
    const routeCrumbs = inject(RouteCrumbs);
    let release: (() => void) | null = null;
    effect(() => {
      const owns = this.crumbs().length > 0;
      if (owns && !release) release = routeCrumbs.registerPageOwned();
      else if (!owns && release) {
        release();
        release = null;
      }
    });
    inject(DestroyRef).onDestroy(() => release?.());
  }
}
