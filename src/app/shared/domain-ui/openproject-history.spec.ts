import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { OpenProjectHistoryApi, OpenProjectHistoryEntry } from '@domain/activity/openproject-history';
import { OpenProjectHistory } from './openproject-history';

describe('OpenProjectHistory section', () => {
  let fixture: ComponentFixture<OpenProjectHistory>;
  const root = () => fixture.nativeElement as HTMLElement;

  async function render(entries: readonly OpenProjectHistoryEntry[]) {
    TestBed.configureTestingModule({ providers: [{ provide: OpenProjectHistoryApi, useValue: { forSubject: () => of(entries) } }] });
    fixture = TestBed.createComponent(OpenProjectHistory);
    fixture.componentRef.setInput('subject', 'work-item');
    fixture.componentRef.setInput('subjectId', 'w1');
    await fixture.whenStable();
  }

  it('renders nothing when the subject has no imported history', async () => {
    await render([]);
    expect(root().querySelector('section')).toBeNull();
  });

  it('labels the fields in Arabic and collapses a description change', async () => {
    await render([
      {
        id: 'h1', version: 4, at: '2025-03-01T08:00:00Z', actorId: 'u1', actorName: 'Ahmad',
        changes: [
          { field: 'status', from: 'New', to: 'In progress' },
          { field: 'description', from: 'old text', to: 'new text' },
          { field: 'cf:Customer', from: null, to: 'ACME' },
        ],
      },
    ]);
    const text = root().textContent ?? '';
    expect(text).toContain('السجل من OpenProject');
    expect(text).toContain('Ahmad');
    expect(text).toContain('الحالة:');
    expect(text).toContain('Customer (حقل مخصص)');
    const details = root().querySelector('details');
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain('الوصف');
  });
});
