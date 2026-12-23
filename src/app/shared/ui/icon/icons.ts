import { isDevMode } from '@angular/core';
import { SOLID_ICONS } from './solid-icons';

/**
 * Line glyphs (24x24 grid): pure signs with no body to fill. Inner SVG markup only, every element self-closing, round
 * caps, centred. Icons that stand for a thing are in solid-icons.ts; ICONS is both sets. The usage rules live in icon.ts.
 */
const LINE_ICONS: Readonly<Record<string, string>> = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  'arrow-down': '<path d="m19 12-7 7-7-7"/><path d="M12 5v14"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
  undo: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  star: '<path d="M11.53 2.3a.53.53 0 0 1 .95 0l2.31 4.68a2.12 2.12 0 0 0 1.6 1.16l5.16.76a.53.53 0 0 1 .3.9l-3.74 3.64a2.12 2.12 0 0 0-.61 1.88l.88 5.14a.53.53 0 0 1-.77.56l-4.62-2.43a2.12 2.12 0 0 0-1.97 0L6.4 21.01a.53.53 0 0 1-.77-.56l.88-5.14a2.12 2.12 0 0 0-.61-1.88L2.16 9.8a.53.53 0 0 1 .3-.91l5.16-.75a2.12 2.12 0 0 0 1.6-1.16z"/>',
  menu: '<path d="M4 12h16"/><path d="M4 6h16"/><path d="M4 18h16"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  'more-vertical': '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',

  // ---- IPM icons, drawn in the same set (24x24, round caps) ----
  'more-horizontal': '<circle cx="12" cy="12" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
  grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
};

/** Every icon by name: one drawing each. */
export const ICONS: Readonly<Record<string, string>> = { ...LINE_ICONS, ...SOLID_ICONS };

/** IPM's own icon names (camelCase, older set) mapped onto this set. */
export const ICON_ALIASES: Readonly<Record<string, string>> = {
  folderOpen: 'folder-open',
  checkCircle: 'check-circle',
  close: 'x',
  chevronLeft: 'chevron-left',
  chevronRight: 'chevron-right',
  chevronDown: 'chevron-down',
  arrowUp: 'arrow-up',
  arrowDown: 'arrow-down',
  settings: 'cog',
  comment: 'message',
  git: 'git-merge',
  epic: 'zap',
  more: 'more-vertical',
  moreVertical: 'more-vertical',
  filePdf: 'file-pdf',
  fileImage: 'file-image',
  fileArchive: 'file-archive',
  fileCode: 'file-code',
  fileExe: 'file-exe',
};

const warned = new Set<string>();

/** Maps aliases onto the set; unknown names fall back to "info" (with a warning in dev mode). */
export function resolveIconName(name: string): string {
  if (Object.hasOwn(ICONS, name)) return name;
  const alias = Object.hasOwn(ICON_ALIASES, name) ? ICON_ALIASES[name] : undefined;
  if (alias && Object.hasOwn(ICONS, alias)) return alias;
  if (isDevMode() && !warned.has(name)) {
    warned.add(name);
    console.warn(`[app-icon] Unknown icon "${name}"; falling back to "info".`);
  }
  return 'info';
}

const FILLED = 'fill="currentColor" stroke="none"';
const THICK = 'stroke-width="2.25"';
const THIN = 'stroke-width="1.85"';
/**
 * The body behind a white sign: the icon's own colour, held dark enough for white to read on it (a white icon in the sidebar
 * gets a mid-grey body). The attribute is the fallback where relative colours are not supported.
 */
const body = (lightness: string): string => `fill="currentColor" stroke="none" style="fill:oklch(from currentColor ${lightness} c h)"`;
const BODY = body('min(l, 0.62)');
const BODY_DARK = body('calc(min(l, 0.62) - 0.16)');
const MARK = 'stroke="#fff"';

/** The SVG markup of an icon, with the drawing classes of solid-icons.ts turned into attributes; `soft` is the opacity of the soft layer. */
export function iconMarkup(name: string, soft = 0.36): string {
  const layer = `opacity="${soft}"`;
  return ICONS[resolveIconName(name)]
    .replaceAll('class="b"', BODY)
    .replaceAll('class="k"', BODY_DARK)
    .replaceAll('class="mf"', 'fill="#fff" stroke="none"')
    .replaceAll('class="mt"', `${THIN} ${MARK}`)
    .replaceAll('class="m"', `${THICK} ${MARK}`)
    .replaceAll('class="l s"', `${THICK} ${layer}`)
    .replaceAll('class="l"', THICK)
    .replaceAll('class="t"', THIN)
    .replaceAll('class="s"', `${FILLED} ${layer}`)
    .replaceAll('class="f"', FILLED);
}
