import { ChangeDetectionStrategy, Component, effect, inject, untracked } from '@angular/core';
import { MatSnackBar, MatSnackBarRef } from '@angular/material/snack-bar';
import { Toast, ToastService } from '@core/notifications/toast.service';
import { ToastSnack, ToastSnackData } from './toast-snack';

/**
 * Headless bridge between `ToastService` (state and timers) and Material's `MatSnackBar` (rendering).
 * Material shows one snack bar at a time, so the newest toast is displayed; when it goes, the next newest
 * still queued comes back. Mount it once, at the app root.
 */
@Component({
  selector: 'app-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { hidden: '' },
  template: '',
})
export class ToastHost {
  private readonly toast = inject(ToastService);
  private readonly snackBar = inject(MatSnackBar);
  private ref: MatSnackBarRef<ToastSnack> | null = null;
  private shown: number | null = null;

  constructor() {
    effect(() => {
      const list = this.toast.toasts();
      const newest = list[list.length - 1] ?? null;
      untracked(() => this.show(newest));
    });
  }

  private show(t: Toast | null): void {
    if (!t) {
      this.ref?.dismiss();
      this.ref = null;
      this.shown = null;
      return;
    }
    if (t.id === this.shown) return;
    this.shown = t.id;
    this.ref = this.snackBar.openFromComponent<ToastSnack, ToastSnackData>(ToastSnack, {
      data: { id: t.id },
      duration: 0, // ToastService owns the timers (pause on hover / focus)
      horizontalPosition: 'center',
      verticalPosition: 'bottom',
      politeness: t.kind === 'error' ? 'assertive' : 'polite',
      panelClass: ['app-toast', `app-toast--${t.kind}`],
    });
  }
}
