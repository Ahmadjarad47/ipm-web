import { ComponentFixture } from '@angular/core/testing';
import { MatSelect } from '@angular/material/select';
import { By } from '@angular/platform-browser';

/** Test helpers for `mat-select` (the options live in the CDK overlay, so tests drive the component, not the DOM). */
export function matSelectOf(fixture: ComponentFixture<unknown>, selector = 'mat-select'): MatSelect | null {
  return fixture.debugElement.query(By.css(selector))?.componentInstance ?? null;
}

export function selectValue(fixture: ComponentFixture<unknown>, selector = 'mat-select'): unknown {
  return matSelectOf(fixture, selector)?.value;
}

/** Option values currently offered, without the empty «choose» placeholder option. */
export function offeredValues(fixture: ComponentFixture<unknown>, selector = 'mat-select'): string[] {
  return (matSelectOf(fixture, selector)?.options.toArray() ?? []).map((o) => String(o.value)).filter((v) => v !== '');
}

/** Picks an option like a user would (opens the panel, selects, lets the select emit `selectionChange`). */
export function chooseOption(fixture: ComponentFixture<unknown>, value: string, selector = 'mat-select'): void {
  const select = matSelectOf(fixture, selector)!;
  select.open();
  fixture.detectChanges();
  select.options.find((o) => o.value === value)!._selectViaInteraction();
  select.close();
  fixture.detectChanges();
}
