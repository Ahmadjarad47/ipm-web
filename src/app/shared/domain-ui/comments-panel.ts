import { HttpEventType } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { rxResource } from '@core/state/safe-resource';
import { FormsModule } from '@angular/forms';
import { filter, switchMap } from 'rxjs';
import { ConfirmService } from '@shared/ui/dialog/confirm-dialog';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef, DialogService } from '@shared/ui/dialog/dialog.service';
import { ErrorState } from '@shared/ui/error-state/error-state';
import { Skeleton } from '@shared/ui/skeleton/skeleton';
import { SettingsStore } from '@domain/settings/settings.api';
import { ProjectLookup } from '@domain/projects/project.api';
import { UserLookup } from '@domain/users/user.api';
import { AuthService } from '@core/auth/auth.service';
import { CommentsApi } from '@domain/activity/activity.api';
import { Comment } from '@domain/activity/activity.models';
import { addToSelection, MAX_COMMENT_FILES } from '@domain/activity/comment-attachments';
import { formatBytes } from '@domain/attachments/attachment.models';
import { Icon } from '@shared/ui/icon/icon';
import { CommentAttachmentsView } from './comment-attachments-view';
import { CommentReactions } from './comment-reactions';
import { toggleReaction } from '@domain/activity/reactions';
import { AppDatePipe, RelativeTimePipe, UserNamePipe } from '@shared/pipes/pipes';
import { EmptyState } from '@shared/ui/empty-state/empty-state';


/** Comments for any subject (FR-COL-01/02/06/07). `@username` mentions notify that user. */
@Component({
  selector: 'app-comments-panel',
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressBarModule, Icon, CommentAttachmentsView, CommentReactions, EmptyState, ErrorState, Skeleton, RelativeTimePipe, UserNamePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (comments.error()) {
      <app-error-state title="تعذّر تحميل التعليقات" (retry)="comments.reload()" />
    } @else if (comments.isLoading() && !comments.value().length) {
      <app-skeleton variant="lines" [count]="3" />
    } @else {
      <ol class="comments">
        @for (c of comments.value(); track c.id) {
          <li>
            <div class="bubble">
              <header>
                <strong>{{ c.authorId | userName }}</strong>
                <small class="muted">{{ c.createdAt | relativeTime }}</small>
                @if (c.edited) {
                  <button type="button" mat-button class="edited" aria-haspopup="dialog" (click)="showRevisions(c)">معدّل</button>
                }
                <span class="spacer"></span>
                @if (!c.deleted && canEdit(c)) {
                  <button type="button" mat-button (click)="startEdit(c)">تعديل</button>
                }
                @if (!c.deleted && c.authorId === me()) {
                  <button type="button" mat-button (click)="remove(c)">حذف</button>
                }
              </header>
              @if (c.deleted) {
                <p class="muted deleted">حُذف هذا التعليق.</p>
              } @else if (editingId() === c.id) {
                <mat-form-field class="edit-field" subscriptSizing="dynamic">
                  <mat-label>تعديل التعليق</mat-label>
                  <textarea matInput [(ngModel)]="editText" aria-label="تعديل التعليق"></textarea>
                </mat-form-field>
                <div class="row end">
                  <button type="button" mat-stroked-button (click)="editingId.set(null)">إلغاء</button>
                  <button type="button" mat-flat-button [disabled]="!editText.trim()" (click)="saveEdit(c)">حفظ</button>
                </div>
              } @else {
                @if (c.body) {
                  <p class="body">{{ c.body }}</p>
                }
                <app-comment-attachments [commentId]="c.id" [attachments]="c.attachments" [canDownload]="canDownload()" />
                <app-comment-reactions [reactions]="c.reactions" [canReact]="canComment()" [busy]="reacting().has(c.id)" (toggled)="react(c, $event)" />
              }
            </div>
          </li>
        } @empty {
          @if (!comments.isLoading()) {
            <app-empty-state icon="comment" title="لا توجد تعليقات بعد" />
          }
        }
      </ol>
    }

    @if (canComment()) {
      <form class="composer" [class.over]="dragOver()" (ngSubmit)="add()"
        (dragover)="onDragOver($event)" (dragleave)="dragOver.set(false)" (drop)="onDrop($event)">
        <div class="mention-wrap">
          <mat-form-field class="full" subscriptSizing="dynamic">
            <mat-label>تعليق جديد</mat-label>
            <textarea #composer matInput name="body" [(ngModel)]="draft" placeholder="اكتب تعليقًا… اكتب @ للإشارة إلى عضو" aria-label="تعليق جديد"
              (input)="onComposerInput(composer)" (keydown)="onComposerKey($event, composer)" (blur)="closeMentions()"
              role="combobox" aria-autocomplete="list" [attr.aria-expanded]="mentionOptions().length > 0" aria-controls="mention-list"></textarea>
          </mat-form-field>
          @if (mentionOptions().length) {
            <ul id="mention-list" class="mentions" role="listbox" aria-label="أعضاء المشروع">
              @for (u of mentionOptions(); track u.id; let i = $index) {
                <li role="option" [attr.aria-selected]="i === mentionIndex()" [class.active]="i === mentionIndex()"
                  (mousedown)="$event.preventDefault(); pickMention(u.username, composer)">
                  {{ u.name }} <span class="ltr muted">&#64;{{ u.username }}</span>
                </li>
              }
            </ul>
          }
        </div>
        @if (files().length) {
          <ul class="chosen" aria-label="الملفات المختارة">
            @for (f of files(); track $index) {
              <li class="chip">
                <app-icon name="paperclip" size="sm" />
                <span class="name" dir="auto">{{ f.name }}</span>
                <small class="muted">{{ size(f) }}</small>
                <button type="button" class="rm" (click)="removeFile($index)" [disabled]="posting()" [attr.aria-label]="'إزالة ' + f.name"><app-icon name="close" size="sm" /></button>
              </li>
            }
          </ul>
        }
        @if (fileErrors().length) {
          <ul class="file-errors" role="alert">
            @for (e of fileErrors(); track e) { <li>{{ e }}</li> }
          </ul>
        }
        @if (posting() && files().length) {
          <mat-progress-bar mode="determinate" [value]="progress()" aria-label="جارٍ رفع الملفات" />
        }
        <div class="row end actions">
          @if (canUpload()) {
            <input #picker type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" [attr.accept]="accept()" (change)="onPick($event)" />
            <button type="button" mat-stroked-button [disabled]="posting() || files().length >= maxFiles" (click)="picker.click()">
              <app-icon name="paperclip" /> إرفاق ملفات
            </button>
          }
          <button type="submit" mat-flat-button [disabled]="!canSend() || posting()">إضافة تعليق</button>
        </div>
      </form>
    }
  `,
  styles: `
    .comments { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-4); }
    li { display: flex; gap: var(--s-3); }
    .bubble { flex: 1; min-width: 0; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--c-surface-2); border: 1px solid var(--c-border); }
    header { display: flex; align-items: center; gap: var(--s-2); margin-bottom: 4px; flex-wrap: wrap; }
    .body { white-space: pre-wrap; }
    .edited { font-size: var(--fs-xs); text-decoration: underline; }
    .full, .edit-field { display: block; width: 100%; }
    .deleted { font-style: italic; }
    .composer { margin-top: var(--s-4); display: grid; gap: var(--s-2); }
    .end { justify-content: flex-end; }
    .actions { flex-wrap: wrap; align-items: center; }
    .composer.over { outline: 2px solid var(--c-primary-fg); outline-offset: 4px; border-radius: var(--r-md); background: var(--c-surface-2); }
    .chosen, .file-errors { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--s-2); }
    .chosen .chip { display: inline-flex; align-items: center; gap: var(--s-2); max-inline-size: 100%; padding: 4px var(--s-2); border: 1px solid var(--c-border); border-radius: var(--control-radius-sm); background: var(--c-surface-2); font-size: var(--fs-sm); color: var(--c-primary-fg); }
    .chosen .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-inline-size: 180px; color: var(--c-text); }
    .chosen small { font-size: var(--fs-xs); white-space: nowrap; flex-shrink: 0; }
    .rm { display: grid; place-items: center; inline-size: 24px; block-size: 24px; padding: 0; border: 0; border-radius: var(--r-sm); background: transparent; color: var(--c-text-2); cursor: pointer; }
    .rm:hover { background: var(--c-border); }
    .rm:focus-visible { outline: none; box-shadow: var(--focus-ring); }
    .file-errors { flex-direction: column; gap: 2px; color: var(--c-danger); font-size: var(--fs-sm); }
    .edit-field { margin-bottom: var(--s-2); }
    .mention-wrap { position: relative; }
    .mentions { position: absolute; inset-inline-start: 0; top: 100%; z-index: 5; margin: 4px 0 0; padding: 6px; list-style: none; min-width: 240px; background: var(--c-surface); border: 1px solid var(--c-border); border-radius: var(--menu-radius); box-shadow: var(--shadow-md); }
    .mentions li { display: flex; align-items: center; gap: var(--s-2); padding: 6px var(--s-2); border-radius: var(--menu-item-radius); cursor: pointer; font-size: var(--fs-sm); }
    .mentions li.active { background: var(--c-emerald-50); }
  `,
})
export class CommentsPanel {
  private readonly api = inject(CommentsApi);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  private readonly settings = inject(SettingsStore);
  private readonly dialog = inject(DialogService);

  readonly subjectType = input.required<Comment['subjectType']>();
  readonly subjectId = input.required<string>();
  readonly projectId = input.required<string>();

  protected readonly me = computed(() => this.auth.user()?.id);
  protected readonly canComment = computed(() => this.auth.can('comments.create', this.projectId()));
  protected readonly comments = rxResource({
    params: () => ({ type: this.subjectType(), id: this.subjectId() }),
    stream: ({ params }) => this.api.forSubject(params.type, params.id),
    defaultValue: [],
  });

  protected draft = '';
  protected editText = '';
  protected readonly posting = signal(false);

  // ---------- attachments (module 05d): files go with the comment in one multipart request ----------

  protected readonly maxFiles = MAX_COMMENT_FILES;
  protected readonly files = signal<readonly File[]>([]);
  protected readonly fileErrors = signal<readonly string[]>([]);
  protected readonly dragOver = signal(false);
  protected readonly progress = signal(0);
  protected readonly canUpload = computed(() => this.auth.can('files.upload', this.projectId()));
  protected readonly canDownload = computed(() => this.auth.can('files.download', this.projectId()));
  protected readonly accept = computed(() => this.settings.value().attachmentExtensions.map((e) => `.${e}`).join(','));

  /** The text is optional once at least one file is chosen. */
  protected canSend(): boolean {
    return !!this.draft.trim() || this.files().length > 0;
  }

  protected size(f: File): string {
    return formatBytes(f.size);
  }

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.addFiles([...(input.files ?? [])]);
    input.value = '';
  }

  protected onDragOver(event: DragEvent): void {
    if (!this.canUpload() || this.posting() || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragOver.set(true);
  }

  protected onDrop(event: DragEvent): void {
    this.dragOver.set(false);
    if (!this.canUpload() || this.posting() || !event.dataTransfer?.files.length) return;
    event.preventDefault();
    this.addFiles([...event.dataTransfer.files]);
  }

  protected removeFile(index: number): void {
    this.files.update((list) => list.filter((_, i) => i !== index));
    this.fileErrors.set([]);
  }

  private addFiles(incoming: File[]): void {
    const result = addToSelection(this.files(), incoming, this.settings.value());
    this.files.set(result.files);
    this.fileErrors.set(result.errors);
  }
  protected readonly editingId = signal<string | null>(null);

  // ---------- @mentions (FR-COL-07): suggest only project members, who can see the resource ----------

  private readonly projects = inject(ProjectLookup);
  private readonly users = inject(UserLookup);
  private readonly mentionQuery = signal<string | null>(null);
  protected readonly mentionIndex = signal(0);

  protected readonly mentionOptions = computed(() => {
    const q = this.mentionQuery();
    if (q === null) return [];
    const memberIds = new Set(this.projects.get(this.projectId())?.members.map((m) => m.userId) ?? []);
    return this.users
      .items()
      .filter((u) => u.active && memberIds.has(u.id) && u.id !== this.me())
      .filter((u) => !q || u.username.includes(q.toLowerCase()) || u.name.includes(q))
      .slice(0, 6);
  });

  protected onComposerInput(el: HTMLTextAreaElement): void {
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    const match = /(?:^|\s)@([\p{L}\w.-]*)$/u.exec(before);
    this.mentionQuery.set(match ? match[1] : null);
    this.mentionIndex.set(0);
  }

  protected onComposerKey(event: KeyboardEvent, el: HTMLTextAreaElement): void {
    const options = this.mentionOptions();
    if (!options.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.mentionIndex.set((this.mentionIndex() + delta + options.length) % options.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      this.pickMention(options[this.mentionIndex()].username, el);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      this.closeMentions();
    }
  }

  protected pickMention(username: string, el: HTMLTextAreaElement): void {
    const caret = el.selectionStart ?? el.value.length;
    const before = el.value.slice(0, caret).replace(/@([\p{L}\w.-]*)$/u, `@${username} `);
    this.draft = before + el.value.slice(caret);
    el.value = this.draft;
    el.setSelectionRange(before.length, before.length);
    el.focus();
    this.closeMentions();
  }

  protected closeMentions(): void {
    this.mentionQuery.set(null);
  }

  // ---------- reactions (R7): shown at once, sent in the background; a failure reloads the true state ----------

  /** Comments whose reaction toggle is still on its way (one at a time per comment). */
  protected readonly reacting = signal<ReadonlySet<string>>(new Set());

  protected react(c: Comment, emoji: string): void {
    const me = this.me();
    if (!me || c.deleted || this.reacting().has(c.id)) return;
    const mine = c.reactions.some((r) => r.emoji === emoji && r.mine);
    this.comments.update((list) => list.map((x) => (x.id === c.id ? { ...x, reactions: toggleReaction(x.reactions, emoji, me) } : x)));
    this.reacting.update((s) => new Set(s).add(c.id));
    const done = () => this.reacting.update((s) => {
      const next = new Set(s);
      next.delete(c.id);
      return next;
    });
    (mine ? this.api.removeReaction(c.id, emoji) : this.api.addReaction(c.id, emoji)).subscribe({
      next: done,
      error: () => {
        done();
        this.comments.reload();
      },
    });
  }

  protected canEdit(c: Comment): boolean {
    return c.authorId === this.me() && this.auth.can('comments.edit_own', this.projectId()) && Date.now() - new Date(c.createdAt).getTime() < this.settings.value().commentEditHours * 3_600_000;
  }

  protected add(): void {
    const body = this.draft.trim();
    const files = this.files();
    if (!body && !files.length) return;
    this.posting.set(true);
    if (files.length) {
      this.progress.set(0);
      this.api.createWithFiles(this.subjectType(), this.subjectId(), body, files).subscribe({
        next: (event) => {
          if (event.type === HttpEventType.UploadProgress && event.total) this.progress.set(Math.round((event.loaded / event.total) * 100));
          if (event.type === HttpEventType.Response) {
            this.draft = '';
            this.files.set([]);
            this.fileErrors.set([]);
            this.posting.set(false);
            this.comments.reload();
          }
        },
        // The error interceptor already shows the server's Arabic message as a toast.
        error: () => this.posting.set(false),
      });
      return;
    }
    this.api.create({ subjectType: this.subjectType(), subjectId: this.subjectId(), body }).subscribe({
      next: () => {
        this.draft = '';
        this.posting.set(false);
        this.comments.reload();
      },
      error: () => this.posting.set(false),
    });
  }

  /** FR-COL-02: edit history, newest first (the oldest revision is the original text). */
  protected showRevisions(c: Comment): void {
    this.dialog.open<CommentRevisionsDialog, { commentId: string }>(CommentRevisionsDialog, { data: { commentId: c.id }, width: 'min(560px, calc(100vw - 32px))' });
  }

  protected startEdit(c: Comment): void {
    this.editText = c.body;
    this.editingId.set(c.id);
  }

  protected saveEdit(c: Comment): void {
    this.api.update(c.id, { body: this.editText.trim(), version: c.version }).subscribe(() => {
      this.editingId.set(null);
      this.comments.reload();
    });
  }

  protected remove(c: Comment): void {
    this.confirm
      .confirm({ title: 'حذف التعليق', message: 'سيُخفى نص التعليق ويبقى أثره في السجل. هل تريد المتابعة؟', confirmText: 'حذف', danger: true })
      .pipe(filter(Boolean), switchMap(() => this.api.remove(c.id, c.version)))
      .subscribe({ next: () => this.comments.reload(), error: () => this.comments.reload() });
  }
}

/** Edit history of one comment (FR-COL-02), newest first. */
@Component({
  selector: 'app-comment-revisions-dialog',
  imports: [DialogShell, MatButtonModule, ErrorState, Skeleton, AppDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell title="سجل التعديلات">
      @if (revisions.error()) {
        <app-error-state title="تعذّر تحميل السجل" (retry)="revisions.reload()" />
      } @else if (revisions.isLoading()) {
        <app-skeleton variant="lines" [count]="4" />
      } @else {
        <ol class="revs">
          @for (r of ordered(); track r.editedAt) {
            <li>
              <small class="muted">{{ r.editedAt | appDate: true }}@if ($last) { · النص الأصلي }</small>
              <p>{{ r.body }}</p>
            </li>
          } @empty {
            <li class="muted">لا توجد تعديلات مسجّلة.</li>
          }
        </ol>
      }
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إغلاق</button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    .revs { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-3); max-height: 50vh; overflow: auto; }
    .revs li { padding: var(--s-3); border: 1px solid var(--c-border); border-radius: var(--r-md); background: var(--c-surface-2); }
    .revs p { margin: var(--s-1) 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  `,
})
export class CommentRevisionsDialog {
  private readonly api = inject(CommentsApi);
  private readonly data = inject(DIALOG_DATA) as { commentId: string };
  protected readonly ref = inject(DialogRef);

  protected readonly revisions = rxResource({ params: () => this.data.commentId, stream: ({ params }) => this.api.revisions(params) });
  protected readonly ordered = computed(() =>
    this.revisions.hasValue() ? [...this.revisions.value()].sort((a, b) => b.editedAt.localeCompare(a.editedAt)) : [],
  );
}
