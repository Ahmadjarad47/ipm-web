import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { WorkItemsApi } from '@domain/work-items/work-item.api';
import { WorkItem } from '@domain/work-items/work-item.models';
import { FileAttachments, FileSource } from '@shared/domain-ui/file-attachments';

/**
 * «المرفقات» of a work item: the shared file list (drag & drop, thumbnails, video, download, delete) on the work-item endpoints.
 * Upload with `files.upload`, download with `files.download`, delete with `files.delete` or as the uploader.
 */
@Component({
  selector: 'app-work-item-attachments',
  imports: [FileAttachments],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-file-attachments [source]="source()" [canUpload]="canUpload()" [canDownload]="canDownload()" [canDeleteAny]="canDeleteAny()" [canDeleteOwn]="canDeleteOwn()"
      ownerText="من العمل" (changed)="changed.emit()" />
  `,
})
export class WorkItemAttachments {
  private readonly api = inject(WorkItemsApi);
  private readonly auth = inject(AuthService);

  readonly item = input.required<WorkItem>();
  /** Files were added or removed: the page refreshes the work item (its attachment count). */
  readonly changed = output<void>();

  private readonly itemId = computed(() => this.item().id);
  private readonly projectId = computed(() => this.item().projectId);
  private readonly readonly = computed(() => this.item().archived);
  protected readonly canUpload = computed(() => !this.readonly() && this.auth.can('files.upload', this.projectId()));
  protected readonly canDownload = computed(() => this.auth.can('files.download', this.projectId()));
  protected readonly canDeleteAny = computed(() => !this.readonly() && this.auth.can('files.delete', this.projectId()));
  /** The uploader may delete their own file while they still hold `files.upload`. */
  protected readonly canDeleteOwn = computed(() => this.canUpload());

  protected readonly source = computed<FileSource>(() => {
    const id = this.itemId();
    return {
      key: `work-item:${id}`,
      list: () => this.api.attachments(id),
      upload: (files, description) => this.api.uploadAttachments(id, files, description),
      download: (fileId, inline) => this.api.downloadAttachment(id, fileId, inline),
      remove: (fileId) => this.api.deleteAttachment(id, fileId),
    };
  });
}
