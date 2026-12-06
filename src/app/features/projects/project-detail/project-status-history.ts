import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatTableModule } from '@angular/material/table';
import { rxResource } from '@core/state/safe-resource';
import { TransitionRecord } from '@domain/workflow/workflow.models';
import { TransitionsApi } from '@domain/workflow/workflow.api';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';

/** «سجل الحالة» (FR-WF-08): every executed status change of the project, newest first. */
@Component({
  selector: 'app-project-status-history',
  imports: [MatTableModule, AppDatePipe, UserNamePipe, EmptyState, ErrorState, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 class="section-title">سجل الحالة</h2>
    @if (resource.error()) {
      <app-error-state title="تعذّر تحميل سجل الحالة" (retry)="resource.reload()" />
    } @else if (resource.isLoading() && !rows().length) {
      <app-skeleton variant="lines" [count]="3" />
    } @else if (!rows().length) {
      <app-empty-state icon="history" title="لا توجد انتقالات بعد" text="ستظهر هنا كل تغييرات حالة المشروع مع الملاحظة ومن أجراها." />
    } @else {
      <div class="scroll">
        <table mat-table class="tbl" [dataSource]="rows()" aria-label="سجل تغييرات حالة المشروع">
          <ng-container matColumnDef="transition">
            <th mat-header-cell *matHeaderCellDef>من ← إلى</th>
            <td mat-cell *matCellDef="let r">{{ r.fromName }} ← <strong>{{ r.toName }}</strong></td>
          </ng-container>
          <ng-container matColumnDef="comment">
            <th mat-header-cell *matHeaderCellDef>الملاحظة</th>
            <td mat-cell *matCellDef="let r">{{ r.comment || '—' }}</td>
          </ng-container>
          <ng-container matColumnDef="actor">
            <th mat-header-cell *matHeaderCellDef>بواسطة</th>
            <td mat-cell *matCellDef="let r">{{ r.actorId | userName }}</td>
          </ng-container>
          <ng-container matColumnDef="at">
            <th mat-header-cell *matHeaderCellDef>الوقت</th>
            <td mat-cell *matCellDef="let r">{{ r.at | appDate: true }}</td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr mat-row *matRowDef="let row; columns: columns"></tr>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: block; margin-block-end: var(--s-6); }
    .scroll { overflow-x: auto; }
    .tbl { width: 100%; font-size: var(--fs-sm); }
    .tbl td { overflow-wrap: anywhere; padding-block: var(--s-2); }
    @media (max-width: 768px) { .tbl td:nth-child(2) { min-inline-size: 160px; } }
  `,
})
export class ProjectStatusHistory {
  protected readonly columns = ['transition', 'comment', 'actor', 'at'];
  readonly projectId = input.required<string>();
  /** Bumped by the parent after a transition so the table reloads. */
  readonly refreshKey = input(0);

  private readonly api = inject(TransitionsApi);

  protected readonly resource = rxResource<readonly TransitionRecord[], { id: string; key: number }>({
    params: () => ({ id: this.projectId(), key: this.refreshKey() }),
    stream: ({ params }) => this.api.bySubject('project', params.id),
    defaultValue: [],
  });

  /** The API returns oldest first; show newest first. */
  protected readonly rows = (): readonly TransitionRecord[] => [...this.resource.value()].sort((a, b) => b.at.localeCompare(a.at));
}
