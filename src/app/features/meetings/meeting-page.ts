import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { PageTitle } from '@core/layout/title-strategy';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { MeetingsApi } from '@domain/meetings/meeting.api';
import { agendaMinutes, AgendaItem, formatMinutes, Meeting, MEETING_STATE_LABELS, meetingRights, moveInOrder } from '@domain/meetings/meeting.models';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';
import { AppDatePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { ActionsMenu, MenuAction } from '../projects/project-detail/actions-menu';
import { AgendaItemDialog, AgendaItemDialogData } from './agenda-item-dialog';
import { MeetingFormData, MeetingFormDialog } from './meeting-form-dialog';
import { hasEnded, participantRows, participantsChanged, ParticipantRow, rowsToWrite } from './meeting-logic';

/**
 * A meeting («الاجتماع»): time and place, invited members and attendance, and the agenda with linked work items and outcomes.
 * `meetings.manage` writes; a closed meeting keeps only outcomes and attendance editable (R5).
 */
@Component({
  selector: 'app-meeting-page',
  imports: [MatButtonModule, MatCardModule, MatCheckbox, MatTooltip, RouterLink, PageHeader, Badge, Icon, EmptyState, ErrorState, Skeleton, ActionsMenu, AppDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (notFound()) {
      <app-empty-state icon="calendar" title="غير موجود" text="الاجتماع المطلوب غير موجود أو لا تملك صلاحية عرضه.">
        <a mat-stroked-button routerLink="/projects">العودة إلى المشاريع</a>
      </app-empty-state>
    } @else if (resource.error() && !meeting()) {
      <app-error-state title="تعذّر تحميل الاجتماع" (retry)="resource.reload()" />
    } @else if (meeting(); as m) {
      <app-page-header [title]="m.title" [crumbs]="crumbs()">
        <app-badge [tone]="m.state === 'open' ? 'success' : 'neutral'">{{ stateLabels[m.state] }}</app-badge>
        @if (m.state === 'open' && ended()) { <app-badge tone="gold">انتهى موعده</app-badge> }
        @if (menuActions().length) {
          <app-actions-menu [items]="menuActions()" [disabled]="busy()" (select)="onMenu(m, $event)" />
        }
      </app-page-header>

      @if (m.state === 'closed') {
        <div class="alert alert--info closed-note" role="note">
          <app-icon class="alert__icon" name="lock" [size]="16" />
          <div class="alert__text">الاجتماع مغلق: تُعدَّل نتائج البنود والحضور فقط.@if (rights().closeOrReopen) { أعد فتحه من «المزيد» لتعديل البقية. }</div>
        </div>
      }

      <div class="layout">
        <div class="main stack">
          <mat-card appearance="outlined" aria-labelledby="mt-agenda">
            <mat-card-content class="stack">
              <div class="card-head">
                <h2 class="section-title" id="mt-agenda">جدول الأعمال</h2>
                <span class="muted">{{ agendaSummary() }}</span>
                <span class="spacer"></span>
                @if (rights().edit) {
                  <button type="button" mat-flat-button (click)="openItem(m, null)"><app-icon name="plus" [size]="14" /> إضافة بند</button>
                }
              </div>
              @if (!m.agenda.length) {
                <app-empty-state icon="list" title="لا توجد بنود بعد" [text]="rights().edit ? 'أضف بنود النقاش، واربط كل بند بعمل من المشروع إن وُجد.' : ''" />
              } @else {
                <ol class="agenda">
                  @for (a of m.agenda; track a.id; let first = $first; let last = $last; let i = $index) {
                    <li [class.backlog]="a.inBacklog">
                      <span class="num ltr" aria-hidden="true">{{ i + 1 }}</span>
                      <div class="body">
                        <div class="row title-row">
                          <strong dir="auto">{{ a.title || a.workItemTitle || '—' }}</strong>
                          @if (a.inBacklog) { <app-badge tone="gold">مؤجَّل</app-badge> }
                        </div>
                        @if (a.workItemId) {
                          <a class="wi" [routerLink]="['/work-items', a.workItemId]">
                            <app-icon name="task" [size]="13" /> <span class="ltr">{{ a.workItemRef }}</span> {{ a.workItemTitle }}
                          </a>
                        }
                        <small class="muted meta">
                          @if (a.presenterId) { <span><app-icon name="user" [size]="12" /> {{ a.presenterName || users.nameOf(a.presenterId) }}</span> }
                          @if (a.durationMinutes) { <span><app-icon name="clock" [size]="12" /> {{ minutes(a.durationMinutes) }}</span> }
                        </small>
                        @if (a.notes) { <p class="notes" dir="auto">{{ a.notes }}</p> }
                        @if (a.outcome) {
                          <div class="outcome"><strong>النتيجة:</strong> <span dir="auto">{{ a.outcome }}</span></div>
                        }
                      </div>
                      <div class="acts">
                        @if (rights().edit) {
                          <button type="button" mat-icon-button [disabled]="first || busy()" (click)="move(m, a, -1)" [attr.aria-label]="'تحريك البند ' + (i + 1) + ' للأعلى'" matTooltip="للأعلى"><app-icon name="arrowUp" [size]="15" /></button>
                          <button type="button" mat-icon-button [disabled]="last || busy()" (click)="move(m, a, 1)" [attr.aria-label]="'تحريك البند ' + (i + 1) + ' للأسفل'" matTooltip="للأسفل"><app-icon name="arrowDown" [size]="15" /></button>
                        }
                        @if (rights().edit || rights().outcome) {
                          <button type="button" mat-icon-button (click)="openItem(m, a)" [attr.aria-label]="(rights().edit ? 'تعديل البند ' : 'كتابة نتيجة البند ') + (i + 1)" [matTooltip]="rights().edit ? 'تعديل' : 'النتيجة'">
                            <app-icon name="edit" [size]="15" />
                          </button>
                        }
                        @if (rights().edit) {
                          <button type="button" mat-icon-button [disabled]="busy()" (click)="removeItem(m, a)" [attr.aria-label]="'حذف البند ' + (i + 1)" matTooltip="حذف"><app-icon name="trash" [size]="15" /></button>
                        }
                      </div>
                    </li>
                  }
                </ol>
              }
            </mat-card-content>
          </mat-card>
        </div>

        <div class="side stack">
          <mat-card appearance="outlined" aria-labelledby="mt-info">
            <mat-card-content>
              <h2 class="section-title" id="mt-info">التفاصيل</h2>
              <dl class="kv">
                <dt>المشروع</dt>
                <dd><a [routerLink]="['/projects', m.projectId]" [queryParams]="{ tab: 'meetings' }">{{ projectName() }}</a></dd>
                <dt>الموعد</dt>
                <dd>{{ m.startsAt | appDate: true }}</dd>
                <dt>المدة</dt>
                <dd>{{ minutes(m.durationMinutes) }}</dd>
                <dt>المكان</dt>
                <dd dir="auto">{{ m.location || '—' }}</dd>
                <dt>أنشأه</dt>
                <dd>{{ m.authorName || users.nameOf(m.authorId) }}</dd>
              </dl>
            </mat-card-content>
          </mat-card>

          <mat-card appearance="outlined" aria-labelledby="mt-people">
            <mat-card-content class="stack">
              <h2 class="section-title" id="mt-people">المدعوون والحضور</h2>
              @if (!rows().length) {
                <p class="muted">لا يوجد مدعوون.</p>
              } @else {
                <table class="ptable">
                  <caption class="sr-only">المدعوون والحضور</caption>
                  <thead><tr><th scope="col">العضو</th><th scope="col" class="c">مدعو</th><th scope="col" class="c">حضر</th></tr></thead>
                  <tbody>
                    @for (r of rows(); track r.userId) {
                      <tr [class.muted]="!r.invited && r.attended !== true">
                        <td>{{ r.name }}</td>
                        <td class="c"><mat-checkbox [checked]="r.invited" [disabled]="!rights().edit || busy()" (change)="patchRow(r.userId, { invited: $event.checked })" [aria-label]="'دعوة ' + r.name" /></td>
                        <td class="c"><mat-checkbox [checked]="r.attended === true" [disabled]="!rights().attendance || busy()" (change)="patchRow(r.userId, { attended: $event.checked })" [aria-label]="'حضور ' + r.name" /></td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
              @if (peopleDirty()) {
                <div class="row save-row">
                  <button type="button" mat-stroked-button [disabled]="busy()" (click)="resetRows()">تراجع</button>
                  <button type="button" mat-flat-button [disabled]="busy()" [attr.aria-busy]="busy()" (click)="saveRows(m)">حفظ المدعوين والحضور</button>
                </div>
                @if (rights().edit) { <small class="muted">يصل المدعوين الجدد إشعار بالدعوة.</small> }
              }
            </mat-card-content>
          </mat-card>
        </div>
      </div>
    } @else {
      <div class="stack">
        <app-skeleton variant="detail" [count]="2" />
        <app-skeleton variant="table" [count]="4" />
      </div>
    }
  `,
  styles: `
    .closed-note { margin-block-end: var(--s-4); }
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: var(--s-4); align-items: start; }
    @media (max-width: 1180px) { .layout { grid-template-columns: 1fr; } }
    .card-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--s-2); }
    .card-head .section-title { margin: 0; }
    .agenda { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
    .agenda li { display: flex; align-items: flex-start; gap: var(--s-3); padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface); }
    .agenda li.backlog { background: var(--c-surface-2); }
    .num { display: grid; place-items: center; inline-size: 28px; block-size: 28px; flex-shrink: 0; border-radius: 50%; background: var(--c-emerald-50); color: var(--c-primary-fg); font-weight: 700; font-size: var(--fs-sm); }
    .body { flex: 1; min-inline-size: 0; display: grid; gap: 4px; }
    .title-row { gap: var(--s-2); flex-wrap: wrap; }
    .wi { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: var(--fs-sm); overflow-wrap: anywhere; }
    .wi .ltr { white-space: nowrap; }
    .meta { display: flex; flex-wrap: wrap; gap: var(--s-3); font-size: var(--fs-xs); }
    .meta span { display: inline-flex; align-items: center; gap: 4px; }
    .notes { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--c-text-2); font-size: var(--fs-sm); }
    .outcome { padding: var(--s-2); border-inline-start: 3px solid var(--c-gold-500); background: var(--c-gold-100); border-radius: var(--r-sm); font-size: var(--fs-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
    .acts { display: grid; grid-template-columns: repeat(2, auto); flex-shrink: 0; }
    .ptable { inline-size: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .ptable th, .ptable td { padding: var(--s-1) var(--s-2); border-bottom: 1px solid var(--c-border); text-align: start; }
    .ptable th { color: var(--c-text-2); font-weight: 600; }
    .ptable .c { text-align: center; inline-size: 64px; }
    .save-row { justify-content: flex-end; gap: var(--s-2); }
    small { font-size: var(--fs-xs); }
  `,
})
export class MeetingPage {
  /** Bound from the `:id` route param. */
  readonly id = input.required<string>();

  private readonly api = inject(MeetingsApi);
  private readonly auth = inject(AuthService);
  private readonly projects = inject(ProjectLookup);
  protected readonly users = inject(UserLookup);
  private readonly dialog = inject(DialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);

  protected readonly stateLabels = MEETING_STATE_LABELS;
  protected readonly minutes = formatMinutes;
  protected readonly busy = signal(false);

  protected readonly resource = rxResource<Meeting, string>({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  /** The meeting as last read or as the last write answered it. */
  protected readonly meeting = linkedSignal<Meeting | undefined, Meeting | undefined>({
    source: () => this.resource.value(),
    computation: (value, previous) => value ?? (previous?.value?.id === this.id() ? previous.value : undefined),
  });
  protected readonly notFound = computed(() => {
    const err = this.resource.error();
    if (!err) return false;
    const cause = (err as { cause?: unknown }).cause ?? err;
    return isApiError(cause) && (cause.status === 404 || cause.status === 403);
  });

  protected readonly rights = computed(() => {
    const m = this.meeting();
    return meetingRights(m ?? { state: 'closed' }, !!m && this.auth.can('meetings.manage', m.projectId));
  });
  protected readonly ended = computed(() => {
    const m = this.meeting();
    return !!m && hasEnded(m);
  });
  private readonly project = computed(() => this.projects.get(this.meeting()?.projectId));
  protected readonly projectName = computed(() => {
    const m = this.meeting();
    const p = this.project();
    return p ? `${p.code} — ${p.name}` : (m?.projectCode ?? 'المشروع');
  });
  protected readonly crumbs = computed(() => {
    const m = this.meeting();
    const p = this.project();
    return [
      { label: 'الرئيسية', link: '/dashboard' },
      { label: 'المشاريع', link: '/projects' },
      ...(m ? [{ label: p?.name ?? m.projectCode ?? 'المشروع', link: `/projects/${m.projectId}` }] : []),
      ...(m ? [{ label: m.title }] : []),
    ];
  });
  protected readonly agendaSummary = computed(() => {
    const m = this.meeting();
    if (!m?.agenda.length) return '';
    const planned = agendaMinutes(m.agenda);
    return `${m.agenda.length} بند${planned ? ' · ' + formatMinutes(planned) + ' مخطط' : ''}`;
  });

  /** The invitation and attendance table, edited locally until «حفظ». */
  private readonly savedRows = computed(() => {
    const m = this.meeting();
    if (!m) return [];
    const memberIds = this.rights().edit ? (this.project()?.members.map((x) => x.userId) ?? []) : [];
    return participantRows(m.participants, memberIds, (id) => this.users.nameOf(id));
  });
  protected readonly rows = linkedSignal<readonly ParticipantRow[]>(() => this.savedRows());
  protected readonly peopleDirty = computed(() => {
    const m = this.meeting();
    return !!m && participantsChanged(this.rows(), m.participants);
  });

  protected readonly menuActions = computed<readonly MenuAction[]>(() => {
    const m = this.meeting();
    const r = this.rights();
    if (!m) return [];
    const items: MenuAction[] = [];
    if (r.edit) items.push({ key: 'edit', label: 'تعديل الاجتماع', icon: 'edit' });
    if (r.closeOrReopen) items.push(m.state === 'open' ? { key: 'close', label: 'إغلاق الاجتماع', icon: 'lock' } : { key: 'reopen', label: 'إعادة فتح الاجتماع', icon: 'refresh' });
    if (r.edit) items.push({ key: 'delete', label: 'حذف الاجتماع', icon: 'trash', danger: true });
    return items;
  });

  constructor() {
    effect(() => {
      const m = this.meeting();
      if (m) this.pageTitle.set(m.title);
    });
  }

  protected patchRow(userId: string, change: Partial<Pick<ParticipantRow, 'invited' | 'attended'>>): void {
    this.rows.update((rows) => rows.map((r) => (r.userId === userId ? { ...r, ...change } : r)));
  }

  protected resetRows(): void {
    this.rows.set(this.savedRows());
  }

  protected saveRows(m: Meeting): void {
    this.run(this.api.setParticipants(m.id, rowsToWrite(this.rows()), m.version), 'تم حفظ المدعوين والحضور');
  }

  protected onMenu(m: Meeting, key: string): void {
    if (key === 'edit') this.edit(m);
    else if (key === 'close') this.close(m);
    else if (key === 'reopen') this.run(this.api.reopen(m.id, m.version), 'أُعيد فتح الاجتماع');
    else if (key === 'delete') this.remove(m);
  }

  private edit(m: Meeting): void {
    this.dialog
      .open<MeetingFormDialog, MeetingFormData, Meeting>(MeetingFormDialog, { data: { projectId: m.projectId, meeting: m, memberIds: [] }, width: DIALOG_WIDTH.md })
      .afterClosed.subscribe((saved) => this.afterDialog(saved, 'تم حفظ الاجتماع'));
  }

  private close(m: Meeting): void {
    this.confirm
      .confirm({ title: 'إغلاق الاجتماع', message: `بعد إغلاق «${m.title}» تُعدَّل نتائج البنود والحضور فقط، ويمكن إعادة فتحه لاحقًا.`, confirmText: 'إغلاق' })
      .subscribe((ok) => {
        if (ok) this.run(this.api.close(m.id, m.version), 'أُغلق الاجتماع');
      });
  }

  private remove(m: Meeting): void {
    this.confirm
      .confirm({ title: 'حذف الاجتماع', message: `سيُحذف الاجتماع «${m.title}» بجدول أعماله. لا يمكن التراجع عن ذلك.`, confirmText: 'حذف', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        this.busy.set(true);
        this.api.remove(m.id, m.version).subscribe({
          next: () => {
            this.busy.set(false);
            this.toast.success('حُذف الاجتماع');
            void this.router.navigate(['/projects', m.projectId], { queryParams: { tab: 'meetings' } });
          },
          error: (e: unknown) => this.failed(e),
        });
      });
  }

  protected openItem(m: Meeting, item: AgendaItem | null): void {
    const r = this.rights();
    this.dialog
      .open<AgendaItemDialog, AgendaItemDialogData, Meeting>(AgendaItemDialog, {
        data: { meeting: m, item, presenters: this.presenters(m), outcomeOnly: !r.edit },
        width: DIALOG_WIDTH.md,
      })
      .afterClosed.subscribe((saved) => this.afterDialog(saved, item ? 'تم حفظ البند' : 'أُضيف البند'));
  }

  protected move(m: Meeting, a: AgendaItem, delta: -1 | 1): void {
    const ids = m.agenda.map((x) => x.id);
    const next = moveInOrder(ids, a.id, delta);
    if (next === ids) return;
    this.run(this.api.reorderAgenda(m.id, next, m.version), null);
  }

  protected removeItem(m: Meeting, a: AgendaItem): void {
    this.confirm
      .confirm({ title: 'حذف البند', message: `حذف البند «${a.title || a.workItemRef || ''}» من جدول الأعمال؟`, confirmText: 'حذف', danger: true })
      .subscribe((ok) => {
        if (ok) this.run(this.api.removeAgendaItem(m.id, a.id, m.version), 'حُذف البند');
      });
  }

  /** Participants and project members, by name: who may present an item (R4). */
  private presenters(m: Meeting): readonly { id: string; name: string }[] {
    const ids = new Set([...m.participants.map((p) => p.userId), ...(this.project()?.members.map((x) => x.userId) ?? [])]);
    const named = new Map(m.participants.map((p) => [p.userId, p.userName]));
    return [...ids].map((id) => ({ id, name: named.get(id) || this.users.nameOf(id) })).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }

  /** A dialog closed: show what it saved, or read again when it gave up after a conflict. */
  private afterDialog(saved: Meeting | undefined, message: string): void {
    if (saved) {
      this.meeting.set(saved);
      this.toast.success(message);
    } else {
      this.resource.reload();
    }
  }

  /** Runs a write that answers the meeting; a conflict (409/412) reads the fresh copy. */
  private run(request$: Observable<Meeting>, message: string | null): void {
    this.busy.set(true);
    request$.subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.meeting.set(saved);
        if (message) this.toast.success(message);
      },
      error: (e: unknown) => this.failed(e),
    });
  }

  private failed(e: unknown): void {
    this.busy.set(false);
    if (isApiError(e) && (e.status === 409 || e.status === 412 || e.status === 422)) this.resource.reload();
  }
}
