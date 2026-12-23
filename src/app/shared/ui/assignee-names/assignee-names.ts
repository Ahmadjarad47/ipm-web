import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Assignee names as text: `<app-assignee-names [names]="['…','…']" />` */
@Component({
  selector: 'app-assignee-names',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.title]': 'names().join("، ") || null' },
  template: `
    @if (names().length) {
      {{ visible().join('، ') }}
      @if (extra() > 0) {
        <span class="more">+{{ extra() }}</span>
      }
    } @else {
      <span class="muted">غير مكلَّف</span>
    }
  `,
  styles: `
    :host { display: inline; font-size: var(--fs-sm); }
    .more { margin-inline-start: 4px; padding: 0 6px; border-radius: var(--r-pill); background: var(--c-neutral-bg); font-size: var(--fs-xs); font-weight: 700; }
  `,
})
export class AssigneeNames {
  readonly names = input.required<readonly string[]>();
  readonly max = input(3);
  protected readonly visible = computed(() => this.names().slice(0, this.max()));
  protected readonly extra = computed(() => this.names().length - this.max());
}
