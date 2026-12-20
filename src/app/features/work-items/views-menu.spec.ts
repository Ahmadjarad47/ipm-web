import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { SavedViewsApi } from '@domain/views/saved-view.api';
import { SavedView } from '@domain/views/saved-view.models';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { resetViewMigrations } from './saved-views';
import { ViewsMenu } from './views-menu';

const view = (over: Partial<SavedView>): SavedView => ({
  id: 'v', name: 'عرض', projectId: null, isPublic: false, ownerId: 'me', ownerName: 'أنا', isMine: true, canEdit: true, state: { filters: {}, view: 'table' }, version: 2, ...over,
});

describe('ViewsMenu', () => {
  let fixture: ComponentFixture<ViewsMenu>;
  const root = () => document.body;

  afterEach(() => {
    fixture?.destroy();
    resetViewMigrations();
  });

  async function render(views: readonly SavedView[], canPublish: boolean, projectId: string | null = 'p1') {
    const api = { list: vi.fn(() => of(views)), create: vi.fn(() => of(view({ id: 'new' }))), update: vi.fn(() => of(undefined)), remove: vi.fn(() => of(undefined)) };
    TestBed.configureTestingModule({
      providers: [
        { provide: SavedViewsApi, useValue: api },
        { provide: AuthService, useValue: { can: (key: string, pid?: string | null) => canPublish && key === 'views.publish' && pid === projectId } },
        { provide: StatusLookup, useValue: { items: signal([]) } },
      ],
    });
    fixture = TestBed.createComponent(ViewsMenu);
    fixture.componentRef.setInput('userId', 'me');
    fixture.componentRef.setInput('current', { filters: { projectId: 'p1' }, view: 'table' });
    fixture.componentRef.setInput('projectId', projectId);
    await fixture.whenStable();
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
    return api;
  }

  it('lists the project views and shows a public view of someone else as read-only', async () => {
    const api = await render([view({ id: 'mine', name: 'لي' }), view({ id: 'pub', name: 'كل المفتوحة', isPublic: true, isMine: false, canEdit: false, ownerName: 'سارة' })], false);
    expect(api.list).toHaveBeenCalledWith('p1');
    const text = root().textContent ?? '';
    expect(text).toContain('عروضي');
    expect(text).toContain('عروض عامة');
    expect(root().querySelector('[aria-label="حذف لي"]')).not.toBeNull();
    expect(root().querySelector('[aria-label="حذف كل المفتوحة"]')).toBeNull();
    expect(root().querySelector('[aria-label="للقراءة فقط"]')).not.toBeNull();
  });

  it('allows a public view only with views.publish, and saves it for the scoped project', async () => {
    let api = await render([], false);
    const box = () => root().querySelector('.views-menu input[type=checkbox]') as HTMLInputElement;
    expect(box().disabled).toBe(true);
    fixture.destroy();
    TestBed.resetTestingModule();

    api = await render([], true);
    expect(box().disabled).toBe(false);
    box().click();
    const name = root().querySelector('.views-menu input[matinput], .views-menu .name input') as HTMLInputElement;
    name.value = 'مفتوحة للفريق';
    name.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    ([...root().querySelectorAll('.views-menu button')].find((b) => b.textContent?.includes('حفظ العرض الحالي')) as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(api.create).toHaveBeenCalledWith({ name: 'مفتوحة للفريق', projectId: 'p1', isPublic: true, state: { filters: { projectId: 'p1' }, view: 'table' } });
  });
});
