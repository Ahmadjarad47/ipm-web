import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Subscription } from 'rxjs';
import { CommentsApi } from '@domain/activity/activity.api';
import { CommentAttachment } from '@domain/activity/activity.models';
import { isImageName } from '@domain/activity/comment-attachments';
import { formatBytes } from '@domain/attachments/attachment.models';
import { Icon } from '@shared/ui/icon/icon';

/**
 * Files under a comment: images as small thumbnails (fetched as blobs so the auth interceptor applies, shown through object
 * URLs that are revoked when the list changes or the view is destroyed), other files as download chips.
 * Without `files.download` only the names are shown.
 */
@Component({
  selector: 'app-comment-attachments',
  imports: [MatButtonModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (attachments().length) {
      <ul class="files" aria-label="مرفقات التعليق">
        @for (a of attachments(); track a.id) {
          <li>
            @if (!canDownload()) {
              <span class="chip plain"><app-icon name="paperclip" size="sm" /><span class="name" dir="auto">{{ a.fileName }}</span><small class="muted">{{ size(a) }}</small></span>
            } @else if (isImage(a)) {
              <button type="button" class="thumb" (click)="open(a)" [attr.aria-label]="'فتح الصورة ' + a.fileName" [title]="a.fileName">
                @if (urls()[a.id]; as src) {
                  <img [src]="src" [alt]="a.fileName" loading="lazy" />
                } @else {
                  <app-icon name="paperclip" size="lg" />
                }
              </button>
            } @else {
              <button type="button" class="chip" (click)="download(a)" [disabled]="busyId() === a.id" [attr.aria-label]="'تنزيل ' + a.fileName">
                <app-icon name="download" size="sm" /><span class="name" dir="auto">{{ a.fileName }}</span><small class="muted">{{ size(a) }}</small>
              </button>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .files { list-style: none; margin: var(--s-2) 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s-2); }
    .thumb { display: grid; place-items: center; inline-size: 96px; block-size: 96px; padding: 0; overflow: hidden; cursor: zoom-in; border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface); color: var(--c-primary-fg); }
    .thumb:focus-visible, .chip:focus-visible { outline: none; box-shadow: var(--focus-ring); }
    .thumb img { inline-size: 100%; block-size: 100%; object-fit: cover; }
    .chip { display: inline-flex; align-items: center; gap: var(--s-2); max-inline-size: 100%; padding: 6px var(--s-3); border: 1px solid var(--c-border); border-radius: var(--control-radius-sm); background: var(--c-surface); color: var(--c-primary-fg); font: inherit; font-size: var(--fs-sm); cursor: pointer; }
    .chip.plain { cursor: default; color: var(--c-text-2); }
    .chip:disabled { opacity: .6; cursor: progress; }
    .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-inline-size: 200px; color: var(--c-text); }
    small { font-size: var(--fs-xs); white-space: nowrap; flex-shrink: 0; }
    @media (max-width: 480px) { .name { max-inline-size: 140px; } }
  `,
})
export class CommentAttachmentsView {
  private readonly api = inject(CommentsApi);

  readonly commentId = input.required<string>();
  readonly attachments = input.required<readonly CommentAttachment[]>();
  readonly canDownload = input(false);

  protected readonly urls = signal<Readonly<Record<string, string>>>({});
  protected readonly busyId = signal<string | null>(null);
  private readonly loading = new Map<string, Subscription>();
  private readonly objectUrls = new Map<string, string>();

  constructor() {
    effect(() => {
      const wanted = this.canDownload() ? this.attachments().filter((a) => isImageName(a.fileName)) : [];
      const commentId = this.commentId();
      untracked(() => this.sync(commentId, wanted));
    });
    inject(DestroyRef).onDestroy(() => {
      for (const s of this.loading.values()) s.unsubscribe();
      for (const u of this.objectUrls.values()) URL.revokeObjectURL(u);
    });
  }

  /** Keeps one object URL per wanted image: fetches the missing ones, revokes the ones no longer listed. */
  private sync(commentId: string, wanted: readonly CommentAttachment[]): void {
    const ids = new Set(wanted.map((a) => a.id));
    for (const [id, sub] of this.loading) if (!ids.has(id)) { sub.unsubscribe(); this.loading.delete(id); }
    let changed = false;
    for (const [id, u] of this.objectUrls) if (!ids.has(id)) { URL.revokeObjectURL(u); this.objectUrls.delete(id); changed = true; }
    if (changed) this.publish();
    for (const a of wanted) {
      if (this.objectUrls.has(a.id) || this.loading.has(a.id)) continue;
      const sub = this.api.downloadAttachment(commentId, a.id, true).subscribe({
        next: (blob) => {
          this.loading.delete(a.id);
          this.objectUrls.set(a.id, URL.createObjectURL(blob));
          this.publish();
        },
        error: () => this.loading.delete(a.id),
      });
      this.loading.set(a.id, sub);
    }
  }

  private publish(): void {
    this.urls.set(Object.fromEntries(this.objectUrls));
  }

  protected isImage(a: CommentAttachment): boolean {
    return isImageName(a.fileName);
  }

  protected size(a: CommentAttachment): string {
    return formatBytes(a.size);
  }

  /** Opens the full image in a new tab from the already-fetched blob URL. */
  protected open(a: CommentAttachment): void {
    const src = this.urls()[a.id];
    if (src) window.open(src, '_blank', 'noopener');
  }

  protected download(a: CommentAttachment): void {
    this.busyId.set(a.id);
    this.api.downloadAttachment(this.commentId(), a.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = a.fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.busyId.set(null);
      },
      error: () => this.busyId.set(null),
    });
  }
}
