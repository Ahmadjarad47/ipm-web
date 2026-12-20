import { describe, expect, it } from 'vitest';
import { toCatalog } from './project-fields.api';
import {
  fieldErrorsByKey,
  formatProjectFieldValue,
  GENERAL_GROUP_ID,
  groupFields,
  isEmptyValue,
  mergeFieldValues,
  optionsProblem,
  optionValueFrom,
  ProjectFieldCatalog,
  ProjectFieldDefinition,
  toStoredValue,
  validateFieldValue,
  valueList,
} from './project-fields.models';

const field = (over: Partial<ProjectFieldDefinition>): ProjectFieldDefinition => ({
  id: over.key ?? 'f',
  key: 'f',
  label: 'حقل',
  type: 'text',
  multiple: false,
  required: false,
  sectionId: null,
  sortOrder: 1,
  options: [],
  hint: null,
  min: null,
  max: null,
  active: true,
  grantsRoleId: null,
  version: 1,
  ...over,
});

const catalog: ProjectFieldCatalog = {
  sections: [
    { id: 's2', name: 'الحوكمة', sortOrder: 2, active: true, version: 1 },
    { id: 's1', name: 'الأساسية', sortOrder: 1, active: true, version: 1 },
    { id: 's3', name: 'قديم', sortOrder: 3, active: false, version: 1 },
  ],
  fields: [
    field({ key: 'sponsor', type: 'user', sectionId: 's2', sortOrder: 2 }),
    field({ key: 'manager', type: 'user', sectionId: 's2', sortOrder: 1 }),
    field({ key: 'phase', type: 'select', sectionId: 's1' }),
    field({ key: 'note', sectionId: null }),
    field({ key: 'legacy', sectionId: 's3' }),
    field({ key: 'retired', sectionId: 's1', active: false, sortOrder: 9 }),
  ],
};

describe('project fields: grouping', () => {
  it('puts fields under active sections in order, and orphans under a leading «عام»', () => {
    const groups = groupFields(catalog);
    expect(groups.map((g) => g.id)).toEqual([GENERAL_GROUP_ID, 's1', 's2']);
    expect(groups[0].fields.map((f) => f.key)).toEqual(['note', 'legacy']);
    expect(groups[2].fields.map((f) => f.key)).toEqual(['manager', 'sponsor']);
  });

  it('hides inactive fields unless the project still holds a value for them', () => {
    expect(groupFields(catalog).flatMap((g) => g.fields.map((f) => f.key))).not.toContain('retired');
    expect(groupFields(catalog, ['retired']).find((g) => g.id === 's1')?.fields.map((f) => f.key)).toEqual(['phase', 'retired']);
  });

  it('leaves out empty groups', () => {
    expect(groupFields({ sections: catalog.sections, fields: [] })).toEqual([]);
  });
});

describe('project fields: values', () => {
  const users = (id: string) => ({ u1: 'أحمد', u2: 'سارة' })[id] ?? id;

  it('formats option labels, user names, booleans and lists', () => {
    const phase = field({ type: 'select', options: [{ value: 'build', label: 'التنفيذ' }] });
    expect(formatProjectFieldValue(phase, 'build', users)).toBe('التنفيذ');
    expect(formatProjectFieldValue(phase, 'gone', users)).toBe('gone');
    expect(formatProjectFieldValue(field({ type: 'user', multiple: true }), ['u1', 'u2'], users)).toBe('أحمد، سارة');
    expect(formatProjectFieldValue(field({ type: 'boolean' }), false, users)).toBe('لا');
    expect(formatProjectFieldValue(field({ type: 'boolean' }), null, users)).toBe('—');
    expect(formatProjectFieldValue(field({}), '', users)).toBe('—');
  });

  it('knows what is empty and lists values', () => {
    expect([null, undefined, '', []].every((v) => isEmptyValue(v as never))).toBe(true);
    expect(isEmptyValue(false)).toBe(false);
    expect(isEmptyValue(0)).toBe(false);
    expect(valueList('a')).toEqual(['a']);
    expect(valueList(['a', 'b'])).toEqual(['a', 'b']);
    expect(valueList(null)).toEqual([]);
  });

  it('turns control values into stored values', () => {
    expect(toStoredValue(field({}), '  x  ')).toBe('x');
    expect(toStoredValue(field({}), '   ')).toBeNull();
    expect(toStoredValue(field({ type: 'number' }), '12.5')).toBe(12.5);
    expect(toStoredValue(field({ type: 'number' }), '')).toBeNull();
    expect(toStoredValue(field({ type: 'boolean' }), undefined)).toBe(false);
    expect(toStoredValue(field({ type: 'select', multiple: true }), ['a', 'a', 'b'])).toEqual(['a', 'b']);
    expect(toStoredValue(field({ type: 'user', multiple: true }), null)).toEqual([]);
    expect(toStoredValue(field({ type: 'date' }), '2026-12-19')).toBe('2026-12-19');
  });

  it('checks required, ranges and text length', () => {
    expect(validateFieldValue(field({ required: true }), null)).toBe('حقل مطلوب');
    expect(validateFieldValue(field({ required: true, type: 'select', multiple: true }), [])).toBe('حقل مطلوب');
    expect(validateFieldValue(field({ required: true, type: 'boolean' }), false)).toBeNull();
    expect(validateFieldValue(field({ type: 'number', min: 1, max: 5 }), 0)).toBe('الحد الأدنى 1');
    expect(validateFieldValue(field({ type: 'number', min: 1, max: 5 }), 6)).toBe('الحد الأعلى 5');
    expect(validateFieldValue(field({}), 'x'.repeat(2001))).not.toBeNull();
    expect(validateFieldValue(field({ type: 'number', min: 1, max: 5 }), 3)).toBeNull();
  });

  it('sends the full set: current values with the edited ones over them', () => {
    expect(mergeFieldValues({ a: '1', b: '2' }, { b: null, c: ['x'] })).toEqual({ a: '1', b: null, c: ['x'] });
  });

  it('reads server errors keyed fields.<key>', () => {
    expect(fieldErrorsByKey({ 'fields.phase': 'خيار غير موجود', name: 'x' })).toEqual({ phase: 'خيار غير موجود' });
    expect(fieldErrorsByKey(undefined)).toEqual({});
  });
});

describe('project fields: definitions', () => {
  it('checks select options', () => {
    expect(optionsProblem([])).not.toBeNull();
    expect(optionsProblem([{ value: 'a', label: '' }])).not.toBeNull();
    expect(optionsProblem([{ value: 'a', label: 'أ' }, { value: 'a ', label: 'ب' }])).not.toBeNull();
    expect(optionsProblem([{ value: 'a', label: 'أ' }, { value: 'b', label: 'ب' }])).toBeNull();
  });

  it('makes option values from labels without clashing', () => {
    expect(optionValueFrom('In Progress', [])).toBe('in_progress');
    expect(optionValueFrom('قيد التنفيذ', ['option'])).toBe('option_2');
    expect(optionValueFrom('A', ['a', 'a_2'])).toBe('a_3');
  });

  it('fills what an answer leaves out', () => {
    const c = toCatalog({ fields: [{ id: 'f', key: 'k', label: 'L', type: 'select' } as ProjectFieldDefinition] });
    expect(c.sections).toEqual([]);
    expect(c.fields[0]).toEqual(expect.objectContaining({ options: [], multiple: false, required: false, sectionId: null, hint: null, min: null, max: null, active: true }));
    expect(toCatalog(null)).toEqual({ sections: [], fields: [] });
  });
});
