import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * A 0–100 bar with its number. `null` means "no data" and is never drawn as 0%.
 *   <app-percent-bar [percent]="item.progressPercent" label="نسبة الإنجاز" />
 */
@Component({
  selector: 'app-percent-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (value() === null) {
      <span class="muted">{{ emptyText() }}</span>
    } @else {
      <div class="wrap">
        <div class="progress" role="progressbar" [attr.aria-label]="label()" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="value()">
          <span [style.width.%]="value()"></span>
        </div>
        <strong>{{ value() }}%</strong>
      </div>
    }
  `,
  styles: `
    :host { display: block; min-inline-size: 0; }
    .wrap { display: flex; align-items: center; gap: var(--s-2); }
    .progress { flex: 1; min-inline-size: 60px; }
    strong { font-size: var(--fs-sm); min-inline-size: 36px; }
  `,
})
export class PercentBar {
  readonly percent = input<number | null | undefined>(null);
  readonly label = input('نسبة الإنجاز');
  readonly emptyText = input('—');
  /** Clamped and rounded so a bad value never overflows the bar. */
  protected readonly value = computed(() => {
    const p = this.percent();
    return p === null || p === undefined || !Number.isFinite(p) ? null : Math.round(Math.min(100, Math.max(0, p)));
  });
}
