import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { IconMasks, SOLID_ICONS, outlineMarkup, resolveIconName } from './icon-masks';

/** Any icon name of the set (icons.ts) or one of IPM's older names (ICON_ALIASES). */
export type AppIcon = string;

/** Directional glyphs that must be mirrored in right-to-left layouts (see styles/_icons.scss). */
export const FLIPPED_IN_RTL: ReadonlySet<string> = new Set(['logout', 'send', 'list', 'undo', 'paste', 'external', 'subtask', 'flow']);

/**
 * Stroke icon with an optional solid form (the Itqan icon set). Selected controls (aria-pressed/checked/selected/current,
 * see styles/_icons.scss) switch the icon to its solid form through CSS variables; `filled` overrides that per instance:
 * true forces solid, false forces outline, undefined follows the surrounding control.
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'app-icon',
    'aria-hidden': 'true',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.--icon-sw]': 'stroke()',
    '[style.--icon-o]': 'filled() === undefined ? null : filled() ? "none" : "inline"',
    '[style.--icon-f]': 'filled() === undefined ? null : filled() ? "inline" : "none"',
    '[style.--icon-bold]': 'filled() === undefined ? null : filled() ? "0.6" : "0"',
    '[attr.data-flip]': 'flip() ? "" : null',
  },
  template: `
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      [attr.stroke-width]="stroke()"
      [class.lo]="!solid()"
      [class.o]="solid()"
      [innerHTML]="outline()"
    ></svg>
    @if (solid()) {
      <span class="f" [class]="maskClass()"></span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      flex-shrink: 0;
      /* Centres the icon on the text line where it sits in plain inline text (flex and grid parents ignore this). */
      vertical-align: middle;
    }
    svg {
      width: 100%;
      height: 100%;
    }
    /* Outline and solid form are both in the DOM; the variables pick which one shows. */
    .o {
      display: var(--icon-o, inline);
    }
    /* The solid form is the current colour cut out by a per-icon CSS mask (--icm, registered by IconMasks). */
    .f {
      position: absolute;
      inset: 0;
      display: var(--icon-f, none);
      background: currentColor;
      -webkit-mask-image: var(--icm);
      mask-image: var(--icm);
      -webkit-mask-size: 100% 100%;
      mask-size: 100% 100%;
      -webkit-mask-repeat: no-repeat;
      mask-repeat: no-repeat;
      /* backgrounds are dropped in print and repainted in forced colours; keep the icon visible */
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      forced-color-adjust: none;
    }
    /* Line-only icons have no solid form, so a selected control thickens their stroke instead. */
    svg.lo {
      stroke-width: calc(var(--icon-sw) + var(--icon-bold, 0));
    }
  `,
})
export class Icon {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly masks = inject(IconMasks);

  readonly name = input.required<AppIcon>();
  readonly size = input(18);
  readonly stroke = input(1.9);
  readonly filled = input<boolean | undefined>();

  private readonly resolved = computed(() => resolveIconName(this.name()));
  protected readonly solid = computed(() => SOLID_ICONS.has(this.resolved()));
  protected readonly flip = computed(() => FLIPPED_IN_RTL.has(this.resolved()));

  // Markup comes from the static, trusted ICONS registry only.
  protected readonly outline = computed(() => this.sanitizer.bypassSecurityTrustHtml(outlineMarkup(this.resolved())));

  // The mask class is registered synchronously here (not in an effect) so the solid form never paints unmasked.
  protected readonly maskClass = computed(() => (this.solid() ? this.masks.ensure(this.resolved(), this.stroke()) : ''));
}
