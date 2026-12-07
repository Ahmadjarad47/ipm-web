import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DepartmentStructureApi } from './department-structure.api';

describe('DepartmentStructureApi', () => {
  let http: HttpTestingController;
  let api: DepartmentStructureApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(DepartmentStructureApi);
  });

  afterEach(() => http.verify());

  const request = (method: string, path: string) =>
    http.expectOne((r) => r.method === method && r.url.endsWith(path));

  it('lists the folders of a department', () => {
    api.folders('d1').subscribe();
    request('GET', '/departments/d1/folders').flush([]);
  });

  it('creates a folder, sending the parent only when there is one', () => {
    api.createFolder('d1', 'Manuals').subscribe();
    expect(request('POST', '/departments/d1/folders').request.body).toEqual({ name: 'Manuals' });

    api.createFolder('d1', 'Build', 'p1').subscribe();
    expect(request('POST', '/departments/d1/folders').request.body).toEqual({
      name: 'Build',
      parentId: 'p1',
    });
  });

  it('imports a zip as multipart `file`, with `parentId` when given', () => {
    const zip = new File(['x'], 'tpl.zip');
    api.importFolders('d1', zip, 'p1').subscribe();
    const body = request('POST', '/departments/d1/folders/import').request.body as FormData;
    expect((body.get('file') as File).name).toBe('tpl.zip');
    expect(body.get('parentId')).toBe('p1');

    api.importFolders('d1', zip).subscribe();
    const root = request('POST', '/departments/d1/folders/import').request.body as FormData;
    expect(root.has('parentId')).toBe(false);
  });

  it('renames with PUT, If-Match and only the name', () => {
    api.renameFolder('f1', 'New', 4).subscribe();
    const sent = request('PUT', '/department-folders/f1').request;
    expect(sent.headers.get('If-Match')).toBe('"4"');
    expect(sent.body).toEqual({ name: 'New' });
  });

  it('deletes a folder with If-Match', () => {
    let result: unknown;
    api.deleteFolder('f1', 7).subscribe((r) => (result = r));
    const pending = request('DELETE', '/department-folders/f1');
    expect(pending.request.headers.get('If-Match')).toBe('"7"');
    pending.flush({ folders: 3, files: 2 });
    expect(result).toEqual({ folders: 3, files: 2 });
  });

  it('lists the files of a folder', () => {
    api.files('f1').subscribe();
    request('GET', '/department-folders/f1/files').flush([]);
  });

  it('uploads every file under the multipart field `files`, reporting progress', () => {
    const a = new File(['1'], 'a.hex');
    const b = new File(['2'], 'b.exe');
    api.upload('f1', [a, b]).subscribe();
    const pending = request('POST', '/department-folders/f1/files');
    expect(pending.request.reportProgress).toBe(true);
    const body = pending.request.body as FormData;
    expect(body.getAll('files').map((f) => (f as File).name)).toEqual(['a.hex', 'b.exe']);
    pending.flush([]);
  });

  it('reads a download link', () => {
    let link: unknown;
    api.link('x1').subscribe((l) => (link = l));
    request('GET', '/department-files/x1/link').flush({ url: 'https://s/f', expiresAt: 't' });
    expect(link).toEqual({ url: 'https://s/f', expiresAt: 't' });
  });

  it('deletes a file', () => {
    api.deleteFile('x1').subscribe();
    request('DELETE', '/department-files/x1').flush(null, { status: 204, statusText: 'No Content' });
  });
});
