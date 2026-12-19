import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatNumber } from '../../util/format';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-kpi-card',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="kpi card" [routerLink]="link()" [queryParams]="queryParams()" [class.disabled]="!link()" [class]="'kpi--' + tone()">
      <span class="top">
        <span class="label">{{ label() }}</span>
        <span class="ico"><app-icon [name]="icon()" [size]="18" /></span>
      </span>
      @if (loading()) {
        <span class="value value--loading" role="status" aria-busy="true"><span class="sr-only">جارٍ التحميل</span><span class="sk" aria-hidden="true"></span></span>
      } @else {
        <strong class="value" [attr.title]="shown()">{{ shown() }}</strong>
      }
      @if (hint()) {
        <span class="hint">{{ hint() }}</span>
      }
    </a>
  `,
  styles: `
    /* Itqan stat card (Poseidon): frosted tile, tone icon, 30px figure, segmented tone bar along the bottom. */
    :host { display: block; min-width: 0; }
    .kpi {
      --tone: var(--primary); --tone-soft: var(--primary-soft);
      position: relative; display: flex; flex-direction: column; height: 100%; min-width: 0; container-type: inline-size;
      padding: 20px 22px 34px; overflow: hidden; color: inherit; text-decoration: none;
      transition: transform var(--dur) var(--ease), box-shadow var(--dur);
    }
    .kpi::after {
      content: ''; position: absolute; inset: auto 22px 16px 22px; height: 8px; border-radius: 2px; opacity: 0.55;
      background: repeating-linear-gradient(90deg, var(--tone) 0 12px, transparent 12px 16px);
    }
    @media (hover: hover) { .kpi:not(.disabled):hover { transform: translateY(-2px); box-shadow: var(--shadow-md); text-decoration: none; } }
    .kpi:not(.disabled):active { transform: none; }
    .kpi.disabled { pointer-events: none; }
    .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .ico { display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; border-radius: 10px; color: var(--tone); background: var(--tone-soft); }
    .kpi--gold { --tone: var(--accent-strong); --tone-soft: var(--accent-soft); }
    .kpi--danger { --tone: var(--danger); --tone-soft: var(--danger-soft); }
    .kpi--info { --tone: var(--info); --tone-soft: var(--info-soft); }
    .label {
      flex: 1 1 auto; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2;
      overflow: hidden; overflow-wrap: anywhere; font-size: var(--fs-sm); line-height: 1.4; font-weight: 500; color: var(--text-muted);
    }
    .value {
      min-width: 0; margin-top: 6px; font-family: var(--font-num); font-variant-numeric: tabular-nums;
      font-size: clamp(16px, 11cqi, 30px); font-weight: 600; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text);
    }
    .value--loading { display: block; }
    .sk { display: block; width: 4ch; height: 1em; margin-block: 0.15em; border-radius: var(--r-sm); background: var(--surface-sunken); position: relative; overflow: hidden; }
    .sk::after { content: ''; position: absolute; inset: 0; transform: translateX(-100%); background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--surface) 70%, transparent), transparent); animation: kpi-shimmer 1.3s ease-in-out infinite; }
    @keyframes kpi-shimmer { to { transform: translateX(100%); } }
    @media (prefers-reduced-motion: reduce) { .sk::after { animation: none; } }
    .hint {
      margin-top: 2px; font-size: var(--fs-xs); color: var(--text-subtle);
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere;
    }
  `,
})
export class KpiCard {
  readonly label = input.required<string>();
  readonly value = input.required<number | string>();
  readonly icon = input('dashboard');
  readonly tone = input<'emerald' | 'gold' | 'danger' | 'info'>('emerald');
  readonly hint = input('');
  readonly loading = input(false);
  readonly link = input<string | null>(null);
  readonly queryParams = input<Record<string, string> | null>(null);
  /** Numbers are grouped (1,234); strings pass through untouched. */
  protected readonly shown = computed(() => {
    const v = this.value();
    return typeof v === 'number' ? formatNumber(v) : v;
  });
}
