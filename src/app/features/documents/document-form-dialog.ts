import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isApiError } from '@core/models/api-error.model';
import { DocumentsApi, DocumentTypeStore } from '@domain/documents/document.api';
import { DocumentSave, documentProblems, MAX_DOCUMENT_BODY, MAX_DOCUMENT_TITLE, ProjectDocument, selectableTypes } from '@domain/documents/document.models';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';

export interface DocumentFormData {
  readonly projectId: string;
  /** `null` creates a document. */
  readonly document: ProjectDocument | null;
}

const DOCUMENT_FIELDS: readonly string[] = ['title', 'typeId', 'body'];

/** Creates or edits a project document: title, type (the default one when left empty) and plain text. Closes with `true` once saved. */
@Component({
  selector: 'app-document-form-dialog',
  imports: [MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="editing ? 'تعديل المستند' : 'مستند جديد'" subtitle="تُرفق الملفات من صفحة المستند بعد حفظه.">
      <form id="document-form" class="form-grid" (submit)="$event.preventDefault(); save()" novalidate>
        <mat-form-field>
          <mat-label>العنوان</mat-label>
          <input matInput id="df-title" required [attr.maxlength]="maxTitle" [value]="title()" (input)="title.set($any($event.target).value)" />
          @if (errors()['title']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field>
          <mat-label>النوع</mat-label>
          <mat-select id="df-type" [value]="typeId()" (selectionChange)="typeId.set($event.value)">
            <mat-option [value]="null">النوع الافتراضي</mat-option>
            @for (t of types(); track t.id) { <mat-option [value]="t.id">{{ t.name }}@if (!t.active) { (معطّل) }</mat-option> }
          </mat-select>
          @if (errors()['typeId']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
        </mat-form-field>
        <mat-form-field class="span-2">
          <mat-label>النص</mat-label>
          <textarea matInput id="df-body" rows="12" [attr.maxlength]="maxBody" dir="auto" [value]="body()" (input)="body.set($any($event.target).value)"></textarea>
          @if (errors()['body']; as e) { <mat-hint class="error-text">{{ e }}</mat-hint> }
          @else { <mat-hint align="end">{{ body().length }} / {{ maxBody }}</mat-hint> }
        </mat-form-field>
        @if (formError(); as e) { <p class="error-text span-2" role="alert">{{ e }}</p> }
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button type="submit" form="document-form" mat-flat-button [disabled]="saving()" [attr.aria-busy]="saving()">
          {{ saving() ? 'جارٍ الحفظ…' : editing ? 'حفظ' : 'إنشاء المستند' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field { inline-size: 100%; }
    .form-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
    .form-grid .span-2 { grid-column: 1 / -1; }
  `,
})
export class DocumentFormDialog {
  protected readonly ref = inject<DialogRef<ProjectDocument | true>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as DocumentFormData;
  private readonly api = inject(DocumentsApi);
  private readonly typeStore = inject(DocumentTypeStore);

  protected readonly editing = this.data.document;
  protected readonly maxTitle = MAX_DOCUMENT_TITLE;
  protected readonly maxBody = MAX_DOCUMENT_BODY;

  protected readonly title = signal(this.editing?.title ?? '');
  protected readonly typeId = signal<string | null>(this.editing?.typeId ?? null);
  protected readonly body = signal(this.editing?.body ?? '');
  protected readonly saving = signal(false);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly formError = signal('');

  /** Active types in their order; the type a document already has stays selectable even when it was deactivated since. */
  protected readonly types = computed(() => selectableTypes(this.typeStore.items(), this.editing?.typeId ?? null));

  protected save(): void {
    const problems = documentProblems({ title: this.title(), body: this.body() });
    this.errors.set(problems);
    this.formError.set('');
    if (Object.keys(problems).length) return;
    const body: DocumentSave = { title: this.title().trim(), typeId: this.typeId(), body: this.body() };
    this.saving.set(true);
    const done = (result: ProjectDocument | true) => this.ref.close(result);
    const fail = (e: unknown) => {
      this.saving.set(false);
      if (!isApiError(e)) return;
      if (this.editing && (e.status === 409 || e.status === 412)) {
        this.ref.close();
        return;
      }
      const mapped = Object.fromEntries(Object.entries(e.details ?? {}).filter(([k]) => DOCUMENT_FIELDS.includes(k)));
      this.errors.set(mapped);
      if (!Object.keys(mapped).length) this.formError.set(e.message);
    };
    if (this.editing) this.api.update(this.editing.id, body, this.editing.version).subscribe({ next: () => done(true), error: fail });
    else this.api.create(this.data.projectId, body).subscribe({ next: (created) => done(created), error: fail });
  }
}
