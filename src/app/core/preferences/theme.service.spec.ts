import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesStore } from './preferences.store';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
  });

  it('sets and clears data-theme on <html>', () => {
    const theme = TestBed.inject(ThemeService);
    theme.apply('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    theme.apply('auto');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('turns transitions off only while the theme changes', () => {
    const theme = TestBed.inject(ThemeService);
    const root = document.documentElement;
    theme.apply('light');
    const add = vi.spyOn(root.classList, 'add');
    theme.apply('dark');
    expect(add).toHaveBeenCalledWith('theme-switching');
    expect(root.classList.contains('theme-switching')).toBe(false);
    add.mockClear();
    theme.apply('dark');
    expect(add).not.toHaveBeenCalled();
    add.mockRestore();
  });

  it('follows the preference store', () => {
    TestBed.inject(ThemeService);
    const prefs = TestBed.inject(PreferencesStore);
    prefs.update({ theme: 'light' });
    TestBed.tick();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
