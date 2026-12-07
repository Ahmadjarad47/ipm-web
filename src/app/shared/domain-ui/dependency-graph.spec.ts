import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { WorkItem, WorkItemRelation } from '@domain/work-items/work-item.models';
import { RelationTypeLookup, WorkItemTypeLookup } from '@domain/work-items/work-item.api';
import { StatusLookup } from '@domain/workflow/workflow.api';
import { DependencyGraph } from './dependency-graph';

const TYPES = [
  { id: 't1', name: 'مهمة', color: '#2c6a5f', icon: 'task', order: 1 },
  { id: 't2', name: 'خطأ', color: '#9b2c3a', icon: 'bug', order: 2 },
];
const REL_TYPES = [{ id: 'blocks', name: 'يحجب', forwardLabel: 'يحجب', reverseLabel: 'محجوب بـ' }];
const STATUSES = [{ id: 's1', name: 'مفتوح', category: 'todo' }];

const item = (id: string, typeId: string) => ({ id, ref: id.toUpperCase(), title: id, typeId, statusId: 's1', parentId: null }) as unknown as WorkItem;
const ITEMS = [item('a', 't1'), item('b', 't2')];
const RELATIONS = [{ id: 'r1', sourceId: 'a', targetId: 'b', relationTypeId: 'blocks' }] as unknown as WorkItemRelation[];

const lookup = <T extends { id: string }>(rows: T[]) => ({ items: signal(rows), get: (id: string | undefined) => rows.find((r) => r.id === id) });

async function render() {
  TestBed.configureTestingModule({
    providers: [
      { provide: WorkItemTypeLookup, useValue: lookup(TYPES) },
      { provide: RelationTypeLookup, useValue: lookup(REL_TYPES) },
      { provide: StatusLookup, useValue: lookup(STATUSES) },
    ],
  });
  const fixture = TestBed.createComponent(DependencyGraph);
  fixture.componentRef.setInput('items', ITEMS);
  fixture.componentRef.setInput('relations', RELATIONS);
  await fixture.whenStable();
  return fixture;
}

describe('DependencyGraph filters', () => {
  it('renders with every type and link filter selected, without a change-detection loop', async () => {
    const fixture = await render();
    const host: HTMLElement = fixture.nativeElement;
    const chips = [...host.querySelectorAll('mat-chip-option')];
    expect(chips.length).toBe(3);
    expect(chips.every((c) => c.getAttribute('aria-selected') === 'true' || c.querySelector('[aria-selected="true"]'))).toBe(true);
    expect(host.textContent).toContain('A يحجب B');
  });

  it('hides a type when the user deselects its chip, and shows it again on reselect', async () => {
    const fixture = await render();
    const host: HTMLElement = fixture.nativeElement;
    const bugChip = () => [...host.querySelectorAll<HTMLElement>('mat-chip-option')].find((c) => c.textContent?.includes('خطأ'))!;
    const press = async () => {
      bugChip().querySelector<HTMLElement>('button, [role="option"]')!.click();
      await fixture.whenStable();
    };

    await press();
    expect(host.textContent).not.toContain('A يحجب B');
    expect(host.textContent).toContain('لا توجد اعتماديات');
    await press();
    expect(host.textContent).toContain('A يحجب B');
  });
});
