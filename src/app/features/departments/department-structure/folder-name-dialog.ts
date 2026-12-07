import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { isApiError } from '@core/models/api-error.model';
import { ToastService } from '@core/notifications/toast.service';
import { DepartmentStructureApi } from '@domain/departments/department-structure.api';
import {
  DepartmentFolder,
  FOLDER_NAME_MAX,
  folderNameError,
} from '@domain/departments/department-structure.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DialogShell } from '@shared/ui/dialog/dialog-shell';

export interface FolderNameDialogData {
  readonly departmentId: string;
  /** Set to rename this folder; otherwise a folder is created. */
  readonly rename?: DepartmentFolder;
  /** The folder to create under; `null` = a root. */
  readonly parent?: DepartmentFolder | null;
}

/** The saved folder, or `stale` when someone else changed it meanwhile (the caller reloads). */
export type FolderNameDialogResult = DepartmentFolder | 'stale';

/** Creates a folder or renames one. The server's refusal (taken name, too deep…) is shown under the field. */
@Component({
  selector: 'app-folder-name-dialog',
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, DialogShell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog-shell [title]="title" [subtitle]="subtitle">
      <form id="folder-name-form" class="stack" (ngSubmit)="save()">
        <mat-form-field>
          <mat-label>اسم الفولدر</mat-label>
          <input
            matInput
            id="folder-name"
            name="name"
            autocomplete="off"
            required
            cdkFocusInitial
            [attr.maxlength]="max"
            [ngModel]="name()"
            (ngModelChange)="edit($event)"
            [errorStateMatcher]="matcher"
            [attr.aria-describedby]="error() ? 'folder-name-err' : null"
          />
          <mat-hint>{{ name().length }} من {{ max }} حرف</mat-hint>
          <mat-error id="folder-name-err" role="alert">{{ error() }}</mat-error>
        </mat-form-field>
      </form>
      <ng-container dialog-actions>
        <button type="button" mat-stroked-button (click)="ref.close()">إلغاء</button>
        <button
          type="submit"
          form="folder-name-form"
          mat-flat-button
          [disabled]="saving()"
          [attr.aria-busy]="saving() ? 'true' : null"
        >
          {{ saving() ? 'جارٍ الحفظ…' : data.rename ? 'حفظ' : 'إنشاء' }}
        </button>
      </ng-container>
    </app-dialog-shell>
  `,
  styles: `
    mat-form-field {
      inline-size: 100%;
    }
  `,
})
export class FolderNameDialog {
  protected readonly ref = inject<DialogRef<FolderNameDialogResult>>(DialogRef);
  protected readonly data = inject(DIALOG_DATA) as FolderNameDialogData;
  private readonly api = inject(DepartmentStructureApi);
  private readonly toast = inject(ToastService);

  protected readonly max = FOLDER_NAME_MAX;
  protected readonly title = this.data.rename ? 'إعادة تسمية الفولدر' : 'فولدر جديد';
  protected readonly subtitle = this.data.rename
    ? ''
    : this.data.parent
      ? `داخل «${this.data.parent.name}»`
      : 'في جذر الهيكلية';

  protected readonly name = signal(this.data.rename?.name ?? '');
  protected readonly saving = signal(false);
  /** Shown once the user tried to save, or when the server refused. */
  protected readonly error = signal<string | null>(null);
  protected readonly matcher = { isErrorState: () => !!this.error() };

  protected edit(value: string): void {
    this.name.set(value);
    this.error.set(null);
  }

  protected save(): void {
    if (this.saving()) return;
    const name = this.name().trim();
    const invalid = folderNameError(name);
    if (invalid) {
      this.error.set(invalid);
      document.getElementById('folder-name')?.focus();
      return;
    }
    const renaming = this.data.rename;
    if (renaming && renaming.name === name) {
      this.ref.close();
      return;
    }
    const request$ = renaming
      ? this.api.renameFolder(renaming.id, name, renaming.version)
      : this.api.createFolder(this.data.departmentId, name, this.data.parent?.id);
    this.saving.set(true);
    request$.subscribe({
      next: (folder) => {
        this.toast.success(renaming ? 'تمت إعادة التسمية' : 'تم إنشاء الفولدر');
        this.ref.close(folder);
      },
      error: (e: unknown) => this.failed(e),
    });
  }

  /** The interceptor already toasts the server message; this keeps it next to the field. */
  private failed(error: unknown): void {
    this.saving.set(false);
    if (!isApiError(error)) return;
    if (this.data.rename && [404, 412, 428].includes(error.status)) {
      this.ref.close('stale');
      return;
    }
    const detail = Object.values(error.details ?? {})[0];
    this.error.set(detail ?? error.message);
    document.getElementById('folder-name')?.focus();
  }
}
