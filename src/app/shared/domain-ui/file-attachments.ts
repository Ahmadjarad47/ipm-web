import { HttpEvent, HttpEventType } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { filter, Observable, Subscription, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { rxResource } from '@core/state/safe-resource';
import { extensionOf, formatBytes, isPlayableVideo, isPreviewableImage, precheckFile } from '@domain/attachments/attachment.models';
import { SettingsStore } from '@domain/settings/settings.api';
import { RelativeTimePipe } from '@shared/pipes/pipes';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { EmptyState } from '@shared/ui/empty-state/empty-state';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Icon } from '@shared/ui/icon/icon';
import { Skeleton } from '@shared/ui/skeleton/skeleton';

/** A stored file as the list shows it (work-item and document files share this shape). */
export interface StoredFile {
  readonly id: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly size: number;
  readonly description: string;
  readonly uploadedBy: string;
  readonly uploadedByName: string;
  readonly createdAt: string;
}

/** Where the files of one owner (a work item, a document…) live: list, upload, download and delete. */
export interface FileSource {
  /** Changes when the owner changes, so the list is read again. */
  readonly key: string;
  list(): Observable<readonly StoredFile[]>;
  upload(files: readonly File[], description: string): Observable<HttpEvent<unknown>>;
  download(fileId: string, inline: boolean): Observable<Blob>;
  remove(fileId: string): Observable<void>;
}

/** The most files one upload request may carry (server rule, as for work items). */
export const MAX_FILES_PER_UPLOAD = 10;

interface UploadBatch {
  readonly key: number;
  readonly names: string;
  readonly progress: number;
}

let nextBatch = 0;

/**
 * Files of one owner: drag & drop or pick (up to 10 files a request), image thumbnails, in-page video, download, delete.
 * Bytes are fetched as blobs so the bearer token applies; object URLs are revoked when no longer shown. The owner decides the
 * rights (`canUpload`, `canDownload`, who may delete) and the wording of the delete confirmation.
 */
@Component({
  selector: 'app-file-attachments',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressBarModule, MatTooltip, Icon, EmptyState, ErrorState, Skeleton, RelativeTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (canUpload()) {
      <div class="upload">
        <label class="drop" [class.over]="dragOver()" (dragover)="onDragOver($event)" (dragleave)="dragOver.set(false)" (drop)="onDrop($event)">
          <input type="file" multiple class="sr-only" [attr.accept]="accept()" (change)="onPick($event)" />
          <app-icon name="upload" [size]="22" />
          <span><strong>اسحب الملفات هنا</strong> أو انقر للاختيار</span>
          <small class="muted">{{ policyHint() }}</small>
        </label>
        @if (withDescription()) {
          <mat-form-field class="desc-field">
            <mat-label>وصف الملفات (اختياري)</mat-label>
            <input matInput maxlength="500" [value]="description()" (input)="description.set($any($event.target).value)" />
            <mat-hint>يُحفظ مع الملفات التي ترفعها بعد كتابته.</mat-hint>
          </mat-form-field>
        }
      </div>
    }

    @if (batches().length || rejected().length) {
      <ul class="uploads" aria-live="polite">
        @for (b of batches(); track b.key) {
          <li>
            <span class="name">{{ b.names }}</span>
            <mat-progress-bar class="bar" mode="determinate" [value]="b.progress" [attr.aria-label]="'جارٍ رفع ' + b.names" />
          </li>
        }
        @for (r of rejected(); track $index) {
          <li class="failed">
            <span class="err">{{ r }}</span>
            <button type="button" mat-icon-button (click)="dismiss($index)" aria-label="إخفاء" matTooltip="إخفاء"><app-icon name="close" [size]="14" /></button>
          </li>
        }
      </ul>
    }

    @if (files.error()) {
      <app-error-state title="تعذّر تحميل المرفقات" (retry)="files.reload()" />
    } @else if (files.isLoading() && !files.value().length) {
      <app-skeleton variant="lines" [count]="3" />
    } @else {
      <ul class="files">
        @for (f of files.value(); track f.id) {
          <li>
            @if (canDownload() && isImage(f)) {
              <button type="button" class="thumb" (click)="openImage(f)" [attr.aria-label]="'فتح الصورة ' + f.fileName" [title]="f.fileName">
                @if (urls()[f.id]; as src) { <img [src]="src" [alt]="f.fileName" loading="lazy" /> } @else { <app-icon name="image" [size]="20" /> }
              </button>
            } @else {
              <span class="ext" [attr.data-ext]="ext(f)">{{ ext(f) || '?' }}</span>
            }
            <div class="meta">
              <span class="fname" dir="auto" [title]="f.fileName">{{ f.fileName }}</span>
              @if (f.description) { <span class="fdesc" dir="auto">{{ f.description }}</span> }
              <small class="muted">{{ size(f) }} · {{ f.uploadedByName || '—' }} · {{ f.createdAt | relativeTime }}</small>
              @if (videoUrls()[f.id]; as src) {
                <video class="player" [src]="src" controls preload="metadata" [attr.aria-label]="f.fileName"></video>
              }
            </div>
            <div class="acts">
              @if (canDownload() && isVideo(f) && !videoUrls()[f.id]) {
                <button type="button" mat-icon-button (click)="play(f)" [disabled]="busyId() === f.id" [attr.aria-busy]="busyId() === f.id" [attr.aria-label]="'تشغيل ' + f.fileName" matTooltip="تشغيل">
                  <app-icon name="play" [size]="16" />
                </button>
              }
              @if (canDownload()) {
                <button type="button" mat-icon-button (click)="download(f)" [disabled]="busyId() === f.id" [attr.aria-label]="'تنزيل ' + f.fileName" matTooltip="تنزيل">
                  <app-icon name="download" [size]="16" />
                </button>
              }
              @if (canDelete(f)) {
                <button type="button" mat-icon-button (click)="remove(f)" [attr.aria-label]="'حذف ' + f.fileName" matTooltip="حذف">
                  <app-icon name="trash" [size]="16" />
                </button>
              }
            </div>
          </li>
        } @empty {
          @if (!files.isLoading()) {
            <app-empty-state icon="paperclip" title="لا توجد مرفقات" [text]="canUpload() ? 'اسحب ملفًا إلى المنطقة أعلاه لإرفاقه.' : ''" />
          }
        }
      </ul>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-3); }
    .upload { display: grid; gap: var(--s-2); }
    .drop { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: var(--s-5); border: 2px dashed var(--c-border-strong); border-radius: var(--r-md); background: var(--c-surface-2); color: var(--c-text-2); text-align: center; cursor: pointer; transition: border-color .15s, background .15s; }
    .drop:hover, .drop.over { border-color: var(--c-emerald-600); background: var(--c-emerald-50); }
    .drop:focus-within { box-shadow: var(--focus-ring); }
    .drop small, small { font-size: var(--fs-xs); }
    .desc-field { inline-size: 100%; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
    .uploads li { display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2) var(--s-3); border-radius: var(--r-sm); background: var(--c-emerald-50); font-size: var(--fs-sm); }
    .uploads li.failed { background: var(--c-danger-bg); }
    .uploads .name { flex: 0 1 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .uploads .err { flex: 1; color: var(--c-danger); }
    .bar { flex: 1; min-inline-size: 0; }
    .files li { display: flex; align-items: flex-start; gap: var(--s-3); padding: var(--s-2) var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface); }
    .thumb { display: grid; place-items: center; inline-size: 56px; block-size: 56px; flex-shrink: 0; padding: 0; overflow: hidden; cursor: zoom-in; border: 1px solid var(--c-border); border-radius: var(--r-sm); background: var(--c-surface-2); color: var(--c-primary-fg); }
    .thumb img { inline-size: 100%; block-size: 100%; object-fit: cover; }
    .thumb:focus-visible { outline: none; box-shadow: var(--focus-ring); }
    .ext { display: grid; place-items: center; inline-size: 56px; block-size: 56px; flex-shrink: 0; border-radius: var(--r-sm); background: var(--c-gold-100); color: var(--c-gold-600); font-size: var(--fs-xs); font-weight: 700; text-transform: uppercase; direction: ltr; }
    .ext[data-ext='pdf'] { background: var(--c-danger-bg); color: var(--c-danger); }
    .ext[data-ext='mp4'], .ext[data-ext='webm'] { background: var(--c-info-bg); color: var(--c-info); }
    .ext[data-ext='xlsx'], .ext[data-ext='csv'] { background: var(--c-success-bg); color: var(--c-success); }
    .meta { flex: 1; min-inline-size: 0; display: flex; flex-direction: column; gap: 2px; }
    .fname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    .fdesc { font-size: var(--fs-sm); color: var(--c-text-2); overflow-wrap: anywhere; }
    .player { margin-block-start: var(--s-2); inline-size: 100%; max-block-size: 360px; border-radius: var(--r-sm); background: #000; }
    .acts { display: flex; flex-shrink: 0; }
  `,
})
export class FileAttachments {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly settings = inject(SettingsStore);

  readonly source = input.required<FileSource>();
  readonly canUpload = input(false);
  readonly canDownload = input(false);
  /** May delete any file (e.g. `files.delete`, `documents.manage`). */
  readonly canDeleteAny = input(false);
  /** May delete the files they uploaded themselves. */
  readonly canDeleteOwn = input(false);
  /** Offers a description typed once for the next upload (work-item files keep one). */
  readonly withDescription = input(true);
  /** «من العمل», «من المستند»: completes the delete confirmation. */
  readonly ownerText = input('');
  /** Files were added or removed: the owner refreshes its counts. */
  readonly changed = output<void>();

  protected readonly accept = computed(() => this.settings.value().attachmentExtensions.map((e) => `.${e}`).join(','));
  protected readonly policyHint = computed(() => {
    const s = this.settings.value();
    return `حتى ${MAX_FILES_PER_UPLOAD} ملفات في المرة · الأنواع: ${s.attachmentExtensions.join('، ')} · الحد ${s.attachmentMaxMb} م.ب للملف`;
  });

  protected readonly files = rxResource({
    params: () => this.source(),
    stream: ({ params }) => params.list(),
    defaultValue: [] as readonly StoredFile[],
  });

  protected readonly description = signal('');
  protected readonly dragOver = signal(false);
  protected readonly batches = signal<readonly UploadBatch[]>([]);
  protected readonly rejected = signal<readonly string[]>([]);
  protected readonly busyId = signal<string | null>(null);

  /** Object URLs of image thumbnails and of videos the user chose to play. */
  protected readonly urls = signal<Readonly<Record<string, string>>>({});
  protected readonly videoUrls = signal<Readonly<Record<string, string>>>({});
  private readonly loading = new Map<string, Subscription>();

  constructor() {
    effect(() => {
      const wanted = this.canDownload() ? this.files.value().filter((f) => this.isImage(f)) : [];
      const source = this.source();
      untracked(() => this.syncThumbs(source, wanted));
    });
    inject(DestroyRef).onDestroy(() => {
      for (const s of this.loading.values()) s.unsubscribe();
      for (const u of Object.values(this.urls())) URL.revokeObjectURL(u);
      for (const u of Object.values(this.videoUrls())) URL.revokeObjectURL(u);
    });
  }

  /** Reads the list again (e.g. after the owner changed). */
  reload(): void {
    this.files.reload();
  }

  protected isImage(f: StoredFile): boolean {
    return isPreviewableImage(f.fileName, f.contentType);
  }

  protected isVideo(f: StoredFile): boolean {
    return isPlayableVideo(f.fileName, f.contentType);
  }

  protected ext(f: StoredFile): string {
    return extensionOf(f.fileName);
  }

  protected size(f: StoredFile): string {
    return formatBytes(f.size);
  }

  protected canDelete(f: StoredFile): boolean {
    return this.canDeleteAny() || (this.canDeleteOwn() && f.uploadedBy === this.auth.user()?.id);
  }

  /** One object URL per shown image: fetches the missing ones, revokes those no longer listed. */
  private syncThumbs(source: FileSource, wanted: readonly StoredFile[]): void {
    const ids = new Set(wanted.map((f) => f.id));
    const current = { ...this.urls() };
    let changed = false;
    for (const [id, url] of Object.entries(current)) {
      if (ids.has(id)) continue;
      URL.revokeObjectURL(url);
      delete current[id];
      changed = true;
    }
    for (const [id, sub] of this.loading) if (!ids.has(id)) { sub.unsubscribe(); this.loading.delete(id); }
    if (changed) this.urls.set(current);
    for (const f of wanted) {
      if (current[f.id] || this.loading.has(f.id)) continue;
      const sub = source.download(f.id, true).subscribe({
        next: (blob) => {
          this.loading.delete(f.id);
          this.urls.update((m) => ({ ...m, [f.id]: URL.createObjectURL(blob) }));
        },
        error: () => this.loading.delete(f.id),
      });
      this.loading.set(f.id, sub);
    }
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragOver.set(true);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    if (this.canUpload()) this.upload([...(event.dataTransfer?.files ?? [])]);
  }

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.upload([...(input.files ?? [])]);
    input.value = '';
  }

  protected dismiss(index: number): void {
    this.rejected.update((list) => list.filter((_, i) => i !== index));
  }

  /** Pre-checks every file against the settings, then sends the valid ones in requests of at most 10. */
  private upload(files: File[]): void {
    const policy = this.settings.value();
    const ok: File[] = [];
    const rejected: string[] = [];
    for (const file of files) {
      const reason = precheckFile(file, policy);
      if (reason) rejected.push(`«${file.name}»: ${reason}`);
      else ok.push(file);
    }
    this.rejected.set(rejected);
    const description = this.withDescription() ? this.description() : '';
    for (let i = 0; i < ok.length; i += MAX_FILES_PER_UPLOAD) this.send(ok.slice(i, i + MAX_FILES_PER_UPLOAD), description);
    if (ok.length) this.description.set('');
  }

  private send(files: File[], description: string): void {
    const key = ++nextBatch;
    const patch = (progress: number) => this.batches.update((list) => list.map((b) => (b.key === key ? { ...b, progress } : b)));
    const done = () => this.batches.update((list) => list.filter((b) => b.key !== key));
    this.batches.update((list) => [...list, { key, names: files.map((f) => f.name).join('، '), progress: 0 }]);
    this.source().upload(files, description).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) patch(Math.round((event.loaded / event.total) * 100));
        if (event.type === HttpEventType.Response) {
          done();
          this.toast.success(files.length === 1 ? 'تم رفع الملف' : `تم رفع ${files.length} ملفات`);
          this.files.reload();
          this.changed.emit();
        }
      },
      error: (e: unknown) => {
        done();
        const message = isApiError(e) ? Object.values(e.details ?? {})[0] ?? e.message : 'تعذّر رفع الملفات.';
        this.rejected.update((list) => [...list, `${files.map((f) => `«${f.name}»`).join('، ')}: ${message}`]);
      },
    });
  }

  protected openImage(f: StoredFile): void {
    const src = this.urls()[f.id];
    if (src) window.open(src, '_blank', 'noopener');
  }

  /** Loads the video once (with the bearer token) and shows a player for it. */
  protected play(f: StoredFile): void {
    this.busyId.set(f.id);
    this.source().download(f.id, false).subscribe({
      next: (blob) => {
        const typed = blob.type ? blob : new Blob([blob], { type: f.contentType || 'video/mp4' });
        this.videoUrls.update((m) => ({ ...m, [f.id]: URL.createObjectURL(typed) }));
        this.busyId.set(null);
      },
      error: () => this.busyId.set(null),
    });
  }

  protected download(f: StoredFile): void {
    this.busyId.set(f.id);
    this.source().download(f.id, false).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = f.fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.busyId.set(null);
      },
      error: () => this.busyId.set(null),
    });
  }

  protected remove(f: StoredFile): void {
    const from = this.ownerText() ? ` ${this.ownerText()}` : '';
    this.confirm
      .confirm({ title: 'حذف المرفق', message: `سيُحذف «${f.fileName}»${from} ويبقى أثره في سجل التدقيق.`, confirmText: 'حذف', danger: true })
      .pipe(filter(Boolean), switchMap(() => this.source().remove(f.id)))
      .subscribe({
        next: () => {
          this.toast.success('حُذف المرفق.');
          const video = this.videoUrls()[f.id];
          if (video) {
            URL.revokeObjectURL(video);
            this.videoUrls.update(({ [f.id]: _, ...rest }) => rest);
          }
          this.files.reload();
          this.changed.emit();
        },
        error: () => this.files.reload(),
      });
  }
}
