import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { ToastService } from '@core/notifications/toast.service';
import { TelegramLinkStore } from '@domain/telegram/telegram.api';
import { AppDatePipe } from '@shared/pipes/pipes';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';

const POLL_MS = 3000;
const POLL_MAX_MS = 120_000;

@Component({
  selector: 'app-telegram-link-card',
  imports: [AppDatePipe, ErrorState, Skeleton, MatButtonModule, MatCardModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined" role="region" aria-labelledby="tg-h">
      <mat-card-content>
      <h2 id="tg-h" class="section-title">إشعارات تلغرام</h2>
      @if (status(); as s) {
        @if (!s.enabled) {
          <p class="muted hint">إشعارات تلغرام غير مفعّلة حاليًا.</p>
        } @else if (s.linked) {
          <dl class="kv">
            <dt>البوت</dt><dd><span class="ltr" dir="ltr">@{{ s.botUsername }}</span></dd>
            <dt>حساب تلغرام</dt><dd><span class="ltr" dir="ltr">{{ s.telegramUsername ? '@' + s.telegramUsername : '—' }}</span></dd>
            <dt>تاريخ الربط</dt><dd>{{ s.linkedAt | appDate: true }}</dd>
          </dl>
          <button type="button" mat-flat-button class="mat-danger" [disabled]="busy()" [attr.aria-busy]="busy() ? 'true' : null" (click)="unlink()">إلغاء الربط</button>
        } @else {
          <p class="muted hint">اربط حسابك بتلغرام لتصلك رسالة فورية عند إسناد مهمة جديدة إليك.</p>
          <button type="button" mat-flat-button [disabled]="busy()" [attr.aria-busy]="busy() ? 'true' : null" (click)="link()">اربط تلغرام</button>
          @if (deepLink(); as href) {
            <p class="muted hint">
              اضغط Start في تلغرام لإكمال الربط.
              <a [href]="href" target="_blank" rel="noopener">افتح تلغرام يدويًا</a>
            </p>
          }
        }
      } @else if (store.loading()) {
        <app-skeleton variant="lines" [count]="3" />
      } @else {
        <app-error-state title="تعذّر قراءة حالة الربط" text="تحقّق من اتصالك ثم أعد المحاولة." (retry)="store.reload()" />
      }
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .hint { font-size: var(--fs-sm); margin-block: var(--s-2) var(--s-3); }
    .kv { margin: 0 0 var(--s-3); }
    .kv dd { overflow-wrap: anywhere; }
    button { min-block-size: 44px; }
    a { color: var(--c-primary); min-block-size: 44px; display: inline-flex; align-items: center; }
  `,
})
export class TelegramLinkCard {
  protected readonly store = inject(TelegramLinkStore);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly status = this.store.status;
  protected readonly busy = signal(false);
  protected readonly deepLink = signal<string | null>(null);

  private timer: ReturnType<typeof setInterval> | null = null;
  private waitingSince = 0;

  constructor() {
    // The user pressed Start in Telegram: the status flips to linked by itself.
    effect(() => {
      if (this.status()?.linked && this.timer !== null) {
        this.stopPolling();
        this.deepLink.set(null);
        this.toast.success('تم ربط تلغرام');
      }
    });

    const recheck = () => {
      if (document.visibilityState !== 'hidden') this.store.reload();
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    this.destroyRef.onDestroy(() => {
      this.stopPolling();
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
    });
  }

  protected link(): void {
    this.busy.set(true);
    this.store.createLink().subscribe({
      next: ({ deepLink }) => {
        this.busy.set(false);
        this.deepLink.set(deepLink);
        window.open(deepLink, '_blank', 'noopener');
        this.startPolling();
      },
      error: () => this.busy.set(false),
    });
  }

  protected unlink(): void {
    this.confirm
      .confirm({
        title: 'إلغاء ربط تلغرام',
        message: 'لن تصلك إشعارات تلغرام بعد الآن. يمكنك ربط حسابك من جديد في أي وقت.',
        confirmText: 'إلغاء الربط',
        danger: true,
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.busy.set(true);
        this.store.unlink().subscribe({
          next: () => {
            this.busy.set(false);
            this.toast.success('تم إلغاء ربط تلغرام');
            this.store.reload();
          },
          error: () => this.busy.set(false),
        });
      });
  }

  private startPolling(): void {
    this.stopPolling();
    this.waitingSince = Date.now();
    this.timer = setInterval(() => {
      if (Date.now() - this.waitingSince >= POLL_MAX_MS) this.stopPolling();
      else this.store.reload();
    }, POLL_MS);
  }

  private stopPolling(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
