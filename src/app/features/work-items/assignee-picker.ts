import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  model,
  signal,
} from '@angular/core';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { AuthService } from '@core/auth/auth.service';
import { DepartmentLookup } from '@domain/departments/department.api';
import { UserLookup } from '@domain/users/user.api';
import { DepartmentLookupError } from './department-lookup-error';
import { NO_PROJECT_MEMBERS } from './work-item-utils';

let nextId = 0;

/**
 * Picks assignees among `userIds` (project members), one department at a time. The department only narrows what is
 * offered: it never changes the picks, and those from other departments stay listed below.
 */
@Component({
  selector: 'app-assignee-picker',
  imports: [NgTemplateOutlet, DepartmentLookupError, MatCheckbox, MatFormFieldModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (departments.error()) {
      <app-department-lookup-error consequence="يظهر كل أعضاء المشروع." />
    } @else if (pending()) {
      <span class="muted" role="status">جارٍ تحميل الأقسام…</span>
    } @else if (options().length) {
      <mat-form-field class="filter">
        <mat-label>القسم</mat-label>
        <mat-select [id]="uid" [disabled]="disabled()" [value]="department()" (selectionChange)="chosen.set($event.value)">
          @if (!preferred() || !department()) {
            <mat-option value="">كل الأقسام</mat-option>
          }
          @for (d of options(); track d.id) {
            <mat-option [value]="d.id">{{ d.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    }
    <div
      class="list"
      role="group"
      [attr.aria-label]="label()"
      [attr.aria-describedby]="describedBy()"
    >
      @for (id of shown(); track id) {
        <ng-container *ngTemplateOutlet="member; context: { $implicit: id }" />
      } @empty {
        <span class="muted">{{
          department() && userIds().length ? 'لا يوجد أعضاء من هذا القسم في المشروع.' : emptyText()
        }}</span>
      }
    </div>
    @if (others().length) {
      <div
        class="others"
        role="group"
        [attr.aria-labelledby]="uid + '-others'"
        [attr.aria-describedby]="describedBy()"
      >
        <span class="others-title" [id]="uid + '-others'">مكلّفون من أقسام أخرى</span>
        <div class="list">
          @for (id of others(); track id) {
            <ng-container *ngTemplateOutlet="member; context: { $implicit: id }" />
          }
        </div>
      </div>
    }

    <ng-template #member let-id>
      <mat-checkbox [value]="id" [checked]="value().includes(id)" [disabled]="disabled()" (change)="toggle(id)">
        {{ users.nameOf(id) }}
        @if (departmentNameOf(id); as name) {
          <span class="muted department">{{ name }}</span>
        }
      </mat-checkbox>
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s-2);
      max-inline-size: 100%;
    }
    .filter {
      inline-size: 100%;
      max-inline-size: 320px;
    }
    .list {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2) var(--s-4);
    }
    .department {
      margin-inline-start: var(--s-1);
      font-size: var(--fs-xs);
    }
    .others {
      display: flex;
      flex-direction: column;
      gap: var(--s-2);
      padding-block-start: var(--s-2);
      border-block-start: 1px dashed var(--c-border);
    }
    .others-title {
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--c-text-2);
    }
  `,
})
export class AssigneePicker {
  protected readonly users = inject(UserLookup);
  protected readonly departments = inject(DepartmentLookup);
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly userIds = input.required<readonly string[]>();
  readonly value = model<readonly string[]>([]);
  /** The assignees as saved: the first one's department is shown first, and they stay listed when unchecked. */
  readonly current = input<readonly string[]>([]);
  readonly disabled = input(false);
  readonly label = input('المكلّفون');
  /** The id of an error message about the picks. */
  readonly describedBy = input<string | null>(null);
  /** Shown when `userIds` is empty; the host knows whether that really means «no members». */
  readonly emptyText = input(NO_PROJECT_MEMBERS);
  /** Take the focus when the picker appears in place of the control that opened it. */
  readonly focusOnOpen = input(false);

  protected readonly uid = `assignee-department-${++nextId}`;
  /** The department the user chose; `null` until they choose (or tick someone, which keeps the list still). */
  protected readonly chosen = signal<string | null>(null);

  protected readonly pending = computed(
    () => this.departments.loading() && !this.departments.items().length,
  );
  /** Only an active department accepts new assignments. Empty while loading and after a failure. */
  protected readonly options = computed(() => this.departments.items().filter((d) => d.active));
  /** The first saved assignee's department, else the caller's own; empty when neither is offered. */
  protected readonly preferred = computed(() => {
    const candidates = [this.current()[0], this.auth.user()?.id].map((id) => this.departmentOf(id));
    return candidates.find((id) => this.offered(id)) ?? '';
  });
  /** The department the list is narrowed to; empty shows everyone. */
  protected readonly department = computed(() => {
    const chosen = this.chosen();
    return chosen !== null && (!chosen || this.offered(chosen)) ? chosen : this.preferred();
  });
  /** Everyone of the chosen department, and anyone whose department is unknown (they must stay reachable). */
  protected readonly shown = computed(() => {
    const department = this.department();
    if (!department) return [...new Set([...this.userIds(), ...this.current(), ...this.value()])];
    return this.userIds().filter((id) => [department, ''].includes(this.departmentOf(id)));
  });
  /** Unticked since the lists last changed: such a row stays, so the focus on its checkbox is kept. */
  private readonly unticked = linkedSignal({
    source: () => ({ department: this.department(), userIds: this.userIds() }),
    computation: (): readonly string[] => [],
  });
  /** Saved and picked assignees the list above does not show, in an order that ticking does not change. */
  protected readonly others = computed(() => {
    const shown = new Set(this.shown());
    const listed = new Set([...this.current(), ...this.value(), ...this.unticked()]);
    return [...new Set([...this.userIds(), ...listed])].filter(
      (id) => listed.has(id) && !shown.has(id),
    );
  });

  constructor() {
    let focused = false;
    afterRenderEffect(() => {
      const pending = this.pending();
      this.shown(); // A row that held the focus may have been filtered away.
      if (focused || !this.focusOnOpen()) return;
      const root = this.host.nativeElement;
      const active = document.activeElement;
      if (!root.contains(active)) {
        // The user moved elsewhere while the departments loaded: leave the focus there.
        if (active && active !== document.body) {
          focused = true;
          return;
        }
        const first = root.querySelector<HTMLElement>('mat-select, input');
        (first ?? root.querySelector('button'))?.focus();
      }
      focused = !pending && root.contains(document.activeElement);
    });
  }

  protected departmentNameOf(userId: string): string {
    return this.departments.get(this.departmentOf(userId))?.name ?? '';
  }

  protected toggle(id: string): void {
    if (this.department()) this.chosen.set(this.department());
    const current = this.value();
    if (current.includes(id)) this.unticked.update((ids) => [...ids, id]);
    this.value.set(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  }

  private departmentOf(userId: string | undefined): string {
    return this.users.get(userId)?.departmentId ?? '';
  }

  private offered(departmentId: string): boolean {
    return this.options().some((d) => d.id === departmentId);
  }
}
