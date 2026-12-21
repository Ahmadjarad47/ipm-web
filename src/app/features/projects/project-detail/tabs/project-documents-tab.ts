import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { DocumentsApi, DocumentTypeStore } from '@domain/documents/document.api';
import { DocumentSummary, ProjectDocument, sortDocuments } from '@domain/documents/document.models';
import { ProjectSummary } from '@domain/projects/project.models';
import { UserLookup } from '@domain/users/user.api';
import { AppDatePipe } from '@shared/pipes/pipes';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { DocumentFormData, DocumentFormDialog } from '../../../documents/document-form-dialog';

/** «المستندات» tab of a project: its documents by latest change, filtered by type or title, and a new one with `documents.manage`. */
@Component({
  selector: 'app-project-documents-tab',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, RouterLink, EmptyState, ErrorState, Icon, Skeleton, AppDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="filters" role="search" aria-label="تصفية المستندات">
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>بحث</mat-label>
        <input matInput id="pd-q" type="search" placeholder="بحث في العناوين" [value]="query()" (input)="query.set($any($event.target).value)" />
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>النوع</mat-label>
        <mat-select id="pd-type" [value]="typeId()" (selectionChange)="typeId.set($event.value)">
          <mat-option [value]="null">كل الأنواع</mat-option>
          @for (t of types(); track t.id) { <mat-option [value]="t.id">{{ t.name }}</mat-option> }
        </mat-select>
      </mat-form-field>
      <span class="spacer"></span>
      @if (canManage()) {
        <button type="button" mat-flat-button (click)="create()"><app-icon name="plus" [size]="14" /> مستند جديد</button>
      }
    </div>

    @if (documents.error()) {
      <app-error-state title="تعذّر تحميل المستندات" (retry)="documents.reload()" />
    } @else if (documents.isLoading() && !documents.value().length) {
      <app-skeleton variant="table" [count]="3" />
    } @else if (!shown().length) {
      <app-empty-state icon="file" [title]="documents.value().length ? 'لا توجد مستندات مطابقة' : 'لا توجد مستندات بعد'"
        [text]="!documents.value().length && canManage() ? 'أنشئ مستندًا للمحاضر والمواصفات والتقارير، وأرفق ملفاته.' : ''" />
    } @else {
      <div class="scroll">
        <table class="dtable">
          <caption class="sr-only">مستندات المشروع</caption>
          <thead>
            <tr>
              <th scope="col">المستند</th>
              <th scope="col">النوع</th>
              <th scope="col">الكاتب</th>
              <th scope="col">أُنشئ</th>
              <th scope="col">آخر تعديل</th>
              <th scope="col" class="num">المرفقات</th>
            </tr>
          </thead>
          <tbody>
            @for (d of shown(); track d.id) {
              <tr>
                <td><a [routerLink]="['/documents', d.id]" dir="auto">{{ d.title }}</a></td>
                <td>{{ d.typeName || '—' }}</td>
                <td>{{ d.authorName || users.nameOf(d.authorId) }}</td>
                <td class="nowrap">{{ d.createdAt | appDate }}</td>
                <td class="nowrap">{{ d.updatedAt | appDate }}</td>
                <td class="num">
                  @if (d.attachmentCount) { <span class="att"><app-icon name="paperclip" [size]="13" /> <span class="ltr">{{ d.attachmentCount }}</span></span> } @else { — }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-3); }
    .filters { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-3); }
    .filters mat-form-field { inline-size: min(100%, 220px); }
    .scroll { overflow-x: auto; }
    .dtable { inline-size: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .dtable th, .dtable td { padding: var(--s-2) var(--s-3); border-bottom: 1px solid var(--c-border); text-align: start; vertical-align: middle; }
    .dtable th { color: var(--c-text-2); font-weight: 600; background: var(--c-surface-2); }
    .dtable .num { text-align: end; }
    .att { display: inline-flex; align-items: center; gap: 4px; }
    .nowrap { white-space: nowrap; }
  `,
})
export class ProjectDocumentsTab {
  private readonly api = inject(DocumentsApi);
  private readonly auth = inject(AuthService);
  private readonly typeStore = inject(DocumentTypeStore);
  protected readonly users = inject(UserLookup);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly project = input.required<ProjectSummary>();

  protected readonly query = signal('');
  protected readonly typeId = signal<string | null>(null);
  protected readonly canManage = computed(() => !this.project().archived && this.auth.can('documents.manage', this.project().id));
  protected readonly types = computed(() => [...this.typeStore.items()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ar')));

  protected readonly documents = rxResource({
    params: () => this.project().id,
    stream: ({ params }) => this.api.forProject(params),
    defaultValue: [] as readonly DocumentSummary[],
  });
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    const type = this.typeId();
    return sortDocuments(this.documents.value()).filter((d) => (!type || d.typeId === type) && (!q || d.title.toLowerCase().includes(q)));
  });

  protected create(): void {
    this.dialog
      .open<DocumentFormDialog, DocumentFormData, ProjectDocument | true>(DocumentFormDialog, { data: { projectId: this.project().id, document: null }, width: DIALOG_WIDTH.lg })
      .afterClosed.subscribe((created) => {
        if (!created || created === true) return;
        this.toast.success('تم إنشاء المستند');
        void this.router.navigate(['/documents', created.id]);
      });
  }
}
