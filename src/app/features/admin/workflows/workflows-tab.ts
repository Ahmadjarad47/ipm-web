import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { PERMISSION_LABELS } from '@core/auth/permission-labels';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { StatusesApi, StatusLookup, WorkflowLookup, WorkflowsApi } from '@domain/workflow/workflow.api';
import { Status, Transition, TRANSITION_RULE_WHEN_LABELS } from '@domain/workflow/workflow.models';
import { RoleLookup } from '@domain/users/user.api';
import { HELP } from '@shared/help/help-texts';
import { Badge } from '@shared/ui/badge/badge';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { HelpTip } from '@shared/ui/help-tip/help-tip';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { Icon } from '@shared/ui/icon/icon';
import { ADMIN_HELP } from '../shared/admin-help';
import { AdminNotice } from '../shared/admin-notice';
import { errorEntries, fieldErrors, isConflict } from '../shared/api-errors';
import { ImpactPrompt } from '../shared/impact-dialog';
import { TransitionMatrix, TransitionToggle } from './transition-matrix';
import { TransitionRuleData, TransitionRuleDialog } from './transition-rule-dialog';

@Component({
  selector: 'app-workflows-tab',
  imports: [MatButton, MatCard, MatCardContent, MatChipsModule, MatFormFieldModule, MatSelectModule, Badge, Icon, EmptyState, AdminNotice, TransitionMatrix, HelpTip, Skeleton, ErrorState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './workflows-tab.scss',
  template: `
    <div class="stack">
      <app-admin-notice tone="warning">الأعمال الحالية تحتفظ بحالتها الحالية ولا تتأثر بتغيير سير العمل؛ التغييرات تحكم الانتقالات القادمة فقط.</app-admin-notice>

      @if (workflows.error()) {
        <app-error-state title="تعذّر تحميل مسارات العمل" (retry)="workflows.reload()" />
      } @else if (workflows.loading() && !workflows.items().length) {
        <app-skeleton variant="detail" [count]="4" />
      } @else if (!workflows.items().length) {
        <app-empty-state icon="flow" title="لا توجد مسارات عمل" text="تُنشأ المسارات مع بيانات النظام الأولية؛ تواصل مع مدير النظام إن كنت تتوقع مسارًا هنا." />
      } @else if (workflow(); as wf) {
        <mat-card appearance="outlined"><mat-card-content class="stack">
          <div class="form-grid">
            <mat-form-field>
              <mat-label>سير العمل</mat-label>
              <mat-select id="wf-pick" #pick [value]="wf.id" (selectionChange)="select($event.value, pick)">
                @for (w of workflows.items(); track w.id) {
                  <mat-option [value]="w.id">{{ w.name }}</mat-option>
                }
              </mat-select>
              <mat-hint><span class="ltr">{{ wf.key }}</span> · {{ wf.scope === 'project' ? 'للمشاريع' : 'للأعمال' }}</mat-hint>
            </mat-form-field>
            <mat-form-field>
              <mat-label>الحالة الابتدائية (واحدة بالضبط)</mat-label>
              <mat-select id="wf-init" [disabled]="!canManage()" [value]="initialId()" [errorStateMatcher]="initialMatcher" (selectionChange)="setInitial($event.value)">
                @for (s of members(); track s.id) {
                  <mat-option [value]="s.id">{{ s.name }}</mat-option>
                }
              </mat-select>
              <mat-error>{{ serverErrors()['initialStatusId'] }}</mat-error>
            </mat-form-field>
          </div>
          <app-help-tip [text]="scopeHelp" />

          <div>
            <h3 class="sub">حالات هذا المسار <app-help-tip [text]="categoryHelp" /></h3>
            <div class="chips">
              <mat-chip-set aria-label="حالات هذا المسار">
                @for (s of members(); track s.id) {
                  <mat-chip [style.--sw]="s.color" (removed)="removeStatus(s.id)">
                    <span class="dot"></span>{{ s.name }}
                    @if (s.id === initialId()) {
                      <app-badge tone="gold">ابتدائية</app-badge>
                    } @else if (canManage()) {
                      <button type="button" matChipRemove [attr.aria-label]="'إزالة ' + s.name"><app-icon name="close" [size]="12" /></button>
                    }
                  </mat-chip>
                }
              </mat-chip-set>
              @if (canManage() && available().length) {
                <mat-form-field class="add" subscriptSizing="dynamic">
                  <mat-label>إضافة حالة</mat-label>
                  <mat-select #add aria-label="إضافة حالة" (selectionChange)="addStatus($event.value, add)">
                    @for (s of available(); track s.id) {
                      <mat-option [value]="s.id">{{ s.name }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              }
            </div>
          </div>
        </mat-card-content></mat-card>

        <mat-card appearance="outlined" aria-labelledby="mx-title"><mat-card-content class="stack">
          <h3 class="section-title" id="mx-title">مصفوفة الانتقالات <app-help-tip [text]="blockedHelp" label="شرح قواعد الانتقال" /></h3>
          <app-transition-matrix [statuses]="members()" [transitions]="visibleTransitions()" [readonly]="!canManage()"
            (toggled)="toggle($event)" (editRule)="editRule($event)" />
        </mat-card-content></mat-card>

        <mat-card appearance="outlined" aria-labelledby="list-title"><mat-card-content class="stack">
          <h3 class="section-title" id="list-title">الانتقالات المسموحة ({{ visibleTransitions().length }})</h3>
          <ul class="tlist">
            @for (t of visibleTransitions(); track t.fromStatusId + t.toStatusId) {
              <li>
                <strong>{{ nameOf(t.fromStatusId) }}</strong> ← <strong>{{ nameOf(t.toStatusId) }}</strong>
                @for (b of badges(t); track b) {
                  <app-badge tone="gold">{{ b }}</app-badge>
                }
              </li>
            } @empty {
              <li class="muted">لا توجد انتقالات مسموحة بعد.</li>
            }
          </ul>
        </mat-card-content></mat-card>

        @if (canManage()) {
          <div class="row">
            <button type="button" mat-flat-button [disabled]="!dirty() || saving()" [attr.aria-busy]="saving() ? 'true' : null" (click)="save(wf.id, wf.version)">{{ saving() ? 'جارٍ الحفظ…' : 'حفظ سير العمل' }}</button>
            <button type="button" mat-stroked-button [disabled]="!dirty()" (click)="reset()">تراجع عن التغييرات</button>
            @if (dirty()) {
              <span class="muted">توجد تغييرات غير محفوظة.</span>
            }
          </div>
        }

        @if (serverMessage() || errorList().length) {
          <mat-card appearance="outlined" class="err-box" role="alert" aria-label="أخطاء الحفظ"><mat-card-content class="stack">
            @if (serverMessage(); as m) { <strong>{{ m }}</strong> }
            @if (errorList().length) {
              <ul>
                @for (e of errorList(); track e[0]) { <li>{{ e[1] }}</li> }
              </ul>
            }
            @if (conflictList().length) {
              <ul class="conflict-list" aria-label="الحالات التي عليها أعمال">
                @for (c of conflictList(); track c[0]) { <li><strong>«{{ c[0] }}»</strong>: {{ c[1] }}</li> }
              </ul>
              <p>انقل الأعمال أولًا إلى حالة أخرى باقية في المسار (من لوحة كانبان أو الإجراءات الجماعية)، ثم أعد حفظ المسار.</p>
            }
          </mat-card-content></mat-card>
        }
      }
    </div>
  `,
})
export class WorkflowsTab {
  protected readonly workflows = inject(WorkflowLookup);
  private readonly statuses = inject(StatusLookup);
  private readonly statusesApi = inject(StatusesApi);
  private readonly impact = inject(ImpactPrompt);
  protected readonly scopeHelp = ADMIN_HELP.workflowScope;
  protected readonly categoryHelp = HELP.statusCategory;
  protected readonly blockedHelp = HELP.blockedByOpenDependencies;
  protected readonly serverMessage = signal('');
  protected readonly serverErrors = signal<Readonly<Record<string, string>>>({});
  protected readonly conflictList = signal<readonly (readonly [string, string])[]>([]);
  /** 400 details that are not shown next to a control (statusIds, transitions, ...). */
  protected readonly errorList = computed(() => Object.entries(this.serverErrors()).filter(([k]) => k !== 'initialStatusId'));
  private readonly api = inject(WorkflowsApi);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly roles = inject(RoleLookup);

  protected readonly canManage = computed(() => this.auth.can('workflows.manage'));
  protected readonly saving = signal(false);

  private readonly selectedId = signal<string | null>(null);
  protected readonly workflow = computed(() => this.workflows.get(this.selectedId()) ?? this.workflows.items()[0]);

  // Draft state resets whenever the selected workflow (or its saved version) changes.
  protected readonly statusIds = linkedSignal<readonly string[]>(() => this.workflow()?.statusIds ?? []);
  protected readonly initialId = linkedSignal<string>(() => this.workflow()?.initialStatusId ?? '');
  protected readonly transitions = linkedSignal<readonly Transition[]>(() => this.workflow()?.transitions ?? []);
  protected readonly dirty = linkedSignal<boolean>(() => {
    this.workflow();
    return false;
  });

  protected readonly members = computed(() =>
    this.statusIds()
      .map((id) => this.statuses.get(id))
      .filter((s): s is Status => !!s),
  );

  protected readonly available = computed(() => {
    const scope = this.workflow()?.scope;
    const used = new Set(this.statusIds());
    return this.statuses.items().filter((s) => s.scope === scope && s.active && !used.has(s.id));
  });

  protected readonly visibleTransitions = computed(() => {
    const ids = new Set(this.statusIds());
    return this.transitions().filter((t) => ids.has(t.fromStatusId) && ids.has(t.toStatusId));
  });

  protected readonly initialMatcher: ErrorStateMatcher = { isErrorState: () => !!this.serverErrors()['initialStatusId'] };

  protected nameOf(id: string): string {
    return this.statuses.get(id)?.name ?? '—';
  }

  protected badges(t: Transition): string[] {
    return [
      ...(t.permission ? [`صلاحية: ${PERMISSION_LABELS[t.permission]}`] : []),
      ...(t.requiresAssignee ? ['يتطلب مكلَّفًا'] : []),
      ...(t.requiresApproval ? ['يتطلب موافقة'] : []),
      ...(t.blockedByOpenDependencies ? ['تمنعه اعتماديات مفتوحة'] : []),
      ...(t.rules ?? []).map((r) => `للدور «${this.roles.get(r.roleId)?.name ?? '—'}» ${TRANSITION_RULE_WHEN_LABELS[r.when]}`),
    ];
  }

  protected select(value: string, source: MatSelect): void {
    const current = this.workflow()?.id ?? '';
    if (value === current) return;
    if (!this.dirty()) {
      this.selectedId.set(value);
      return;
    }
    // Switching workflows resets the draft: ask first, and put the select back when the admin keeps editing.
    this.confirm
      .confirm({
        title: 'تغييرات غير محفوظة',
        message: 'لديك تغييرات لم تُحفظ في هذا المسار. إن انتقلت إلى مسار آخر فستُفقد. هل تريد المتابعة؟',
        confirmText: 'تجاهل التغييرات',
        danger: true,
      })
      .subscribe((ok) => {
        if (ok) this.selectedId.set(value);
        else source.value = current;
      });
  }

  protected setInitial(id: string): void {
    this.initialId.set(id);
    this.dirty.set(true);
  }

  protected addStatus(id: string, source: MatSelect): void {
    if (id) {
      this.statusIds.update((ids) => [...ids, id]);
      this.dirty.set(true);
    }
    source.value = null;
  }

  /** Preview the impact first, then drop the status (and its transitions) from the draft. */
  protected removeStatus(id: string): void {
    const name = this.nameOf(id);
    this.impact
      .confirm({
        title: 'إزالة حالة من المسار',
        intro: `ستُزال «${name}» من هذا المسار مع انتقالاتها. لا يُحفظ التغيير إلا بزر «حفظ سير العمل».`,
        kind: 'status',
        load: this.statusesApi.impact(id),
        guidance: 'إن وُجدت أعمال في هذه الحالة فسيرفض الخادم الحفظ: انقل الأعمال أولًا إلى حالة أخرى باقية في المسار.',
        confirmText: 'إزالة من المسار',
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.statusIds.update((ids) => ids.filter((i) => i !== id));
        this.transitions.update((list) => list.filter((t) => t.fromStatusId !== id && t.toStatusId !== id));
        this.dirty.set(true);
      });
  }

  protected toggle(change: TransitionToggle): void {
    const { fromStatusId, toStatusId, allowed } = change;
    this.transitions.update((list) => {
      const rest = list.filter((t) => !(t.fromStatusId === fromStatusId && t.toStatusId === toStatusId));
      return allowed ? [...rest, { fromStatusId, toStatusId }] : rest;
    });
    this.dirty.set(true);
  }

  protected editRule(transition: Transition): void {
    this.dialog
      .open<TransitionRuleDialog, TransitionRuleData, Transition>(TransitionRuleDialog, {
        data: { fromName: this.nameOf(transition.fromStatusId), toName: this.nameOf(transition.toStatusId), transition },
        width: DIALOG_WIDTH.sm,
      })
      .afterClosed.subscribe((updated) => {
        if (!updated) return;
        this.transitions.update((list) =>
          list.map((t) => (t.fromStatusId === updated.fromStatusId && t.toStatusId === updated.toStatusId ? updated : t)),
        );
        this.dirty.set(true);
      });
  }

  protected reset(): void {
    const wf = this.workflow();
    this.statusIds.set(wf?.statusIds ?? []);
    this.initialId.set(wf?.initialStatusId ?? '');
    this.transitions.set(wf?.transitions ?? []);
    this.dirty.set(false);
    this.clearErrors();
  }

  private clearErrors(): void {
    this.serverMessage.set('');
    this.serverErrors.set({});
    this.conflictList.set([]);
  }

  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  protected save(id: string, version: number): void {
    if (!this.statusIds().includes(this.initialId())) {
      this.toast.error('يجب أن تكون الحالة الابتدائية إحدى حالات المسار.');
      return;
    }
    this.saving.set(true);
    this.clearErrors();
    this.api
      .update(id, {
        statusIds: this.statusIds(),
        initialStatusId: this.initialId(),
        transitions: this.visibleTransitions(),
        version,
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toast.success('تم حفظ سير العمل');
          this.workflows.reload();
        },
        error: (e: unknown) => {
          this.saving.set(false);
          // Stale version: the interceptor toasted the message; reload so the draft resets to the fresh version.
          if (!isApiError(e)) return;
          if (e.status === 409) {
            this.workflows.reload();
          } else if (isConflict(e)) {
            // {statusName: count}: items (or projects) still sitting in a status the new definition removes.
            const noun = this.workflow()?.scope === 'project' ? 'مشروعًا' : 'عملًا';
            this.serverMessage.set(e.message);
            this.conflictList.set(errorEntries(e).map(([name, count]) => [name, /^\d+$/.test(count) ? `${count} ${noun}` : count] as const));
          } else {
            this.serverMessage.set(e.message);
            this.serverErrors.set(fieldErrors(e));
          }
        },
      });
  }
}
