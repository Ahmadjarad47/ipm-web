import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { DashboardPage } from './dashboard-page';

describe('DashboardPage greeting sentence', () => {
  async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }

  async function hero(pendingApprovals: number, overdueWorkItems: number): Promise<string> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DashboardPage);
    await settle(fixture);
    http.expectOne((r) => r.url.endsWith('/dashboard/stats')).flush({ pendingApprovals, overdueWorkItems, byCategory: {}, byType: [] });
    await settle(fixture);
    return (fixture.nativeElement as HTMLElement).querySelector('.welcome p')!.textContent!.replace(/\s+/g, ' ').trim();
  }

  // One render per test: the whole page is heavy to render.
  it.each([
    [0, 0, 'لا موافقات بانتظارك، ولا أعمال متأخرة.'],
    [0, 11, 'لا موافقات بانتظارك، ولديك 11 عملًا متأخرًا.'],
    [2, 0, 'لديك موافقتان بانتظارك، ولا أعمال متأخرة.'],
    [3, 2, 'لديك 3 موافقات بانتظارك وعملان متأخران.'],
  ])('words %i pending approvals and %i overdue items', async (approvals, overdue, sentence) => {
    expect(await hero(approvals, overdue)).toContain(sentence);
  });
});
