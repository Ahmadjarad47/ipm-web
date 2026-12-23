import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The Raad mark, drawn from the single file `public/brand/logo.svg`. Decorative: the product name is always written next to it.
 * `onDark` gives the light version for surfaces that stay dark in every theme (sidebar, sign-in hero).
 */
@Component({
  selector: 'app-brand-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.on-dark]': 'onDark()', 'aria-hidden': 'true' },
  template: `<svg viewBox="0 0 367 467" [attr.height]="height()" focusable="false"><use href="/brand/logo.svg?v=1#mark" /></svg>`,
  styles: `
    :host { display: inline-flex; flex-shrink: 0; --logo-main: var(--c-emerald-800); --logo-ink: var(--c-text); --logo-accent: #b9a779; }
    :host(.on-dark) { --logo-main: #f5f1e3; --logo-ink: #f5f1e3; }
    svg { display: block; width: auto; aspect-ratio: 367 / 467; }
  `,
})
export class BrandLogo {
  readonly height = input(40);
  readonly onDark = input(false);
}
