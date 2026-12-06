import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DIALOG_DATA, DialogRef, DialogService } from './dialog.service';

@Component({
  template: `<h2>عنوان</h2><div class="db"><input id="first" /><input id="second" /></div>`,
})
class WithForm {
  readonly ref = inject(DialogRef);
}

@Component({ template: `<h2 id="head">عنوان</h2><p>نص</p>` })
class NoForm {}

@Component({ template: `<p>{{ data }}</p>` })
class WithData {
  readonly ref = inject<DialogRef<string>>(DialogRef);
  readonly data = inject(DIALOG_DATA);
}

describe('DialogService (Material)', () => {
  it('focuses the first form control and restores focus to the opener on close', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);

    const ref = TestBed.inject(DialogService).open(WithForm);
    expect((document.activeElement as HTMLElement).id).toBe('first');

    ref.close();
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
    opener.remove();
  });

  it('falls back to the heading when there is no form control', () => {
    const ref = TestBed.inject(DialogService).open(NoForm);
    expect((document.activeElement as HTMLElement).id).toBe('head');
    ref.close();
  });

  it('passes data and emits the result once, then completes', async () => {
    const ref = TestBed.inject(DialogService).open<WithData, string, string>(WithData, { data: 'مرحبا' });
    expect(document.querySelector('.app-dialog p')?.textContent).toContain('مرحبا');
    const seen: (string | undefined)[] = [];
    let completed = false;
    ref.afterClosed.subscribe({ next: (r) => seen.push(r), complete: () => (completed = true) });
    ref.close('تم');
    await vi.waitFor(() => expect(completed).toBe(true));
    expect(seen).toEqual(['تم']);
  });

  it('is not dismissed by Escape when dismissible is false', () => {
    const ref = TestBed.inject(DialogService).open(NoForm, { dismissible: false });
    let closed = false;
    ref.afterClosed.subscribe(() => (closed = true));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    expect(closed).toBe(false);
    ref.close();
  });
});
