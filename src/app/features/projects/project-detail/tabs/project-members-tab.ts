import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelect, MatSelectChange, MatSelectModule } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';
import { Observable } from 'rxjs';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { DepartmentLookup } from '@domain/departments/department.api';
import { ProjectsApi } from '@domain/projects/project.api';
import { ProjectDepartment, ProjectMember, ProjectMembersResult, ProjectSummary } from '@domain/projects/project.models';
import { RoleLookup, UserLookup } from '@domain/users/user.api';
import { Badge } from '@shared/ui/badge/badge';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { Icon } from '@shared/ui/icon/icon';
import { MemberWarningsData, MemberWarningsDialog } from '../member-warnings-dialog';
import { departmentChoices, extraRoleChoices, membersVia, sameIds, withExtraRoles, withMainRole } from '../member-roles';

/** Inline error: `userId` ties it to a row; `null` means the add form / whole list; `dept:<id>` / `dept:` a department row / form. */
interface MemberError {
  readonly key: string | null;
  readonly message: string;
}

let nextId = 0;

@Component({
  selector: 'app-project-members-tab',
  imports: [MatButtonModule, MatFormFieldModule, MatSelectModule, MatTooltip, Badge, Icon, EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (project().members.length) {
      <ul class="members">
        @for (m of project().members; track m.userId) {
          <li>
            <div class="who">
              <strong>{{ nameOf(m.userId) }}</strong>
              <span class="muted">{{ titleOf(m.userId) }}</span>
              @if (m.viaDepartmentId) {
                <app-badge tone="info">عن طريق قسم {{ departmentName(m.viaDepartmentId) }}</app-badge>
              }
            </div>
            <span class="spacer"></span>
            @if (canManage()) {
              <mat-form-field class="role" subscriptSizing="dynamic">
                <mat-label>الدور</mat-label>
                <mat-select [value]="m.roleId" [aria-label]="'دور ' + nameOf(m.userId)" [disabled]="saving()" (selectionChange)="changeRole(m, $event)">
                  @for (r of projectRoles(); track r.id) {
                    <mat-option [value]="r.id">{{ r.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field class="extra" subscriptSizing="dynamic">
                <mat-label>أدوار إضافية</mat-label>
                <mat-select #extra multiple [value]="m.extraRoleIds ?? []" [aria-label]="'أدوار إضافية لـ ' + nameOf(m.userId)" [disabled]="saving()"
                  (openedChange)="$event || saveExtraRoles(m, extra)">
                  @for (r of extraChoices(m.roleId); track r.id) {
                    <mat-option [value]="r.id">{{ r.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              @if (m.userId !== project().ownerId) {
                <button type="button" mat-icon-button [disabled]="saving()" [attr.aria-label]="'إزالة ' + nameOf(m.userId)" [matTooltip]="'إزالة ' + nameOf(m.userId)" (click)="remove(m)">
                  <app-icon name="trash" [size]="16" />
                </button>
              } @else {
                <span class="owner-lock">
                  <button type="button" mat-icon-button disabled [attr.aria-label]="'لا يمكن إزالة ' + nameOf(m.userId)" [attr.aria-describedby]="uid + '-owner-' + m.userId">
                    <app-icon name="lock" [size]="16" />
                  </button>
                  <span class="muted owner" [id]="uid + '-owner-' + m.userId">مالك المشروع؛ غيّر المالك من «تعديل المشروع» أولًا لإزالته.</span>
                </span>
              }
            } @else {
              <span class="role-name">{{ roleName(m.roleId) }}</span>
              @if (m.extraRoleIds?.length) {
                <span class="muted extra-names">+ {{ roleNames(m.extraRoleIds) }}</span>
              }
            }
            @if (rowError(m.userId); as msg) {
              <p class="error row-error" role="alert">{{ msg }}</p>
            }
          </li>
        }
      </ul>
    } @else {
      <app-empty-state icon="users" title="لا يوجد أعضاء" text="أضف أعضاء ليتمكنوا من الوصول إلى المشروع." />
    }

    @if (canManage()) {
      <div class="add card-body">
        <mat-form-field>
          <mat-label>إضافة عضو</mat-label>
          <mat-select [id]="uid + '-user'" [value]="newUser()" (selectionChange)="newUser.set($event.value)">
            <mat-option value="">اختر مستخدمًا</mat-option>
            @for (u of candidates(); track u.id) {
              <mat-option [value]="u.id">{{ u.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>الدور (أدوار المشروع فقط)</mat-label>
          <mat-select [id]="uid + '-role'" [value]="newRole()" (selectionChange)="newRole.set($event.value)">
            <mat-option value="">اختر دورًا</mat-option>
            @for (r of projectRoles(); track r.id) {
              <mat-option [value]="r.id">{{ r.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <button type="button" mat-flat-button [disabled]="!newUser() || !newRole() || saving()" (click)="add()">
          <app-icon name="plus" [size]="16" /> إضافة
        </button>
        @if (rowError(null); as msg) {
          <p class="error add-error" role="alert">{{ msg }}</p>
        }
      </div>
    }

    @if (project().departments.length || canManage()) {
      <section class="depts" [attr.aria-labelledby]="uid + '-depts'">
        <h3 class="section-title" [id]="uid + '-depts'">الأقسام الأعضاء</h3>
        <p class="muted hint">كل موظف نشط في القسم يصبح عضوًا بالدور المحدد، ومن ينضم إلى القسم لاحقًا يُضاف تلقائيًا. إزالة القسم تُزيل من أُضيفوا عن طريقه فقط.</p>
        @if (project().departments.length) {
          <ul class="members">
            @for (d of project().departments; track d.departmentId) {
              <li>
                <div class="who">
                  <strong>{{ departmentName(d.departmentId) }}</strong>
                  <span class="muted">{{ viaCount(d.departmentId) }} عضو عن طريقه</span>
                </div>
                <span class="spacer"></span>
                @if (canManage()) {
                  <mat-form-field class="role" subscriptSizing="dynamic">
                    <mat-label>الدور</mat-label>
                    <mat-select [value]="d.roleId" [aria-label]="'دور قسم ' + departmentName(d.departmentId)" [disabled]="saving()" (selectionChange)="changeDepartmentRole(d, $event)">
                      @for (r of projectRoles(); track r.id) {
                        <mat-option [value]="r.id">{{ r.name }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <button type="button" mat-icon-button [disabled]="saving()" [attr.aria-label]="'إزالة قسم ' + departmentName(d.departmentId)" [matTooltip]="'إزالة القسم'" (click)="removeDepartment(d)">
                    <app-icon name="trash" [size]="16" />
                  </button>
                } @else {
                  <span class="role-name">{{ roleName(d.roleId) }}</span>
                }
                @if (rowError('dept:' + d.departmentId); as msg) {
                  <p class="error row-error" role="alert">{{ msg }}</p>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="muted">لا توجد أقسام أعضاء في هذا المشروع.</p>
        }
        @if (canManage()) {
          <div class="add card-body">
            <mat-form-field>
              <mat-label>إضافة قسم</mat-label>
              <mat-select [id]="uid + '-dept'" [value]="newDept()" (selectionChange)="newDept.set($event.value)">
                <mat-option value="">اختر قسمًا</mat-option>
                @for (d of deptCandidates(); track d.id) {
                  <mat-option [value]="d.id">{{ d.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field>
              <mat-label>دور موظفي القسم</mat-label>
              <mat-select [id]="uid + '-dept-role'" [value]="newDeptRole()" (selectionChange)="newDeptRole.set($event.value)">
                <mat-option value="">اختر دورًا</mat-option>
                @for (r of projectRoles(); track r.id) {
                  <mat-option [value]="r.id">{{ r.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <button type="button" mat-flat-button [disabled]="!newDept() || !newDeptRole() || saving()" (click)="addDepartment()">
              <app-icon name="plus" [size]="16" /> إضافة القسم
            </button>
            @if (rowError('dept:'); as msg) {
              <p class="error add-error" role="alert">{{ msg }}</p>
            }
          </div>
        }
      </section>
    }
  `,
  styles: `
    .members { list-style: none; margin: 0; padding: 0; }
    .members li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); padding: var(--s-3) 0; border-bottom: 1px solid var(--c-border); }
    .who { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
    .who .muted { font-size: var(--fs-sm); }
    .role { width: 180px; max-width: 100%; }
    .extra { width: 220px; max-width: 100%; }
    .role-name { font-weight: 600; color: var(--c-emerald-700); }
    .extra-names { font-size: var(--fs-sm); }
    .owner-lock { display: inline-flex; align-items: center; gap: var(--s-1); }
    .owner { font-size: var(--fs-sm); max-inline-size: 260px; }
    .row-error { flex-basis: 100%; margin: 0; }
    .add-error { flex-basis: 100%; margin: 0; }
    .error { color: var(--c-danger); font-size: var(--fs-sm); }
    .add { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; margin-top: var(--s-4); padding: var(--s-4); background: var(--c-surface-2); border-radius: var(--r-md); }
    .add mat-form-field { min-width: min(100%, 200px); }
    .who { min-inline-size: 0; overflow-wrap: anywhere; }
    .depts { margin-block-start: var(--s-6); display: grid; gap: var(--s-2); }
    .depts .section-title { margin: 0; }
    .hint { margin: 0; font-size: var(--fs-sm); }
    @media (max-width: 768px) {
      .role, .extra { flex: 1 1 100%; }
      .add mat-form-field, .add button { flex: 1 1 100%; }
    }
  `,
})
export class ProjectMembersTab {
  readonly project = input.required<ProjectSummary>();
  /** Emitted after a successful save so the page reloads the project (new version). */
  readonly changed = output<void>();

  private readonly api = inject(ProjectsApi);
  private readonly users = inject(UserLookup);
  private readonly roles = inject(RoleLookup);
  private readonly departments = inject(DepartmentLookup);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(DialogService);

  protected readonly uid = `pm${++nextId}`;
  protected readonly saving = signal(false);
  protected readonly newUser = signal('');
  protected readonly newRole = signal('');
  protected readonly newDept = signal('');
  protected readonly newDeptRole = signal('');
  private readonly errors = signal<readonly MemberError[]>([]);

  protected readonly canManage = computed(() => !this.project().archived && this.auth.can('projects.members.manage', this.project().id));
  /** Only project-scope roles may be granted here (FR-PRJ-05); system roles never apply to a project member. */
  protected readonly projectRoles = computed(() => this.roles.items().filter((r) => r.scope === 'project'));
  protected readonly candidates = computed(() => {
    const taken = new Set(this.project().members.map((m) => m.userId));
    return this.users.items().filter((u) => u.active && !taken.has(u.id));
  });
  protected readonly deptCandidates = computed(() => departmentChoices(this.departments.items(), this.project().departments));

  protected rowError(key: string | null): string | null {
    return this.errors().find((e) => e.key === key)?.message ?? null;
  }

  protected nameOf(id: string): string {
    return this.users.nameOf(id);
  }

  protected titleOf(id: string): string {
    return this.users.get(id)?.title ?? '';
  }

  protected roleName(id: string): string {
    return this.roles.get(id)?.name ?? '—';
  }

  protected roleNames(ids: readonly string[]): string {
    return ids.map((id) => this.roleName(id)).join('، ');
  }

  protected departmentName(id: string): string {
    return this.departments.nameOf(id);
  }

  protected viaCount(departmentId: string): number {
    return membersVia(this.project().members, departmentId, this.project().ownerId);
  }

  protected extraChoices(mainRoleId: string) {
    return extraRoleChoices(this.projectRoles(), mainRoleId);
  }

  protected changeRole(member: ProjectMember, event: MatSelectChange): void {
    const select = event.source;
    const roleId = event.value as string;
    this.save(
      this.project().members.map((m) => (m.userId === member.userId ? withMainRole(m, roleId) : m)),
      'تم تحديث دور العضو',
      member.userId,
      undefined,
      () => {
        select.value = member.roleId;
      },
    );
  }

  /** Saved when the multi-select closes, and only if the choice changed. */
  protected saveExtraRoles(member: ProjectMember, select: MatSelect): void {
    const chosen = (select.value as readonly string[] | null) ?? [];
    if (sameIds(chosen, member.extraRoleIds)) return;
    this.save(
      this.project().members.map((m) => (m.userId === member.userId ? withExtraRoles(m, chosen) : m)),
      'تم تحديث الأدوار الإضافية',
      member.userId,
      undefined,
      () => {
        select.value = member.extraRoleIds ?? [];
      },
    );
  }

  protected remove(member: ProjectMember): void {
    const before = this.project().members;
    const via = member.viaDepartmentId ? ` أُضيف عن طريق قسم «${this.departmentName(member.viaDepartmentId)}»، وقد يُضاف من جديد إن بقي القسم عضوًا.` : '';
    this.confirm
      .confirm({
        title: 'إزالة عضو',
        message: `سيفقد «${this.nameOf(member.userId)}» وصوله إلى هذا المشروع.${via} هل تريد المتابعة؟`,
        confirmText: 'إزالة',
        danger: true,
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.save(before.filter((m) => m.userId !== member.userId), null, member.userId, undefined, undefined, (result) => {
          this.toast.undoable(`تمت إزالة «${this.nameOf(member.userId)}»`, () => this.undoRemoval(result, before));
        });
      });
  }

  /** Re-adds the removed member by restoring the previous list (uses the version returned by the removal). */
  private undoRemoval(removed: ProjectMembersResult, before: readonly ProjectMember[]): void {
    this.saving.set(true);
    this.api.setMembers(removed.id, before, removed.version).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success('تم التراجع وإعادة العضو');
        this.auth.refreshSession().subscribe();
        this.changed.emit();
      },
      error: () => {
        this.saving.set(false);
        this.changed.emit();
      },
    });
  }

  protected add(): void {
    const userId = this.newUser();
    this.save([...this.project().members, { userId, roleId: this.newRole(), extraRoleIds: [] }], 'تمت إضافة العضو', null, () => {
      this.newUser.set('');
      this.newRole.set('');
    });
  }

  private save(
    members: readonly ProjectMember[],
    message: string | null,
    rowUserId: string | null,
    after?: () => void,
    onError?: () => void,
    onDone?: (result: ProjectMembersResult) => void,
  ): void {
    this.saving.set(true);
    this.errors.set([]);
    this.api.setMembers(this.project().id, members, this.project().version).subscribe({
      next: (result) => {
        this.saving.set(false);
        if (message) this.toast.success(message);
        after?.();
        onDone?.(result);
        this.auth.refreshSession().subscribe();
        this.changed.emit();
        if (result.warnings?.length) this.showWarnings(result);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        onError?.();
        this.showError(err, rowUserId, 'members');
        this.changed.emit();
      },
    });
  }

  // ---------- member departments (R9): the server turns them into individual memberships ----------

  protected addDepartment(): void {
    const next = [...this.project().departments, { departmentId: this.newDept(), roleId: this.newDeptRole() }];
    this.saveDepartments(next, 'تمت إضافة القسم وأعضائه', 'dept:', () => {
      this.newDept.set('');
      this.newDeptRole.set('');
    });
  }

  protected changeDepartmentRole(dept: ProjectDepartment, event: MatSelectChange): void {
    const select = event.source;
    const roleId = event.value as string;
    const next = this.project().departments.map((d) => (d.departmentId === dept.departmentId ? { ...d, roleId } : d));
    this.saveDepartments(next, 'تم تحديث دور القسم', `dept:${dept.departmentId}`, undefined, () => {
      select.value = dept.roleId;
    });
  }

  protected removeDepartment(dept: ProjectDepartment): void {
    const name = this.departmentName(dept.departmentId);
    const count = this.viaCount(dept.departmentId);
    this.confirm
      .confirm({
        title: 'إزالة قسم من المشروع',
        message: `سيُزال القسم «${name}»${count ? ` ومعه ${count} عضو أُضيفوا عن طريقه` : ''}. يبقى الأعضاء المضافون مباشرة ومالك المشروع. هل تريد المتابعة؟`,
        confirmText: 'إزالة',
        danger: true,
      })
      .subscribe((ok) => {
        if (!ok) return;
        const next = this.project().departments.filter((d) => d.departmentId !== dept.departmentId);
        this.saveDepartments(next, `تمت إزالة القسم «${name}»`, `dept:${dept.departmentId}`);
      });
  }

  private saveDepartments(departments: readonly ProjectDepartment[], message: string, errorKey: string, after?: () => void, onError?: () => void): void {
    this.run(this.api.setDepartments(this.project().id, departments, this.project().version), message, errorKey, 'departments', after, onError);
  }

  private run(request$: Observable<unknown>, message: string, errorKey: string, detailKey: string, after?: () => void, onError?: () => void): void {
    this.saving.set(true);
    this.errors.set([]);
    request$.subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success(message);
        after?.();
        // Membership may change the caller's own permissions in this project.
        this.auth.refreshSession().subscribe();
        this.changed.emit();
      },
      error: (err: unknown) => {
        this.saving.set(false);
        onError?.();
        this.showError(err, errorKey, detailKey);
        this.changed.emit();
      },
    });
  }

  private showError(err: unknown, key: string | null, detailKey: string): void {
    if (!isApiError(err)) return;
    if (err.status === 409 || err.status === 412) this.toast.error('تغيّر المشروع. أعد تحميل الصفحة وحاول مجددًا.');
    else this.errors.set([{ key, message: err.details?.[detailKey] ? `${err.message} (${err.details[detailKey]})` : err.message }]);
  }

  private showWarnings(result: ProjectMembersResult): void {
    const data: MemberWarningsData = { projectId: result.id, warnings: result.warnings ?? [] };
    this.dialog.open<MemberWarningsDialog, MemberWarningsData>(MemberWarningsDialog, { data, width: DIALOG_WIDTH.sm });
  }
}
