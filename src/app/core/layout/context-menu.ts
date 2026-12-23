import { afterRenderEffect, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { Icon } from '@shared/ui/icon/icon';
import { IS_MAC } from '@shared/util/platform';
import { Shortcuts } from './shortcuts';

interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  /** Keyboard hint shown at the end of the row. */
  readonly hint?: string;
  readonly run: () => void;
}

interface MenuGroup {
  readonly title?: string;
  readonly items: readonly MenuItem[];
}

interface NavButton {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly disabled: boolean;
  readonly run: () => void;
}

interface OpenMenu {
  readonly x: number;
  readonly y: number;
  readonly nav: readonly NavButton[];
  readonly groups: readonly MenuGroup[];
}

/** Chromium's Navigation API (not in every browser, so it is optional). */
interface NavigationLike {
  readonly canGoBack?: boolean;
  readonly canGoForward?: boolean;
}

const EDGE = 8;
const SNIPPET = 24;

function snippet(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > SNIPPET ? `${t.slice(0, SNIPPET)}…` : t;
}

/** Text controls keep the browser's own menu (paste, spelling suggestions). */
function isEditable(el: Element | null): boolean {
  const h = el as HTMLElement | null;
  if (!h) return false;
  if (h.isContentEditable) return true;
  if (h.tagName === 'TEXTAREA' || h.tagName === 'SELECT') return true;
  if (h.tagName === 'INPUT') {
    const type = (h as HTMLInputElement).type;
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes(type);
  }
  return false;
}

/**
 * App-wide right-click menu: back/forward/reload, copy the selection, a link, a table cell or row,
 * the page link, global search, new work item, print, theme, full screen and the shortcut sheet.
 * Text fields keep the browser menu, and Shift + right-click always opens the browser menu.
 * Mount once, in the shell.
 */
@Component({
  selector: 'app-context-menu',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:contextmenu)': 'onContextMenu($event)',
    '(document:pointerdown)': 'onOutside($event)',
    '(window:resize)': 'close()',
    '(window:blur)': 'close()',
  },
  template: `
    @if (menu(); as m) {
      <div #panel class="ctx" role="menu" aria-label="قائمة الإجراءات" tabindex="-1" (keydown)="onKey($event)" (contextmenu)="$event.preventDefault()">
        <div class="nav" role="group" aria-label="التنقل">
          @for (b of m.nav; track b.id) {
            <button type="button" class="nav-btn" role="menuitem" [attr.data-ctx-item]="true" [disabled]="b.disabled"
              [attr.aria-label]="b.label" [title]="b.label" (click)="run(b.run)">
              <app-icon [name]="b.icon" />
            </button>
          }
        </div>

        @for (g of m.groups; track $index) {
          <div class="group" role="group" [attr.aria-label]="g.title ?? null">
            @if (g.title) {
              <p class="title" aria-hidden="true">{{ g.title }}</p>
            }
            @for (item of g.items; track item.id) {
              <button type="button" class="item" role="menuitem" [attr.data-ctx-item]="true" (click)="run(item.run)">
                <span class="ico"><app-icon [name]="item.icon" /></span>
                <span class="label">{{ item.label }}</span>
                @if (item.hint) {
                  <kbd class="ltr">{{ item.hint }}</kbd>
                }
              </button>
            }
          </div>
        }

        <p class="foot"><kbd class="ltr">Shift</kbd> + زر الفأرة الأيمن لقائمة المتصفح</p>
      </div>
    }
  `,
  styles: `
    .ctx {
      position: fixed;
      top: 0;
      left: 0;
      z-index: 1100;
      min-inline-size: 248px;
      max-inline-size: 320px;
      padding: 6px;
      background: var(--c-surface);
      color: var(--c-text);
      border: 1px solid var(--c-border);
      border-radius: var(--menu-radius);
      box-shadow: var(--shadow-lg), 0 0 0 1px rgb(0 0 0 / 2%);
      font-family: var(--font);
      font-size: var(--fs-md);
      outline: none;
      visibility: hidden;
      transform-origin: var(--ctx-origin, top right);
    }
    .ctx.ready {
      visibility: visible;
      animation: ctx-in 140ms var(--ease);
    }
    @keyframes ctx-in {
      from { opacity: 0; transform: scale(0.96); }
      to { opacity: 1; transform: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .ctx.ready { animation: none; }
    }

    .nav {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      gap: 4px;
      padding: 2px 2px 8px;
      margin-block-end: 4px;
      border-block-end: 1px solid var(--c-border);
    }
    .nav-btn {
      display: grid;
      place-items: center;
      block-size: 34px;
      border: 0;
      border-radius: var(--menu-item-radius);
      background: var(--c-surface-2);
      color: var(--c-text-2);
      cursor: pointer;
      transition: background-color 120ms, color 120ms;
    }
    .nav-btn:hover:not(:disabled),
    .nav-btn:focus-visible {
      background: var(--c-emerald-50);
      color: var(--c-primary-fg);
      outline: none;
    }
    .nav-btn:disabled { opacity: 0.4; cursor: default; }

    .group + .group {
      margin-block-start: 4px;
      padding-block-start: 4px;
      border-block-start: 1px solid var(--c-border);
    }
    .title {
      margin: 0;
      padding: 6px 10px 2px;
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--c-gold-600);
    }

    .item {
      position: relative;
      display: flex;
      align-items: center;
      gap: 10px;
      inline-size: 100%;
      min-block-size: 36px;
      padding: 0 10px;
      border: 0;
      border-radius: var(--menu-item-radius);
      background: none;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .item:hover,
    .item:focus-visible {
      background: var(--c-emerald-50);
      color: var(--c-primary-fg);
      outline: none;
    }
    .item:hover::before,
    .item:focus-visible::before {
      content: '';
      position: absolute;
      inset-inline-start: 0;
      inset-block: 8px;
      inline-size: 3px;
      border-radius: var(--r-pill);
      background: var(--c-gold-500);
    }
    .ico {
      display: grid;
      place-items: center;
      inline-size: 24px;
      block-size: 24px;
      border-radius: var(--r-tile);
      background: var(--c-surface-2);
      color: var(--c-muted);
      flex: none;
    }
    .item:hover .ico,
    .item:focus-visible .ico {
      background: var(--c-surface);
      color: var(--c-primary-fg);
    }
    .label { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    kbd {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--c-muted);
      background: var(--c-surface-2);
      border: 1px solid var(--c-border);
      border-radius: var(--r-xs);
      padding: 1px 6px;
      white-space: nowrap;
    }

    .foot {
      margin: 4px 0 0;
      padding: 8px 10px 4px;
      border-block-start: 1px solid var(--c-border);
      font-size: 11px;
      color: var(--c-muted);
    }
    .foot kbd { padding: 0 4px; font-size: 10px; }
  `,
})
export class ContextMenu {
  /** Current theme, owned by the shell. */
  readonly dark = input(false);
  /** Opens global search, optionally pre-filled. */
  readonly search = output<string>();
  readonly toggleTheme = output<void>();

  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly shortcuts = inject(Shortcuts);

  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  protected readonly menu = signal<OpenMenu | null>(null);
  private readonly mod = IS_MAC ? '⌘' : 'Ctrl';
  private returnFocus: HTMLElement | null = null;

  constructor() {
    // Position after render, once the panel's size is known: open toward the start side (left in RTL),
    // flip when there is no room, and keep it inside the viewport.
    afterRenderEffect(() => {
      const m = this.menu();
      const el = this.panel()?.nativeElement;
      if (!m || !el) return;
      const { width, height } = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rtl = getComputedStyle(el).direction === 'rtl';

      let left = rtl ? m.x - width : m.x;
      if (left < EDGE) left = rtl ? m.x : EDGE;
      if (left + width > vw - EDGE) left = Math.max(EDGE, rtl ? m.x - width : vw - EDGE - width);
      let top = m.y;
      const flipY = top + height > vh - EDGE;
      if (flipY) top = Math.max(EDGE, m.y - height);

      const originX = left < m.x ? 'right' : 'left';
      el.style.setProperty('--ctx-origin', `${flipY ? 'bottom' : 'top'} ${originX}`);
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.classList.add('ready');
      el.focus({ preventScroll: true });
    });

    this.router.events
      .pipe(filter((e) => e instanceof NavigationStart), takeUntilDestroyed())
      .subscribe(() => this.close());

    // Scrolling anywhere (the page or any inner scroller) closes the menu; scroll does not bubble, so capture it.
    const onScroll = (): void => this.close();
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    inject(DestroyRef).onDestroy(() => document.removeEventListener('scroll', onScroll, { capture: true }));
  }

  protected onContextMenu(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (event.shiftKey || isEditable(target)) {
      this.close();
      return;
    }
    // A right-click inside the open menu is swallowed by the menu itself.
    if (this.panel()?.nativeElement.contains(target)) return;

    event.preventDefault();
    const active = document.activeElement;
    this.returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    this.menu.set(null); // re-open at the new spot with a fresh entrance
    queueMicrotask(() => this.menu.set({ x: event.clientX, y: event.clientY, nav: this.navButtons(), groups: this.groups(target) }));
  }

  protected onOutside(event: PointerEvent): void {
    if (!this.menu()) return;
    if (this.panel()?.nativeElement.contains(event.target as Node)) return;
    this.close();
  }

  close(restoreFocus = false): void {
    if (!this.menu()) return;
    this.menu.set(null);
    if (restoreFocus) this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = null;
  }

  protected run(action: () => void): void {
    this.close(true);
    action();
  }

  /** ↑/↓ (and Home/End) move between items, Esc and Tab close. Enter/Space are the buttons' own clicks. */
  protected onKey(event: KeyboardEvent): void {
    const el = this.panel()?.nativeElement;
    if (!el) return;
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
      return;
    }
    const items = [...el.querySelectorAll<HTMLButtonElement>('[data-ctx-item]:not(:disabled)')];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % items.length;
    else if (event.key === 'ArrowUp') next = i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    // In the navigation row, ←/→ move between its buttons (reversed in RTL).
    else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && i >= 0 && items[i].classList.contains('nav-btn')) {
      const rtl = getComputedStyle(el).direction === 'rtl';
      const forward = (event.key === 'ArrowLeft') === rtl;
      const row = items.filter((b) => b.classList.contains('nav-btn'));
      const j = row.indexOf(items[i]);
      next = items.indexOf(row[(j + (forward ? 1 : -1) + row.length) % row.length]);
    }
    if (next !== null) {
      event.preventDefault();
      items[next].focus();
    }
  }

  private navButtons(): NavButton[] {
    const nav = (window as unknown as { navigation?: NavigationLike }).navigation;
    return [
      { id: 'back', label: 'رجوع', icon: 'chevronRight', disabled: nav?.canGoBack === false, run: () => history.back() },
      { id: 'forward', label: 'تقدّم', icon: 'chevronLeft', disabled: nav?.canGoForward === false, run: () => history.forward() },
      { id: 'reload', label: 'إعادة تحميل الصفحة', icon: 'refresh', disabled: false, run: () => location.reload() },
      { id: 'top', label: 'إلى أعلى الصفحة', icon: 'arrowUp', disabled: false, run: () => this.scrollTop() },
    ];
  }

  private groups(target: Element | null): MenuGroup[] {
    const groups: MenuGroup[] = [];
    const selection = window.getSelection()?.toString().trim() ?? '';

    if (selection) {
      groups.push({
        title: 'النص المحدد',
        items: [
          { id: 'copy-sel', label: 'نسخ', icon: 'copy', hint: `${this.mod}+C`, run: () => this.copy(selection, 'تم نسخ النص') },
          { id: 'search-sel', label: `ابحث عن «${snippet(selection)}»`, icon: 'search', run: () => this.search.emit(selection) },
        ],
      });
    }

    const link = target?.closest<HTMLAnchorElement>('a[href]');
    if (link && link.href && !link.href.startsWith('javascript:')) {
      groups.push({
        title: 'الرابط',
        items: [
          { id: 'link-tab', label: 'فتح في تبويب جديد', icon: 'external', run: () => window.open(link.href, '_blank', 'noopener') },
          { id: 'link-copy', label: 'نسخ الرابط', icon: 'link', run: () => this.copy(link.href, 'تم نسخ الرابط') },
        ],
      });
    }

    const cell = target?.closest<HTMLElement>('td, th, [role="cell"], [role="gridcell"]');
    const row = cell?.closest<HTMLElement>('tr, [role="row"]');
    if (cell && !selection) {
      const items: MenuItem[] = [];
      const cellText = cell.innerText.replace(/\s+/g, ' ').trim();
      if (cellText) items.push({ id: 'cell', label: `نسخ «${snippet(cellText)}»`, icon: 'copy', run: () => this.copy(cellText, 'تم نسخ القيمة') });
      if (row) {
        const cells = [...row.querySelectorAll<HTMLElement>('td, th, [role="cell"], [role="gridcell"], [role="columnheader"]')];
        const rowText = cells.map((c) => c.innerText.replace(/\s+/g, ' ').trim()).join('\t');
        if (rowText.trim()) items.push({ id: 'row', label: 'نسخ الصف (يُلصق في Excel)', icon: 'list', run: () => this.copy(rowText, 'تم نسخ الصف') });
      }
      if (items.length) groups.push({ title: 'الجدول', items });
    }

    const page: MenuItem[] = [
      { id: 'search', label: 'بحث شامل', icon: 'search', hint: `${this.mod}+K`, run: () => this.search.emit('') },
      { id: 'page-link', label: 'نسخ رابط الصفحة', icon: 'link', run: () => this.copy(location.href, 'تم نسخ رابط الصفحة') },
    ];
    if (this.auth.can('tasks.create') || this.auth.canSomewhere('tasks.create')) {
      page.push({ id: 'new-item', label: 'عمل جديد', icon: 'plus', hint: 'C', run: () => void this.router.navigate(['/work-items'], { queryParams: { create: 'true' } }) });
    }
    page.push({ id: 'print', label: 'طباعة الصفحة', icon: 'printer', hint: `${this.mod}+P`, run: () => setTimeout(() => window.print()) });
    groups.push({ title: 'الصفحة', items: page });

    const fullscreen = !!document.fullscreenElement;
    groups.push({
      title: 'العرض',
      items: [
        { id: 'theme', label: this.dark() ? 'الوضع الفاتح' : 'الوضع الداكن', icon: this.dark() ? 'sun' : 'moon', run: () => this.toggleTheme.emit() },
        { id: 'fullscreen', label: fullscreen ? 'الخروج من ملء الشاشة' : 'ملء الشاشة', icon: fullscreen ? 'minimize' : 'maximize', hint: 'F11', run: () => this.toggleFullscreen() },
        { id: 'shortcuts', label: 'اختصارات لوحة المفاتيح', icon: 'keyboard', hint: '?', run: () => this.shortcuts.openCheatSheet() },
      ],
    });
    return groups;
  }

  private scrollTop(): void {
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = smooth ? 'smooth' : 'auto';
    window.scrollTo({ top: 0, behavior });
    document.getElementById('main')?.scrollTo({ top: 0, behavior });
  }

  private toggleFullscreen(): void {
    const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    done.catch(() => this.toast.error('تعذّر تبديل وضع ملء الشاشة'));
  }

  private copy(text: string, message: string): void {
    const fallback = (): void => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) this.toast.success(message);
      else this.toast.error('تعذّر النسخ');
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => this.toast.success(message), fallback);
    } else {
      fallback();
    }
  }
}
