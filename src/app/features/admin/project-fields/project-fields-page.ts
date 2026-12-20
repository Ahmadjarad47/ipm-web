import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectFieldsApi, ProjectFieldsStore } from '@domain/projects/project-fields.api';
import { RoleLookup } from '@domain/users/user.api';
import { FIELD_TYPE_LABELS, ProjectFieldDefinition, ProjectFieldSave, ProjectFieldSection } from '@domain/projects/project-fields.models';
import { Badge } from '@shared/ui/badge/badge';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { ActiveToggle } from '../shared/active-toggle';
import { AdminNotice } from '../shared/admin-notice';
import { FieldDialog, FieldDialogData, SectionDialog, SectionDialogData } from './field-dialogs';

/** The organisation-wide project fields and their sections (`settings.manage`). Nothing is deleted: deactivate instead. */
@Component({
  selector: 'app-project-fields-page',
  imports: [MatButton, MatCard, MatCardContent, PageHeader, Icon, Badge, Skeleton, ErrorState, ActiveToggle, AdminNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../shared/admin-table.scss',
  template: `
    <app-page-header title="حقول المشاريع" subtitle="حقول إضافية تظهر لكل المشاريع في بطاقة «معلومات المشروع»، مقسّمة حسب الأقسام." />

    <div class="stack">
      <app-admin-notice>مفتاح الحقل ونوعه ثابتان بعد الإنشاء. لا يمكن إزالة خيار تستخدمه المشاريع؛ عطّل الحقل أو غيّر نص الخيار فقط.</app-admin-notice>

      @if (store.error() && !catalog().fields.length && !catalog().sections.length) {
        <mat-card appearance="outlined"><app-error-state title="تعذّر تحميل حقول المشاريع" (retry)="store.reload()" /></mat-card>
      } @else if (store.loading() && !catalog().fields.length && !catalog().sections.length) {
        <app-skeleton variant="table" [count]="4" />
      } @else {
        <mat-card appearance="outlined" aria-labelledby="pf-sections">
          <mat-card-content class="row">
            <h2 class="section-title" id="pf-sections">الأقسام</h2>
            <span class="spacer"></span>
            <button type="button" mat-stroked-button (click)="openSection(null)"><app-icon name="plus" [size]="14" /> قسم جديد</button>
          </mat-card-content>
          <div class="scroll">
            <table class="atable">
              <caption class="sr-only">أقسام حقول المشاريع</caption>
              <thead>
                <tr>
                  <th scope="col">القسم</th>
                  <th scope="col" class="num">الحقول</th>
                  <th scope="col" class="num">الترتيب</th>
                  <th scope="col" class="num">نشط</th>
                  <th scope="col"><span class="sr-only">إجراءات</span></th>
                </tr>
              </thead>
              <tbody>
                @for (s of sections(); track s.id) {
                  <tr [class.muted]="!s.active">
                    <td>{{ s.name }}</td>
                    <td class="num">{{ fieldCount(s.id) }}</td>
                    <td class="num">{{ s.sortOrder }}</td>
                    <td class="num"><app-active-toggle [checked]="s.active" [label]="'تفعيل ' + s.name" (toggled)="setSectionActive(s, $event)" /></td>
                    <td class="actions"><button type="button" mat-button (click)="openSection(s)" [attr.aria-label]="'تعديل ' + s.name"><app-icon name="edit" [size]="15" /> تعديل</button></td>
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="muted">لا توجد أقسام. الحقول بدون قسم تظهر تحت «عام».</td></tr>
                }
              </tbody>
            </table>
          </div>
        </mat-card>

        <mat-card appearance="outlined" aria-labelledby="pf-fields">
          <mat-card-content class="row">
            <h2 class="section-title" id="pf-fields">الحقول</h2>
            <span class="spacer"></span>
            <button type="button" mat-flat-button (click)="openField(null)"><app-icon name="plus" [size]="14" /> حقل جديد</button>
          </mat-card-content>
          <div class="scroll">
            <table class="atable">
              <caption class="sr-only">حقول المشاريع</caption>
              <thead>
                <tr>
                  <th scope="col">الحقل</th>
                  <th scope="col">المفتاح</th>
                  <th scope="col">النوع</th>
                  <th scope="col">القسم</th>
                  <th scope="col" class="num">الترتيب</th>
                  <th scope="col" class="num">نشط</th>
                  <th scope="col"><span class="sr-only">إجراءات</span></th>
                </tr>
              </thead>
              <tbody>
                @for (f of fields(); track f.id) {
                  <tr [class.muted]="!f.active">
                    <td>
                      {{ f.label }}
                      @if (f.required) { <app-badge tone="gold">مطلوب</app-badge> }
                    </td>
                    <td><span class="ltr">{{ f.key }}</span></td>
                    <td>
                      {{ typeLabels[f.type] }}
                      @if (f.multiple) { <app-badge tone="info">متعدد</app-badge> }
                      @if (f.type === 'select') { <small class="muted">({{ f.options.length }} خيارات)</small> }
                      @if (f.type === 'user' && f.grantsRoleId) { <small class="muted">يعطي دور «{{ roleName(f.grantsRoleId) }}»</small> }
                    </td>
                    <td>{{ sectionName(f.sectionId) }}</td>
                    <td class="num">{{ f.sortOrder }}</td>
                    <td class="num"><app-active-toggle [checked]="f.active" [label]="'تفعيل ' + f.label" (toggled)="setFieldActive(f, $event)" /></td>
                    <td class="actions"><button type="button" mat-button (click)="openField(f)" [attr.aria-label]="'تعديل ' + f.label"><app-icon name="edit" [size]="15" /> تعديل</button></td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="muted">لا توجد حقول بعد.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </mat-card>
      }
    </div>
  `,
})
export class ProjectFieldsPage {
  protected readonly store = inject(ProjectFieldsStore);
  private readonly api = inject(ProjectFieldsApi);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly roles = inject(RoleLookup);

  protected readonly typeLabels = FIELD_TYPE_LABELS;
  protected readonly catalog = this.store.catalog;
  protected readonly sections = computed(() => [...this.catalog().sections].sort((a, b) => a.sortOrder - b.sortOrder));
  protected readonly fields = computed(() => [...this.catalog().fields].sort((a, b) => a.sortOrder - b.sortOrder));

  constructor() {
    // Admins see the latest definitions, not the copy cached at sign-in.
    this.store.reload();
  }

  protected fieldCount(sectionId: string): number {
    return this.catalog().fields.filter((f) => f.sectionId === sectionId).length;
  }

  protected roleName(id: string): string {
    return this.roles.get(id)?.name ?? '—';
  }

  protected sectionName(id: string | null): string {
    if (!id) return 'عام';
    return this.catalog().sections.find((s) => s.id === id)?.name ?? '—';
  }

  private nextOrder(list: readonly { readonly sortOrder: number }[]): number {
    return list.reduce((max, x) => Math.max(max, x.sortOrder), 0) + 1;
  }

  protected openSection(section: ProjectFieldSection | null): void {
    this.dialog
      .open<SectionDialog, SectionDialogData, ProjectFieldSection>(SectionDialog, { data: { section, nextOrder: this.nextOrder(this.catalog().sections) }, width: DIALOG_WIDTH.sm })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success('تم حفظ القسم');
        this.store.reload();
      });
  }

  protected openField(field: ProjectFieldDefinition | null): void {
    this.dialog
      .open<FieldDialog, FieldDialogData, ProjectFieldDefinition>(FieldDialog, {
        data: { field, sections: this.sections(), nextOrder: this.nextOrder(this.catalog().fields) },
        width: DIALOG_WIDTH.md,
      })
      .afterClosed.subscribe((saved) => {
        if (saved) this.toast.success(field ? 'تم حفظ الحقل' : 'تم إنشاء الحقل');
        this.store.reload();
      });
  }

  protected setSectionActive(s: ProjectFieldSection, active: boolean): void {
    this.store.afterWrite(this.api.updateSection(s.id, { name: s.name, sortOrder: s.sortOrder, active }, s.version)).subscribe({
      next: () => this.toast.success(active ? 'تم تفعيل القسم' : 'تم تعطيل القسم'),
      error: () => this.store.reload(),
    });
  }

  protected setFieldActive(f: ProjectFieldDefinition, active: boolean): void {
    const { id: _id, version, ...rest } = f;
    const body: ProjectFieldSave = { ...rest, active };
    this.store.afterWrite(this.api.updateField(f.id, body, version)).subscribe({
      next: () => this.toast.success(active ? 'تم تفعيل الحقل' : 'تم تعطيل الحقل'),
      error: () => this.store.reload(),
    });
  }
}
