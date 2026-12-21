import { firstValueFrom, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SavedViewsApi } from '@domain/views/saved-view.api';
import { SavedView } from '@domain/views/saved-view.models';
import {
  defaultViewKey,
  loadDefaultView,
  localViewsKey,
  LocalView,
  migrateLocalViews,
  remapDefault,
  resetViewMigrations,
  viewsToUpload,
} from './saved-views';

const state = (q: string) => ({ filters: {}, view: 'table' as const, search: q });
const local = (id: string, name: string): LocalView => ({ id, name, state: state(name) });
const server = (id: string, name: string, isMine = true): SavedView => ({
  id, name, projectId: null, isPublic: !isMine, ownerId: isMine ? 'me' : 'u2', ownerName: '', isMine, canEdit: isMine, state: state(name), version: 1,
});

describe('moving browser views to the server', () => {
  it('uploads only the views I do not have on the server under the same name', () => {
    const plan = viewsToUpload([local('v-1', 'مفتوحة'), local('v-2', 'المتأخرة لي'), local('v-3', ' مفتوحة ')], [server('s1', 'مفتوحة'), server('s2', 'المتأخرة لي', false)]);
    expect(plan.map((v) => v.id)).toEqual(['v-2']);
  });

  it('points the default view at the server copy of the same name', () => {
    const old = { id: 'v-2', state: state('x') };
    expect(remapDefault(old, [local('v-2', 'لي')], [server('s9', 'لي')])).toEqual({ id: 's9', state: state('x') });
    expect(remapDefault({ id: 'b-mine', state: state('') }, [local('v-2', 'لي')], [])).toEqual({ id: 'b-mine', state: state('') });
    expect(remapDefault(null, [], [])).toBeNull();
  });
});

describe('migrateLocalViews', () => {
  beforeEach(() => {
    localStorage.clear();
    resetViewMigrations();
  });
  afterEach(() => localStorage.clear());

  function api(existing: readonly SavedView[]) {
    let n = 0;
    return {
      list: vi.fn(() => of(existing)),
      create: vi.fn((body: { name: string }) => of(server(`new-${++n}`, body.name))),
    };
  }

  it('does nothing when the browser holds no views', async () => {
    const fake = api([]);
    await firstValueFrom(migrateLocalViews(fake as unknown as SavedViewsApi, 'me'));
    expect(fake.list).not.toHaveBeenCalled();
  });

  it('uploads the missing views as private ones, clears the old key and keeps the default view working', async () => {
    localStorage.setItem(localViewsKey('me'), JSON.stringify([local('v-1', 'مفتوحة'), local('v-2', 'لي')]));
    localStorage.setItem(defaultViewKey('me'), JSON.stringify({ id: 'v-2', state: state('لي') }));
    const fake = api([server('s1', 'مفتوحة')]);

    await firstValueFrom(migrateLocalViews(fake as unknown as SavedViewsApi, 'me'));

    expect(fake.create).toHaveBeenCalledTimes(1);
    expect(fake.create).toHaveBeenCalledWith({ name: 'لي', projectId: null, isPublic: false, state: state('لي') });
    expect(localStorage.getItem(localViewsKey('me'))).toBeNull();
    expect(JSON.parse(localStorage.getItem(defaultViewKey('me'))!)).toEqual({ id: 'new-1', state: state('لي') });
    expect(loadDefaultView('me')).toEqual(state('لي'));
  });

  it('keeps the browser views when the server cannot be reached, for the next try', async () => {
    localStorage.setItem(localViewsKey('me'), JSON.stringify([local('v-1', 'مفتوحة')]));
    const failing = { list: vi.fn(() => throwError(() => new Error('offline'))), create: vi.fn() };
    await expect(firstValueFrom(migrateLocalViews(failing as unknown as SavedViewsApi, 'me'))).rejects.toThrow('offline');
    expect(localStorage.getItem(localViewsKey('me'))).not.toBeNull();
    expect(failing.create).not.toHaveBeenCalled();
  });
});
