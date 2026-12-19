import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { rxResource } from '@core/state/safe-resource';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectSummary } from '@domain/projects/project.models';
import { UserLookup } from '@domain/users/user.api';
import { WorkItemsApi, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { WorkItem } from '@domain/work-items/work-item.models';
import { Status } from '@domain/workflow/workflow.models';
import { StatusLookup, WorkflowLookup } from '@domain/workflow/workflow.api';
import { PriorityBadge, TypeChip } from '@shared/domain-ui/domain-ui';
import { AssigneeNames } from '@shared/ui/assignee-names/assignee-names';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { AppDatePipe, UserNamesPipe } from '@shared/pipes/pipes';
import { MatButtonModule } from '@angular/material/button';
import { ActionMenu, MenuEntry } from './action-menu';
import { DevIndicatorView } from './dev-indicator';
import { BoardCard, filterBoardItems, unionColumns } from './kanban-columns';
import { formatFieldValue } from './custom-columns';
import { FilterMap } from './work-item-filters';
import { pluralAr } from '@shared/util/plural-ar';
import { ltr, WORK_ITEM_TOTAL } from './work-item-utils';

interface Target {
  readonly statusId: string;
  /** The server rejects a plain move into this status: an approved request is needed first. */
  readonly requiresApproval: boolean;
}

interface CardField {
  readonly label: string;
  readonly text: string;
}

const todayIso = (): string => {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * Kanban board (FR-TSK-06). Loads every non-archived item of the project through `WorkItemsApi.board`,
 * so it is complete. Columns are the union of the statuses of the workflows actually in use (each item
 * carries its effective `workflowId`). Moves go through `WorkItemsApi.transition`; nothing is changed
 * locally, the board reloads after each attempt so a rejected move leaves the card where it was.
 */
@Component({
  selector: 'app-kanban-board',
  imports: [NgTemplateOutlet, RouterLink, TypeChip, PriorityBadge, AssigneeNames, AppDatePipe, UserNamesPipe, DevIndicatorView, ActionMenu, Skeleton, ErrorState, EmptyState, Icon, MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kanban-board.html',
  styleUrl: './kanban-board.scss',
})
export class KanbanBoard {
  private readonly api = inject(WorkItemsApi);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly types = inject(WorkItemTypeLookup);
  private readonly workflows = inject(WorkflowLookup);
  private readonly statuses = inject(StatusLookup);
  private readonly users = inject(UserLookup);

  readonly project = input.required<ProjectSummary>();
  /** List filters the complete board can honour client-side. */
  readonly filters = input<FilterMap>({});
  readonly search = input('');
  /** Change to force a reload (the owner created or bulk-edited items). */
  readonly refreshKey = input(0);

  protected readonly ltr = ltr;
  protected readonly dragging = signal<BoardCard | null>(null);
  protected readonly busyId = signal<string | null>(null);
  /** Screen-reader announcement of the last move result (aria-live). */
  protected readonly announcement = signal('');

  protected readonly board = rxResource({
    params: () => ({ projectId: this.project().id, refresh: this.refreshKey() }),
    stream: ({ params }) => this.api.board(params.projectId),
  });
  /** Last successful load of the current project, kept so a failed reload does not blank the board. */
  private readonly lastLoaded = signal<{ readonly projectId: string; readonly items: readonly BoardCard[] } | null>(null);
  private readonly all = computed<readonly BoardCard[]>(() => {
    if (this.board.hasValue()) return this.board.value() ?? [];
    const last = this.lastLoaded();
    return last && last.projectId === this.project().id ? last.items : [];
  });
  protected readonly items = computed(() => filterBoardItems(this.all(), this.filters(), this.search()));
  protected readonly hasData = computed(() => this.board.hasValue() || this.lastLoaded()?.projectId === this.project().id);
  protected readonly failed = computed(() => !!this.board.error() && !this.hasData());
  /** A reload failed while an earlier load is still on screen. */
  protected readonly stale = computed(() => !!this.board.error() && this.hasData());
  protected readonly totalCount = computed(() => this.all().length);

  constructor() {
    effect(() => {
      const items = this.board.hasValue() ? this.board.value() : undefined;
      const projectId = this.project().id;
      if (items) untracked(() => this.lastLoaded.set({ projectId, items }));
    });
  }

  /** Workflows in use: those of the loaded items plus the effective one of each type the project allows. */
  protected readonly columns = computed<readonly Status[]>(() => {
    const ids = new Set(this.all().map((i) => i.workflowId));
    const project = this.project();
    for (const typeId of project.allowedTypeIds) {
      const id = project.workflowOverrides?.[typeId] ?? this.types.get(typeId)?.workflowId;
      if (id) ids.add(id);
    }
    return unionColumns(ids, (id) => this.workflows.get(id), (id) => this.statuses.get(id));
  });

  protected readonly byStatus = computed(() => {
    const map = new Map<string, BoardCard[]>();
    for (const item of this.items()) map.set(item.statusId, [...(map.get(item.statusId) ?? []), item]);
    return map;
  });

  /** Items whose status has no column (inactive or unmapped), so no card disappears. */
  protected readonly orphans = computed(() => {
    const ids = new Set(this.columns().map((c) => c.id));
    return this.items().filter((i) => !ids.has(i.statusId));
  });

  protected readonly canMove = computed(() => this.auth.can('workflow.transition', this.project().id));

  /** Statuses each item may move to, by the effective workflow of that item. */
  protected readonly targets = computed(() => {
    const map = new Map<string, readonly Target[]>();
    if (!this.canMove()) return map;
    for (const item of this.items()) map.set(item.id, this.allowedTargets(item, item.statusId));
    return map;
  });

  protected readonly menus = computed(() => {
    const map = new Map<string, readonly MenuEntry[]>();
    const inColumns = new Set(this.columns().map((c) => c.id));
    for (const item of this.items()) {
      map.set(
        item.id,
        (this.targets().get(item.id) ?? [])
          .filter((t) => inColumns.has(t.statusId))
          .map((t) => ({
            key: t.statusId,
            label: this.statuses.get(t.statusId)?.name ?? '',
            ...(t.requiresApproval ? { hint: 'يتطلب موافقة' } : {}),
          })),
      );
    }
    return map;
  });

  private allowedTargets(item: BoardCard, fromStatusId: string): readonly Target[] {
    return this.workflows
      .transitionsFrom(item.workflowId, fromStatusId)
      .filter((t) => !t.permission || this.auth.can(t.permission, this.project().id))
      .filter((t) => !t.requiresAssignee || item.assigneeIds.length > 0)
      .filter((t) => this.statuses.get(t.toStatusId)?.active)
      .map((t) => ({ statusId: t.toStatusId, requiresApproval: !!t.requiresApproval }));
  }

  protected countLabel(count: number): string {
    return pluralAr(count, WORK_ITEM_TOTAL);
  }

  protected cardFields(item: BoardCard): readonly CardField[] {
    const values = item.fields;
    if (!values) return [];
    return (this.types.get(item.typeId)?.fields ?? [])
      .filter((f) => f.showOnCard)
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((def) => ({ label: def.label, text: formatFieldValue(def, values[def.key], (id) => this.users.nameOf(id)) }));
  }

  private targetOf(item: BoardCard, statusId: string): Target | undefined {
    return (this.targets().get(item.id) ?? []).find((t) => t.statusId === statusId);
  }

  protected isDropAllowed(statusId: string): boolean {
    const item = this.dragging();
    const target = item ? this.targetOf(item, statusId) : undefined;
    return !!target && !target.requiresApproval;
  }

  /** A legal transition that needs an approved request first: the drop is accepted only to explain why it is blocked. */
  protected isDropNeedsApproval(statusId: string): boolean {
    const item = this.dragging();
    return !!item && !!this.targetOf(item, statusId)?.requiresApproval;
  }

  protected overdue(item: BoardCard): boolean {
    if (!item.dueDate) return false;
    const category = this.statuses.get(item.statusId)?.category;
    return category !== 'done' && category !== 'cancelled' && item.dueDate.slice(0, 10) < todayIso();
  }

  protected onDragStart(event: DragEvent, item: BoardCard): void {
    if (!this.canMove()) {
      event.preventDefault();
      return;
    }
    event.dataTransfer?.setData('text/plain', item.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    this.dragging.set(item);
  }

  protected onDragOver(event: DragEvent, statusId: string): void {
    if (this.isDropAllowed(statusId) || this.isDropNeedsApproval(statusId)) event.preventDefault();
  }

  protected onDrop(event: DragEvent, statusId: string): void {
    event.preventDefault();
    const item = this.dragging();
    this.dragging.set(null);
    if (!item || item.statusId === statusId) return;
    if (this.targetOf(item, statusId)?.requiresApproval) {
      this.toast.info(`الانتقال إلى «${this.statuses.get(statusId)?.name ?? ''}» يتطلب موافقة. افتح ${ltr(item.ref)} لطلبها.`, {
        action: { label: 'فتح العمل', run: () => this.openItem(item) },
        ttl: 8000,
      });
      return;
    }
    this.move(item, statusId);
  }

  /** Kebab pick: a gated transition cannot be done from the board, so go to the item where approval is requested. */
  protected onPicked(item: BoardCard, statusId: string): void {
    if (this.targetOf(item, statusId)?.requiresApproval) this.openItem(item);
    else this.move(item, statusId);
  }

  private openItem(item: BoardCard): void {
    void this.router.navigate(['/work-items', item.id]);
  }

  protected move(item: BoardCard, statusId: string): void {
    if (this.busyId()) return;
    // Local pre-check against the item's workflow; the server remains the authority.
    const target = this.targetOf(item, statusId);
    if (!target || target.requiresApproval) {
      this.toast.info('هذا الانتقال غير متاح لهذا العمل.');
      return;
    }
    const fromId = item.statusId;
    const toName = this.statuses.get(statusId)?.name ?? '';
    this.busyId.set(item.id);
    this.api.transition(item.id, { toStatusId: statusId, version: item.version }).subscribe({
      next: (updated) => {
        this.busyId.set(null);
        this.announcement.set(`تم نقل ${item.ref} إلى ${toName}`);
        this.toast.undoable(`تم نقل ${ltr(item.ref)} إلى ${toName}`, () => this.undo(item, updated, fromId));
        this.board.reload();
      },
      // Rejection (422/403/409) is toasted by the interceptor; the card never moved.
      error: () => {
        this.busyId.set(null);
        this.announcement.set(`تعذّر نقل ${item.ref} إلى ${toName}`);
        this.board.reload();
      },
    });
  }

  /** Moves the item back when the workflow still allows it from where it is now. */
  private undo(item: BoardCard, current: WorkItem, backTo: string): void {
    if (!this.canMove() || !this.allowedTargets(item, current.statusId).some((t) => t.statusId === backTo && !t.requiresApproval)) {
      this.toast.info('لا يمكن التراجع: الانتقال العكسي غير متاح.');
      return;
    }
    const name = this.statuses.get(backTo)?.name ?? '';
    this.api.transition(item.id, { toStatusId: backTo, version: current.version }).subscribe({
      next: () => {
        this.announcement.set(`تم إرجاع ${item.ref} إلى ${name}`);
        this.board.reload();
      },
      error: () => this.board.reload(),
    });
  }
}
