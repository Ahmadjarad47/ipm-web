import { ChangeDetectionStrategy, Component, computed, model, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { PERMISSION_LABELS } from '@core/auth/permission-labels';
import { PERMISSION_GROUP_LABELS, PERMISSION_GROUPS, PermissionGroup, PermissionKey } from '@core/auth/permissions';

export type PermissionState = 'none' | 'grant' | 'deny';
export type PermissionStates = Readonly<Partial<Record<PermissionKey, PermissionState>>>;

const STATE_OPTIONS: readonly { readonly value: PermissionState; readonly label: string }[] = [
  { value: 'none', label: 'غير ممنوح' },
  { value: 'grant', label: 'ممنوح' },
  { value: 'deny', label: 'ممنوع صراحة' },
];

/** Three-state permission grid grouped by `PERMISSION_GROUPS`; an explicit deny wins over any grant (§2.2). */
@Component({
  selector: 'app-permission-matrix',
  imports: [MatButton, MatButtonToggleModule, MatFormFieldModule, MatInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="find">
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>ابحث في الصلاحيات بالاسم أو الوصف…</mat-label>
        <input matInput type="search" aria-label="بحث في الصلاحيات" [value]="query()" (input)="query.set($any($event.target).value)" />
      </mat-form-field>
    </div>
    @for (g of visibleGroups(); track g.key) {
      <fieldset class="grp">
        <legend>
          <span>{{ g.label }}</span>
          <span class="count muted">{{ grantedIn(g.keys) }} / {{ g.keys.length }}</span>
        </legend>
        <div class="bulk">
          <button type="button" mat-button (click)="setGroup(g.keys, 'grant')">منح الكل</button>
          <button type="button" mat-button (click)="setGroup(g.keys, 'none')">إلغاء الكل</button>
        </div>
        @for (k of g.keys; track k) {
          <div class="perm">
            <span class="what"><span class="desc">{{ labels[k] }}</span><span class="ltr key muted">{{ k }}</span></span>
            <mat-button-toggle-group class="seg" hideSingleSelectionIndicator [attr.aria-label]="labels[k]" [value]="state(k)" (change)="set(k, $event.value)">
              @for (o of options; track o.value) {
                <mat-button-toggle [value]="o.value" [class.deny]="o.value === 'deny'" [class.grant]="o.value === 'grant'">{{ o.label }}</mat-button-toggle>
              }
            </mat-button-toggle-group>
          </div>
        }
      </fieldset>
    } @empty {
      <p class="muted none">لا توجد صلاحيات مطابقة للبحث.</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--s-4); }
    .grp { position: relative; margin: 0; padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); }
    legend { display: flex; gap: var(--s-2); padding-inline: var(--s-2); font-weight: 700; color: var(--c-emerald-800); }
    .bulk { display: flex; flex-wrap: wrap; gap: var(--s-1); justify-content: flex-end; margin-block-end: var(--s-1); }
    .perm { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); flex-wrap: nowrap; padding: 6px 0; border-top: 1px solid var(--c-border); }
    .find { position: sticky; inset-block-start: 0; z-index: 2; padding-block-end: var(--s-2); background: var(--c-surface); }
    .find mat-form-field { width: 100%; }
    .what { display: flex; flex-direction: column; flex: 1 1 0; min-inline-size: 0; overflow-wrap: anywhere; }
    .desc { font-weight: 600; }
    .key { font-size: var(--fs-xs); }
    .none { text-align: center; padding: var(--s-4); }
    .seg { flex: none; --mat-button-toggle-label-text-size: var(--fs-xs); }
    @media (max-width: 640px) {
      .perm { flex-wrap: wrap; }
      .what { flex-basis: auto; }
    }
    .seg .grant { --mat-button-toggle-selected-state-background-color: var(--c-success-bg); --mat-button-toggle-selected-state-text-color: var(--c-success); }
    .seg .deny { --mat-button-toggle-selected-state-background-color: var(--c-danger-bg); --mat-button-toggle-selected-state-text-color: var(--c-danger); }
  `,
})
export class PermissionMatrix {
  readonly states = model.required<PermissionStates>();

  protected readonly options = STATE_OPTIONS;
  protected readonly labels = PERMISSION_LABELS;
  protected readonly query = signal('');
  protected readonly groups = (Object.keys(PERMISSION_GROUPS) as PermissionGroup[]).map((key) => ({
    key,
    label: PERMISSION_GROUP_LABELS[key],
    keys: PERMISSION_GROUPS[key] as readonly PermissionKey[],
  }));

  /** Groups narrowed by the search box (matches the Arabic description, the key or the group name). */
  protected readonly visibleGroups = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.groups;
    return this.groups
      .map((g) => ({ ...g, keys: g.keys.filter((k) => k.toLowerCase().includes(q) || PERMISSION_LABELS[k].includes(q) || g.label.includes(q)) }))
      .filter((g) => g.keys.length > 0);
  });

  protected state(key: PermissionKey): PermissionState {
    return this.states()[key] ?? 'none';
  }

  protected grantedIn(keys: readonly PermissionKey[]): number {
    return keys.filter((k) => this.state(k) === 'grant').length;
  }

  protected set(key: PermissionKey, value: PermissionState): void {
    this.states.update((s) => ({ ...s, [key]: value }));
  }

  protected setGroup(keys: readonly PermissionKey[], value: PermissionState): void {
    this.states.update((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, value])) }));
  }
}
