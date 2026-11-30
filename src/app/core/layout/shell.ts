import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { NotificationSeenDirective } from '@core/notifications/notification-seen.directive';
import { NotificationStore } from '@core/notifications/notification.store';
import { Notification } from '@domain/activity/activity.models';
import { notificationVisual } from '@features/notifications/notification-kind';
import { Avatar } from '@shared/ui/avatar/avatar';
import { Icon } from '@shared/ui/icon/icon';
import { RelativeTimePipe } from '@shared/pipes/pipes';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { APP_LOCALE } from '@shared/util/format';
import { IS_MAC } from '@shared/util/platform';
import { TabItem, Tabs } from '@shared/ui/tabs/tabs';
import { CommandPalette } from './command-palette';
import { NAVIGATION } from './navigation';
import { OfflineBanner } from './offline-banner';
import { RouteCrumbs } from './route-crumbs';
import { Shortcuts } from './shortcuts';

type NotifTab = 'all' | 'unread';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Avatar, RelativeTimePipe, OfflineBanner, Tabs, NotificationSeenDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
    '(document:keydown)': 'onGlobalKey($event)',
    '(document:click)': 'onDocumentClick($event)',
    '(document:visibilitychange)': 'refreshToday()',
  },
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly notifications = inject(NotificationStore);
  protected readonly crumbs = inject(RouteCrumbs);
  private readonly prefs = inject(PreferencesStore);
  private readonly router = inject(Router);
  private readonly dialog = inject(DialogService);
  private readonly shortcuts = inject(Shortcuts);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly sidebarOpen = signal(false);
  protected readonly visual = notificationVisual;
  protected readonly notifOpen = signal(false);
  protected readonly userMenuOpen = signal(false);
  protected readonly notifTab = signal<NotifTab>('all');
  private static readonly dateFmt = new Intl.DateTimeFormat(APP_LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  private readonly now = signal(new Date());
  /** Topbar date; refreshed at midnight and whenever the tab becomes visible again. */
  protected readonly today = computed(() => Shell.dateFmt.format(this.now()));
  private readonly systemDark = signal(false);
  /** Viewport at or below the drawer breakpoint (matches the SCSS `max-width: 960px` rule). */
  protected readonly narrow = signal(false);
  protected readonly isDark = computed(() => {
    const theme = this.prefs.prefs().theme;
    return theme === 'dark' || (theme === 'auto' && this.systemDark());
  });
  /** Closed off-canvas drawer: kept out of the tab order and the accessibility tree. */
  protected readonly drawerHidden = computed(() => this.narrow() && !this.sidebarOpen());
  /** Open drawer: the page behind it is inert. */
  protected readonly drawerOpen = computed(() => this.narrow() && this.sidebarOpen());
  protected readonly isMac = IS_MAC;
  private paletteOpen = false;

  private readonly menuBtn = viewChild<ElementRef<HTMLElement>>('menuBtn');
  private readonly notifBtn = viewChild<ElementRef<HTMLElement>>('notifBtn');
  private readonly userBtn = viewChild<ElementRef<HTMLElement>>('userBtn');

  protected readonly notifTabs = computed<readonly TabItem<NotifTab>[]>(() => [
    { key: 'all', label: 'الكل' },
    { key: 'unread', label: 'غير المقروءة', count: this.notifications.unread() },
  ]);
  protected readonly visibleNotifications = computed(() =>
    this.notifTab() === 'unread' ? this.notifications.items().filter((n) => !n.read) : this.notifications.items(),
  );

  /** Sidebar shows only what the user may open — the routes still guard direct links. */
  protected readonly sections = computed(() => {
    this.auth.session(); // re-evaluate when the session changes
    return NAVIGATION.map((s) => ({
      ...s,
      items: s.items.filter((i) => !i.permissions.length || i.permissions.some((p) => this.auth.canSomewhere(p))),
    })).filter((s) => s.items.length);
  });

  constructor() {
    this.watchMedia('(prefers-color-scheme: dark)', this.systemDark);
    this.watchMedia('(max-width: 960px)', this.narrow);
    this.scheduleMidnightRefresh();

    // Opening the drawer moves focus to its first link (the page behind is inert meanwhile). However it
    // closes (Esc, scrim, nav link, resize), focus goes back to the opener unless navigation already
    // moved it somewhere on the page.
    let wasOpen = false;
    afterRenderEffect(() => {
      const open = this.drawerOpen();
      if (open) {
        this.el.nativeElement.querySelector<HTMLElement>('.sidebar .nav-link')?.focus();
      } else if (wasOpen) {
        const active = document.activeElement;
        const sidebar = this.el.nativeElement.querySelector('.sidebar');
        if (!active || active === document.body || sidebar?.contains(active)) this.menuBtn()?.nativeElement.focus();
      }
      wasOpen = open;
    });

    // Growing past the drawer breakpoint leaves no open drawer behind.
    effect(() => {
      if (!this.narrow() && this.sidebarOpen()) this.sidebarOpen.set(false);
    });

    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.closePanels());
  }

  protected refreshToday(): void {
    this.now.set(new Date());
  }

  /** Mirrors a media query into a signal and keeps it live. */
  private watchMedia(query: string, target: { set(value: boolean): void }): void {
    if (typeof matchMedia !== 'function') return;
    const mql = matchMedia(query);
    target.set(mql.matches);
    const listener = (e: MediaQueryListEvent): void => target.set(e.matches);
    mql.addEventListener('change', listener);
    inject(DestroyRef).onDestroy(() => mql.removeEventListener('change', listener));
  }

  /** Re-renders the date just after local midnight, then every midnight after that. */
  private scheduleMidnightRefresh(): void {
    let timer: ReturnType<typeof setTimeout>;
    const arm = (): void => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      timer = setTimeout(() => {
        this.refreshToday();
        arm();
      }, Math.max(1000, next.getTime() - now.getTime()));
    };
    arm();
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }

  protected openNotification(n: Notification): void {
    this.notifications.markRead(n);
    this.notifOpen.set(false);
    void this.router.navigateByUrl(n.link);
  }

  protected toggleNotif(): void {
    this.userMenuOpen.set(false);
    this.notifOpen.update((v) => !v);
  }

  protected toggleUserMenu(): void {
    this.notifOpen.set(false);
    const open = !this.userMenuOpen();
    this.userMenuOpen.set(open);
    if (open) queueMicrotask(() => this.menuItems()[0]?.focus());
  }

  protected closePanels(): void {
    this.sidebarOpen.set(false);
    this.notifOpen.set(false);
    this.userMenuOpen.set(false);
  }

  /** Esc closes the open popup and returns focus to the control that opened it. */
  protected onEscape(): void {
    // (A closing drawer restores its own focus, see the constructor.)
    const restore = this.notifOpen() ? this.notifBtn() : this.userMenuOpen() ? this.userBtn() : null;
    this.closePanels();
    restore?.nativeElement.focus();
  }

  protected onDocumentClick(event: Event): void {
    const target = event.target as Node;
    if (this.notifOpen() && !this.el.nativeElement.querySelector('.notif')?.contains(target)) this.notifOpen.set(false);
    if (this.userMenuOpen() && !this.el.nativeElement.querySelector('.user-menu')?.contains(target)) this.userMenuOpen.set(false);
  }

  protected onMenuKey(event: KeyboardEvent): void {
    const items = this.menuItems();
    const i = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next >= 0) {
      event.preventDefault();
      items[next]?.focus();
    }
  }

  protected toggleTheme(): void {
    this.prefs.update({ theme: this.isDark() ? 'light' : 'dark' });
  }

  protected openShortcuts(): void {
    this.closePanels();
    this.shortcuts.openCheatSheet();
  }

  protected logout(): void {
    this.closePanels();
    this.auth.logout();
  }

  private menuItems(): HTMLElement[] {
    return Array.from(this.el.nativeElement.querySelectorAll<HTMLElement>('.user-menu [role="menuitem"]'));
  }

  /** Ctrl/⌘+K or "/" (outside inputs) opens global search; other single keys go to `Shortcuts`. */
  protected onGlobalKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const typing = !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    const combo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (combo || (event.key === '/' && !typing)) {
      event.preventDefault();
      this.openSearch();
      return;
    }
    this.shortcuts.handle(event);
  }

  protected openSearch(): void {
    if (this.paletteOpen) return;
    this.paletteOpen = true;
    this.closePanels();
    this.dialog
      .open<CommandPalette, void, void>(CommandPalette, { width: DIALOG_WIDTH.md, placement: 'top', ariaLabel: 'بحث شامل' })
      .afterClosed.subscribe(() => (this.paletteOpen = false));
  }
}
