import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { emptyPage, PagedResult } from '@core/models/entity.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { MeetingsApi } from '@domain/meetings/meeting.api';
import { formatMinutes, Meeting, MEETING_STATE_LABELS, MeetingState, MeetingSummary } from '@domain/meetings/meeting.models';
import { ProjectSummary } from '@domain/projects/project.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { AppDatePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Paginator } from '@shared/ui/paginator/paginator';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { orgToday } from '@shared/util/org-date';
import { MeetingFormData, MeetingFormDialog } from '../../../meetings/meeting-form-dialog';
import { hasEnded, MeetingPeriod, periodRange } from '../../../meetings/meeting-logic';

/** «الاجتماعات» tab of a project: upcoming or past meetings, open or closed, and a new meeting with `meetings.manage`. */
@Component({
  selector: 'app-project-meetings-tab',
  imports: [MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatSelectModule, RouterLink, Badge, EmptyState, ErrorState, Icon, Paginator, Skeleton, AppDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="filters" role="search" aria-label="تصفية الاجتماعات">
      <mat-button-toggle-group aria-label="الفترة" hideSingleSelectionIndicator [value]="period()" (change)="period.set($event.value)">
        <mat-button-toggle value="upcoming">القادمة</mat-button-toggle>
        <mat-button-toggle value="past">السابقة</mat-button-toggle>
      </mat-button-toggle-group>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>الحالة</mat-label>
        <mat-select id="pm-state" [value]="state()" (selectionChange)="state.set($event.value)">
          <mat-option [value]="null">الكل</mat-option>
          <mat-option value="open">{{ stateLabels.open }}</mat-option>
          <mat-option value="closed">{{ stateLabels.closed }}</mat-option>
        </mat-select>
      </mat-form-field>
      <span class="spacer"></span>
      @if (canManage()) {
        <button type="button" mat-flat-button (click)="create()"><app-icon name="plus" [size]="14" /> اجتماع جديد</button>
      }
    </div>

    @if (meetings.error()) {
      <app-error-state title="تعذّر تحميل الاجتماعات" (retry)="meetings.reload()" />
    } @else if (meetings.isLoading() && !page().items.length) {
      <app-skeleton variant="table" [count]="3" />
    } @else if (!page().items.length) {
      <app-empty-state icon="calendar" [title]="period() === 'upcoming' ? 'لا توجد اجتماعات قادمة' : 'لا توجد اجتماعات سابقة'"
        [text]="canManage() && period() === 'upcoming' ? 'أنشئ اجتماعًا وادعُ أعضاء المشروع إليه.' : ''" />
    } @else {
      <div class="scroll">
        <table class="mtable">
          <caption class="sr-only">اجتماعات المشروع</caption>
          <thead>
            <tr>
              <th scope="col">الموعد</th>
              <th scope="col">الاجتماع</th>
              <th scope="col">المكان</th>
              <th scope="col">المدة</th>
              <th scope="col" class="num">المدعوون</th>
              <th scope="col" class="num">البنود</th>
              <th scope="col">الحالة</th>
            </tr>
          </thead>
          <tbody>
            @for (m of page().items; track m.id) {
              <tr>
                <td class="nowrap">{{ m.startsAt | appDate: true }}</td>
                <td>
                  <a [routerLink]="['/meetings', m.id]" dir="auto">{{ m.title }}</a>
                  @if (m.isInvited) { <app-badge tone="emerald">مدعو</app-badge> }
                </td>
                <td dir="auto">{{ m.location || '—' }}</td>
                <td class="nowrap">{{ minutes(m.durationMinutes) }}</td>
                <td class="num ltr">{{ m.participantCount }}</td>
                <td class="num ltr">{{ m.agendaCount }}</td>
                <td>
                  <app-badge [tone]="m.state === 'open' ? 'success' : 'neutral'">{{ stateLabels[m.state] }}</app-badge>
                  @if (m.state === 'open' && ended(m)) { <app-badge tone="gold">انتهى موعده</app-badge> }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <app-paginator [page]="pageIndex()" [pageSize]="pageSize()" [total]="page().total" (pageChange)="pageIndex.set($event)" (pageSizeChange)="pageSize.set($event)" />
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-3); }
    .filters { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); }
    .filters mat-form-field { inline-size: min(100%, 180px); }
    .scroll { overflow-x: auto; }
    .mtable { inline-size: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .mtable th, .mtable td { padding: var(--s-2) var(--s-3); border-bottom: 1px solid var(--c-border); text-align: start; vertical-align: middle; }
    .mtable th { color: var(--c-text-2); font-weight: 600; background: var(--c-surface-2); }
    .mtable .num { text-align: end; }
    .mtable td app-badge { margin-inline-start: var(--s-1); }
    .nowrap { white-space: nowrap; }
  `,
})
export class ProjectMeetingsTab {
  private readonly api = inject(MeetingsApi);
  private readonly auth = inject(AuthService);
  private readonly settings = inject(SettingsStore);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly project = input.required<ProjectSummary>();

  protected readonly stateLabels = MEETING_STATE_LABELS;
  protected readonly minutes = formatMinutes;
  protected readonly period = signal<MeetingPeriod>('upcoming');
  protected readonly state = signal<MeetingState | null>(null);
  protected readonly pageSize = signal(20);
  /** Back to the first page whenever the filters or the page size change. */
  protected readonly pageIndex = linkedSignal<unknown, number>({ source: () => [this.period(), this.state(), this.pageSize()], computation: () => 1 });

  protected readonly canManage = computed(() => !this.project().archived && this.auth.can('meetings.manage', this.project().id));

  protected readonly meetings = rxResource<PagedResult<MeetingSummary>, { projectId: string; period: MeetingPeriod; state: MeetingState | null; page: number; pageSize: number }>({
    params: () => ({ projectId: this.project().id, period: this.period(), state: this.state(), page: this.pageIndex(), pageSize: this.pageSize() }),
    stream: ({ params }) =>
      this.api.list({ projectId: params.projectId, state: params.state, ...periodRange(params.period, orgToday(this.settings.value().timeZone)), page: params.page, pageSize: params.pageSize }),
    defaultValue: emptyPage<MeetingSummary>(20),
  });
  protected readonly page = computed(() => this.meetings.value());

  protected ended(m: MeetingSummary): boolean {
    return hasEnded(m);
  }

  protected create(): void {
    const p = this.project();
    this.dialog
      .open<MeetingFormDialog, MeetingFormData, Meeting>(MeetingFormDialog, { data: { projectId: p.id, meeting: null, memberIds: p.members.map((m) => m.userId) }, width: DIALOG_WIDTH.md })
      .afterClosed.subscribe((created) => {
        if (!created) return;
        this.toast.success('تم إنشاء الاجتماع');
        void this.router.navigate(['/meetings', created.id]);
      });
  }
}
