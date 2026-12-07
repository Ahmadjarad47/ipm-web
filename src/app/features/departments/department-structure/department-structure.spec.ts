import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { PermissionKey } from '@core/auth/permissions';
import { errorInterceptor } from '@core/http/interceptors';
import { DepartmentStructure } from './department-structure';

describe('DepartmentStructure', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DepartmentStructure>;

  const folders = [
    { id: 'fw', parentId: null, name: 'Firmware', fileCount: 0, version: 1 },
    { id: 'build', parentId: 'fw', name: 'Build', fileCount: 1, version: 1 },
    { id: 'man', parentId: null, name: 'Manuals', fileCount: 0, version: 1 },
  ];
  const file = {
    id: 'x1',
    fileName: 'app.hex',
    size: 2048,
    contentType: 'application/octet-stream',
    uploadedBy: 'me',
    createdAt: '2026-12-01T10:00:00Z',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  function signIn(...permissions: PermissionKey[]): void {
    TestBed.inject(AuthService).establish({
      token: 't',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      user: { id: 'me', name: 'Me', email: 'me@x', title: '' },
      systemPermissions: permissions,
      projectPermissions: {},
      denied: [],
    });
  }

  async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  const matching = (suffix: string) => http.match((r) => r.url.endsWith(suffix));

  async function open(active = true): Promise<HTMLElement> {
    fixture = TestBed.createComponent(DepartmentStructure);
    fixture.componentRef.setInput('departmentId', 'd1');
    fixture.componentRef.setInput('active', active);
    fixture.detectChanges();
    await settle();
    matching('/departments/d1/folders').forEach((r) => r.flush(folders));
    matching('/users/directory').forEach((r) =>
      r.flush([{ id: 'me', username: 'me', name: 'Me', isActive: true, departmentId: 'd1' }]),
    );
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the root folders with their file counts, children hidden until expanded', async () => {
    signIn();
    const el = await open();
    const names = [...el.querySelectorAll('.node__name')].map((n) => n.textContent?.trim());
    expect(names).toEqual(['Firmware', 'Manuals']);
  });

  it('lists the files of the chosen folder and offers no write actions without permission', async () => {
    signIn();
    const el = await open();
    (el.querySelector('.node__main') as HTMLButtonElement).click();
    await settle();
    matching('/department-folders/fw/files').forEach((r) => r.flush([file]));
    await settle();

    expect(el.textContent).toContain('app.hex');
    expect(el.textContent).not.toContain('فولدر جديد');
    expect(el.textContent).not.toContain('رفع ملفات');
    expect(el.querySelector('.node__menu')).toBeNull();
  });

  it('offers management and upload with structure.manage,', async () => {
    signIn('structure.manage');
    const el = await open();
    expect(el.textContent).toContain('فولدر جديد');
    expect(el.textContent).toContain('استيراد من zip');
    expect(el.querySelectorAll('.node__menu')).toHaveLength(2);

  });

  it('is read-only for an inactive department', async () => {
    signIn('structure.manage', 'structure.upload');
    const el = await open(false);
    expect(el.textContent).not.toContain('فولدر جديد');
    expect(el.querySelector('.node__menu')).toBeNull();
  });
});
