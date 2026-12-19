import { DOCUMENT } from '@angular/common';
import { Injectable, inject, isDevMode } from '@angular/core';
import { ICONS, ICON_ALIASES } from './icons';

const warned = new Set<string>();

/** Maps IPM's older camelCase names onto the set; unknown names fall back to "info" (with a warning in dev mode). */
export function resolveIconName(name: string): string {
  if (name in ICONS) return name;
  const alias = ICON_ALIASES[name];
  if (alias && alias in ICONS) return alias;
  if (isDevMode() && !warned.has(name)) {
    warned.add(name);
    console.warn(`[app-icon] Unknown icon "${name}"; falling back to "info".`);
  }
  return 'info';
}

const ELEMENT = /<(?:rect|path|circle)\b[^>]*\/>/g;
const ROLE = /\sclass="([bcgs])"/;

/** Names of icons that have a solid (selected) form: any element marked b, g or s. */
export const SOLID_ICONS: ReadonlySet<string> = new Set(
  Object.keys(ICONS).filter((name) => (ICONS[name].match(ELEMENT) ?? []).some((el) => /\sclass="[bgs]"/.test(el))),
);

const outlineCache = new Map<string, string>();

/** The icon as drawn when unselected: solid-only fillers removed, role classes stripped. */
export function outlineMarkup(name: string): string {
  const key = resolveIconName(name);
  let markup = outlineCache.get(key);
  if (markup === undefined) {
    markup = (ICONS[key].match(ELEMENT) ?? [])
      .filter((el) => ROLE.exec(el)?.[1] !== 's')
      .map((el) => el.replace(ROLE, ''))
      .join('');
    outlineCache.set(key, markup);
  }
  return markup;
}

/**
 * The luminance-mask content for the solid form, in paint order. It is rendered inside a white stroked group:
 * b and s are filled white, c is knocked out with a black stroke, g is filled white and ringed by a black stroke,
 * and unmarked line elements keep the group's white stroke.
 */
export function maskMarkup(name: string): string {
  return (ICONS[resolveIconName(name)].match(ELEMENT) ?? [])
    .map((el) => {
      switch (ROLE.exec(el)?.[1]) {
        case 'b':
        case 's':
          return el.replace(ROLE, ' fill="#fff"');
        case 'c':
          return el.replace(ROLE, ' stroke="#000"');
        case 'g':
          return el.replace(ROLE, ' fill="#fff" stroke="#000"');
        default:
          return el;
      }
    })
    .join('');
}

const STYLE_ID = 'icon-masks';

/**
 * Registers one CSS class per (icon, stroke width) that carries the solid form as a CSS mask-image: a data-URI SVG
 * whose own internal luminance mask does the knockouts. The data-URI is a standalone document, so it has no
 * `url(#id)` references that a <base href> could break, and every instance of an icon shares one class.
 * Toggling selected/unselected stays pure CSS.
 */
@Injectable({ providedIn: 'root' })
export class IconMasks {
  private readonly doc = inject(DOCUMENT);
  private readonly made = new Set<string>();
  private styleEl: HTMLStyleElement | null = null;

  /** Makes sure the mask class exists and returns its name. Idempotent and synchronous, so it is safe inside computed. */
  ensure(name: string, stroke: number): string {
    const key = resolveIconName(name);
    const cls = `icm-${key}-${Math.round(stroke * 100)}`;
    const sheet = this.sheet();
    if (!this.made.has(cls)) {
      this.made.add(cls);
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs>' +
        '<mask id="m" maskUnits="userSpaceOnUse" x="-1" y="-1" width="26" height="26">' +
        `<g fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${maskMarkup(key)}</g></mask></defs>` +
        '<rect x="-1" y="-1" width="26" height="26" fill="#000" mask="url(#m)"/></svg>';
      sheet.appendChild(this.doc.createTextNode(`.${cls}{--icm:url("data:image/svg+xml,${encodeURIComponent(svg)}")}`));
    }
    return cls;
  }

  private sheet(): HTMLStyleElement {
    if (this.styleEl?.isConnected) return this.styleEl;
    let el = this.doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = this.doc.createElement('style');
      el.id = STYLE_ID;
      this.doc.head.appendChild(el);
    }
    // A fresh or foreign sheet means nothing we registered earlier can be relied on.
    if (el !== this.styleEl) this.made.clear();
    this.styleEl = el;
    return el;
  }
}
