import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ToastService } from '@core/notifications/toast.service';
import { ProjectsApi } from '@domain/projects/project.api';
import { FavoriteStar } from './favorite-star';

describe('FavoriteStar', () => {
  async function render(favorite: boolean, setFavorite: ReturnType<typeof vi.fn>) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ProjectsApi, useValue: { setFavorite } },
        { provide: ToastService, useValue: { success: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(FavoriteStar);
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('favorite', favorite);
    fixture.componentRef.setInput('name', 'ERP');
    await fixture.whenStable();
    const button = () => fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    return { fixture, button };
  }

  it('stars the project and tells the page', async () => {
    const setFavorite = vi.fn(() => of(undefined));
    const { fixture, button } = await render(false, setFavorite);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    expect(button().getAttribute('aria-pressed')).toBe('false');
    button().click();
    await fixture.whenStable();
    expect(setFavorite).toHaveBeenCalledWith('p1', true);
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(changed).toHaveBeenCalledWith(true);
  });

  it('puts the star back when the server refuses', async () => {
    const setFavorite = vi.fn(() => throwError(() => new Error('404')));
    const { fixture, button } = await render(true, setFavorite);
    button().click();
    await fixture.whenStable();
    expect(setFavorite).toHaveBeenCalledWith('p1', false);
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });
});
