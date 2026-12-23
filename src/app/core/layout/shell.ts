import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, signal, viewChild, viewChildren } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatToolbar } from '@angular/material/toolbar';
import { MatTooltip } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ThemeService } from '@core/preferences/theme.service';
import { NotificationSeenDirective } from '@core/notifications/notification-seen.directive';
import { NotificationStore } from '@core/notifications/notification.store';
import { Notification } from '@domain/activity/activity.models';
import { notificationKindLabel, notificationLink, notificationVisual } from '@features/notifications/notification-kind';
import { Icon } from '@shared/ui/icon/icon';
import { RelativeTimePipe } from '@shared/pipes/pipes';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { APP_LOCALE } from '@shared/util/format';
import { IS_MAC } from '@shared/util/platform';
import { TabItem, Tabs } from '@shared/ui/tabs/tabs';
import { CommandPalette, CommandPaletteData } from './command-palette';
import { ContextMenu } from './context-menu';
import { NAVIGATION } from './navigation';
import { OfflineBanner } from './offline-banner';
import { RouteCrumbs } from './route-crumbs';
import { Shortcuts } from './shortcuts';
import { BrandLogo } from '@shared/ui/brand-logo/brand-logo';

type NotifTab = 'all' | 'unread';

@Component({
  selector: 'app-shell',
  imports: [
    BrandLogo,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Icon,
    RelativeTimePipe,
    OfflineBanner,
    ContextMenu,
    Tabs,
    NotificationSeenDirective,
    MatToolbar,
    MatButtonModule,
    MatMenuModule,
    MatTooltip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
    '(document:keydown)': 'onGlobalKey($event)',
    '(document:visibilitychange)': 'refreshToday()',
  },
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly notifications = inject(NotificationStore);
  protected readonly crumbs = inject(RouteCrumbs);
  private readonly prefs = inject(PreferencesStore);
  private readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly dialog = inject(DialogService);
  private readonly shortcuts = inject(Shortcuts);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly sidebarOpen = signal(false);
  protected readonly visual = notificationVisual;
  protected readonly kindLabel = notificationKindLabel;
  protected readonly notifTab = signal<NotifTab>('all');
  private static readonly dateFmt = {
    full: new Intl.DateTimeFormat(APP_LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    weekday: new Intl.DateTimeFormat(APP_LOCALE, { weekday: 'long' }),
    month: new Intl.DateTimeFormat(APP_LOCALE, { month: 'long', year: 'numeric' }),
  };
  private readonly now = signal(new Date());
  /** Topbar date; refreshed at midnight and whenever the tab becomes visible again. */
  protected readonly today = computed(() => {
    const now = this.now();
    const { full, weekday, month } = Shell.dateFmt;
    return { full: full.format(now), day: now.getDate(), weekday: weekday.format(now), month: month.format(now) };
  });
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
  private readonly menuTriggers = viewChildren(MatMenuTrigger);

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

  private readonly activeLink = signal<HTMLElement | null>(null);
  /** Top of the current page's menu item: the one tab shape slides there. Null on pages outside the menu. */
  protected readonly tabTop = signal<number | null>(null);
  /** Set after the first placement, so the tab does not slide in from the top when the app opens. */
  protected readonly tabReady = signal(false);
  private readonly fontsLoaded = signal(false);

  protected onActiveLink(link: HTMLElement, active: boolean): void {
    if (active) this.activeLink.set(link);
    else if (this.activeLink() === link) this.activeLink.set(null);
  }

  constructor() {
    // Titles above an item can appear (permissions) or change height (fonts), so both re-measure.
    afterRenderEffect({
      read: () => {
        this.sections();
        this.fontsLoaded();
        const top = this.activeLink()?.offsetTop ?? null;
        const placed = this.tabTop() !== null;
        this.tabTop.set(top);
        this.tabReady.set(placed && top !== null);
      },
    });
    void document.fonts?.ready.then(() => this.fontsLoaded.set(true));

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
    void this.router.navigateByUrl(notificationLink(n));
  }

  protected closePanels(): void {
    this.sidebarOpen.set(false);
    for (const trigger of this.menuTriggers()) trigger.closeMenu();
  }

  /** Esc closes the drawer (open Material menus handle Esc themselves and return focus to their trigger). */
  protected onEscape(): void {
    // (A closing drawer restores its own focus, see the constructor.)
    this.sidebarOpen.set(false);
  }

  /** Switches light/dark at once. No view transition: taking its snapshots costs more time than the switch itself. */
  protected toggleTheme(): void {
    const theme = this.isDark() ? 'light' : 'dark';
    this.prefs.update({ theme });
    this.theme.apply(theme);
  }

  protected openShortcuts(): void {
    this.closePanels();
    this.shortcuts.openCheatSheet();
  }

  protected logout(): void {
    this.closePanels();
    this.auth.logout();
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

  /** Opens global search, optionally pre-filled (e.g. with text selected on the page). */
  protected openSearch(query = ''): void {
    if (this.paletteOpen) return;
    this.paletteOpen = true;
    this.closePanels();
    this.dialog
      .open<CommandPalette, CommandPaletteData, void>(CommandPalette, { width: DIALOG_WIDTH.md, placement: 'top', ariaLabel: 'بحث شامل', data: { query } })
      .afterClosed.subscribe(() => (this.paletteOpen = false));
  }
}
