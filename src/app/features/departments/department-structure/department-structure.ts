import { HttpEventType } from '@angular/common/http';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { MatTree, MatTreeModule } from '@angular/material/tree';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { filter, switchMap } from 'rxjs';
import { CanDirective } from '@core/auth/can.directive';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { formatBytes } from '@domain/attachments/attachment.models';
import { DepartmentStructureApi } from '@domain/departments/department-structure.api';
import {
  buildFolderTree,
  DepartmentFile,
  DepartmentFolder,
  folderPath,
  FolderNode,
  precheckUpload,
  subtreeCounts,
} from '@domain/departments/department-structure.models';
import { UserLookup } from '@domain/users/user.api';
import { AppDatePipe, UserNamePipe } from '@shared/pipes/pipes';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DIALOG_WIDTH, DialogService } from '@shared/ui/dialog/dialog.service';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { apiErrorOf } from '../department-errors';
import {
  FolderNameDialog,
  FolderNameDialogData,
  FolderNameDialogResult,
} from './folder-name-dialog';

const ZIP_MAX_MB = 10;

/** Keeps the folders that match `text` and the ancestors of those; null when nothing matches. */
function pruneTree(node: FolderNode, text: string): FolderNode | null {
  const children = node.children.flatMap((c) => pruneTree(c, text) ?? []);
  const matches = node.folder.name.toLocaleLowerCase().includes(text);
  return matches || children.length ? { ...node, children } : null;
}

/**
 * A department's folder tree (module 13) with the files of the chosen folder.
 * Everyone who can see the department can browse and download; `structure.manage` edits the tree,
 * `structure.upload` adds files to the caller's own department. An inactive department is read-only.
 */
@Component({
  selector: 'app-department-structure',
  imports: [
    MatButtonModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltip,
    MatTreeModule,
    CanDirective,
    Icon,
    EmptyState,
    ErrorState,
    Skeleton,
    AppDatePipe,
    UserNamePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './department-structure.scss',
  template: `
    <input
      #zipInput
      type="file"
      class="sr-only"
      accept=".zip,application/zip"
      tabindex="-1"
      aria-hidden="true"
      (change)="onZipPicked($event)"
    />

    @if (folders.error()) {
      <section class="card">
        <app-error-state
          title="تعذّر تحميل هيكلية القسم"
          [correlationId]="failure()?.correlationId ?? null"
          (retry)="folders.reload()"
        />
      </section>
    } @else if (folders.status() === 'loading') {
      <section class="card"><app-skeleton variant="lines" [count]="6" /></section>
    } @else if (!flat().length) {
      <section class="card">
        <app-empty-state
          icon="folder"
          title="لا توجد فولدرات بعد"
          [text]="
            canManage()
              ? 'أنشئ أول فولدر أو استورد الشجرة كاملة من ملف zip.'
              : 'لم تُضف هيكلية لهذا القسم بعد.'
          "
        >
          @if (canManage()) {
            <div class="row">
              <button type="button" mat-flat-button (click)="createFolder(null)">
                <app-icon name="plus" [size]="16" /> فولدر جديد
              </button>
              <button type="button" mat-stroked-button (click)="zipInput.click()" [disabled]="importing()">
                <app-icon name="upload" [size]="16" /> استيراد من zip
              </button>
            </div>
          }
        </app-empty-state>
      </section>
    } @else {
      <div class="layout">
        <section class="card pane tree-pane" aria-label="شجرة الفولدرات">
          <div class="toolbar">
            <label class="filter">
              <app-icon name="search" [size]="16" />
              <input
                type="search"
                class="filter__input"
                placeholder="بحث في الفولدرات"
                aria-label="بحث في الفولدرات"
                autocomplete="off"
                [value]="filterText()"
                (input)="filterText.set($any($event.target).value)"
              />
            </label>
            <button
              type="button"
              mat-icon-button
              aria-label="توسيع الكل"
              matTooltip="توسيع الكل"
              (click)="treeRef.expandAll()"
            >
              <app-icon name="chevronDown" [size]="16" />
            </button>
            <button
              type="button"
              mat-icon-button
              aria-label="طيّ الكل"
              matTooltip="طيّ الكل"
              (click)="treeRef.collapseAll()"
            >
              <app-icon name="chevronLeft" [size]="16" />
            </button>
          </div>
          @if (active()) {
            <div class="toolbar toolbar--actions">
              <button *appCan="'structure.manage'" type="button" mat-flat-button (click)="createFolder(null)">
                <app-icon name="plus" [size]="16" /> فولدر جديد
              </button>
              <button
                *appCan="'structure.manage'"
                type="button"
                mat-stroked-button
                [disabled]="importing()"
                [attr.aria-busy]="importing() ? 'true' : null"
                [matTooltip]="selected() ? 'سيُستورد داخل «' + selected()!.name + '»' : 'سيُستورد في جذر الهيكلية'"
                (click)="zipInput.click()"
              >
                <app-icon name="upload" [size]="16" /> {{ importing() ? 'جارٍ الاستيراد…' : 'استيراد من zip' }}
              </button>
            </div>
          }

          @if (!roots().length) {
            <p class="muted pad">لا توجد فولدرات مطابقة لـ «{{ filterText().trim() }}».</p>
          }
          <mat-tree
            #treeRef
            class="tree"
            [dataSource]="roots()"
            [childrenAccessor]="children"
            [trackBy]="trackNode"
            [expansionKey]="nodeKey"
          >
            <mat-tree-node
              *matTreeNodeDef="let node"
              class="node"
              [isExpandable]="node.children.length > 0"
              [class.selected]="node.folder.id === selectedId()"
              [style.padding-inline-start.px]="node.depth * 20"
              [attr.aria-selected]="node.folder.id === selectedId()"
              (activation)="select(node.folder.id)"
            >
              @if (node.children.length) {
                <button
                  type="button"
                  mat-icon-button
                  class="toggle"
                  matTreeNodeToggle
                  tabindex="-1"
                  [attr.aria-label]="(treeRef.isExpanded(node) ? 'طيّ ' : 'توسيع ') + node.folder.name"
                >
                  <app-icon [name]="treeRef.isExpanded(node) ? 'chevronDown' : 'chevronLeft'" [size]="16" />
                </button>
              } @else {
                <span class="toggle toggle--none"></span>
              }
              <button
                type="button"
                class="node__main"
                tabindex="-1"
                (click)="select(node.folder.id)"
              >
                <app-icon [name]="treeRef.isExpanded(node) ? 'folderOpen' : 'folder'" [size]="18" />
                <span class="node__name" dir="auto">{{ node.folder.name }}</span>
                <span class="count" [attr.aria-label]="node.folder.fileCount + ' ملف'">{{ node.folder.fileCount }}</span>
              </button>
              @if (canManage()) {
                <button
                  type="button"
                  mat-icon-button
                  class="node__menu"
                  [matMenuTriggerFor]="nodeMenu"
                  [matMenuTriggerData]="{ node: node }"
                  [attr.aria-label]="'خيارات ' + node.folder.name"
                  matTooltip="خيارات"
                  (keydown)="$event.stopPropagation()"
                >
                  <app-icon name="more" [size]="18" />
                </button>
              }
            </mat-tree-node>
          </mat-tree>
          <mat-menu #nodeMenu="matMenu" aria-label="خيارات الفولدر">
            <ng-template matMenuContent let-node="node">
              <button type="button" mat-menu-item (click)="createFolder(node.folder)">
                <app-icon name="plus" [size]="16" /> <span>فولدر فرعي</span>
              </button>
              <button type="button" mat-menu-item (click)="renameFolder(node.folder)">
                <app-icon name="edit" [size]="16" /> <span>إعادة تسمية</span>
              </button>
              <button type="button" mat-menu-item class="danger" (click)="deleteFolder(node.folder)">
                <app-icon name="trash" [size]="16" /> <span>حذف</span>
              </button>
            </ng-template>
          </mat-menu>
        </section>

        <section class="card pane content-pane" aria-label="محتوى الفولدر">
          @if (selected(); as folder) {
            <nav class="crumbs" aria-label="مسار الفولدر">
              <button type="button" class="crumb" (click)="select(null)">الهيكلية</button>
              @for (c of path(); track c.id; let last = $last) {
                <app-icon class="crumbs__sep" name="chevronLeft" [size]="14" />
                @if (last) {
                  <span class="crumb crumb--current" aria-current="page" dir="auto">{{ c.name }}</span>
                } @else {
                  <button type="button" class="crumb" dir="auto" (click)="select(c.id)">{{ c.name }}</button>
                }
              }
            </nav>

            <header class="content-head">
              <h3 dir="auto">{{ folder.name }}</h3>
              @if (canUpload()) {
                <button
                  type="button"
                  mat-flat-button
                  class="mat-gold"
                  [disabled]="uploading()"
                  (click)="filePicker()?.nativeElement?.click()"
                >
                  <app-icon name="upload" [size]="16" /> رفع ملفات
                </button>
              }
            </header>

            @if (canUpload()) {
              <label class="drop" [class.over]="dragOver()" (dragover)="onDragOver($event)" (dragleave)="dragOver.set(false)" (drop)="onDrop($event)">
                <input #filePicker type="file" multiple class="sr-only" (change)="onPick($event)" />
                <app-icon name="upload" [size]="22" />
                <span><strong>اسحب الملفات هنا</strong> أو انقر للاختيار</span>
                <small class="muted">حتى 10 ملفات في المرة، وكل ملف حتى 200 ميغابايت، ومن أي نوع</small>
              </label>
            }

            @if (uploading()) {
              <div class="upload" aria-live="polite">
                <span>جارٍ رفع {{ uploadNames() }}…</span>
                <mat-progress-bar mode="determinate" [value]="progress()" aria-label="تقدّم الرفع" />
              </div>
            }
            @if (uploadError(); as problem) {
              <div class="alert alert--danger" role="alert">
                <app-icon class="alert__icon" name="alert" [size]="18" />
                <div class="alert__text">{{ problem }}</div>
                <button type="button" mat-icon-button aria-label="إخفاء" matTooltip="إخفاء" (click)="uploadError.set(null)">
                  <app-icon name="close" [size]="14" />
                </button>
              </div>
            }

            @if (files.error()) {
              <app-error-state title="تعذّر تحميل الملفات" (retry)="files.reload()" />
            } @else if (files.isLoading() && !files.value().length) {
              <app-skeleton variant="lines" [count]="3" />
            } @else {
              <ul class="files">
                @for (f of files.value(); track f.id) {
                  <li class="file">
                    <app-icon class="file__icon" name="file" [size]="20" />
                    <div class="file__meta">
                      <button
                        type="button"
                        class="file__name"
                        dir="auto"
                        [title]="f.fileName"
                        [disabled]="opening() === f.id"
                        (click)="openFile(f)"
                      >
                        {{ f.fileName }}
                      </button>
                      <small class="muted">
                        {{ size(f) }} · {{ f.uploadedBy | userName }} · {{ f.createdAt | appDate: true }}
                      </small>
                    </div>
                    <button
                      type="button"
                      mat-icon-button
                      [attr.aria-label]="'نسخ رابط ' + f.fileName"
                      matTooltip="نسخ الرابط"
                      (click)="copyLink(folder)"
                    >
                      <app-icon name="copy" [size]="16" />
                    </button>
                    @if (canDelete(f)) {
                      <button
                        type="button"
                        mat-icon-button
                        [attr.aria-label]="'حذف ' + f.fileName"
                        matTooltip="حذف"
                        (click)="deleteFile(f)"
                      >
                        <app-icon name="trash" [size]="16" />
                      </button>
                    }
                  </li>
                } @empty {
                  @if (!files.isLoading()) {
                    <app-empty-state
                      icon="folderOpen"
                      title="الفولدر فارغ"
                      [text]="canUpload() ? 'ارفع ملفات إلى هذا الفولدر.' : 'لا توجد ملفات في هذا الفولدر.'"
                    />
                  }
                }
              </ul>
            }
          } @else {
            <app-empty-state icon="folder" title="اختر فولدراً" text="اختر فولدراً من الشجرة لعرض ملفاته." />
          }
        </section>
      </div>
    }
  `,
})
export class DepartmentStructure {
  readonly departmentId = input.required<string>();
  /** An inactive department is read-only: no folder or file can be added, renamed or deleted. */
  readonly active = input(true);

  private readonly api = inject(DepartmentStructureApi);
  private readonly auth = inject(AuthService);
  private readonly users = inject(UserLookup);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly dialog = inject(DialogService);
  private readonly clipboard = inject(Clipboard);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly tree = viewChild(MatTree);
  protected readonly filePicker = viewChild<ElementRef<HTMLInputElement>>('filePicker');

  protected readonly folders = rxResource({
    params: () => this.departmentId(),
    stream: ({ params }) => this.api.folders(params),
    defaultValue: [],
  });
  protected readonly failure = computed(() => apiErrorOf(this.folders.error()));
  protected readonly flat = computed(() => this.folders.value());
  private readonly fullTree = computed(() => buildFolderTree(this.flat()));

  protected readonly filterText = signal('');
  protected readonly roots = computed<FolderNode[]>(() => {
    const text = this.filterText().trim().toLocaleLowerCase();
    return text ? this.fullTree().flatMap((n) => pruneTree(n, text) ?? []) : this.fullTree();
  });

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  /** Mirrored in `?folder=`, so a copied link opens the same folder. */
  protected readonly selectedId = linkedSignal<ParamMap, string | null>({
    source: this.query,
    computation: (params) => params.get('folder'),
  });
  protected readonly selected = computed<DepartmentFolder | null>(() => {
    const id = this.selectedId();
    return (id && this.flat().find((f) => f.id === id)) || null;
  });
  protected readonly path = computed(() => folderPath(this.selected()?.id, this.flat()));

  protected readonly files = rxResource({
    params: () => this.selected()?.id,
    stream: ({ params }) => this.api.files(params),
    defaultValue: [] as readonly DepartmentFile[],
  });

  protected readonly canManage = computed(() => this.active() && this.auth.can('structure.manage'));
  /** `structure.upload` covers only the caller's current department; `structure.manage` any visible one. */
  protected readonly canUpload = computed(() => {
    if (!this.active()) return false;
    if (this.auth.can('structure.manage')) return true;
    return this.auth.can('structure.upload') && this.ownDepartment() === this.departmentId();
  });
  private readonly ownDepartment = computed(() => this.users.get(this.auth.user()?.id)?.departmentId);

  protected readonly importing = signal(false);
  protected readonly uploading = signal(false);
  protected readonly progress = signal(0);
  protected readonly uploadNames = signal('');
  protected readonly uploadError = signal<string | null>(null);
  protected readonly dragOver = signal(false);
  protected readonly opening = signal<string | null>(null);

  protected readonly children = (node: FolderNode): FolderNode[] => node.children;
  protected readonly trackNode = (_: number, node: FolderNode): string => node.folder.id;
  protected readonly nodeKey = (node: FolderNode): string => node.folder.id;

  constructor() {
    // A copied link opens its folder: the folders above it are expanded once the tree exists.
    const hasFolders = computed(() => this.flat().length > 0);
    afterRenderEffect(() => {
      const tree = this.tree();
      const id = this.selectedId();
      if (!tree || !id || !hasFolders()) return;
      untracked(() => {
        const nodes = new Map<string, FolderNode>();
        const walk = (list: readonly FolderNode[]) =>
          list.forEach((n) => {
            nodes.set(n.folder.id, n);
            walk(n.children);
          });
        walk(this.roots());
        for (const ancestor of this.path().slice(0, -1)) {
          const node = nodes.get(ancestor.id);
          if (node) tree.expand(node);
        }
      });
    });
    // While filtering, every match is shown.
    afterRenderEffect(() => {
      const tree = this.tree();
      if (tree && this.filterText().trim()) {
        this.roots();
        tree.expandAll();
      }
    });
  }

  protected select(id: string | null): void {
    this.selectedId.set(id);
    this.uploadError.set(null);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { folder: id },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected size(f: DepartmentFile): string {
    return formatBytes(f.size);
  }

  protected canDelete(f: DepartmentFile): boolean {
    if (!this.active()) return false;
    if (this.auth.can('structure.manage')) return true;
    return (
      this.auth.can('structure.upload') &&
      f.uploadedBy === this.auth.user()?.id &&
      this.ownDepartment() === this.departmentId()
    );
  }

  // --- folders ---

  protected createFolder(parent: DepartmentFolder | null): void {
    this.openNameDialog({ departmentId: this.departmentId(), parent }, (folder) => {
      this.select(folder.id);
      this.folders.reload();
    });
  }

  protected renameFolder(folder: DepartmentFolder): void {
    this.openNameDialog({ departmentId: this.departmentId(), rename: folder }, () =>
      this.folders.reload(),
    );
  }

  private openNameDialog(data: FolderNameDialogData, saved: (folder: DepartmentFolder) => void): void {
    this.dialog
      .open<FolderNameDialog, FolderNameDialogData, FolderNameDialogResult>(FolderNameDialog, {
        data,
        width: DIALOG_WIDTH.sm,
      })
      .afterClosed.subscribe((result) => {
        if (result === 'stale') this.folders.reload();
        else if (result) saved(result);
      });
  }

  protected deleteFolder(folder: DepartmentFolder): void {
    const { folders, files } = subtreeCounts(folder.id, this.flat());
    const below = folders - 1;
    const parts = [
      below ? `${below} فولدر تحته` : '',
      files ? `${files} ملف` : '',
    ].filter(Boolean);
    const message =
      `سيُحذف الفولدر «${folder.name}»` +
      (parts.length ? ` مع ${parts.join(' و')}` : '') +
      '. يبقى أثر الحذف في سجل التدقيق.';
    const removesSelection = this.path().some((p) => p.id === folder.id);
    this.confirm
      .confirm({ title: 'حذف الفولدر', message, confirmText: 'حذف', danger: true })
      .pipe(
        filter(Boolean),
        switchMap(() => this.api.deleteFolder(folder.id, folder.version)),
      )
      .subscribe({
        next: (result) => {
          this.toast.success(`حُذف ${result.folders} فولدر و${result.files} ملف`);
          if (removesSelection) this.select(null);
          this.folders.reload();
        },
        error: (e: unknown) => this.refreshAfterConflict(e),
      });
  }

  // --- zip import ---

  protected onZipPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size === 0) return void this.toast.error('الملف فارغ.');
    if (file.size > ZIP_MAX_MB * 1024 * 1024) {
      return void this.toast.error(`ملف الاستيراد أكبر من ${ZIP_MAX_MB} ميغابايت.`);
    }
    this.importing.set(true);
    this.api.importFolders(this.departmentId(), file, this.selected()?.id).subscribe({
      next: (result) => {
        this.importing.set(false);
        this.toast.success(`أُنشئ ${result.created} فولدر، وكان ${result.existing} موجوداً مسبقاً`);
        this.folders.reload();
      },
      error: (e: unknown) => {
        this.importing.set(false);
        this.refreshAfterConflict(e);
      },
    });
  }

  // --- files ---

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(true);
  }

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.upload([...(input.files ?? [])]);
    input.value = '';
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    if (this.canUpload()) this.upload([...(event.dataTransfer?.files ?? [])]);
  }

  private upload(files: File[]): void {
    const folder = this.selected();
    if (!folder || !files.length || this.uploading()) return;
    const problem = precheckUpload(files);
    this.uploadError.set(problem);
    if (problem) return;

    this.uploading.set(true);
    this.progress.set(0);
    this.uploadNames.set(files.length === 1 ? files[0].name : `${files.length} ملفات`);
    this.api.upload(folder.id, files).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progress.set(Math.round((event.loaded / event.total) * 100));
        } else if (event.type === HttpEventType.Response) {
          this.uploading.set(false);
          this.toast.success(files.length === 1 ? 'رُفع الملف' : `رُفعت ${files.length} ملفات`);
          this.files.reload();
          this.folders.reload();
        }
      },
      error: (e: unknown) => {
        this.uploading.set(false);
        this.uploadError.set(isApiError(e) ? e.message : 'تعذّر رفع الملفات.');
        if (isApiError(e) && [404, 409].includes(e.status)) this.folders.reload();
      },
    });
  }

  protected openFile(file: DepartmentFile): void {
    this.opening.set(file.id);
    this.api.link(file.id).subscribe({
      next: ({ url }) => {
        this.opening.set(null);
        // The link always answers as an attachment, so the browser downloads it and stays on this page.
        // (window.open with 'noopener' always returns null, and a pop-up opened after an async call is often blocked.)
        window.location.assign(url);
      },
      error: (e: unknown) => {
        this.opening.set(null);
        this.refreshAfterConflict(e);
      },
    });
  }

  /** The address of the page showing the folder; the signed link itself expires and skips permissions. */
  protected copyLink(folder: DepartmentFolder): void {
    const url = `${location.origin}/departments/${encodeURIComponent(this.departmentId())}?tab=structure&folder=${encodeURIComponent(folder.id)}`;
    if (this.clipboard.copy(url)) this.toast.success('تم نسخ الرابط');
    else this.toast.error('تعذّر نسخ الرابط.');
  }

  protected deleteFile(file: DepartmentFile): void {
    this.confirm
      .confirm({
        title: 'حذف الملف',
        message: `سيُحذف «${file.fileName}» من الفولدر ويبقى أثره في سجل التدقيق.`,
        confirmText: 'حذف',
        danger: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.api.deleteFile(file.id)),
      )
      .subscribe({
        next: () => {
          this.toast.success('حُذف الملف');
          this.files.reload();
          this.folders.reload();
        },
        error: (e: unknown) => this.refreshAfterConflict(e),
      });
  }

  /** The interceptor already shows the server's message; a stale or vanished record means the screen reloads. */
  private refreshAfterConflict(error: unknown): void {
    if (isApiError(error) && [404, 409, 412, 428].includes(error.status)) {
      this.folders.reload();
      this.files.reload();
    }
  }
}
