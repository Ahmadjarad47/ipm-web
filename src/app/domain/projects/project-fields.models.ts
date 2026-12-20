import { FieldOption, FieldType } from '@domain/work-items/work-item.models';
import { ProjectFieldValue } from './project.models';

/** A heading that groups project fields on the «معلومات المشروع» card. Deactivated, never deleted. */
export interface ProjectFieldSection {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly active: boolean;
  readonly version: number;
}

/** An organisation-wide project field (every project has it). `key` and `type` never change after creation. */
export interface ProjectFieldDefinition {
  readonly id: string;
  readonly key: string;
  readonly label: string;
  readonly type: FieldType;
  /** Several values (an array of strings); meaningful for `select` and `user`. */
  readonly multiple: boolean;
  readonly required: boolean;
  readonly sectionId: string | null;
  readonly sortOrder: number;
  readonly options: readonly FieldOption[];
  readonly hint: string | null;
  readonly min: number | null;
  readonly max: number | null;
  readonly active: boolean;
  /** Only for `user` fields (R11): everyone picked in the field becomes a project member with this project-scope role. */
  readonly grantsRoleId: string | null;
  readonly version: number;
}

/** `GET /project-fields`: everything the form and the card need, read by any signed-in user. */
export interface ProjectFieldCatalog {
  readonly sections: readonly ProjectFieldSection[];
  readonly fields: readonly ProjectFieldDefinition[];
}

export type ProjectFieldSave = Omit<ProjectFieldDefinition, 'id' | 'version' | 'grantsRoleId'> & { readonly grantsRoleId?: string | null };
export type ProjectFieldSectionSave = Pick<ProjectFieldSection, 'name' | 'sortOrder' | 'active'>;

export const EMPTY_CATALOG: ProjectFieldCatalog = { sections: [], fields: [] };

export const FIELD_TYPE_LABELS: Readonly<Record<FieldType, string>> = {
  text: 'نص',
  number: 'رقم',
  date: 'تاريخ',
  boolean: 'نعم / لا',
  select: 'قائمة خيارات',
  user: 'مستخدم',
};

/** Types where «متعدد القيم» means something. */
export const MULTI_VALUE_TYPES: readonly FieldType[] = ['select', 'user'];

/** One block of the card: a section (or «عام» for fields without an active section) with its fields in order. */
export interface FieldGroup {
  readonly id: string;
  readonly name: string;
  readonly fields: readonly ProjectFieldDefinition[];
}

export const GENERAL_GROUP_ID = '__general';

const bySortOrder = <T extends { readonly sortOrder: number }>(a: T, b: T): number => a.sortOrder - b.sortOrder;

/**
 * Active fields grouped under their active section, sections by `sortOrder`. Fields without a section, or whose section is
 * inactive or unknown, go to a leading «عام» group. Empty groups are left out.
 * `keepKeys` keeps inactive fields that still hold a value on the project (shown read-only so no data disappears).
 */
export function groupFields(catalog: ProjectFieldCatalog, keepKeys: readonly string[] = []): readonly FieldGroup[] {
  const sections = catalog.sections.filter((s) => s.active).sort(bySortOrder);
  const known = new Set(sections.map((s) => s.id));
  const fields = catalog.fields.filter((f) => f.active || keepKeys.includes(f.key)).sort(bySortOrder);
  const general = fields.filter((f) => !f.sectionId || !known.has(f.sectionId));
  const groups: FieldGroup[] = [];
  if (general.length) groups.push({ id: GENERAL_GROUP_ID, name: 'عام', fields: general });
  for (const s of sections) {
    const inSection = fields.filter((f) => f.sectionId === s.id);
    if (inSection.length) groups.push({ id: s.id, name: s.name, fields: inSection });
  }
  return groups;
}

/** True when the value carries nothing to show (null, '', empty list). `false` is a value. */
export function isEmptyValue(value: ProjectFieldValue | undefined): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

/** The values of a field as a list of strings (single values become a one-item list). */
export function valueList(value: ProjectFieldValue | undefined): readonly string[] {
  if (isEmptyValue(value)) return [];
  return Array.isArray(value) ? value.map(String) : [String(value)];
}

/** Display text of a stored value: option labels, user names, «نعم / لا», dates as stored. */
export function formatProjectFieldValue(def: ProjectFieldDefinition, value: ProjectFieldValue | undefined, userName: (id: string) => string): string {
  if (def.type === 'boolean') return value === true ? 'نعم' : value === false ? 'لا' : '—';
  const list = valueList(value);
  if (!list.length) return '—';
  const one = (v: string): string => {
    if (def.type === 'select') return def.options.find((o) => o.value === v)?.label ?? v;
    if (def.type === 'user') return userName(v);
    return v;
  };
  return list.map(one).join('، ');
}

/** What a form control holds turned into what the API stores: trimmed text, numbers, arrays only for multi-value fields. */
export function toStoredValue(def: ProjectFieldDefinition, raw: unknown): ProjectFieldValue {
  if (def.type === 'boolean') return raw === true;
  if (def.multiple && MULTI_VALUE_TYPES.includes(def.type)) {
    const list = Array.isArray(raw) ? raw.map(String).filter(Boolean) : isEmptyValue(raw as ProjectFieldValue) ? [] : [String(raw)];
    return [...new Set(list)];
  }
  if (raw === undefined || raw === null) return null;
  if (def.type === 'number') {
    if (raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  const text = String(raw).trim();
  return text === '' ? null : text;
}

/** Client-side check of one value against its definition; returns an Arabic message or null. The server re-checks (R4). */
export function validateFieldValue(def: ProjectFieldDefinition, value: ProjectFieldValue): string | null {
  if (def.required && def.type !== 'boolean' && isEmptyValue(value)) return `${def.label} مطلوب`;
  if (def.type === 'number' && typeof value === 'number') {
    if (def.min !== null && value < def.min) return `الحد الأدنى ${def.min}`;
    if (def.max !== null && value > def.max) return `الحد الأعلى ${def.max}`;
  }
  if (def.type === 'text' && typeof value === 'string' && value.length > 2000) return 'النص أطول من 2000 حرف';
  return null;
}

/** The full field set to send: the project's current values with the edited ones laid over them. */
export function mergeFieldValues(
  current: Readonly<Record<string, ProjectFieldValue>>,
  edited: Readonly<Record<string, ProjectFieldValue>>,
): Readonly<Record<string, ProjectFieldValue>> {
  return { ...current, ...edited };
}

/** Server errors come keyed `fields.<key>`; this returns them keyed by field key (other keys are left out). */
export function fieldErrorsByKey(details: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [key, message] of Object.entries(details ?? {})) {
    if (key.startsWith('fields.')) out[key.slice('fields.'.length)] = message;
  }
  return out;
}

/** Field keys: lower-case Latin letters, digits and `_`, starting with a letter (2–31 characters). */
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{1,30}$/;

/** Checks the options of a `select` field: at least one, each with a value and a label, values unique. */
export function optionsProblem(options: readonly { readonly value: string; readonly label: string }[]): string | null {
  if (!options.length) return 'أضف خيارًا واحدًا على الأقل.';
  if (options.some((o) => !o.value.trim() || !o.label.trim())) return 'لكل خيار قيمة ونص ظاهر.';
  const values = options.map((o) => o.value.trim());
  if (new Set(values).size !== values.length) return 'قيم الخيارات يجب ألا تتكرر.';
  return null;
}

/** A value for a new option made from its label (Latin, digits and `_`); falls back to `option_<n>`. */
export function optionValueFrom(label: string, taken: readonly string[]): string {
  const base = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'option';
  let value = base;
  for (let n = 2; taken.includes(value); n++) value = `${base}_${n}`;
  return value;
}
