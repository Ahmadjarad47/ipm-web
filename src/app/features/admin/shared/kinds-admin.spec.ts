import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { DocumentTypesApi, DocumentTypeStore } from '@domain/documents/document.api';
import { DocumentTypesPage } from '../document-types/document-types-page';

describe('DocumentTypesPage (shared kinds admin)', () => {
  it('lists the types in order, marks the default and deactivates one with its version', async () => {
    const update = vi.fn(() => of({}));
    const reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: DocumentTypesApi, useValue: { create: vi.fn(), update } },
        {
          provide: DocumentTypeStore,
          useValue: {
            items: signal([
              { id: 't2', name: 'Report', sortOrder: 5, active: true, isDefault: false, version: 3 },
              { id: 't1', name: 'Note', sortOrder: 1, active: true, isDefault: true, version: 1 },
            ]),
            loading: signal(false),
            error: signal(undefined),
            reload,
            afterWrite: <T,>(o: T) => o,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DocumentTypesPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(reload).toHaveBeenCalled();
    const rows = [...root.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');
    expect(rows[0]).toContain('Note');
    expect(rows[0]).toContain('افتراضي');
    expect(rows[1]).toContain('Report');

    const toggles = root.querySelectorAll('tbody tr app-active-toggle button, tbody tr app-active-toggle input');
    (toggles[toggles.length - 1] as HTMLElement).click();
    await fixture.whenStable();
    expect(update).toHaveBeenCalledWith('t2', { name: 'Report', sortOrder: 5, active: false, isDefault: false }, 3);
  });
});
