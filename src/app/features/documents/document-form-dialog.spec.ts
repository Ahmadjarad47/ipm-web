import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { DocumentsApi, DocumentTypeStore } from '@domain/documents/document.api';
import { ProjectDocument } from '@domain/documents/document.models';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { DocumentFormData, DocumentFormDialog } from './document-form-dialog';

describe('DocumentFormDialog', () => {
  let fixture: ComponentFixture<DocumentFormDialog>;
  const close = vi.fn();
  const root = () => fixture.nativeElement as HTMLElement;
  const created = { id: 'd1' } as ProjectDocument;

  async function render(data: DocumentFormData, api: Partial<DocumentsApi>) {
    close.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: DIALOG_DATA, useValue: data },
        { provide: DialogRef, useValue: { close } },
        { provide: DocumentsApi, useValue: api },
        { provide: DocumentTypeStore, useValue: { items: signal([{ id: 't1', name: 'Note', sortOrder: 1, active: true, isDefault: true, version: 1 }]) } },
      ],
    });
    fixture = TestBed.createComponent(DocumentFormDialog);
    await fixture.whenStable();
  }

  function type(selector: string, value: string) {
    const input = root().querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submit() {
    root().querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  it('creates a document without a type, so the server gives it the default one (R6)', async () => {
    const create = vi.fn(() => of(created));
    await render({ projectId: 'p1', document: null }, { create });
    await submit();
    expect(root().textContent).toContain('العنوان مطلوب');
    type('#df-title', ' محضر التسليم ');
    type('#df-body', 'السطر الأول\nالسطر الثاني');
    await submit();
    expect(create).toHaveBeenCalledWith('p1', { title: 'محضر التسليم', typeId: null, body: 'السطر الأول\nالسطر الثاني' });
    expect(close).toHaveBeenCalledWith(created);
  });

  it('edits with the document version and closes without saving on a conflict', async () => {
    const doc = { id: 'd1', projectId: 'p1', title: 'م', typeId: 't1', body: '', version: 7 } as ProjectDocument;
    const update = vi.fn(() => of({}));
    await render({ projectId: 'p1', document: doc }, { update });
    type('#df-title', 'مواصفات');
    await submit();
    expect(update).toHaveBeenCalledWith('d1', { title: 'مواصفات', typeId: 't1', body: '' }, 7);
    expect(close).toHaveBeenCalledWith(true);
  });
});
