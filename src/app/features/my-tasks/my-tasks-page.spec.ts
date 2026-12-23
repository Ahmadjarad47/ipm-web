import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { MyTasksPage } from './my-tasks-page';

describe('MyTasksPage summary', () => {
  async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  it('shows «—» and no counts when the first load fails, then the numbers after a retry', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(MyTasksPage);
    const root = fixture.nativeElement as HTMLElement;
    const values = () => [...root.querySelectorAll('app-kpi-card .value')].map((e) => e.textContent?.trim());
    const tabs = () => [...root.querySelectorAll('[role=tab]')].map((e) => e.textContent?.trim());
    const tasks = () => http.expectOne((r) => r.url.endsWith('/me/tasks'));
    await settle(fixture);

    tasks().flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(values()).toEqual(['—', '—', '—', '—']);
    expect(tabs()).toEqual(['مفتوحة', 'منجزة']);

    root.querySelector<HTMLButtonElement>('app-error-state button')!.click();
    await settle(fixture);
    tasks().flush({ page: { items: [], total: 0, page: 1, pageSize: 50 }, summary: { open: 3, overdue: 1, dueToday: 0, dueThisWeek: 2, done: 4, byProject: [] } });
    await settle(fixture);
    expect(values()).toEqual(['3', '1', '0', '2']);
    expect(tabs()).toEqual(['مفتوحة (3)', 'منجزة (4)']);
  });
});
