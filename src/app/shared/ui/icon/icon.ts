import { ChangeDetectionStrategy, Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { iconMarkup, resolveIconName } from './icons';

/*
 * Icon rules (one system for the whole app):
 * - One drawing per icon. Things (folder, user, file...) are solid and two-tone, signs (plus, close, arrows...) are lines.
 *   A new icon for a thing goes in solid-icons.ts and must read at 14px. The star is a line so that `filled` can mean favourite.
 * - Sizes (tokens --icon-*): sm 14 badges, chips, metadata, matrix cells | md 16 (default) buttons with text, menus,
 *   inputs, headings, toggles, compact row buttons, chevrons | lg 20 top bar and header icon buttons, sidebar,
 *   alerts, notification and file rows | xl 24 drop areas | 2xl 32 folder tiles | tile 30 page header, empty and error states.
 * - Placement: the icon leads the label (gap --icon-gap, --icon-gap-sm in chips); only dropdown and "go to"
 *   chevrons trail. Icon-only buttons centre it; box sizes: top bar 40px, --control-h, --control-h-sm.
 * - One meaning per icon; `close` dismisses, `trash` deletes. A page uses its sidebar icon (core/layout/navigation.ts).
 */

/** Any icon name of the set (icons.ts) or one of its aliases (ICON_ALIASES). Work-item types supply names as data. */
export type AppIcon = string;

export type IconSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'tile';

/** Pixel size behind each token; must match --icon-* in styles/_tokens.scss. */
export const ICON_PX: Readonly<Record<IconSize, number>> = { sm: 14, md: 16, lg: 20, xl: 24, '2xl': 32, tile: 30 };

/** Visible stroke width of the line glyphs in pixels, matched to the weight of the solid icons at each size. */
const STROKE_PX: Readonly<Record<IconSize, number>> = { sm: 1.6, md: 1.75, lg: 1.9, xl: 2.1, '2xl': 2.5, tile: 2.5 };

/** Directional glyphs that must be mirrored in right-to-left layouts (see styles/_icons.scss). */
export const FLIPPED_IN_RTL: ReadonlySet<string> = new Set(['logout', 'send', 'list', 'gantt', 'undo', 'paste', 'external', 'subtask', 'flow', 'help']);

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'app-icon',
    'aria-hidden': 'true',
    '[style.width]': 'box()',
    '[style.height]': 'box()',
    '[style.--icon-sw]': 'strokeWidth()',
    '[attr.data-flip]': 'flip() ? "" : null',
  },
  template: `
    <svg
      viewBox="0 0 24 24"
      [attr.fill]="filled() ? 'currentColor' : 'none'"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      [innerHTML]="markup()"
    ></svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      line-height: 0;
      /* Centres the icon on the text line where it sits in plain inline text (flex and grid parents ignore this). */
      vertical-align: middle;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
      /* In viewBox units, so the visible stroke stays constant; selected controls raise --icon-emphasis. */
      stroke-width: calc(var(--icon-sw) * var(--icon-emphasis, 1));
    }
  `,
})
export class Icon {
  private readonly sanitizer = inject(DomSanitizer);

  readonly name = input.required<AppIcon>();
  readonly size = input<IconSize>('md');
  /** Solid fill of the same shape (favourite star). */
  readonly filled = input(false, { transform: booleanAttribute });

  private readonly resolved = computed(() => resolveIconName(this.name()));
  protected readonly box = computed(() => `var(--icon-${this.size()})`);
  protected readonly strokeWidth = computed(() => +((STROKE_PX[this.size()] * 24) / ICON_PX[this.size()]).toFixed(3));
  protected readonly flip = computed(() => FLIPPED_IN_RTL.has(this.resolved()));

  // Small icons get a stronger soft layer, or it fades at 14-16px. Markup comes from the static, trusted ICONS registry only.
  protected readonly markup = computed(() => this.sanitizer.bypassSecurityTrustHtml(iconMarkup(this.resolved(), ICON_PX[this.size()] <= 16 ? 0.48 : 0.36)));
}
