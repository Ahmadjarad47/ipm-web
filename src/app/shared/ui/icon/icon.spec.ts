import { TestBed } from '@angular/core/testing';
import { NAVIGATION } from '@core/layout/navigation';
import { FLIPPED_IN_RTL, Icon, ICON_PX, IconSize } from './icon';
import { ICONS, ICON_ALIASES, iconMarkup, resolveIconName } from './icons';
import { SOLID_ICONS } from './solid-icons';

describe('app-icon', () => {
  function render(inputs: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(Icon);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('resolves every alias to a drawn icon', () => {
    for (const [alias, target] of Object.entries(ICON_ALIASES)) {
      expect(ICONS[target], alias).toBeTruthy();
      expect(ICONS[resolveIconName(alias)], alias).toBeTruthy();
    }
  });

  it('mirrors only icons that exist', () => {
    for (const name of FLIPPED_IN_RTL) expect(name in ICONS, name).toBe(true);
  });

  it('falls back to info for an unknown name', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(resolveIconName('no-such-icon')).toBe('info');
    expect(resolveIconName('constructor')).toBe('info');
  });

  it('knows every sidebar icon and gives each page its own', () => {
    const names = NAVIGATION.flatMap((section) => section.items.map((item) => item.icon));
    for (const name of names) expect(name in ICONS || name in ICON_ALIASES, name).toBe(true);
    expect(new Set(names.map(resolveIconName)).size).toBe(names.length);
  });

  it('takes its box from the size token, md by default', () => {
    expect(render({ name: 'plus' }).style.width).toBe('var(--icon-md)');
    for (const size of Object.keys(ICON_PX) as IconSize[]) {
      expect(render({ name: 'plus', size }).style.height).toBe(`var(--icon-${size})`);
    }
  });

  it('draws things solid and signs as lines; the star fills only on request', () => {
    expect(render({ name: 'folder' }).innerHTML).toContain('opacity="0.48"');
    expect(render({ name: 'folder', size: 'tile' }).innerHTML).toContain('opacity="0.36"');
    expect(iconMarkup('chevronDown')).not.toContain('fill');
    expect(render({ name: 'star' }).querySelector('svg')!.getAttribute('fill')).toBe('none');
    expect(render({ name: 'star', filled: true }).querySelector('svg')!.getAttribute('fill')).toBe('currentColor');
  });

  it('draws the sign on a solid body in white', () => {
    const [body, check] = render({ name: 'approval' }).querySelectorAll('rect, path');
    expect(body.getAttribute('fill')).toBe('currentColor');
    expect(body.hasAttribute('opacity')).toBe(false);
    expect(check.getAttribute('stroke')).toBe('#fff');
  });

  it('turns every drawing class into attributes', () => {
    for (const name of Object.keys(ICONS)) expect(iconMarkup(name), name).not.toContain('class=');
  });

  it('has a solid drawing for every page', () => {
    const pages = NAVIGATION.flatMap((section) => section.items.map((item) => resolveIconName(item.icon)));
    for (const name of pages) expect(name in SOLID_ICONS, name).toBe(true);
  });
});
