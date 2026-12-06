import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectLookup } from '@domain/projects/project.api';
import { RoleLookup, RolesApi } from '@domain/users/user.api';
import { Role } from '@domain/users/user.models';
import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { Badge } from '@shared/ui/badge/badge';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { AdminNotice } from '../shared/admin-notice';
import { RoleDialog, RoleDialogData } from './role-dialog';

@Component({
  selector: 'app-roles-tab',
  imports: [MatButton, MatCard, MatCardContent, Badge, Icon, EmptyState, AdminNotice, Skeleton, ErrorState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <div class="row">
        <app-admin-notice class="grow">المنع الصريح يتغلّب على المنح. أدوار المشروع تسري فقط داخل المشاريع التي أُسندت فيها.</app-admin-notice>
        <button type="button" mat-flat-button (click)="open(null)"><app-icon name="plus" [size]="16" /> دور جديد</button>
      </div>
      @if (roles.error()) {
        <app-error-state title="تعذّر تحميل الأدوار" (retry)="roles.reload()" />
      } @else if (roles.loading() && !roles.items().length) {
        <app-skeleton variant="card" [count]="3" />
      } @else if (!roles.items().length) {
        <app-empty-state icon="shield" title="لا توجد أدوار" />
      } @else {
        <div class="grid grid--3">
          @for (r of roles.items(); track r.id) {
            <mat-card appearance="outlined" class="role">
              <mat-card-content class="stack">
                <div class="row">
                  <h3>{{ r.name }}</h3>
                  <span class="spacer"></span>
                  <button type="button" mat-button (click)="open(r)" [disabled]="opening() === r.id" [attr.aria-busy]="opening() === r.id ? 'true' : null"
                    [attr.aria-label]="'تعديل الدور ' + r.name"><app-icon name="edit" [size]="15" /> تعديل</button>
                  <button type="button" mat-button class="del" [attr.aria-disabled]="deleteBlock(r) ? 'true' : null"
                    [attr.aria-describedby]="deleteBlock(r) ? 'del-hint-' + r.id : null" (click)="remove(r)" [attr.aria-label]="'حذف الدور ' + r.name">
                    <app-icon [name]="deleteBlock(r) ? 'lock' : 'trash'" [size]="15" /> حذف
                  </button>
                </div>
                @if (deleteBlock(r); as why) {
                  <p class="muted why" [id]="'del-hint-' + r.id">{{ why }}</p>
                }
                <span class="ltr muted">{{ r.key }}</span>
                @if (r.description) {
                  <p class="muted">{{ r.description }}</p>
                }
                <div class="row">
                  <app-badge [tone]="r.scope === 'system' ? 'info' : 'gold'">{{ r.scope === 'system' ? 'نظام' : 'مشروع' }}</app-badge>
                  @if (r.builtIn) {
                    <app-badge tone="neutral">مدمج</app-badge>
                  }
                  <app-badge tone="emerald">{{ permissionTotal(r) }} صلاحية</app-badge>
                  <app-badge tone="info">يستخدمه {{ usage(r) }} {{ usage(r) === 1 ? 'مستخدم' : 'مستخدمًا' }}</app-badge>
                  @if (r.denied.length) {
                    <app-badge tone="danger">{{ r.denied.length }} ممنوعة</app-badge>
                  }
                </div>
              </mat-card-content>
            </mat-card>
          }
        </div>
      }
    </div>
  `,
  styles: `
    h3 { font-size: var(--fs-lg); color: var(--c-emerald-900); }
    .grow { flex: 1; min-width: min(100%, 260px); }
    .role .stack { gap: var(--s-2); }
    .stack > .row { flex-wrap: wrap; }
    .why { font-size: var(--fs-xs); }
    .del[aria-disabled='true'] { opacity: 0.55; cursor: not-allowed; }
  `,
})
export class RolesTab {
  protected readonly roles = inject(RoleLookup);
  private readonly dialog = inject(DialogService);
  private readonly projects = inject(ProjectLookup);
  private readonly api = inject(RolesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  /** roleId -> distinct users holding it through project memberships (the server counts only system-role holders). */
  private readonly projectHolders = computed(() => {
    const holders = new Map<string, Set<string>>();
    for (const p of this.projects.items()) {
      for (const m of p.members) holders.set(m.roleId, (holders.get(m.roleId) ?? new Set<string>()).add(m.userId));
    }
    return holders;
  });

  /** roleId whose full record is being fetched for the edit dialog. */
  protected readonly opening = signal<string | null>(null);

  protected usage(role: Role): number {
    return role.scope === 'system' ? (role.userCount ?? 0) : (this.projectHolders().get(role.id)?.size ?? 0);
  }

  protected permissionTotal(role: Role): number {
    return role.permissionCount ?? role.permissions.length;
  }

  /** Visible reason the role cannot be deleted, or `null` when it can. */
  protected deleteBlock(role: Role): string | null {
    if (role.builtIn) return 'الدور المدمج لا يُحذف، ويمكن تعديله فقط.';
    return this.usage(role) > 0 ? 'لا يمكن حذف دور مستخدم. أزله من حامليه أولًا.' : null;
  }

  protected remove(role: Role): void {
    if (this.deleteBlock(role)) return;
    this.confirm
      .confirm({ title: 'حذف الدور', message: `سيُحذف الدور «${role.name}». لا يمكن التراجع.`, confirmText: 'حذف', danger: true })
      .subscribe((ok) => {
        if (!ok) return;
        this.api.remove(role.id).subscribe({
          next: () => {
            this.toast.success('تم حذف الدور');
            this.roles.reload();
          },
          // The server may refuse (roles with history are deactivated instead); the interceptor already toasted the reason.
          error: (e: unknown) => {
            if (isApiError(e) && e.status === 409) this.roles.reload();
          },
        });
      });
  }

  protected open(role: Role | null): void {
    // The list rows carry counts only; editing needs the full role (permissions, denied, current version), or saving would wipe them.
    if (!role) return this.openDialog(null);
    this.opening.set(role.id);
    // On failure the HTTP interceptor already shows the error toast; only the busy state needs clearing.
    this.api.getById(role.id).subscribe({
      next: (full) => {
        this.opening.set(null);
        this.openDialog(full);
      },
      error: () => this.opening.set(null),
    });
  }

  private openDialog(role: Role | null): void {
    this.dialog.open<RoleDialog, RoleDialogData, Role>(RoleDialog, {
      data: { role },
      width: DIALOG_WIDTH.lg,
    });
  }
}
