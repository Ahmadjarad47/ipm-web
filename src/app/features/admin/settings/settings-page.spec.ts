import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ToastService } from '@core/notifications/toast.service';
import { SettingsStore } from '@domain/settings/settings.api';
import { DEFAULT_SETTINGS, SystemSettings } from '@domain/settings/settings.models';
import { WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { SettingsPage } from './settings-page';

describe('SettingsPage: working days (R13)', () => {
  async function render(omit: readonly (keyof SystemSettings)[] = []) {
    const saved: SystemSettings = { ...DEFAULT_SETTINGS, id: 'settings', createdAt: '', updatedAt: '', version: 4 };
    for (const key of omit) delete (saved as unknown as Record<string, unknown>)[key];
    const update = vi.fn(() => of(saved));
    TestBed.configureTestingModule({
      providers: [
        { provide: SettingsStore, useValue: { value: signal(saved), current: signal(saved), loading: signal(false), update, reload: vi.fn() } },
        { provide: WorkItemTypeLookup, useValue: { items: signal([]) } },
        { provide: ToastService, useValue: { success: vi.fn(), info: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const day = (label: string) =>
      [...root.querySelectorAll('mat-checkbox')].find((c) => c.textContent?.trim() === label)!.querySelector('input') as HTMLInputElement;
    return { fixture, root, update, day };
  }

  it('is not dirty after loading a record without the settings the server may omit', async () => {
    const { fixture, day } = await render(['progressMode', 'workingDays', 'progressIncludedTypeIds']);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    day('السبت').click();
    await fixture.whenStable();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('shows the organisation week with Friday and Saturday off by default', async () => {
    const { root, day } = await render();
    expect(day('الأحد').checked).toBe(true);
    expect(day('الجمعة').checked).toBe(false);
    expect(root.textContent).toContain('العطلة الأسبوعية: السبت والجمعة.');
  });

  it('refuses to save without a working day, and saves the days in ISO order', async () => {
    const { fixture, root, update, day } = await render();
    for (const label of ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس']) day(label).click();
    await fixture.whenStable();
    expect(root.textContent).toContain('اختر يوم عمل واحدًا على الأقل');
    (root.querySelector('button[type=submit]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(update).not.toHaveBeenCalled();

    day('السبت').click();
    day('الأحد').click();
    await fixture.whenStable();
    (root.querySelector('button[type=submit]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ workingDays: [6, 7], version: 4 }));
  });
});
