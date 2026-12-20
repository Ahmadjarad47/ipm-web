import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ProjectFieldsApi } from '@domain/projects/project-fields.api';
import { ProjectFieldDefinition } from '@domain/projects/project-fields.models';
import { RoleLookup } from '@domain/users/user.api';
import { DIALOG_DATA, DialogRef } from '@shared/ui/dialog/dialog.service';
import { FieldDialog } from './field-dialogs';

const roles = [
  { id: 'r-admin', name: 'مدير المشروع', scope: 'project' },
  { id: 'r-sys', name: 'مدير النظام', scope: 'system' },
  { id: 'r-stake', name: 'صاحب مصلحة', scope: 'project' },
];

const pmField: ProjectFieldDefinition = {
  id: 'f1', key: 'project_manager', label: 'مدير المشروع', type: 'user', multiple: false, required: false, sectionId: null, sortOrder: 1,
  options: [], hint: null, min: null, max: null, active: true, grantsRoleId: null, version: 3,
};

describe('FieldDialog: a user field that grants a role (R11)', () => {
  async function render(field: ProjectFieldDefinition | null) {
    const updateField = vi.fn(() => of(field));
    const createField = vi.fn(() => of(field));
    TestBed.configureTestingModule({
      providers: [
        { provide: DIALOG_DATA, useValue: { field, sections: [], nextOrder: 1 } },
        { provide: DialogRef, useValue: { close: vi.fn() } },
        { provide: ProjectFieldsApi, useValue: { updateField, createField } },
        { provide: RoleLookup, useValue: { items: signal(roles) } },
      ],
    });
    const fixture = TestBed.createComponent(FieldDialog);
    await fixture.whenStable();
    return { fixture, updateField, createField, root: fixture.nativeElement as HTMLElement };
  }

  it('offers only project-scope roles and sends the chosen one', async () => {
    const { fixture, updateField, root } = await render(pmField);
    expect(root.querySelector('#pf-grants-role')).not.toBeNull();
    const component = fixture.componentInstance as unknown as { projectRoles: () => readonly { id: string }[]; grantsRoleId: { set(v: string): void } };
    expect(component.projectRoles().map((r) => r.id)).toEqual(['r-stake', 'r-admin']);
    component.grantsRoleId.set('r-admin');
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(updateField).toHaveBeenCalledWith('f1', expect.objectContaining({ type: 'user', grantsRoleId: 'r-admin' }), 3);
  });

  it('has no role to grant on other field types', async () => {
    const { fixture, createField, root } = await render(null);
    expect(root.querySelector('#pf-grants-role')).toBeNull();
    const input = root.querySelector('#pf-label') as HTMLInputElement;
    input.value = 'Phase';
    input.dispatchEvent(new Event('input'));
    root.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(createField).toHaveBeenCalledWith(expect.objectContaining({ type: 'text', key: 'phase', grantsRoleId: null }));
  });
});
