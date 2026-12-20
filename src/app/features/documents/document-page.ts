import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@core/auth/auth.service';
import { PageTitle } from '@core/layout/title-strategy';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { DocumentsApi } from '@domain/documents/document.api';
import { ProjectDocument } from '@domain/documents/document.models';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';
import { FileAttachments, FileSource } from '@shared/domain-ui/file-attachments';
import { AppDatePipe } from '@shared/pipes/pipes';
import { Badge } from '@shared/ui/badge/badge';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { ActionsMenu, MenuAction } from '../projects/project-detail/actions-menu';
import { DocumentFormData, DocumentFormDialog } from './document-form-dialog';

/** A project document («المستند»): its text and files. `documents.view` reads and downloads, `documents.manage` writes (R6, R7). */
@Component({
  selector: 'app-document-page',
  imports: [MatButtonModule, MatCardModule, RouterLink, PageHeader, Badge, EmptyState, ErrorState, Skeleton, ActionsMenu, AppDatePipe, FileAttachments],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (notFound()) {
      <app-empty-state icon="file" title="غير موجود" text="المستند المطلوب غير موجود أو حُذف أو لا تملك صلاحية عرضه.">
        <a mat-stroked-button routerLink="/projects">العودة إلى المشاريع</a>
      </app-empty-state>
    } @else if (resource.error() && !doc()) {
      <app-error-state title="تعذّر تحميل المستند" (retry)="resource.reload()" />
    } @else if (doc(); as d) {
      <app-page-header [title]="d.title" [crumbs]="crumbs()">
        @if (d.typeName) { <app-badge tone="info">{{ d.typeName }}</app-badge> }
        @if (menuActions().length) {
          <app-actions-menu [items]="menuActions()" [disabled]="busy()" (select)="onMenu(d, $event)" />
        }
      </app-page-header>

      <div class="layout">
        <div class="main stack">
          <mat-card appearance="outlined" aria-labelledby="doc-body">
            <mat-card-content class="stack">
              <h2 class="section-title" id="doc-body">النص</h2>
              @if (d.body) {
                <div class="body" dir="auto">{{ d.body }}</div>
              } @else {
                <p class="muted">لا يوجد نص.</p>
              }
            </mat-card-content>
          </mat-card>
          <mat-card appearance="outlined" aria-labelledby="doc-files">
            <mat-card-content class="stack">
              <h2 class="section-title" id="doc-files">المرفقات</h2>
              <app-file-attachments [source]="source()" [canUpload]="canManage()" [canDownload]="canView()" [canDeleteAny]="canManage()"
                [withDescription]="false" ownerText="من المستند" (changed)="resource.reload()" />
            </mat-card-content>
          </mat-card>
        </div>
        <mat-card appearance="outlined" class="side" aria-labelledby="doc-info">
          <mat-card-content>
            <h2 class="section-title" id="doc-info">التفاصيل</h2>
            <dl class="kv">
              <dt>المشروع</dt>
              <dd><a [routerLink]="['/projects', d.projectId]" [queryParams]="{ tab: 'documents' }">{{ projectName() }}</a></dd>
              <dt>النوع</dt>
              <dd>{{ d.typeName || '—' }}</dd>
              <dt>الكاتب</dt>
              <dd>{{ d.authorName || users.nameOf(d.authorId) }}</dd>
              <dt>أُنشئ</dt>
              <dd>{{ d.createdAt | appDate: true }}</dd>
              <dt>آخر تعديل</dt>
              <dd>{{ d.updatedAt | appDate: true }}</dd>
            </dl>
          </mat-card-content>
        </mat-card>
      </div>
    } @else {
      <div class="stack">
        <app-skeleton variant="detail" [count]="2" />
        <app-skeleton variant="lines" [count]="6" />
      </div>
    }
  `,
  styles: `
    .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: var(--s-4); align-items: start; }
    @media (max-width: 960px) { .layout { grid-template-columns: 1fr; } }
    .body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; }
  `,
})
export class DocumentPage {
  /** Bound from the `:id` route param. */
  readonly id = input.required<string>();

  private readonly api = inject(DocumentsApi);
  private readonly auth = inject(AuthService);
  private readonly projects = inject(ProjectLookup);
  protected readonly users = inject(UserLookup);
  private readonly dialog = inject(DialogService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);

  protected readonly busy = signal(false);

  protected readonly resource = rxResource<ProjectDocument, string>({
    params: () => this.id(),
    stream: ({ params }) => this.api.get(params),
  });
  protected readonly doc = linkedSignal<ProjectDocument | undefined, ProjectDocument | undefined>({
    source: () => this.resource.value(),
    computation: (value, previous) => value ?? (previous?.value?.id === this.id() ? previous.value : undefined),
  });
  protected readonly notFound = computed(() => {
    const err = this.resource.error();
    if (!err) return false;
    const cause = (err as { cause?: unknown }).cause ?? err;
    return isApiError(cause) && (cause.status === 404 || cause.status === 403);
  });

  private readonly projectId = computed(() => this.doc()?.projectId ?? null);
  private readonly project = computed(() => this.projects.get(this.projectId()));
  protected readonly canView = computed(() => this.auth.can('documents.view', this.projectId()));
  protected readonly canManage = computed(() => !this.project()?.archived && this.auth.can('documents.manage', this.projectId()));
  protected readonly projectName = computed(() => {
    const p = this.project();
    return p ? `${p.code} — ${p.name}` : 'المشروع';
  });
  protected readonly crumbs = computed(() => {
    const d = this.doc();
    const p = this.project();
    return [
      { label: 'الرئيسية', link: '/dashboard' },
      { label: 'المشاريع', link: '/projects' },
      ...(d ? [{ label: p?.name ?? 'المشروع', link: `/projects/${d.projectId}` }, { label: d.title }] : []),
    ];
  });

  /** Only the document id drives the file list, so a new version of the document does not reload it. */
  private readonly docId = computed(() => this.doc()?.id ?? this.id());
  protected readonly source = computed<FileSource>(() => {
    const id = this.docId();
    return {
      key: `document:${id}`,
      list: () => this.api.attachments(id),
      upload: (files) => this.api.uploadAttachments(id, files),
      download: (fileId, inline) => this.api.downloadAttachment(id, fileId, inline),
      remove: (fileId) => this.api.deleteAttachment(id, fileId),
    };
  });

  protected readonly menuActions = computed<readonly MenuAction[]>(() =>
    this.canManage()
      ? [
          { key: 'edit', label: 'تعديل المستند', icon: 'edit' },
          { key: 'delete', label: 'حذف المستند', icon: 'trash', danger: true },
        ]
      : [],
  );

  constructor() {
    effect(() => {
      const d = this.doc();
      if (d) this.pageTitle.set(d.title);
    });
  }

  protected onMenu(d: ProjectDocument, key: string): void {
    if (key === 'edit') {
      this.dialog
        .open<DocumentFormDialog, DocumentFormData, ProjectDocument | true>(DocumentFormDialog, { data: { projectId: d.projectId, document: d }, width: DIALOG_WIDTH.lg })
        .afterClosed.subscribe((saved) => {
          if (saved) this.toast.success('تم حفظ المستند');
          this.resource.reload();
        });
    } else if (key === 'delete') {
      this.confirm
        .confirm({ title: 'حذف المستند', message: `سيُحذف المستند «${d.title}» ومرفقاته من المشروع، ويبقى أثره في سجل التدقيق.`, confirmText: 'حذف', danger: true })
        .subscribe((ok) => {
          if (!ok) return;
          this.busy.set(true);
          this.api.remove(d.id, d.version).subscribe({
            next: () => {
              this.busy.set(false);
              this.toast.success('حُذف المستند');
              void this.router.navigate(['/projects', d.projectId], { queryParams: { tab: 'documents' } });
            },
            error: (e: unknown) => {
              this.busy.set(false);
              if (isApiError(e) && (e.status === 409 || e.status === 412)) this.resource.reload();
            },
          });
        });
    }
  }
}
