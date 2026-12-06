import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { rxResource } from '@core/state/safe-resource';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { WorkItem } from '@domain/work-items/work-item.models';
import { StatusBadge, TypeChip } from '@shared/domain-ui/domain-ui';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { pluralAr } from '@shared/util/plural-ar';
import { asApiError, ltr, WORK_ITEM_COUNT } from './work-item-utils';

let nextId = 0;

/** How many works of the project the parent picker and the children list load. */
const LIST_LIMIT = 100;

/** Parent link, children list and "change parent" (FR-REL-01/02/09). Cycles are rejected by the server (AT-17). */
@Component({
  selector: 'app-hierarchy-panel',
  imports: [RouterLink, StatusBadge, TypeChip, ErrorState, Skeleton, MatButtonModule, MatFormFieldModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
        <div class="row">
          <span class="muted">الأب:</span>
          @if (parent.value(); as p) {
            <app-type-chip [typeId]="p.typeId" [iconOnly]="true" />
            <a [routerLink]="['/work-items', p.id]"><span class="ltr">{{ p.ref }}</span> {{ p.title }}</a>
          } @else if (item().parentId && parent.isLoading()) {
            <app-skeleton variant="lines" [count]="1" />
          } @else if (parent.error()) {
            <span class="error-text" role="alert">تعذّر تحميل العمل الأب.</span>
            <button type="button" mat-button (click)="parent.reload()">إعادة المحاولة</button>
          } @else {
            <span class="muted">— لا يوجد —</span>
          }
        </div>

        @if (canEdit()) {
          <div class="row">
            <mat-form-field class="parent-pick">
              <mat-label>تغيير الأب</mat-label>
              <mat-select [id]="uid + '-hp-parent'" [value]="selected() ?? item().parentId ?? ''" (selectionChange)="selected.set($event.value)">
                <mat-option value="">— بدون أب —</mat-option>
                @for (c of candidates(); track c.id) {
                  <mat-option [value]="c.id">{{ ltr(c.ref) }} — {{ c.title }}</mat-option>
                }
                @if (siblings.isLoading()) {
                  <mat-option disabled value="__loading">جارٍ تحميل الأعمال…</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <button type="button" mat-stroked-button [disabled]="busy() || !changed()" [attr.aria-busy]="busy()" (click)="save()">
              {{ busy() ? 'جارٍ الحفظ…' : 'حفظ' }}
            </button>
          </div>
          @if (candidatesCapped(); as hint) {
            <p class="muted hint">{{ hint }}</p>
          }
          @if (siblings.error()) {
            <p class="error-text" role="alert">تعذّر تحميل قائمة الأعمال المرشّحة للأب.</p>
          }
          @if (error()) {
            <p class="error-text" role="alert">{{ error() }}</p>
          }
        }

        <h3 class="muted sub">الأعمال الفرعية ({{ children.value()?.total ?? 0 }})</h3>
        @if (children.isLoading() && !children.hasValue()) {
          <app-skeleton variant="lines" [count]="3" />
        } @else if (children.error()) {
          <app-error-state title="تعذّر تحميل الأعمال الفرعية" (retry)="children.reload()" />
        } @else if ((children.value()?.total ?? 0) > (children.value()?.items?.length ?? 0)) {
          <p class="muted hint">يُعرض أول {{ pluralAr(children.value()?.items?.length ?? 0, workItemCount) }} فقط من الأعمال الفرعية.</p>
        }
        @for (c of children.value()?.items ?? []; track c.id) {
          <div class="row">
            <app-type-chip [typeId]="c.typeId" [iconOnly]="true" />
            <a [routerLink]="['/work-items', c.id]"><span class="ltr">{{ c.ref }}</span> {{ c.title }}</a>
            <span class="spacer"></span>
            <app-status-badge [statusId]="c.statusId" />
          </div>
        } @empty {
          @if (!children.error() && !children.isLoading()) {
            <span class="muted">لا توجد أعمال فرعية.</span>
          }
        }
    </div>
  `,
  styles: `
    .row { flex-wrap: wrap; }
    .sub { margin: 0; font-size: var(--fs-md); }
    .hint { margin: 0; font-size: var(--fs-sm); }
    a { overflow-wrap: anywhere; min-inline-size: 0; }
    .parent-pick { min-inline-size: 0; max-inline-size: 100%; flex: 1 1 200px; }
    @media (max-width: 768px) { .row .spacer { display: none; } }
    @media (pointer: coarse), (max-width: 768px) { a { display: inline-flex; align-items: center; min-block-size: 44px; } }
  `,
})
export class HierarchyPanel {
  protected readonly uid = `hierarchy${++nextId}`;
  private readonly api = inject(WorkItemsApi);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly types = inject(WorkItemTypeLookup);

  readonly item = input.required<WorkItem>();
  readonly changedParent = output<void>();

  protected readonly ltr = ltr;
  protected readonly pluralAr = pluralAr;
  protected readonly workItemCount = WORK_ITEM_COUNT;
  protected readonly selected = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly canEdit = computed(() => this.auth.can('tasks.edit', this.item().projectId));

  protected readonly parent = rxResource({
    params: () => ({ parentId: this.item().parentId ?? undefined }),
    stream: ({ params }) => (params.parentId ? this.api.getById(params.parentId) : of(null)),
  });

  protected readonly children = rxResource({
    params: () => ({ id: this.item().id, version: this.item().version }),
    stream: ({ params }) => this.api.list({ page: 1, pageSize: LIST_LIMIT, filters: { parentId: params.id } }),
  });

  protected readonly siblings = rxResource({
    params: () => ({ projectId: this.item().projectId }),
    stream: ({ params }) => this.api.list({ page: 1, pageSize: LIST_LIMIT, filters: { projectId: params.projectId } }),
  });

  /** Hint shown when the project has more works than the parent list loads. */
  protected readonly candidatesCapped = computed(() => {
    const page = this.siblings.value();
    return page && page.total > page.items.length ? `يُعرض أول ${pluralAr(page.items.length, WORK_ITEM_COUNT)} فقط من أعمال المشروع.` : '';
  });

  /** Same project, not self, and the candidate's type allows this item's type as a child. */
  protected readonly candidates = computed(() =>
    (this.siblings.value()?.items ?? []).filter(
      (w) => w.id !== this.item().id && !w.archived && this.types.get(w.typeId)?.allowedChildTypeIds.includes(this.item().typeId),
    ),
  );

  protected readonly changed = computed(() => {
    const value = this.selected();
    return value !== null && value !== (this.item().parentId ?? '');
  });

  protected save(): void {
    const parentId = this.selected() || null;
    this.busy.set(true);
    this.error.set('');
    this.api.setParent(this.item().id, parentId, this.item().version).subscribe({
      next: () => {
        this.busy.set(false);
        this.selected.set(null);
        this.toast.success('تم تحديث العمل الأب');
        this.changedParent.emit();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(asApiError(e)?.message ?? 'تعذّر تغيير الأب');
      },
    });
  }
}
